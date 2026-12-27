import { TABLE_PAGE_SIZE as PAGE, tablePage, tablePager } from "./table-pagination.js";
import { movementResult } from "./dashboard-calc.js";
import { enhanceDate, enhanceSelect } from "./dialog.js";
import { renderIncidents } from "./incidents.js";
import { kpiStripSkeleton, tableSkeleton } from "./skeleton.js";
import { addDays, downloadText, h, safeTerm, toast, toCsv, todayLocal } from "./util.js";

const EXPORT_PAGE = 1000;
const EXPORT_MAX = 10000;
const SELECT =
  "id,direction,result,warning,missing_exit,scanned_at,vehicles!inner(plate,owner_name,category),gates(name),profiles:scanned_by(full_name)";

const ICON_REFRESH =
  "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14";
const ICON_DOWNLOAD = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3";
const ICON_SEARCH = "M21 21l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0";
const ICON_LIST = "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01";

const CATEGORY_LABELS = {
  employee: "Employee",
  official: "Official",
  visitor: "Visitor",
};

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

const two = (n) => String(n).padStart(2, "0");
function kpi(tone, label, value, note, noteHl, fill) {
  return h(
    "div",
    { class: `ap-kpi ${tone}` },
    h("div", { class: "k" }, label),
    h(
      "div",
      { class: "v" },
      h("b", {}, value),
      h("span", { class: noteHl ? "hl" : "" }, note),
    ),
    h("div", { class: "bar" }, h("i", { style: `width:${Math.max(0, Math.min(100, fill))}%` })),
  );
}

