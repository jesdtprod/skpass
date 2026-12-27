import { paginateTableRows } from "./table-pagination.js";
import { insideNote } from "./dashboard-calc.js";
import { enhanceSelect } from "./dialog.js";
import { kpiStripSkeleton, tableSkeleton } from "./skeleton.js";
import { fetchAllRows, fmtTime, h, liveRefresh } from "./util.js";
import { openVehicle } from "./vehicle-detail.js";

const LONG_STAY_MS = 12 * 3600_000;

const ICON_REFRESH =
  "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14";
const ICON_SCAN = "M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16";
const ICON_SEARCH = "M21 21l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0";
const ICON_EYE =
  "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z";
const ICON_X = "M6 6l12 12M18 6L6 18";
const ICON_WARN = "m12 3 10 18H2L12 3Zm0 6v5m0 3h.01";
const ICON_CAR =
  "m5 10 2-5h10l2 5M3 17v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5H3Zm2 0v3m14-3v3M8 13h.01m8 0h.01";

const VEHICLE_LABELS = {
  car: "Car",
  suv: "SUV / Crossover",
  van: "Van / MPV",
  truck: "Truck",
  motorcycle: "Motorcycle",
  tricycle: "Tricycle",
  other: "Other",
};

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

function since(iso) {
  const ms = Math.max(0, Date.now() - new Date(iso).getTime());
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const hrs = Math.floor(m / 60);
  return hrs < 24 ? `${hrs}h ${two(m % 60)}m` : `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}

function formatSpec(v) {
  const type = VEHICLE_LABELS[v.vehicle_type] ?? v.vehicle_type ?? "";
  const color = v.color?.trim().replace(/\b\w/g, (ch) => ch.toUpperCase()) ?? "";
  return [type, color].filter(Boolean).join(" · ") || "Type not provided";
}

export async function render(root, ctx) {
  root.classList.add("approvals-view", "vehicles-view", "inside-view");
  const pill = h("span", { class: "ap-pill clear" }, "Loading…");
  const refreshBtn = h(
    "button",
    { class: "ap-btn", type: "button" },
    svgIcon(ICON_REFRESH),
    "Refresh",
  );
  const scanLink = h(
    "a",
    { class: "ap-btn primary", href: "../scan/" },
    svgIcon(ICON_SCAN),
    "Open Scanner",
  );
  const kpis = h("div", { class: "ap-kpis" }, ...kpiStripSkeleton(4).children);

  const noteText = h("span");
  const note = h(
    "div",
    { class: "in-notice", role: "status", hidden: true },
    svgIcon(ICON_WARN),
    noteText,
  );

  const search = h("input", {
    type: "search",
    placeholder: "Search by plate number, owner name, color, or gate...",
    "aria-label": "Search vehicles inside",
  });
  const searchWrap = h("div", { class: "ap-search" }, svgIcon(ICON_SEARCH), search);

  const gateSelect = h(
    "select",
    { class: "vh-select", "aria-label": "Filter by entry gate" },
    h("option", { value: "" }, "All Gates"),
  );
  const gateDd = enhanceSelect(gateSelect, {
    label: "Filter by entry gate",
    ariaLabel: "Filter by entry gate",
    minWidth: 162,
  });
  const gateWrap = gateDd.node;
  const sortSelect = h(
    "select",
    { class: "vh-select", "aria-label": "Sort vehicles inside" },
    h("option", { value: "oldest" }, "Longest Inside"),
    h("option", { value: "latest" }, "Latest Entry"),
  );
  const sortWrap = enhanceSelect(sortSelect, {
    label: "Sort vehicles inside",
    ariaLabel: "Sort vehicles inside",
    minWidth: 170,
  }).node;
  const updated = h("span", { class: "vh-range-meta", role: "status" });

  let category = "all";
  const tabCounts = new Map();
  const tabs = h("div", { class: "ap-filter-tabs", "aria-label": "Vehicle categories" });
  for (
    const [value, label] of [["all", "All Categories"], ["employee", "Employees"], [
      "official",
      "VIP / Officials",
    ], ["visitor", "Visitors & Contractors"]]
  ) {
    const badge = h("span", { class: "ap-tab-count", hidden: true }, "0");
    tabCounts.set(value, badge);
    const tab = h(
      "button",
      { type: "button", "aria-pressed": value === "all" ? "true" : "false" },
      h("span", {}, label),
      badge,
    );
    tab.addEventListener("click", () => {
      category = value;
      for (const button of tabs.children) {
        button.setAttribute("aria-pressed", String(button === tab));
      }
      applyFilters(true);
    });
    tabs.append(tab);
  }

  const box = h(
    "div",
    {},
    tableSkeleton({
      cols: ["100px", "150px", "85px", "110px", "115px", "80px"],
      rows: 6,
      actions: 1,
    }),
  );
  const noMatches = h(
    "div",
    { class: "ap-empty-card ap-no-matches", role: "status", hidden: true },
    h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_X)),
    h("strong", {}, "No matching vehicles inside"),
    h("p", {}, "Try a different plate number, owner name, gate, or category filter."),
  );

  root.append(
    h(
      "header",
      { class: "ap-head" },
      h(
        "div",
        {},
        h("div", { class: "ap-title" }, h("h1", {}, "Inside Now"), pill),
        h(
          "p",
          { class: "ap-sub" },
          "Vehicles that entered today and have not exited yet. The occupancy list resets at midnight.",
        ),
      ),
      h("div", { class: "ap-actions" }, updated, refreshBtn, scanLink),
    ),
    kpis,
    note,
    h("div", { class: "ap-filterbar" }, searchWrap, gateWrap, sortWrap, tabs),
    box,
    noMatches,
  );

  const { data: gates } = await ctx.sb.from("gates").select("id,name").order("name");
  const gateName = new Map((gates ?? []).map((g) => [g.id, g.name]));
  for (const g of gates ?? []) {
    gateSelect.append(h("option", { value: g.id }, g.name));
  }
  gateDd.syncOptions();

  let rows = [];
  let latest = 0;

  function syncTabCounts() {
    const selectedGate = gateSelect.value;
    const scoped = selectedGate ? rows.filter((r) => r.gate_id === selectedGate) : rows;
    const counts = { all: scoped.length, employee: 0, official: 0, visitor: 0 };
    for (const item of scoped) {
      if (item.category in counts) counts[item.category]++;
    }
    for (const [key, el] of tabCounts) {
      el.textContent = String(counts[key] ?? 0);
      el.hidden = rows.length === 0;
    }
  }

  const pagination = { page: 0 };
  function applyFilters(reset = false) {
    if (reset) pagination.page = 0;
    const term = search.value.trim().toLocaleLowerCase();
    const selectedGate = gateSelect.value;
    let matches = 0;
    const matching = [];
    for (const row of box.querySelectorAll("tbody tr")) {
      const catOk = category === "all" || row.dataset.category === category;
      const gateOk = !selectedGate || row.dataset.gate === selectedGate;
      const termOk = !term || row.dataset.search.includes(term);
      row.hidden = !(catOk && gateOk && termOk);
      if (!row.hidden) {
        matches++;
        matching.push(row);
      }
    }
    paginateTableRows(box.querySelector("table"), matching, pagination, "Inside Now");
    const summaryEl = box.querySelector(".ap-table-summary");
    if (summaryEl) {
      summaryEl.textContent = matches === rows.length
        ? `${rows.length} vehicle${rows.length === 1 ? "" : "s"} inside`
        : `Showing ${matches} of ${rows.length} inside`;
    }
    noMatches.hidden = matches > 0 || !rows.length;
    const tableWrap = box.querySelector(".tablewrap");
    if (tableWrap) tableWrap.hidden = matches === 0 && rows.length > 0;
  }

  function paintKpis(data) {
    const total = data.length;
    const visitors = data.filter((v) => v.category === "visitor").length;
    const now = Date.now();
    const longStays = data.filter((v) => now - new Date(v.entered_at).getTime() >= LONG_STAY_MS)
      .length;
    const activeGates = new Set(data.map((v) => v.gate_id).filter(Boolean)).size;
    const totalGates = gateName.size;
    const pct = (n) => total ? Math.round((n / total) * 100) : 0;

    kpis.replaceChildren(
      kpi(
        "",
        "Vehicles inside",
        two(total),
        total ? "Currently on premises" : "Compound clear",
        total > 0,
        total ? 100 : 0,
      ),
      kpi(
        "info",
        "Visitors inside",
        two(visitors),
        visitors ? `${pct(visitors)}% of occupancy` : "No visitors inside",
        visitors > 0,
        pct(visitors),
      ),
      kpi(
        longStays ? "warn" : "",
        "Over 12 hours",
        two(longStays),
        longStays ? "Extended stay alert" : "All within 12h",
        longStays > 0,
        pct(longStays),
      ),
      kpi(
        "info",
        "Active entry gates",
        two(activeGates),
        totalGates ? `${activeGates} of ${totalGates} gates used` : "No gates configured",
        activeGates > 0,
        totalGates ? Math.round((activeGates / totalGates) * 100) : 0,
      ),
    );
  }

  async function load({ quiet = false } = {}) {
    const request = ++latest;
    ctx.sb.rpc("gate_states").then(({ data: states }) => {
      const text = insideNote(states);
      noteText.textContent = text ?? "";
      note.hidden = !text;
    });
    const { data, error } = await fetchAllRows(() =>
      ctx.sb.from("v_vehicles_inside")
        .select("vehicle_id,plate,owner_name,category,vehicle_type,color,gate_id,entered_at")
        .order("entered_at", { ascending: sortSelect.value === "oldest" }).order("vehicle_id")
    );
    if (request !== latest) return;
    if (error) {
      if (quiet) return;
      return box.replaceChildren(h("div", { class: "alert error" }, "Could not load the list."));
    }
    rows = data;
    updated.textContent = `Updated ${
      new Date().toLocaleTimeString("en-PH", {
        timeZone: ctx.tz,
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      })
    }`;
    pill.textContent = data.length ? `${data.length} Inside Now` : "Compound Clear";
    pill.classList.toggle("clear", true);
    paintKpis(data);
    syncTabCounts();

    if (!data.length) {
      noMatches.hidden = true;
      return box.replaceChildren(
        h(
          "div",
          { class: "ap-empty-card" },
          h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_CAR)),
          h("strong", {}, "No vehicles are inside right now"),
          h(
            "p",
            {},
            "Vehicles that scan in at any gate today will appear here until their exit is recorded.",
          ),
        ),
      );
    }

    const tbody = h("tbody");
    const now = Date.now();
    for (const v of data) {
      const gName = gateName.get(v.gate_id) ?? "—";
      const isLong = now - new Date(v.entered_at).getTime() >= LONG_STAY_MS;
      const viewBtn = h(
        "button",
        {
          class: "ap-icon view",
          type: "button",
          title: `View ${v.plate}`,
          "aria-label": `View details for ${v.plate}`,
          onclick: (e) => {
            e.stopPropagation();
            openVehicle(ctx, v.vehicle_id, load);
          },
        },
        svgIcon(ICON_EYE),
      );
      tbody.append(h(
        "tr",
        {
          class: "vh-row",
          "data-category": v.category,
          "data-gate": v.gate_id ?? "",
          "data-search": `${v.plate} ${v.owner_name} ${v.category} ${v.vehicle_type ?? ""} ${
            v.color ?? ""
          } ${gName}`.toLocaleLowerCase(),
          onclick: () => openVehicle(ctx, v.vehicle_id, load),
          tabindex: 0,
          onkeydown: (e) => e.key === "Enter" && openVehicle(ctx, v.vehicle_id, load),
        },
        h(
          "td",
          { "data-label": "Plate" },
          h(
            "div",
            { class: "ap-vehicle" },
            h(
              "button",
              {
                class: "ap-plate-btn",
                type: "button",
                title: `View ${v.plate}`,
                onclick: (e) => {
                  e.stopPropagation();
                  openVehicle(ctx, v.vehicle_id, load);
                },
              },
              h("span", { class: "ap-plate" }, v.plate),
            ),
            h("small", { class: "ap-type" }, formatSpec(v)),
          ),
        ),
        h(
          "td",
          { "data-label": "Owner" },
          h("div", { class: "ap-owner" }, h("b", {}, v.owner_name)),
        ),
        h(
          "td",
          { "data-label": "Category" },
          h("span", { class: `ap-cat ${v.category}` }, CATEGORY_LABELS[v.category] ?? v.category),
        ),
        h("td", { "data-label": "Gate" }, h("span", { class: "in-gate" }, gName)),
        h(
          "td",
          { class: "ap-submitted", "data-label": "Entered" },
          fmtTime(v.entered_at, ctx.tz),
        ),
        h(
          "td",
          { "data-label": "Duration" },
          h(
            "span",
            { class: `in-duration ${isLong ? "is-long" : ""}`.trim() },
            since(v.entered_at),
          ),
        ),
        h("td", { "data-label": "Action" }, h("div", { class: "row-actions" }, viewBtn)),
      ));
    }

    box.replaceChildren(
      h(
        "div",
        { class: "tablewrap" },
        h(
          "div",
          { class: "ap-table-bar" },
          h("span", { class: "ap-table-summary" }, ""),
          h("span", { class: "vh-range-meta" }, "Live occupancy · auto-updates every 30s"),
        ),
        h(
          "div",
          { class: "ap-table-scroll" },
          h(
            "table",
            { class: "data ap-table vh-table", "aria-label": "Vehicles currently inside" },
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                ["Plate", "Owner", "Category", "Gate", "Entered", "Duration", "Action"].map(
                  (x) =>
                    h("th", {
                      scope: "col",
                      class: x === "Entered" ? "ap-submitted" : "",
                    }, x),
                ),
              ),
            ),
            tbody,
          ),
        ),
      ),
    );
    applyFilters();
  }

  refreshBtn.addEventListener("click", async () => {
    refreshBtn.setAttribute("aria-busy", "true");
    await load();
    refreshBtn.removeAttribute("aria-busy");
  });
  sortSelect.addEventListener("change", () => {
    pagination.page = 0;
    load();
  });
  search.addEventListener("input", () => applyFilters(true));
  gateSelect.addEventListener("change", () => {
    syncTabCounts();
    applyFilters(true);
  });

  await load();
  const timer = setInterval(() => !document.hidden && load({ quiet: true }), 30000);
  const live = liveRefresh(() => load({ quiet: true }));
  return () => {
    clearInterval(timer);
    live.stop();
  };
}
