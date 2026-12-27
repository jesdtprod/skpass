import { accessLabel } from "../access.js";
import { choosePassAccess } from "./pass-access.js";
import { TABLE_PAGE_SIZE as PAGE, tablePage, tablePager } from "./table-pagination.js";
import { ask, enhanceSelect } from "./dialog.js";
import { kpiStripSkeleton, tableSkeleton } from "./skeleton.js";
import {
  attempt,
  debounce,
  fmtTime,
  h,
  liveRefresh,
  normPlate,
  phoneSearch,
  safeTerm,
  todayLocal,
} from "./util.js";
import { openVehicle, statusBadge, VEHICLE_TYPES } from "./vehicle-detail.js";
import { filterVehicleStatus, vehicleStatus, vehicleToday } from "./vehicle-status.js";

const ICON_REFRESH =
  "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14";
const ICON_PLUS = "M12 5v14M5 12h14";
const ICON_SEARCH = "M21 21l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0";
const ICON_EYE =
  "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z";
const ICON_CAR =
  "m5 10 2-5h10l2 5M3 17v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5H3Zm2 0v3m14-3v3M8 13h.01m8 0h.01";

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

async function addPass(ctx, onDone) {
  let category = "visitor";
  while (true) {
    const c = await ask({
      title: "Add a pass",
      eyebrow: "New Access Pass",
      icon: "pass",
      intro:
        "Admin-created passes are approved immediately and issue an active QR code right away.",
      okText: "Continue",
      fields: [{
        name: "category",
        label: "Type of pass",
        type: "select",
        value: category,
        options: [
          {
            value: "visitor",
            label: "Visitor (date range)",
            desc: "Temporary visit with required start and end dates",
          },
          {
            value: "official",
            label: "Official / VIP",
            desc: "Government official pass with position and agency",
          },
          {
            value: "employee",
            label: "Employee",
            desc: "Provincial personnel pass with office assignment",
          },
        ],
      }],
    });
    if (!c) return;
    category = c.category;

    const today = todayLocal();
    const titles = {
      visitor: "New Visitor Pass",
      official: "New Official Pass",
      employee: "New Employee Pass",
    };
    const special = {
      employee: [
        { section: "Office Assignment", note: "Employee credentials" },
        {
          name: "office",
          label: "Office / Department",
          required: true,
          placeholder: "e.g. Provincial Governor's Office",
        },
        {
          name: "id_number",
          label: "Employee ID (optional)",
          placeholder: "e.g. EMP-2026-001",
        },
        {
          name: "valid_to",
          label: "Valid until (optional)",
          type: "date",
          min: today,
          placeholder: "No expiry date",
          span: 2,
        },
      ],
      official: [
        { section: "Official Credentials", note: "Position & agency" },
        {
          name: "position",
          label: "Position / Title",
          required: true,
          placeholder: "e.g. Department Head",
        },
        {
          name: "agency",
          label: "Agency / Office",
          required: true,
          placeholder: "e.g. Provincial Government",
        },
        {
          name: "valid_to",
          label: "Valid until (optional)",
          type: "date",
          min: today,
          placeholder: "No expiry date",
          span: 2,
        },
      ],
      visitor: [
        { section: "Visit Details", note: "Host, purpose & schedule" },
        {
          name: "host_name",
          label: "Who they are visiting",
          required: true,
          placeholder: "Host name or office",
        },
        {
          name: "purpose",
          label: "Purpose of visit",
          required: true,
          placeholder: "e.g. Official meeting, delivery",
        },
        {
          name: "valid_from",
          label: "Valid from",
          type: "date",
          required: true,
          value: today,
          min: today,
          placeholder: "Select start date",
        },
        {
          name: "valid_to",
          label: "Valid until",
          type: "date",
          required: true,
          value: today,
          min: today,
          placeholder: "Select end date",
        },
      ],
    }[category];

    const common = [
      { section: "Owner & Vehicle Information", note: "Printed on digital gate pass" },
      {
        name: "plate",
        label: "Plate number",
        required: true,
        maxlength: 15,
        uppercase: true,
        placeholder: "e.g. ABC 1234",
      },
      {
        name: "vehicle_type",
        label: "Vehicle type",
        type: "select",
        options: VEHICLE_TYPES,
        value: "car",
      },
      {
        name: "owner_name",
        label: "Owner name",
        required: true,
        maxlength: 100,
        placeholder: "Full name",
      },
      {
        name: "phone",
        label: "Phone number",
        type: "tel",
        required: true,
        maxlength: 20,
        placeholder: "09XX XXX XXXX",
      },
      {
        name: "color",
        label: "Vehicle color (optional)",
        maxlength: 30,
        placeholder: "e.g. White, Silver, Black",
        span: 2,
      },
    ];

    const res = await ask({
      title: titles[category],
      eyebrow: "Vehicle Details",
      icon: "pass",
      size: "wide",
      columns: 2,
      backText: "Back",
      okText: "Configure Access",
      fields: [...special.filter((f) => !["valid_from", "valid_to"].includes(f.name)), ...common],
      onSubmit: async (values) => {
        const payload = { category, idempotency_key: crypto.randomUUID() };
        for (const [k, v] of Object.entries(values)) {
          if (String(v).trim() !== "") payload[k] = String(v).trim();
        }
        const access = await choosePassAccess(ctx, [payload]);
        if (!access) return false;
        Object.assign(payload, {
          access_level: access.p_access_level,
          allowed_gate_ids: access.p_gate_ids,
          access_valid_from: access.p_valid_from,
          access_valid_until: access.p_valid_until,
        });
        return await attempt(
          () => ctx.sb.rpc("admin_create_vehicle_access", { p: payload }),
          "Pass created.",
        );
      },
    });
    if (!res) return;
    if (res.__back) continue;
    if (res?.data?.id) {
      onDone();
      openVehicle(ctx, res.data.id, onDone);
    }
    return;
  }
}