export async function render(root, ctx) {
  root.classList.add("approvals-view", "vehicles-view", "logs-view");
  const timeFormat = new Intl.DateTimeFormat("en-PH", {
    timeZone: ctx.tz,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  const dateFormat = new Intl.DateTimeFormat("en-PH", {
    timeZone: ctx.tz,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timestamp = (iso) => {
    const instant = new Date(iso);
    return { time: timeFormat.format(instant), date: dateFormat.format(instant) };
  };
  const today = todayLocal();
  const f = {
    from: addDays(today, -6),
    to: today,
    gate: "",
    direction: "",
    result: "",
    plate: "",
    page: 0,
  };

  const { data: gates } = await ctx.sb.from("gates").select("id,name").order("name");
  const sel = (opts) => opts.map(([v, l]) => h("option", { value: v }, l));
  const el = {
    from: h("input", { class: "lg-date", type: "date", value: f.from, "aria-label": "From date" }),
    to: h("input", { class: "lg-date", type: "date", value: f.to, "aria-label": "To date" }),
    gate: h(
      "select",
      { class: "vh-select", "aria-label": "Filter by gate" },
      sel([["", "All Gates"], ...(gates ?? []).map((g) => [g.id, g.name])]),
    ),
    direction: h(
      "select",
      { class: "vh-select", "aria-label": "Filter by direction" },
      sel([["", "In & Out"], ["IN", "IN only"], ["OUT", "OUT only"]]),
    ),
    result: h(
      "select",
      { class: "vh-select", "aria-label": "Filter by result" },
      sel([["", "All Results"], ["ok", "OK"], ["warning", "Warnings"], [
        "missing_exit",
        "No exit scan",
      ]]),
    ),
    plate: h("input", {
      type: "search",
      placeholder: "Search by plate number...",
      "aria-label": "Search plate",
    }),
  };

  const headerPill = h("span", { class: "ap-pill clear" }, "Loading…");
  const refreshBtn = h(
    "button",
    { class: "ap-btn", type: "button" },
    svgIcon(ICON_REFRESH),
    "Refresh",
  );
  const exportBtn = h(
    "button",
    { class: "ap-btn primary", type: "button", onclick: exportCsv },
    svgIcon(ICON_DOWNLOAD),
    "Export CSV",
  );

  const box = h(
    "div",
    {},
    tableSkeleton({
      cols: ["115px", "220px", "130px", "200px"],
      rows: 8,
    }),
  );
  const note = h("p", { class: "lg-export-note", hidden: true });

  const selectWrap = (selectEl, label, minWidth = 148) =>
    enhanceSelect(selectEl, { label, ariaLabel: label, minWidth }).node;
  const dateField = (label, input) =>
    enhanceDate(input, { label: `${label} date`, ariaLabel: `${label} date`, prefix: label }).node;

  const movements = h("div", { class: "lg-pane" });
  const incidents = h("div", { class: "lg-pane", hidden: true });
  const TABS = [["movements", "Movements"], ["incidents", "Offline Incidents"]];
  const tabs = h(
    "div",
    { class: "ap-filter-tabs", role: "group", "aria-label": "Kind of log" },
    TABS.map(([id, label]) =>
      h("button", { type: "button", "data-tab": id, onclick: () => pickTab(id) }, label)
    ),
  );

  const searchWrap = h("div", { class: "ap-search" }, svgIcon(ICON_SEARCH), el.plate);
  const kpis = h("div", { class: "ap-kpis" }, ...kpiStripSkeleton(4).children);

  root.append(
    h(
      "header",
      { class: "ap-head" },
      h(
        "div",
        {},
        h("div", { class: "ap-title" }, h("h1", {}, "Logs"), headerPill),
        h(
          "p",
          { class: "ap-sub" },
          "Gate movements and offline incidents, newest first. Dates use this device's local time.",
        ),
      ),
      h("div", { class: "ap-actions" }, refreshBtn, exportBtn),
    ),
    kpis,
    h("div", { class: "lg-tab-row" }, tabs),
    movements,
    incidents,
  );

  movements.append(
    h(
      "div",
      { class: "ap-filterbar lg-filterbar" },
      searchWrap,
      dateField("From", el.from),
      dateField("To", el.to),
      selectWrap(el.gate, "Filter by gate", 156),
      selectWrap(el.direction, "Filter by direction", 136),
      selectWrap(el.result, "Filter by result", 148),
    ),
    note,
    box,
  );

  function query(count = false) {
    let q = ctx.sb.from("gate_logs").select(SELECT, count ? { count: "exact" } : undefined)
      .order("scanned_at", { ascending: false }).order("id", { ascending: false });
    if (f.from) q = q.gte("scanned_at", new Date(`${f.from}T00:00:00`).toISOString());
    if (f.to) q = q.lt("scanned_at", new Date(`${addDays(f.to, 1)}T00:00:00`).toISOString());
    if (f.gate) q = q.eq("gate_id", f.gate);
    if (f.direction) q = q.eq("direction", f.direction);
    if (f.result === "missing_exit") q = q.is("missing_exit", true);
    else if (f.result) q = q.eq("result", f.result);
    const p = safeTerm(f.plate);
    if (p) q = q.ilike("vehicles.plate", `%${p}%`);
    return q;
  }

  const gateOf = (r) => r.gates?.name ?? "(removed gate)";
  const dirPill = (r) => h("span", { class: `st ${r.direction}` }, r.direction);

  let kpiReq = 0;
  async function paintKpis() {
    const req = ++kpiReq;
    const base = (extra) => {
      let q = ctx.sb.from("gate_logs").select("id", { count: "exact", head: true });
      if (f.from) q = q.gte("scanned_at", new Date(`${f.from}T00:00:00`).toISOString());
      if (f.to) q = q.lt("scanned_at", new Date(`${addDays(f.to, 1)}T00:00:00`).toISOString());
      if (f.gate) q = q.eq("gate_id", f.gate);
      return extra ? extra(q) : q;
    };
    const [allR, inR, outR, warnR] = await Promise.all([
      base(),
      base((q) => q.eq("direction", "IN")),
      base((q) => q.eq("direction", "OUT")),
      base((q) => q.or("result.eq.warning,missing_exit.is.true")),
    ]);
    if (req !== kpiReq) return;
    const all = allR.count ?? 0;
    const ins = inR.count ?? 0;
    const outs = outR.count ?? 0;
    const warns = warnR.count ?? 0;
    const pct = (n) => all ? Math.round((n / all) * 100) : 0;

    kpis.replaceChildren(
      kpi(
        "",
        "Total movements",
        two(all),
        all ? "Selected date range" : "No scans in range",
        all > 0,
        all ? 100 : 0,
      ),
      kpi(
        "",
        "Entries (IN)",
        two(ins),
        all ? `${pct(ins)}% of traffic` : "No entries",
        ins > 0,
        pct(ins),
      ),
      kpi(
        "info",
        "Exits (OUT)",
        two(outs),
        all ? `${pct(outs)}% of traffic` : "No exits",
        outs > 0,
        pct(outs),
      ),
      kpi(
        warns ? "warn" : "info",
        "Warnings & flags",
        two(warns),
        warns ? "Review flagged scans" : "All scans clean",
        warns > 0,
        pct(warns),
      ),
    );
  }

  let latest = 0;
  let activeTab = "movements";
  let lastCount = 0;
  async function load() {
    const req = ++latest;
    paintKpis().catch(() => {});
    const { data, count, error } = await query(true).range(f.page * PAGE, f.page * PAGE + PAGE - 1);
    if (req !== latest) return;
    if (error) {
      return box.replaceChildren(h("div", { class: "alert error" }, "Could not load logs."));
    }
    const total = count ?? data.length;
    const current = tablePage(f.page, total);
    if (current.page !== f.page) {
      f.page = current.page;
      return load();
    }
    lastCount = total;
    if (activeTab === "movements") {
      headerPill.textContent = `${total} Movement${total === 1 ? "" : "s"}`;
      headerPill.classList.toggle("clear", true);
    }
    if (!data.length) {
      return box.replaceChildren(
        h(
          "div",
          { class: "ap-empty-card" },
          h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_LIST)),
          h("strong", {}, "No movements match these filters"),
          h(
            "p",
            {},
            "Try widening the date range or clearing the gate, direction, or plate filter.",
          ),
        ),
      );
    }
    const tbody = h("tbody");
    for (const r of data) {
      const res = movementResult(r);
      const when = timestamp(r.scanned_at);
      tbody.append(h(
        "tr",
        {},
        h(
          "td",
          { "data-label": "Time" },
          h(
            "div",
            { class: "lg-cell" },
            h("time", { class: "lg-primary lg-time", datetime: r.scanned_at }, when.time),
            h("span", { class: "lg-subtext" }, when.date),
          ),
        ),
        h(
          "td",
          { "data-label": "Vehicle" },
          h(
            "div",
            { class: "lg-cell" },
            h(
              "div",
              { class: "lg-vehicle-line" },
              h("strong", { class: "ap-plate" }, r.vehicles.plate),
              h(
                "span",
                { class: `ap-cat ${r.vehicles.category}` },
                CATEGORY_LABELS[r.vehicles.category] ?? r.vehicles.category,
              ),
            ),
            h("span", { class: "lg-subtext" }, r.vehicles.owner_name),
          ),
        ),
        h(
          "td",
          { "data-label": "Movement" },
          h(
            "div",
            { class: "lg-cell" },
            dirPill(r),
            h("span", {
              class: res.cls === "warning" ? "st warning lg-result" : "lg-subtext lg-result",
            }, res.label),
          ),
        ),
        h(
          "td",
          { "data-label": "Checkpoint" },
          h(
            "div",
            { class: "lg-cell" },
            h("strong", { class: "lg-primary" }, gateOf(r)),
            h(
              "span",
              { class: "lg-subtext" },
              r.profiles?.full_name ? `Scanned by ${r.profiles.full_name}` : "Guard unavailable",
            ),
          ),
        ),
      ));
    }
    const startIdx = f.page * PAGE + 1;
    const endIdx = Math.min(total, f.page * PAGE + data.length);
    box.replaceChildren(
      h(
        "div",
        { class: "tablewrap" },
        h(
          "div",
          { class: "ap-table-bar" },
          h("span", { class: "ap-table-summary" }, `${total} movement${total === 1 ? "" : "s"}`),
          h("span", { class: "vh-range-meta" }, `Showing ${startIdx}–${endIdx} of ${total}`),
        ),
        h(
          "div",
          { class: "ap-table-scroll" },
          h(
            "table",
            { class: "data ap-table lg-table lg-movements", "aria-label": "Gate movement logs" },
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                ["Time", "Vehicle", "Movement", "Checkpoint"].map((x) =>
                  h("th", { scope: "col" }, x)
                ),
              ),
            ),
            tbody,
          ),
        ),
        tablePager({
          page: f.page,
          total,
          label: "Movements",
          onPage: (next) => {
            f.page = next;
            return load();
          },
        }),
      ),
    );
  }

  async function exportCsv() {
    if (exportBtn.disabled) return;
    exportBtn.disabled = true;
    exportBtn.setAttribute("aria-busy", "true");
    note.textContent = "Preparing CSV export…";
    note.hidden = false;
    try {
      const rows = [[
        "Time",
        "Plate",
        "Owner",
        "Category",
        "Direction",
        "Result",
        "Warning",
        "Missing exit",
        "Gate",
        "Guard",
      ]];
      let truncated = false;
      for (let from = 0;; from += EXPORT_PAGE) {
        const { data, error } = await query().range(from, from + EXPORT_PAGE - 1);
        if (error) {
          note.hidden = true;
          return toast("Export failed. Please try again.", "error");
        }
        for (const r of data) {
          const when = timestamp(r.scanned_at);
          rows.push([
            `${when.date} ${when.time}`,
            r.vehicles.plate,
            r.vehicles.owner_name,
            r.vehicles.category,
            r.direction,
            r.result,
            r.warning ?? "",
            r.missing_exit ? "yes" : "",
            gateOf(r),
            r.profiles?.full_name ?? "",
          ]);
        }
        if (data.length < EXPORT_PAGE) break;
        if (rows.length - 1 >= EXPORT_MAX) {
          truncated = true;
          break;
        }
      }
      downloadText(`skpass-logs-${f.from || "all"}_to_${f.to || "now"}.csv`, toCsv(rows));
      const msg = truncated
        ? `Exported the newest ${EXPORT_MAX} rows. Narrow the dates to export the rest.`
        : `Exported ${rows.length - 1} rows.`;
      note.textContent = msg;
      toast(msg);
    } finally {
      exportBtn.disabled = false;
      exportBtn.removeAttribute("aria-busy");
    }
  }

  const apply = () => {
    f.from = el.from.value;
    f.to = el.to.value;
    f.gate = el.gate.value;
    f.direction = el.direction.value;
    f.result = el.result.value;
    f.plate = el.plate.value;
    f.page = 0;
    load();
  };
  for (const k of ["from", "to", "gate", "direction", "result"]) {
    el[k].addEventListener("change", apply);
  }
  let t;
  el.plate.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(apply, 300);
  });

  // Each tab is loaded the first time it is shown.
  const stops = [];
  const loaded = new Set();
  let left = false;
  let reloadIncidents = null;
  async function showTab(id) {
    activeTab = id;
    for (const b of tabs.children) b.setAttribute("aria-pressed", String(b.dataset.tab === id));
    movements.hidden = id !== "movements";
    incidents.hidden = id !== "incidents";
    exportBtn.hidden = id !== "movements";
    if (id === "movements" && loaded.has("movements")) {
      headerPill.textContent = `${lastCount} Movement${lastCount === 1 ? "" : "s"}`;
      headerPill.classList.toggle("clear", true);
    }
    if (loaded.has(id)) return;
    loaded.add(id);
    if (id === "movements") return load();
    headerPill.textContent = "Offline Incidents";
    headerPill.classList.toggle("clear", false);
    const stop = await renderIncidents(incidents, ctx, gates ?? [], (n) => {
      if (activeTab === "incidents") {
        headerPill.textContent = `${n} Incident${n === 1 ? "" : "s"}`;
        headerPill.classList.toggle("clear", n === 0);
      }
    });
    if (left) {
      stop?.();
    } else if (typeof stop === "function") {
      stops.push(stop);
    } else if (stop) {
      stops.push(stop.stop);
      reloadIncidents = stop.reload;
    }
  }
  /** The address follows the tab, so a link to the other tab always does something. */
  function pickTab(id) {
    history.replaceState(null, "", id === "incidents" ? "#/logs?tab=incidents" : "#/logs");
    return showTab(id);
  }

  refreshBtn.addEventListener("click", async () => {
    refreshBtn.setAttribute("aria-busy", "true");
    if (activeTab === "movements") await load();
    else if (reloadIncidents) await reloadIncidents();
    refreshBtn.removeAttribute("aria-busy");
  });

  await showTab(location.hash.includes("tab=incidents") ? "incidents" : "movements");
  return () => {
    left = true;
    stops.forEach((stop) => stop());
  };
}
