// Offline incidents: what guards decided with no connection that is not a normal movement.
import { incidentLabel } from "./dashboard-calc.js";
import { tableSkeleton } from "./skeleton.js";
import { addDays, fmtTime, h, liveRefresh, todayLocal } from "./util.js";

const PAGE = 50;
const SELECT =
  "id,kind,code,direction,happened_at,vehicles(plate),gates(name),profiles:reported_by(full_name)";
const HEAD = ["Time", "Plate", "What happened", "Gate", "Direction", "Guard"];

/** The "Offline incidents" tab of Logs. Returns a function that stops it. */
export async function renderIncidents(root, ctx, gates) {
  const today = todayLocal();
  let page = 0;
  const from = h("input", { type: "date", value: addDays(today, -6) });
  const to = h("input", { type: "date", value: today });
  const gate = h("select", {}, [
    h("option", { value: "" }, "All gates"),
    ...gates.map((g) => h("option", { value: g.id }, g.name)),
  ]);
  const field = (label, input) => h("div", { class: "field" }, h("label", {}, label), input);
  const box = h(
    "div",
    {},
    tableSkeleton({ cols: ["110px", "90px", "220px", "110px", "65px", "110px"], rows: 5 }),
  );
  root.append(
    h("div", { class: "toolbar" }, field("From", from), field("To", to), field("Gate", gate)),
    box,
  );

  let latest = 0;
  async function load({ quiet = false } = {}) {
    const request = ++latest;
    let q = ctx.sb.from("gate_incidents").select(SELECT, { count: "exact" })
      .is("deleted_at", null)
      .order("happened_at", { ascending: false }).order("id");
    if (from.value) q = q.gte("happened_at", new Date(`${from.value}T00:00:00`).toISOString());
    if (to.value) {
      q = q.lt("happened_at", new Date(`${addDays(to.value, 1)}T00:00:00`).toISOString());
    }
    if (gate.value) q = q.eq("gate_id", gate.value);
    const { data, count, error } = await q.range(page * PAGE, page * PAGE + PAGE - 1);
    if (request !== latest) return;
    if (error) {
      if (quiet) return;
      return box.replaceChildren(h("div", { class: "alert error" }, "Could not load incidents."));
    }
    if (!data.length) {
      return box.replaceChildren(
        h("div", { class: "panel empty" }, "No offline incidents in these dates."),
      );
    }
    const rows = data.map((r) =>
      h(
        "tr",
        {},
        h("td", {}, fmtTime(r.happened_at, ctx.tz)),
        h("td", {}, h("strong", {}, r.vehicles?.plate ?? "Unknown QR")),
        h(
          "td",
          {},
          h("span", { class: `incident ${r.kind === "turned_away" ? "away" : "through"}` }, [
            incidentLabel(r),
          ]),
        ),
        h("td", {}, r.gates?.name ?? "(removed gate)"),
        h(
          "td",
          {},
          r.direction ? h("span", { class: `st ${r.direction}` }, r.direction) : "\u2014",
        ),
        h("td", {}, r.profiles?.full_name ?? ""),
      )
    );
    const pages = Math.max(1, Math.ceil(count / PAGE));
    const turn = (label, step, disabled) =>
      h("button", {
        class: "btn sm ghost",
        type: "button",
        disabled,
        onclick: () => {
          page += step;
          load();
        },
      }, label);
    box.replaceChildren(
      h(
        "div",
        { class: "tablewrap" },
        h(
          "table",
          { class: "data" },
          h("thead", {}, h("tr", {}, HEAD.map((x) => h("th", {}, x)))),
          h("tbody", {}, rows),
        ),
      ),
      h(
        "div",
        { class: "pager" },
        h(
          "span",
          {},
          `${count} incident${count === 1 ? "" : "s"} \u00b7 page ${page + 1} of ${pages}`,
        ),
        h(
          "span",
          { class: "row-actions" },
          turn("Previous", -1, page === 0),
          turn("Next", 1, page + 1 >= pages),
        ),
      ),
    );
  }

  for (const el of [from, to, gate]) {
    el.addEventListener("change", () => {
      page = 0;
      load();
    });
  }
  const live = liveRefresh(() => load({ quiet: true }));
  await load();
  return () => live.stop();
}
