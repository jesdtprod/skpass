import { siteDayStart, siteToday } from "./date-range.js";
import { TABLE_PAGE_SIZE as PAGE, tablePage, tablePager } from "./table-pagination.js";
// Offline incidents: what guards decided with no connection that is not a normal movement.
import { incidentLabel } from "./dashboard-calc.js";
import { enhanceDate, enhanceSelect } from "./dialog.js";
import { tableSkeleton } from "./skeleton.js";
import { addDays, fmtTime, h, liveRefresh, normPlate } from "./util.js";

const SELECT =
  "id,kind,code,direction,happened_at,vehicles(plate),gates(name),profiles:reported_by(full_name)";
const HEAD = ["Time", "Plate", "What happened", "Gate", "Direction", "Guard"];
const ICON_SHIELD = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";
const ICON_SEARCH = "M21 21l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0";

function svgIcon(d) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (
    const [k, v] of Object.entries({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    })
  ) svg.setAttribute(k, v);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

/** The "Offline incidents" tab of Logs. Returns `{ stop, reload }`. */
export async function renderIncidents(root, ctx, gates, onCount) {
  const today = siteToday(ctx.tz);
  let page = 0;
  const search = h("input", {
    type: "search",
    placeholder: "Search by plate number...",
    "aria-label": "Search offline incidents by plate",
  });
  const from = h("input", {
    class: "lg-date",
    type: "date",
    value: addDays(today, -6),
    "aria-label": "From date",
  });
  const to = h("input", {
    class: "lg-date",
    type: "date",
    value: today,
    "aria-label": "To date",
  });
  const gate = h("select", { class: "vh-select", "aria-label": "Filter by gate" }, [
    h("option", { value: "" }, "All Gates"),
    ...gates.map((g) => h("option", { value: g.id }, g.name)),
  ]);
  const dateField = (label, input) =>
    enhanceDate(input, { label: `${label} date`, ariaLabel: `${label} date`, prefix: label }).node;
  const box = h(
    "div",
    {},
    tableSkeleton({ cols: ["115px", "95px", "220px", "110px", "70px", "110px"], rows: 5 }),
  );
  root.append(
    h(
      "div",
      { class: "ap-filterbar lg-filterbar" },
      h("div", { class: "ap-search" }, svgIcon(ICON_SEARCH), search),
      dateField("From", from),
      dateField("To", to),
      enhanceSelect(gate, { label: "Filter by gate", ariaLabel: "Filter by gate", minWidth: 162 })
        .node,
    ),
    box,
  );

  let latest = 0;
  async function load({ quiet = false } = {}) {
    const request = ++latest;
    const term = normPlate(search.value);
    const columns = term ? SELECT.replace("vehicles(plate)", "vehicles!inner(plate)") : SELECT;
    let q = ctx.sb.from("gate_incidents").select(columns, { count: "exact" })
      .is("deleted_at", null)
      .order("happened_at", { ascending: false }).order("id");
    if (from.value) q = q.gte("happened_at", siteDayStart(from.value, ctx.tz));
    if (to.value) {
      q = q.lt("happened_at", siteDayStart(addDays(to.value, 1), ctx.tz));
    }
    if (gate.value) q = q.eq("gate_id", gate.value);
    if (term) q = q.ilike("vehicles.plate_norm", `%${term}%`);
    const { data, count, error } = await q.range(page * PAGE, page * PAGE + PAGE - 1);
    if (request !== latest) return;
    if (error) {
      if (quiet) return;
      return box.replaceChildren(h("div", { class: "alert error" }, "Could not load incidents."));
    }
    const total = count ?? data.length;
    const current = tablePage(page, total);
    if (current.page !== page) {
      page = current.page;
      return load();
    }
    onCount?.(total);
    if (!data.length) {
      return box.replaceChildren(
        h(
          "div",
          { class: "ap-empty-card" },
          h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_SHIELD)),
          h(
            "strong",
            {},
            term ? "No matching offline incidents" : "No offline incidents in these dates",
          ),
          h(
            "p",
            {},
            term
              ? "Try a different plate number, date range, or gate."
              : "Offline guard overrides or refused passes will appear here once synced.",
          ),
        ),
      );
    }
    const rows = data.map((r) =>
      h(
        "tr",
        {},
        h("td", { class: "ap-submitted", "data-label": "Time" }, fmtTime(r.happened_at, ctx.tz)),
        h(
          "td",
          { "data-label": "Plate" },
          h("span", { class: "ap-plate" }, r.vehicles?.plate ?? "Unknown QR"),
        ),
        h(
          "td",
          { "data-label": "What happened" },
          h(
            "span",
            { class: `st ${r.kind === "turned_away" ? "rejected" : "pending"}` },
            incidentLabel(r),
          ),
        ),
        h(
          "td",
          { "data-label": "Gate" },
          h("span", { class: "in-gate" }, r.gates?.name ?? "(removed gate)"),
        ),
        h(
          "td",
          { "data-label": "Direction" },
          r.direction
            ? h("span", { class: `st ${r.direction}` }, r.direction)
            : h("span", { class: "ap-muted-dash" }, "—"),
        ),
        h(
          "td",
          { "data-label": "Guard" },
          r.profiles?.full_name ? r.profiles.full_name : h("span", { class: "ap-muted-dash" }, "—"),
        ),
      )
    );
    const startIdx = page * PAGE + 1;
    const endIdx = Math.min(total, page * PAGE + data.length);
    box.replaceChildren(
      h(
        "div",
        { class: "tablewrap" },
        h(
          "div",
          { class: "ap-table-bar" },
          h("span", { class: "ap-table-summary" }, `${total} incident${total === 1 ? "" : "s"}`),
          h("span", { class: "vh-range-meta" }, `Showing ${startIdx}–${endIdx} of ${total}`),
        ),
        h(
          "div",
          { class: "ap-table-scroll" },
          h(
            "table",
            { class: "data ap-table lg-table", "aria-label": "Offline gate incidents" },
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                HEAD.map((x) =>
                  h("th", { scope: "col", class: x === "Time" ? "ap-submitted" : "" }, x)
                ),
              ),
            ),
            h("tbody", {}, rows),
          ),
        ),
        tablePager({
          page: page,
          total,
          label: "Offline Incidents",
          onPage: (next) => {
            page = next;
            return load();
          },
        }),
      ),
    );
  }

  let searchTimer;
  const apply = () => {
    clearTimeout(searchTimer);
    page = 0;
    load();
  };
  for (const el of [from, to, gate]) el.addEventListener("change", apply);
  search.addEventListener("input", () => {
    ++latest;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(apply, 300);
  });
  const live = liveRefresh(() => load({ quiet: true }));
  await load();
  return {
    stop: () => {
      ++latest;
      clearTimeout(searchTimer);
      live.stop();
    },
    reload: load,
  };
}