export async function render(root, ctx) {
  root.classList.add("approvals-view", "vehicles-view");
  const state = { page: 0, status: "", category: "", term: "" };
  const pill = h("span", { class: "ap-pill clear" }, "Loading…");
  const refreshBtn = h(
    "button",
    { class: "ap-btn", type: "button" },
    svgIcon(ICON_REFRESH),
    "Refresh List",
  );
  const addBtn = h(
    "button",
    { class: "ap-btn primary", type: "button", onclick: () => addPass(ctx, load) },
    svgIcon(ICON_PLUS),
    "Add Pass",
  );
  const kpis = h("div", { class: "ap-kpis" }, ...kpiStripSkeleton(4).children);

  const search = h("input", {
    type: "search",
    placeholder: "Search by plate number, owner name, phone...",
    "aria-label": "Search vehicles",
  });
  const searchWrap = h("div", { class: "ap-search" }, svgIcon(ICON_SEARCH), search);

  const status = h(
    "select",
    { class: "vh-select", "aria-label": "Filter by status" },
    [
      ["", "All Statuses"],
      ["approved", "Approved"],
      ["expired", "Expired"],
      ["pending", "Pending"],
      ["blocked", "Blocked"],
      ["rejected", "Rejected"],
    ].map(([v, l]) => h("option", { value: v }, l)),
  );
  const statusWrap = enhanceSelect(status, {
    label: "Filter by status",
    ariaLabel: "Filter by status",
    minWidth: 162,
  }).node;

  const tabCounts = new Map();
  const tabs = h("div", { class: "ap-filter-tabs", "aria-label": "Vehicle categories" });
  for (
    const [value, label] of [["", "All Categories"], ["employee", "Employees"], [
      "official",
      "VIP / Officials",
    ], ["visitor", "Visitors & Contractors"]]
  ) {
    const badge = h("span", { class: "ap-tab-count", hidden: true }, "0");
    tabCounts.set(value, badge);
    const tab = h(
      "button",
      { type: "button", "aria-pressed": value === "" ? "true" : "false" },
      h("span", {}, label),
      badge,
    );
    tab.addEventListener("click", () => {
      state.category = value;
      for (const button of tabs.children) {
        button.setAttribute("aria-pressed", String(button === tab));
      }
      reset();
    });
    tabs.append(tab);
  }

  const list = h(
    "div",
    {},
    tableSkeleton({
      cols: ["100px", "160px", "90px", "90px", "120px", "110px"],
      rows: 6,
      actions: 1,
    }),
  );

  root.append(
    h(
      "header",
      { class: "ap-head" },
      h(
        "div",
        {},
        h("div", { class: "ap-title" }, h("h1", {}, "Vehicles"), pill),
        h(
          "p",
          { class: "ap-sub" },
          "Every registered vehicle pass. Select a row to inspect details, QR code, or manage status.",
        ),
      ),
      h("div", { class: "ap-actions" }, refreshBtn, addBtn),
    ),
    kpis,
    h("div", { class: "ap-filterbar" }, searchWrap, statusWrap, tabs),
    list,
  );

  let statsReq = 0;
  async function paintStats() {
    const req = ++statsReq;
    const countBy = (filters) => {
      let q = ctx.sb.from("vehicles").select("id", { count: "exact", head: true })
        .is("deleted_at", null);
      for (const [k, v] of Object.entries(filters)) {
        if (v) q = q.eq(k, v);
      }
      return q;
    };
    const [ap, pe, bl, rj, emp, off, vis, all] = await Promise.all([
      filterVehicleStatus(countBy({}), "approved", vehicleToday(ctx.tz)),
      countBy({ status: "pending" }),
      countBy({ status: "blocked" }),
      countBy({ status: "rejected" }),
      ...["employee", "official", "visitor"].map((category) =>
        filterVehicleStatus(countBy({ category }), state.status, vehicleToday(ctx.tz))
      ),
      countBy({}),
    ]);
    if (req !== statsReq) return;
    const approved = ap.count ?? 0;
    const pending = pe.count ?? 0;
    const blocked = bl.count ?? 0;
    const rejected = rj.count ?? 0;
    const fleet = all.count ?? 0;
    const pct = (n) => fleet ? Math.round((n / fleet) * 100) : 0;

    kpis.replaceChildren(
      kpi(
        "",
        "Approved passes",
        two(approved),
        approved ? `${pct(approved)}% of fleet` : "No approved passes",
        approved > 0,
        pct(approved),
      ),
      kpi(
        "warn",
        "Pending review",
        two(pending),
        pending ? "Awaiting approval" : "All clear",
        pending > 0,
        pct(pending),
      ),
      kpi(
        "bad",
        "Blocked vehicles",
        two(blocked),
        blocked ? "Access revoked" : "None blocked",
        blocked > 0,
        pct(blocked),
      ),
      kpi(
        "info",
        "Rejected requests",
        two(rejected),
        rejected ? "Declined applications" : "None rejected",
        false,
        pct(rejected),
      ),
    );

    const catCounts = {
      employee: emp.count ?? 0,
      official: off.count ?? 0,
      visitor: vis.count ?? 0,
    };
    catCounts[""] = catCounts.employee + catCounts.official + catCounts.visitor;
    for (const [key, el] of tabCounts) {
      el.textContent = String(catCounts[key] ?? 0);
      el.hidden = fleet === 0;
    }
  }

  let latest = 0;
  let nextExpiry = Infinity;
  async function load({ quiet = false } = {}) {
    const request = ++latest;
    const today = vehicleToday(ctx.tz);
    let q = ctx.sb.from("vehicles")
      .select(
        "id,plate,owner_name,phone,category,status,vehicle_type,access_level,allowed_gate_ids,access_valid_from,access_valid_until,valid_from,valid_to,created_at",
        { count: "exact" },
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(state.page * PAGE, state.page * PAGE + PAGE - 1);
    if (state.category) q = q.eq("category", state.category);
    const t = safeTerm(state.term);
    const parts = [];
    if (t) {
      parts.push(`owner_name.ilike.*${t}*`);
      if (normPlate(t)) parts.push(`plate_norm.ilike.*${normPlate(t)}*`);
      if (phoneSearch(t).length >= 3) parts.push(`phone_norm.ilike.*${phoneSearch(t)}*`);
    }
    q = filterVehicleStatus(q, state.status, today, parts);
    const { data, count, error } = await q;
    if (request !== latest) return; // a newer search or page change is on its way
    if (error) {
      if (quiet) return;
      return list.replaceChildren(h("div", { class: "alert error" }, "Could not load vehicles."));
    }
    const total = count ?? data.length;
    if (state.page > 0 && !data.length) {
      state.page = tablePage(state.page, total).page;
      return load({ quiet });
    }
    const filtered = !!(state.term.trim() || state.status || state.category);
    pill.textContent = `${total} ${filtered ? "Matching" : "Registered"}`;
    pill.classList.toggle("clear", total > 0 || !filtered);
    paintStats().catch(() => {});

    if (!data.length) {
      return list.replaceChildren(
        h(
          "div",
          { class: "ap-empty-card" },
          h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_CAR)),
          h("strong", {}, filtered ? "No matching vehicles" : "No registered vehicles yet"),
          h(
            "p",
            {},
            filtered
              ? "Try adjusting your search query, status, or category filter."
              : "Create a vehicle pass directly or wait for public registrations to come in.",
          ),
        ),
      );
    }

    nextExpiry = Math.min(
      ...data.map((v) => Date.parse(v.access_valid_until)).filter((at) =>
        Number.isFinite(at) && at > Date.now()
      ),
      Infinity,
    );
    const tbody = h("tbody");
    for (const v of data) {
      const viewBtn = h(
        "button",
        {
          class: "ap-icon view",
          type: "button",
          title: `View ${v.plate}`,
          "aria-label": `View details for ${v.plate}`,
          onclick: (e) => {
            e.stopPropagation();
            openVehicle(ctx, v.id, load);
          },
        },
        svgIcon(ICON_EYE),
      );
      tbody.append(h(
        "tr",
        {
          class: "vh-row",
          onclick: () => openVehicle(ctx, v.id, load),
          tabindex: 0,
          onkeydown: (e) => e.key === "Enter" && openVehicle(ctx, v.id, load),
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
                  openVehicle(ctx, v.id, load);
                },
              },
              h("span", { class: "ap-plate" }, v.plate),
            ),
            h(
              "small",
              { class: "ap-type" },
              VEHICLE_LABELS[v.vehicle_type] ?? v.vehicle_type ?? "Type not provided",
            ),
          ),
        ),
        h(
          "td",
          { "data-label": "Owner" },
          h(
            "div",
            { class: "ap-owner" },
            h("b", {}, v.owner_name),
            v.phone ? h("small", {}, v.phone) : null,
          ),
        ),
        h(
          "td",
          { "data-label": "Category" },
          h("span", { class: `ap-cat ${v.category}` }, CATEGORY_LABELS[v.category] ?? v.category),
          v.access_level
            ? h(
              "div",
              { class: "access-level is-" + v.access_level, style: "margin-top:6px" },
              accessLabel(v.access_level),
            )
            : null,
        ),
        h("td", { "data-label": "Status" }, statusBadge(vehicleStatus(v, today))),
        h(
          "td",
          { class: "ap-visit", "data-label": "Valid" },
          v.valid_from || v.valid_to
            ? h(
              "span",
              { class: "ap-visit-dates" },
              `${v.valid_from ?? "…"} – ${v.valid_to ?? "…"}`,
            )
            : h("span", { class: "ap-muted-dash" }, "—"),
        ),
        h(
          "td",
          { class: "ap-submitted", "data-label": "Registered" },
          fmtTime(v.created_at, ctx.tz),
        ),
        h("td", { "data-label": "Action" }, h("div", { class: "row-actions" }, viewBtn)),
      ));
    }
    const startIdx = state.page * PAGE + 1;
    const endIdx = Math.min(total, state.page * PAGE + data.length);
    list.replaceChildren(
      h(
        "div",
        { class: "tablewrap" },
        h(
          "div",
          { class: "ap-table-bar" },
          h(
            "span",
            { class: "ap-table-summary" },
            `${total} vehicle${total === 1 ? "" : "s"}`,
          ),
          h(
            "span",
            { class: "vh-range-meta" },
            `Showing ${startIdx}–${endIdx} of ${total}`,
          ),
        ),
        h(
          "div",
          { class: "ap-table-scroll" },
          h(
            "table",
            { class: "data ap-table vh-table", "aria-label": "Registered vehicles" },
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                ["Plate", "Owner", "Category", "Status", "Valid", "Registered", "Action"].map(
                  (x) =>
                    h("th", {
                      scope: "col",
                      class: x === "Valid" ? "ap-visit" : x === "Registered" ? "ap-submitted" : "",
                    }, x),
                ),
              ),
            ),
            tbody,
          ),
        ),
        tablePager({
          page: state.page,
          total,
          label: "Vehicles",
          onPage: (page) => {
            state.page = page;
            return load();
          },
        }),
      ),
    );
  }

  const reset = () => {
    state.page = 0;
    load();
  };
  refreshBtn.addEventListener("click", async () => {
    refreshBtn.setAttribute("aria-busy", "true");
    await load();
    refreshBtn.removeAttribute("aria-busy");
  });
  search.addEventListener(
    "input",
    debounce(() => {
      state.term = search.value;
      reset();
    }),
  );
  status.addEventListener("change", () => {
    state.status = status.value;
    reset();
  });
  await load();
  const live = liveRefresh(() => load({ quiet: true }));
  let displayedDay = vehicleToday(ctx.tz);
  const rollover = setInterval(() => {
    const today = vehicleToday(ctx.tz);
    if (!document.hidden && (today !== displayedDay || Date.now() >= nextExpiry)) {
      displayedDay = today;
      load({ quiet: true });
    }
  }, 60_000);
  // Deep link from the dashboard's "Add a pass" action: #/vehicles?add=1
  if (location.hash.includes("?add=1")) {
    history.replaceState(null, "", "#/vehicles");
    addPass(ctx, load);
  }
  return () => {
    ++latest;
    ++statsReq;
    clearInterval(rollover);
    live.stop();
  };
}
