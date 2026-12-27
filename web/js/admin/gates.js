import { configureRegularDefaults } from "./pass-access.js";
import { gateState } from "./dashboard-calc.js";
import { paginateTableRows } from "./table-pagination.js";
import { ask, confirmBox } from "./dialog.js";
import { kpiStripSkeleton, tableSkeleton } from "./skeleton.js";
import { attempt, fetchAllRows, fmtTime, h } from "./util.js";

const MODES = [
  { value: "both", label: "Entrance and exit (auto IN / OUT)" },
  { value: "in", label: "Entrance only (IN)" },
  { value: "out", label: "Exit only (OUT)" },
];
const MODE_TEXT = { both: "Entrance + Exit", in: "Entrance Only", out: "Exit Only" };

const ICON_REFRESH =
  "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14";
const ICON_PLUS = "M12 5v14M5 12h14";
const ICON_SEARCH = "M21 21l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0";
const ICON_EDIT = "M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z";
const ICON_POWER = "M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04";
const ICON_TRASH = "M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2";
const ICON_GATE = "M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z";
const ICON_X = "M6 6l12 12M18 6L6 18";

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

function iconBtn(kind, label, d, onclick) {
  const button = h(
    "button",
    {
      class: `ap-icon ${kind}`,
      type: "button",
      title: label,
      "aria-label": label,
      onclick: async () => {
        if (button.disabled) return;
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        try {
          await onclick();
        } finally {
          button.disabled = false;
          button.removeAttribute("aria-busy");
        }
      },
    },
    svgIcon(d),
  );
  return button;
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
  root.classList.add("approvals-view", "vehicles-view", "gates-view");
  const pill = h("span", { class: "ap-pill clear" }, "Loading…");
  const refreshBtn = h(
    "button",
    { class: "ap-btn", type: "button" },
    svgIcon(ICON_REFRESH),
    "Refresh",
  );
  const addBtn = h(
    "button",
    { class: "ap-btn primary", type: "button", onclick: add },
    svgIcon(ICON_PLUS),
    "Add Gate",
  );
  const kpis = h("div", { class: "ap-kpis" }, ...kpiStripSkeleton(4).children);

  const search = h("input", {
    type: "search",
    placeholder: "Search by gate name, code, location, or guard...",
    "aria-label": "Search gates",
  });
  const searchWrap = h("div", { class: "ap-search" }, svgIcon(ICON_SEARCH), search);

  let modeFilter = "all";
  const tabCounts = new Map();
  const tabs = h("div", { class: "ap-filter-tabs", "aria-label": "Lane types" });
  for (
    const [value, label] of [["all", "All Lanes"], ["both", "Entrance + Exit"], [
      "in",
      "Entrance Only",
    ], ["out", "Exit Only"]]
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
      modeFilter = value;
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
    tableSkeleton({ cols: ["160px", "80px", "120px", "150px", "80px"], rows: 4, actions: 3 }),
  );
  const noMatches = h(
    "div",
    { class: "ap-empty-card ap-no-matches", role: "status", hidden: true },
    h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_X)),
    h("strong", {}, "No matching gates"),
    h("p", {}, "Try a different search query or lane type filter."),
  );

  root.append(
    h(
      "header",
      { class: "ap-head" },
      h(
        "div",
        {},
        h("div", { class: "ap-title" }, h("h1", {}, "Gates"), pill),
        h(
          "p",
          { class: "ap-sub" },
          "Configure checkpoint lanes and locations. Assign gates to guards under Staff so each guard only sees their stations.",
        ),
      ),
      h(
        "div",
        { class: "ap-actions" },
        refreshBtn,
        h("button", {
          class: "ap-btn",
          type: "button",
          onclick: () => configureRegularDefaults(ctx),
        }, "Regular Access Defaults"),
        addBtn,
      ),
    ),
    kpis,
    h("div", { class: "ap-filterbar" }, searchWrap, tabs),
    box,
    noMatches,
  );

  let rows = [];

  function syncTabCounts() {
    const counts = { all: rows.length, both: 0, in: 0, out: 0 };
    for (const g of rows) {
      if (g.direction_mode in counts) counts[g.direction_mode]++;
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
    let matches = 0;
    const matching = [];
    for (const tr of box.querySelectorAll("tbody tr")) {
      const okMode = modeFilter === "all" || tr.dataset.mode === modeFilter;
      const okTerm = !term || tr.dataset.search.includes(term);
      tr.hidden = !(okMode && okTerm);
      if (!tr.hidden) {
        matches++;
        matching.push(tr);
      }
    }
    paginateTableRows(box.querySelector("table"), matching, pagination, "Gates");
    const summaryEl = box.querySelector(".ap-table-summary");
    if (summaryEl) {
      summaryEl.textContent = matches === rows.length
        ? `${rows.length} configured gate${rows.length === 1 ? "" : "s"}`
        : `Showing ${matches} of ${rows.length} gates`;
    }
    noMatches.hidden = matches > 0 || !rows.length;
    const tableWrap = box.querySelector(".tablewrap");
    if (tableWrap) tableWrap.hidden = matches === 0 && rows.length > 0;
  }

  async function add() {
    const saved = await ask({
      title: "Add gate",
      eyebrow: "New Checkpoint",
      icon: "plus",
      size: "wide",
      columns: 2,
      okText: "Add Gate",
      fields: [
        {
          name: "name",
          label: "Gate name",
          required: true,
          maxlength: 60,
          placeholder: "e.g. Main Gate",
          hint: "Shown to guards on the scanner.",
        },
        {
          name: "code",
          label: "Short code",
          required: true,
          maxlength: 12,
          uppercase: true,
          placeholder: "e.g. G3",
          hint: "Unique checkpoint code.",
        },
        {
          name: "location",
          label: "Location",
          maxlength: 120,
          span: 2,
          placeholder: "e.g. North Wing, Capitol Road side",
          hint: "Where this gate is situated.",
        },
        {
          name: "direction_mode",
          label: "Lane type",
          type: "select",
          span: 2,
          options: MODES,
          value: "both",
        },
      ],
      onSubmit: (a) =>
        attempt(
          () =>
            ctx.sb.from("gates").insert({
              name: a.name.trim(),
              code: a.code.trim(),
              location: a.location?.trim() || null,
              direction_mode: a.direction_mode,
            }),
          "Gate added.",
        ),
    });
    if (saved) await load();
  }

  async function edit(g) {
    const saved = await ask({
      title: `Edit ${g.name}`,
      eyebrow: "Gate Configuration",
      icon: "form",
      size: "wide",
      columns: 2,
      okText: "Save Changes",
      fields: [
        { name: "name", label: "Gate name", required: true, maxlength: 60, value: g.name },
        {
          name: "code",
          label: "Short code",
          required: true,
          maxlength: 12,
          uppercase: true,
          value: g.code,
        },
        {
          name: "location",
          label: "Location",
          maxlength: 120,
          span: 2,
          placeholder: "e.g. North Wing, Capitol Road side",
          value: g.location ?? "",
        },
        {
          name: "direction_mode",
          label: "Lane type",
          type: "select",
          span: 2,
          options: MODES,
          value: g.direction_mode,
        },
      ],
      onSubmit: (a) =>
        attempt(
          () =>
            ctx.sb.from("gates").update({
              name: a.name.trim(),
              code: a.code.trim(),
              location: a.location?.trim() || null,
              direction_mode: a.direction_mode,
            }).eq("id", g.id),
          "Saved.",
        ),
    });
    if (saved) await load();
  }

  async function load() {
    const [{ data, error }, { data: links }, { data: states }] = await Promise.all([
      fetchAllRows(() =>
        ctx.sb.from("gates").select("id,code,name,location,active,direction_mode").order("name")
          .order("id")
      ),
      ctx.sb.from("staff_gates").select("gate_id,profiles(full_name)"),
      ctx.sb.rpc("gate_states"),
    ]);
    const stateByGate = new Map((states ?? []).map((state) => [state.gate_id, state]));
    const staffByGate = new Map();
    for (const l of links ?? []) {
      const list = staffByGate.get(l.gate_id) ?? [];
      list.push(l.profiles?.full_name ?? "?");
      staffByGate.set(l.gate_id, list);
    }
    if (error) {
      return box.replaceChildren(h("div", { class: "alert error" }, "Could not load gates."));
    }
    rows = data ?? [];
    const total = rows.length;
    const active = rows.filter((g) => g.active).length;
    const inactive = total - active;
    const unassigned = rows.filter((g) => g.active && !(staffByGate.get(g.id)?.length)).length;
    const pct = (n) => total ? Math.round((n / total) * 100) : 0;

    pill.textContent = total ? `${active} Enabled Gate${active === 1 ? "" : "s"}` : "No Gates";
    pill.classList.toggle("clear", active > 0 || total === 0);

    kpis.replaceChildren(
      kpi(
        "",
        "Total gates",
        two(total),
        total ? "Configured stations" : "None added",
        total > 0,
        total ? 100 : 0,
      ),
      kpi(
        "",
        "Enabled Gates",
        two(active),
        total ? `${pct(active)}% enabled` : "None enabled",
        active > 0,
        pct(active),
      ),
      kpi(
        inactive ? "warn" : "info",
        "Disabled Gates",
        two(inactive),
        inactive ? "Paused checkpoints" : "All gates enabled",
        false,
        pct(inactive),
      ),
      kpi(
        unassigned ? "warn" : "info",
        "Unassigned Enabled Gates",
        two(unassigned),
        unassigned ? "Assign guards under Staff" : "All enabled gates covered",
        unassigned > 0,
        pct(unassigned),
      ),
    );
    syncTabCounts();

    if (!total) {
      noMatches.hidden = true;
      return box.replaceChildren(
        h(
          "div",
          { class: "ap-empty-card" },
          h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_GATE)),
          h("strong", {}, "No gates configured yet"),
          h("p", {}, "Add your first checkpoint gate so guards can start scanning vehicles."),
        ),
      );
    }
    const tbody = h("tbody");
    for (const g of rows) {
      const guards = staffByGate.get(g.id) ?? [];
      tbody.append(h(
        "tr",
        {
          "data-mode": g.direction_mode,
          "data-search": `${g.name} ${g.code} ${g.location ?? ""} ${guards.join(" ")}`
            .toLocaleLowerCase(),
        },
        h(
          "td",
          { "data-label": "Gate" },
          h(
            "div",
            { class: "ap-owner" },
            h("b", {}, g.name),
            h("small", {}, g.location || "No location specified"),
          ),
        ),
        h("td", { "data-label": "Code" }, h("span", { class: "ap-plate" }, g.code)),
        h(
          "td",
          { "data-label": "Lane type" },
          h("span", {
            class: `ap-cat ${
              g.direction_mode === "both"
                ? "employee"
                : g.direction_mode === "in"
                ? "visitor"
                : "official"
            }`,
          }, MODE_TEXT[g.direction_mode]),
        ),
        h(
          "td",
          { "data-label": "Guards" },
          guards.length
            ? h(
              "div",
              { class: "st-chip-list" },
              guards.map((n) => h("span", { class: "st-chip" }, n)),
            )
            : h("span", { class: "ap-muted-dash" }, "No guard assigned"),
        ),
        h(
          "td",
          { "data-label": "Status", class: "gate-status-cell" },
          h(
            "span",
            { class: `st ${g.active ? "approved" : "off"}` },
            g.active ? "Gate Enabled" : "Gate Disabled",
          ),
          (() => {
            const state = gateState(stateByGate.get(g.id), (iso) => fmtTime(iso, ctx.tz));
            const text = state?.text === "Connected"
              ? "Scanner Connected"
              : state?.text === "Closed"
              ? "Scanner Session Closed"
              : state?.text
              ? `Scanner: ${state.text}`
              : "Scanner Status Unavailable";
            const tone = state?.tone === "ok"
              ? "approved"
              : state?.tone === "warn"
              ? "warning"
              : "off";
            const icon = state?.tone === "ok"
              ? "m5 12 4 4L19 6"
              : state?.tone === "warn"
              ? "M12 8v5m0 3h.01M12 3 2 21h20L12 3Z"
              : "M10 8v8m4-8v8M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0";
            return h(
              "div",
              { class: "scanner-state-wrap" },
              h("span", { class: `st scanner-state ${tone}`, title: text }, svgIcon(icon), text),
            );
          })(),
        ),
        h(
          "td",
          { "data-label": "Actions" },
          h(
            "div",
            { class: "row-actions" },
            iconBtn("view", `Edit ${g.name}`, ICON_EDIT, () => edit(g)),
            iconBtn(
              g.active ? "view" : "approve",
              g.active ? `Deactivate ${g.name}` : `Activate ${g.name}`,
              ICON_POWER,
              async () => {
                if (
                  g.active && !await confirmBox({
                    title: "Deactivate this gate?",
                    eyebrow: "Gate Availability",
                    subject: g.name,
                    message:
                      `${g.name} will be disabled for gate operations. This does not confirm that scanners are disconnected or that vehicles have exited.`,
                    note: "Enable the gate again when it is ready for use.",
                    okText: "Deactivate Gate",
                  })
                ) return;
                if (
                  await attempt(
                    () => ctx.sb.from("gates").update({ active: !g.active }).eq("id", g.id),
                    g.active ? "Gate deactivated." : "Gate activated.",
                  )
                ) await load();
              },
            ),
            iconBtn(
              "reject",
              `Delete ${g.name}`,
              ICON_TRASH,
              async () => {
                const deleted = await confirmBox({
                  title: "Delete gate?",
                  eyebrow: "Permanent Removal",
                  subject: `${g.name} (${g.code})`,
                  message:
                    `${g.name} will be removed from the guard scanner and active checkpoint lists.`,
                  note: "Historical movement logs from this gate are preserved.",
                  okText: "Delete Gate",
                  danger: true,
                  onConfirm: () =>
                    attempt(
                      () => ctx.sb.rpc("soft_delete", { p_table: "gates", p_id: g.id }),
                      "Gate deleted.",
                    ),
                });
                if (deleted) await load();
              },
            ),
          ),
        ),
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
          h("span", { class: "vh-range-meta" }, "Assign guards under Staff"),
        ),
        h(
          "div",
          { class: "ap-table-scroll" },
          h(
            "table",
            { class: "data ap-table", "aria-label": "Configured gates" },
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                ["Gate", "Code", "Lane type", "Guards", "Status", "Actions"].map((x) =>
                  h("th", { scope: "col" }, x)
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
  search.addEventListener("input", () => applyFilters(true));
  await load();
}
