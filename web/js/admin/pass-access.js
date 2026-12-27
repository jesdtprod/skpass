import { ask, confirmBox } from "./dialog.js";
import { siteLocalInstant } from "./date-range.js";
import { accessLabel } from "../access.js";
import { attempt, fetchAllRows, toast } from "./util.js";
import { notifyDecision } from "./notify-owner.js";

export async function choosePassAccess(ctx, vehicles, editing = false) {
  const first = vehicles[0];
  const visitor = vehicles.some((v) => v.category === "visitor");
  const tz = ctx.tz || "Asia/Manila";
  const [{ data: gates, error }, { data: setting }, { data: maxDaysSetting }] = await Promise.all([
    fetchAllRows(() =>
      ctx.sb.from("gates").select("id,name,active").eq("active", true).is("deleted_at", null).order(
        "name",
      )
    ),
    ctx.sb.from("settings").select("value").eq("key", "qr_access_policies").maybeSingle(),
    ctx.sb.from("settings").select("value").eq("key", "visitor_max_days").maybeSingle(),
  ]);
  if (error) {
    toast("Could not load allowed gates.", "error");
    return null;
  }
  const local = (iso) => {
    if (!iso) return "";
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
    );
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  let config;
  const chosen = await ask({
    title: editing
      ? `Access Settings - ${first.plate}`
      : vehicles.length > 1
      ? `Approve ${vehicles.length} Pending Registrations`
      : `Approve ${first.plate}`,
    eyebrow: "QR Access & Validity",
    size: "wide",
    columns: 2,
    okText: "Continue",
    intro: `Settings apply to ${
      vehicles.length === 1
        ? first.owner_name
        : `all ${vehicles.length} selected registrations, regardless of filters or page`
    }. Times use ${tz}. Gate permissions are managed in Settings > QR Access Level Configuration and apply to every QR using the level. VVIP still follows validity and blocked status.`,
    fields: [
      {
        name: "level",
        label: "QR Access Level",
        type: "select",
        span: 2,
        value: first.access_level || "regular",
        options: [{ value: "regular", label: "Regular - Restricted Gates" }, {
          value: "vip",
          label: "VIP - Selected Gates",
        }, { value: "vvip", label: "VVIP - All Enabled Gates" }],
      },
      {
        name: "from",
        label: `Valid From (${tz})`,
        type: "datetime-local",
        timeZone: tz,
        required: visitor,
        value: local(first.access_valid_from) ||
          (first.valid_from ? `${first.valid_from}T00:00` : ""),
      },
      {
        name: "until",
        label: `Valid Until (${tz})`,
        type: "datetime-local",
        timeZone: tz,
        required: visitor,
        value: local(first.access_valid_until) || (first.valid_to ? `${first.valid_to}T23:59` : ""),
      },
    ],
    onSubmit: (a) => {
      try {
        const from = a.from ? siteLocalInstant(a.from, tz) : null;
        const until = a.until ? siteLocalInstant(a.until, tz) : null;
        if (visitor && (!from || !until)) {
          throw Error("Visitor passes require start and expiry date and time.");
        }
        if (until && ((from && until <= from) || Date.parse(until) <= Date.now())) {
          throw Error("Expiry must be after the start and in the future.");
        }
        const maxDays = Number(maxDaysSetting?.value) || 30;
        if (visitor && from && until && Date.parse(until) - Date.parse(from) > maxDays * 86400000) {
          throw Error(`Visitor passes can last at most ${maxDays} days.`);
        }
        const ids = a.level === "vvip" ? [] : setting?.value?.[a.level]?.gate_ids || [];
        if (a.level !== "vvip" && !ids.length) {
          throw Error(
            `Configure ${
              accessLabel(a.level)
            } gates in Settings > QR Access Level Configuration first.`,
          );
        }
        if (ids.some((id) => !gates.some((g) => g.id === id))) {
          throw Error(
            "This access level includes an unavailable gate. Update its gate configuration in Settings first.",
          );
        }
        config = {
          p_access_level: a.level,
          p_valid_from: from,
          p_valid_until: until,
          p_gate_ids: ids,
        };
        return a;
      } catch (e) {
        toast(e.message, "error");
        return false;
      }
    },
  });
  if (!chosen) return null;
  const gateIds = config.p_gate_ids;
  const sure = await confirmBox({
    title: editing ? "Save QR Access?" : "Approve & Issue QR?",
    eyebrow: "Review Access Policy",
    subject: `${vehicles.length} Pass${vehicles.length === 1 ? "" : "es"} - ${
      accessLabel(config.p_access_level)
    }`,
    message: config.p_access_level === "vvip"
      ? "All enabled gates, including newly added gates."
      : `Allowed gates: ${
        gates.filter((g) => gateIds.includes(g.id)).map((g) => g.name).join(", ")
      }.`,
    note: `${chosen.from || "No start limit"} to ${
      chosen.until || "No expiry"
    } (${tz}). Gate policy changes apply to every QR with this level. Offline scanners receive changes after syncing.`,
    okText: editing ? "Save Access" : "Approve & Issue QR",
  });
  return sure ? config : null;
}
export async function approvePasses(ctx, vehicles) {
  const config = await choosePassAccess(ctx, vehicles);
  if (!config) return false;
  const result = await attempt(
    () =>
      ctx.sb.rpc("approve_vehicle_access", { p_vehicle_ids: vehicles.map((v) => v.id), ...config }),
    `${vehicles.length} registration${
      vehicles.length === 1 ? "" : "s"
    } approved. QR passes are available.`,
  );
  if (result) { for (const v of vehicles) notifyDecision(ctx, v.id); }
  return !!result;
}
export async function editPassAccess(ctx, v) {
  const config = await choosePassAccess(ctx, [v], true);
  if (!config) return false;
  return !!await attempt(
    () => ctx.sb.rpc("set_vehicle_access", { p_vehicle_id: v.id, ...config }),
    "QR access updated. The existing QR remains valid.",
  );
}
