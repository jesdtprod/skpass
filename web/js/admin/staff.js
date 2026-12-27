import { paginateTableRows } from "./table-pagination.js";
import { SUPABASE_URL } from "../config.js";
import { ask, confirmBox, pickMany } from "./dialog.js";
import { kpiStripSkeleton, tableSkeleton } from "./skeleton.js";
import { attempt, fetchAllRows, fmtTime, h } from "./util.js";

const FN = `${SUPABASE_URL}/functions/v1/create-staff`;

const ICON_REFRESH =
  "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14";
const ICON_PLUS = "M12 5v14M5 12h14";
const ICON_SEARCH = "M21 21l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0";
const ICON_GATE = "M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z";
const ICON_KEY =
  "M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4";
const ICON_POWER = "M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04";
const ICON_ROLE = "M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5";
const ICON_USERS =
  "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75";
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

async function callStaff(ctx, body) {
  const { data: { session } } = await ctx.sb.auth.getSession();
  try {
    const res = await fetch(FN, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token}`,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.message ??
        ({
          email_exists: "That email already has an account.",
          forbidden: "Only administrators can do this.",
          rate_limited: "Too many requests. Try again later.",
        })[data.error] ??
        "Could not complete the request.";
      throw new Error(msg);
    }
    return { data };
  } catch (e) {
    return { error: e };
  }
}

const PASSWORD_FIELD = {
  name: "password",
  label: "Temporary password",
  type: "password",
  required: true,
  minlength: 10,
  maxlength: 72,
  autocomplete: "new-password",
  hint:
    "At least 10 characters with letters and numbers. Share it securely; they should change it after signing in.",
};

export async function render(root, ctx) {
  root.classList.add("approvals-view", "vehicles-view", "staff-view");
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
    "Add Staff",
  );
  const kpis = h("div", { class: "ap-kpis" }, ...kpiStripSkeleton(4).children);

  const search = h("input", {
    type: "search",
    placeholder: "Search by name, email, role, or assigned gate...",
    "aria-label": "Search staff",
  });
  const searchWrap = h("div", { class: "ap-search" }, svgIcon(ICON_SEARCH), search);

  let roleFilter = "all";
  const tabCounts = new Map();
  const tabs = h("div", { class: "ap-filter-tabs", "aria-label": "Staff roles" });
  for (
    const [value, label] of [["all", "All Staff"], ["guard", "Guards"], [
      "admin",
      "Administrators",
    ], ["disabled", "Disabled"]]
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
      roleFilter = value;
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
      cols: ["165px", "90px", "145px", "80px", "110px"],
      rows: 5,
      actions: 3,
    }),
  );
  const noMatches = h(
    "div",
    { class: "ap-empty-card ap-no-matches", role: "status", hidden: true },
    h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_X)),
    h("strong", {}, "No matching staff accounts"),
    h("p", {}, "Try a different name, email, gate, or role filter."),
  );

  root.append(
    h(
      "header",
      { class: "ap-head" },
      h(
        "div",
        {},
        h("div", { class: "ap-title" }, h("h1", {}, "Staff"), pill),
        h(
          "p",
          { class: "ap-sub" },
          "Guards scan at their assigned gates. Administrators manage passes, gates, staff, and settings.",
        ),
      ),
      h("div", { class: "ap-actions" }, refreshBtn, addBtn),
    ),
    kpis,
    h("div", { class: "ap-filterbar" }, searchWrap, tabs),
    box,
    noMatches,
  );

  let rows = [];

  function syncTabCounts() {
    const counts = {
      all: rows.length,
      guard: rows.filter((p) => p.role === "guard" && p.active).length,
      admin: rows.filter((p) => p.role === "admin" && p.active).length,
      disabled: rows.filter((p) => !p.active).length,
    };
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
      const okRole = roleFilter === "all" ||
        (roleFilter === "disabled"
          ? tr.dataset.active === "false"
          : tr.dataset.role === roleFilter && tr.dataset.active === "true");
      const okTerm = !term || tr.dataset.search.includes(term);
      tr.hidden = !(okRole && okTerm);
      if (!tr.hidden) {
        matches++;
        matching.push(tr);
      }
    }
    paginateTableRows(box.querySelector("table"), matching, pagination, "Staff");
    const summaryEl = box.querySelector(".ap-table-summary");
    if (summaryEl) {
      summaryEl.textContent = matches === rows.length
        ? `${rows.length} staff account${rows.length === 1 ? "" : "s"}`
        : `Showing ${matches} of ${rows.length} accounts`;
    }
    noMatches.hidden = matches > 0 || !rows.length;
    const tableWrap = box.querySelector(".tablewrap");
    if (tableWrap) tableWrap.hidden = matches === 0 && rows.length > 0;
  }

  async function add() {
    let createdRole = "guard";
    let createdName = "";
    const r = await ask({
      title: "Add staff account",
      eyebrow: "New Staff Account",
      icon: "plus",
      size: "wide",
      columns: 2,
      okText: "Create Account",
      fields: [
        {
          name: "full_name",
          label: "Full name",
          required: true,
          maxlength: 100,
          placeholder: "Full name",
        },
        {
          name: "email",
          label: "Email address",
          type: "email",
          required: true,
          autocomplete: "off",
          placeholder: "staff@sultankudarat.gov.ph",
        },
        {
          name: "role",
          label: "Role",
          type: "select",
          span: 2,
          value: "guard",
          options: [
            {
              value: "guard",
              label: "Guard (scanner only)",
              desc: "Scans vehicle QR codes at assigned checkpoints",
            },
            {
              value: "admin",
              label: "Administrator",
              desc: "Full access to approvals, vehicles, gates, staff, and settings",
            },
          ],
        },
        { ...PASSWORD_FIELD, span: 2 },
      ],
      onSubmit: async (a) => {
        createdRole = a.role;
        createdName = a.full_name;
        return await attempt(() => callStaff(ctx, { action: "create", ...a }), "Account created.");
      },
    });
    if (r) {
      await load();
      // a new guard cannot scan until a gate is assigned, so offer that straight away
      const id = r.data?.id;
      if (id && createdRole === "guard") {
        await assignGates({ id, full_name: createdName, role: "guard" });
      }
    }
  }

  async function assignGates(p) {
    const [{ data: gates }, { data: mine }] = await Promise.all([
      ctx.sb.from("gates").select("id,name,code,location,direction_mode,active").order("name"),
      ctx.sb.from("staff_gates").select("gate_id").eq("profile_id", p.id),
    ]);
    const lane = { both: "entrance + exit", in: "entrance only", out: "exit only" };
    const chosen = await pickMany({
      title: `Gates for ${p.full_name}`,
      intro: "Tick every gate this person may scan at. They only see these on the scanner.",
      options: (gates ?? []).map((g) => ({
        value: g.id,
        label: `${g.name}${g.active ? "" : " (inactive)"}`,
        hint: [g.location, lane[g.direction_mode]].filter(Boolean).join(" \u00b7 "),
      })),
      selected: (mine ?? []).map((m) => m.gate_id),
      okText: "Save gates",
      empty: "No gates yet. Add gates first under Gates.",
    });
    if (!chosen) return;
    await attempt(
      () => ctx.sb.rpc("set_staff_gates", { p_profile_id: p.id, p_gate_ids: chosen }),
      "Gates updated.",
    );
    await load();
  }

  let latest = 0;
  async function load() {
    const request = ++latest;
    const { data, error } = await fetchAllRows(() =>
      ctx.sb.from("profiles").select(
        "id,full_name,email,role,active,created_at",
      ).order("created_at").order("id")
    );
    if (request !== latest) return;
    if (error) {
      return box.replaceChildren(h("div", { class: "alert error" }, "Could not load staff."));
    }
    const [{ data: links }, { data: gateList }] = await Promise.all([
      ctx.sb.from("staff_gates").select("profile_id,gate_id"),
      ctx.sb.from("gates").select("id,name"),
    ]);
    const gateName = new Map((gateList ?? []).map((g) => [g.id, g.name]));
    const gatesOf = (id) =>
      (links ?? []).filter((l) => l.profile_id === id).map((l) => gateName.get(l.gate_id))
        .filter(Boolean);

    rows = data ?? [];
    const total = rows.length;
    const activeCount = rows.filter((p) => p.active).length;
    const guards = rows.filter((p) => p.role === "guard" && p.active);
    const assignedGuards = guards.filter((p) => gatesOf(p.id).length > 0).length;
    const admins = rows.filter((p) => p.role === "admin" && p.active).length;
    const pct = (n) => total ? Math.round((n / total) * 100) : 0;

    pill.textContent = `${total} Staff Account${total === 1 ? "" : "s"}`;
    pill.classList.toggle("clear", activeCount > 0 || total === 0);

    kpis.replaceChildren(
      kpi(
        "",
        "Total staff",
        two(total),
        `${activeCount} active · ${total - activeCount} disabled`,
        total > 0,
        total ? 100 : 0,
      ),
      kpi(
        "",
        "Active accounts",
        two(activeCount),
        total ? `${pct(activeCount)}% enabled` : "None",
        activeCount > 0,
        pct(activeCount),
      ),
      kpi(
        "info",
        "Active guards",
        two(guards.length),
        guards.length ? `${assignedGuards} with gates assigned` : "No active guards",
        guards.length > 0,
        pct(guards.length),
      ),
      kpi(
        "warn",
        "Administrators",
        two(admins),
        "Full console access",
        admins > 0,
        pct(admins),
      ),
    );
    syncTabCounts();

    if (!total) {
      noMatches.hidden = true;
      return box.replaceChildren(
        h(
          "div",
          { class: "ap-empty-card" },
          h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_USERS)),
          h("strong", {}, "No staff accounts found"),
          h("p", {}, "Create guard or administrator accounts to manage gate operations."),
        ),
      );
    }

    const tbody = h("tbody");
    for (const p of rows) {
      const me = p.id === ctx.profile.id;
      const g = gatesOf(p.id);
      tbody.append(h(
        "tr",
        {
          "data-role": p.role,
          "data-active": String(Boolean(p.active)),
          "data-search": `${p.full_name} ${p.email ?? ""} ${p.role} ${g.join(" ")}`
            .toLocaleLowerCase(),
        },
        h(
          "td",
          { "data-label": "Staff" },
          h(
            "div",
            { class: "ap-owner" },
            h(
              "b",
              { class: "st-name-line" },
              p.full_name,
              me ? h("span", { class: "st-you-pill" }, "You") : null,
            ),
            h("small", {}, p.email ?? "No email"),
          ),
        ),
        h(
          "td",
          { "data-label": "Role" },
          h(
            "span",
            { class: `ap-cat ${p.role === "admin" ? "official" : "visitor"}` },
            p.role === "admin" ? "Admin" : "Guard",
          ),
        ),
        h(
          "td",
          { "data-label": "Gates" },
          p.role === "admin"
            ? h("span", { class: "ap-muted-dash" }, "All gates")
            : g.length
            ? h("div", { class: "st-chip-list" }, g.map((n) => h("span", { class: "st-chip" }, n)))
            : h("span", { class: "ap-muted-dash" }, "None assigned"),
        ),
        h(
          "td",
          { "data-label": "Status" },
          h(
            "span",
            { class: `st ${p.active ? "approved" : "off"}` },
            p.active ? "Active" : "Disabled",
          ),
        ),
        h("td", { class: "ap-submitted", "data-label": "Created" }, fmtTime(p.created_at, ctx.tz)),
        h(
          "td",
          { "data-label": "Actions" },
          h(
            "div",
            { class: "row-actions" },
            p.role === "guard"
              ? iconBtn(
                "approve",
                `Assign gates for ${p.full_name}`,
                ICON_GATE,
                () => assignGates(p),
              )
              : null,
            iconBtn("view", `Set password for ${p.full_name}`, ICON_KEY, async () => {
              await ask({
                title: `New password for ${p.full_name}`,
                eyebrow: "Security Credentials",
                icon: "form",
                okText: "Set Password",
                fields: [PASSWORD_FIELD],
                onSubmit: (a) =>
                  attempt(
                    () =>
                      callStaff(ctx, {
                        action: "set_password",
                        user_id: p.id,
                        password: a.password,
                      }),
                    "Password updated.",
                  ),
              });
            }),
            me ? null : iconBtn(
              p.active ? "reject" : "approve",
              p.active ? `Disable ${p.full_name}` : `Enable ${p.full_name}`,
              ICON_POWER,
              async () => {
                if (
                  !await confirmBox({
                    title: `${p.active ? "Disable" : "Enable"} this account?`,
                    eyebrow: "Account Access",
                    subject: p.full_name,
                    message: p.active
                      ? `${p.full_name} will lose access to staff tools until the account is enabled again.`
                      : `${p.full_name} will regain access with the existing ${
                        p.role === "admin" ? "administrator" : "guard"
                      } role and gate assignments.`,
                    okText: p.active ? "Disable Account" : "Enable Account",
                  })
                ) return;
                if (
                  await attempt(
                    () => ctx.sb.from("profiles").update({ active: !p.active }).eq("id", p.id),
                    p.active ? "Account disabled." : "Account enabled.",
                  )
                ) await load();
              },
            ),
            me ? null : iconBtn(
              "view",
              p.role === "admin"
                ? `Switch ${p.full_name} to Guard`
                : `Promote ${p.full_name} to Admin`,
              ICON_ROLE,
              async () => {
                if (
                  !await confirmBox({
                    title: `Change role to ${p.role === "admin" ? "Guard" : "Administrator"}?`,
                    eyebrow: "Account Permissions",
                    subject: p.full_name,
                    message: p.role === "admin"
                      ? `${p.full_name} will lose administrator access and use guard tools for assigned gates.`
                      : `${p.full_name} will gain administrator access to registrations, staff, gates, and system settings.`,
                    okText: "Change Role",
                  })
                ) return;
                if (
                  await attempt(
                    () =>
                      ctx.sb.from("profiles").update({
                        role: p.role === "admin" ? "guard" : "admin",
                      }).eq("id", p.id),
                    "Role changed.",
                  )
                ) await load();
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
          h("span", { class: "vh-range-meta" }, "Choose an account action"),
        ),
        h(
          "div",
          { class: "ap-table-scroll" },
          h(
            "table",
            { class: "data ap-table st-table", "aria-label": "Staff accounts" },
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                ["Staff", "Role", "Gates", "Status", "Created", "Actions"].map((x) =>
                  h("th", { scope: "col", class: x === "Created" ? "ap-submitted" : "" }, x)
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
