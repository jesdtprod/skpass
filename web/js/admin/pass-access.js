import { ask, confirmBox, pickMany } from "./dialog.js";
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
    ctx.sb.from("settings").select("value").eq("key", "regular_gate_defaults").maybeSingle(),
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
    }. Times use ${tz}. VVIP still follows validity and blocked status.`,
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
        required: visitor,
        value: local(first.access_valid_from) ||
          (first.valid_from ? `${first.valid_from}T00:00` : ""),
      },
      {
        name: "until",
        label: `Valid Until (${tz})`,
        type: "datetime-local",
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
        config = { p_access_level: a.level, p_valid_from: from, p_valid_until: until };
        return a;
      } catch (e) {
        toast(e.message, "error");
        return false;
      }
    },
  });
  if (!chosen) return null;
  let gateIds = [];
  if (config.p_access_level !== "vvip") {
    const defaults = setting?.value || {};
    const suggested = editing
      ? first.allowed_gate_ids || []
      : config.p_access_level === "regular"
      ? [...new Set(vehicles.flatMap((v) => defaults[v.category] || []))]
      : [];
    gateIds = await pickMany({
      title: "Allowed Gates",
      intro:
        "Choose the enabled gates where these QR passes may be used. Regular and VIP require at least one gate.",
      options: gates.map((g) => ({ value: g.id, label: g.name })),
      selected: suggested.filter((id) => gates.some((g) => g.id === id)),
      okText: "Review Access",
    });
    if (!gateIds) return null;
    if (!gateIds.length) {
      toast("Select at least one allowed gate.", "error");
      return null;
    }
  }
  config.p_gate_ids = gateIds;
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
    } (${tz}). Offline scanners receive changes after syncing.`,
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
export async function configureRegularDefaults(ctx) {
  const a = await ask({
    title: "Default Regular Gate Access",
    intro:
      "Defaults are suggested for new approvals. Existing passes are unchanged. Admins can override gates per QR.",
    fields: [{
      name: "category",
      label: "Registration Category",
      type: "select",
      options: [
        { value: "employee", label: "Employee" },
        { value: "official", label: "Official" },
        { value: "visitor", label: "Visitor" },
      ],
    }],
  });
  if (!a) return;
  const [{ data: gates, error }, { data: setting }] = await Promise.all([
    fetchAllRows(() =>
      ctx.sb.from("gates").select("id,name").eq("active", true).is("deleted_at", null).order("name")
    ),
    ctx.sb.from("settings").select("value").eq("key", "regular_gate_defaults").maybeSingle(),
  ]);
  if (error) return toast("Could not load gates.", "error");
  const ids = await pickMany({
    title: `Regular Gates - ${a.category}`,
    intro: "Select the default restricted gates for this registration category.",
    options: gates.map((g) => ({ value: g.id, label: g.name })),
    selected: setting?.value?.[a.category] || [],
    okText: "Save Defaults",
  });
  if (ids) {
    await attempt(
      () => ctx.sb.rpc("set_regular_gate_defaults", { p_category: a.category, p_gate_ids: ids }),
      "Default Regular gates saved.",
    );
  }
}
