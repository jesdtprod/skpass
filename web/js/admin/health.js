import { TABLE_PAGE_SIZE, tablePage, tablePager } from "./table-pagination.js";
import { kpiStripSkeleton, tableSkeleton } from "./skeleton.js";
import { fmtTime, h, liveRefresh } from "./util.js";

const DAY = 864e5;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();

const ICON_REFRESH =
  "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14";
const ICON_LIST = "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01";
const ICON_SHIELD_OK = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";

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

const two = (n) => (n == null ? "—" : String(n).padStart(2, "0"));
function kpi(tone, label, value, note, noteHl, fill, title = "") {
  return h(
    "div",
    { class: `ap-kpi ${tone}`, title: title || null },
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

async function count(q) {
  const { count: n, error } = await q;
  return error ? null : n ?? 0;
}

export async function render(root, ctx) {
  root.classList.add("approvals-view", "vehicles-view", "health-view");
  const sb = ctx.sb;
  const pill = h("span", { class: "ap-pill clear" }, "Checking…");
  const refreshBtn = h(
    "button",
    { class: "ap-btn", type: "button" },
    svgIcon(ICON_REFRESH),
    "Refresh",
  );
  const logsLink = h(
    "a",
    { class: "ap-btn", href: "#/logs" },
    svgIcon(ICON_LIST),
    "View Logs",
  );
  const kpis = h("div", { class: "ap-kpis hl-kpis" }, ...kpiStripSkeleton(5).children);
  const errorsBox = h(
    "div",
    {},
    tableSkeleton({ cols: ["120px", "90px", "260px", "120px"], rows: 5 }),
  );

  root.append(
    h(
      "header",
      { class: "ap-head" },
      h(
        "div",
        {},
        h("div", { class: "ap-title" }, h("h1", {}, "System Health"), pill),
        h(
          "p",
          { class: "ap-sub" },
          "Live diagnostic counters, offline scanner sync activity, and recent browser error reports.",
        ),
      ),
      h("div", { class: "ap-actions" }, refreshBtn, logsLink),
    ),
    kpis,
    errorsBox,
  );

  const errorState = { page: 0, latest: 0 };
  const loadAll = async () => {
    await Promise.all([loadStats(sb, kpis, pill), renderErrors(errorsBox, ctx, errorState)]);
  };

  refreshBtn.addEventListener("click", async () => {
    refreshBtn.setAttribute("aria-busy", "true");
    await loadAll();
    refreshBtn.removeAttribute("aria-busy");
  });

  await loadAll();
  const live = liveRefresh(() => loadStats(sb, kpis, pill));
  return () => {
    ++errorState.latest;
    live.stop();
  };
}

/** The counters. Refreshed on live events; the error list below stays expanded while reading. */
async function loadStats(sb, kpis, pill) {
  const [errors24, errors7, offline7, denied24, warnings24] = await Promise.all([
    count(
      sb.from("client_errors").select("id", { count: "exact", head: true }).gte(
        "created_at",
        iso(DAY),
      ),
    ),
    count(
      sb.from("client_errors").select("id", { count: "exact", head: true }).gte(
        "created_at",
        iso(7 * DAY),
      ),
    ),
    count(
      sb.from("gate_logs").select("id", { count: "exact", head: true }).eq("source", "offline").gte(
        "created_at",
        iso(7 * DAY),
      ),
    ),
    count(
      sb.from("audit_logs").select("id", { count: "exact", head: true }).eq("action", "scan_denied")
        .gte("created_at", iso(DAY)),
    ),
    count(
      sb.from("gate_logs").select("id", { count: "exact", head: true }).eq("result", "warning").gte(
        "created_at",
        iso(DAY),
      ),
    ),
  ]);

  const hasIssues = (errors24 ?? 0) > 0;
  pill.textContent = hasIssues
    ? `${errors24} Error${errors24 === 1 ? "" : "s"} (24h)`
    : "Systems Nominal";
  pill.classList.toggle("clear", !hasIssues);

  kpis.replaceChildren(
    kpi(
      errors24 ? "bad" : "",
      "App errors (24h)",
      two(errors24),
      errors24 ? "Investigate below" : "None reported",
      Boolean(errors24),
      errors24 ? Math.min(100, errors24 * 10) : 0,
      "Unexpected browser errors reported by the apps",
    ),
    kpi(
      errors7 ? "warn" : "info",
      "App errors (7d)",
      two(errors7),
      errors7 ? "Past 7 days total" : "Clean week",
      false,
      errors7 ? Math.min(100, errors7 * 5) : 0,
    ),
    kpi(
      "info",
      "Offline synced (7d)",
      two(offline7),
      offline7 ? "Queued guard scans" : "All live scans",
      Boolean(offline7),
      offline7 ? Math.min(100, offline7 * 4) : 0,
      "Scans recorded by guards while offline, sent later",
    ),
    kpi(
      denied24 ? "warn" : "info",
      "Denied scans (24h)",
      two(denied24),
      denied24 ? "Blocked or invalid QR" : "None denied",
      false,
      denied24 ? Math.min(100, denied24 * 8) : 0,
      "Blocked, expired, unregistered or unapproved QR codes",
    ),
    kpi(
      warnings24 ? "warn" : "",
      "Gate warnings (24h)",
      two(warnings24),
      warnings24 ? "Duplicate / entry flags" : "No warnings",
      false,
      warnings24 ? Math.min(100, warnings24 * 8) : 0,
      "Double entries / exits and similar",
    ),
  );
}

async function renderErrors(box, ctx, state) {
  const sb = ctx.sb;
  async function load() {
    const request = ++state.latest;

    const { data, count, error } = await sb.from("client_errors")
      .select("id,app,message,stack,url,user_agent,count,created_at", { count: "exact" })
      .order("created_at", { ascending: false }).order("id")
      .range(state.page * TABLE_PAGE_SIZE, (state.page + 1) * TABLE_PAGE_SIZE - 1);
    if (request !== state.latest) return;

    if (error) {
      return box.replaceChildren(
        h("div", { class: "alert error" }, "Could not load the error list."),
      );
    }
    const total = count ?? data.length;
    const current = tablePage(state.page, total);
    if (current.page !== state.page) {
      state.page = current.page;
      return load();
    }
    if (!data.length) {
      return box.replaceChildren(
        h(
          "div",
          { class: "ap-empty-card" },
          h("span", { class: "ap-empty-icon", "aria-hidden": "true" }, svgIcon(ICON_SHIELD_OK)),
          h("strong", {}, "No browser errors have been reported."),
          h(
            "p",
            {},
            "Reported errors will appear here when a client sends them.",
          ),
        ),
      );
    }

    const tbody = h("tbody");
    for (const e of data) {
      const detailId = `health-error-${e.id}`;
      const detailsBtn = h("button", {
        type: "button",
        class: "ap-btn",
        "aria-expanded": "false",
        "aria-controls": detailId,
        "aria-label": `View details for ${e.app}: ${e.message}`,
      }, "View Details");
      const row = h(
        "tr",
        { class: "vh-row hl-row" },
        h("td", { class: "ap-submitted", "data-label": "Time" }, fmtTime(e.created_at, ctx.tz)),
        h("td", { "data-label": "App" }, h("span", { class: "st off" }, e.app)),
        h("td", { class: "hl-msg", "data-label": "Error" }, e.message),
        h("td", { "data-label": "Device" }, shortUa(e.user_agent)),
        h("td", { "data-label": "Details" }, h("div", { class: "row-actions" }, detailsBtn)),
      );
      const detail = h(
        "tr",
        { id: detailId, class: "hl-detail-row", hidden: true },
        h(
          "td",
          { colspan: 5 },
          h(
            "pre",
            { class: "hl-stack" },
            [e.url ?? "", "", e.stack ?? "(no stack)"].join("\n").trim(),
          ),
        ),
      );
      const toggle = () => {
        const open = detail.hidden;
        detail.hidden = !open;
        detailsBtn.setAttribute("aria-expanded", String(open));
        detailsBtn.textContent = open ? "Hide Details" : "View Details";
        detailsBtn.setAttribute(
          "aria-label",
          `${open ? "Hide" : "View"} details for ${e.app}: ${e.message}`,
        );
        row.classList.toggle("is-open", open);
      };
      detailsBtn.addEventListener("click", toggle);
      tbody.append(row, detail);
    }
    box.replaceChildren(
      h(
        "div",
        { class: "tablewrap" },
        h(
          "div",
          { class: "ap-table-bar" },
          h("span", { class: "ap-table-summary" }, `Recent app errors (${total})`),
          h("span", { class: "vh-range-meta" }, "Choose View Details to inspect an error"),
        ),
        h(
          "div",
          { class: "ap-table-scroll" },
          h(
            "table",
            { class: "data ap-table hl-table", "aria-label": "Recent app errors" },
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                ["Time", "App", "Error", "Device", ""].map((x) =>
                  h("th", { scope: "col", class: x === "Time" ? "ap-submitted" : "" }, x)
                ),
              ),
            ),
            tbody,
          ),
        ),
        tablePager({
          page: state.page,
          total,
          label: "App Errors",
          onPage: (next) => {
            state.page = next;
            return load();
          },
        }),
      ),
      h(
        "p",
        { class: "hl-footnote" },
        "Tokens, emails, and long numbers are stripped before storage. Identical errors from one device are recorded at most 3 times per hour.",
      ),
    );
  }
  await load();
  return () => ++state.latest;
}

/** "Mozilla/5.0 (Linux; Android 14; ...) Chrome/126" -> "Android · Chrome" */
export function shortUa(ua) {
  const s = String(ua ?? "");
  const os = /Android/.test(s)
    ? "Android"
    : /iPhone|iPad/.test(s)
    ? "iOS"
    : /Windows/.test(s)
    ? "Windows"
    : /Mac OS/.test(s)
    ? "macOS"
    : /Linux/.test(s)
    ? "Linux"
    : "";
  const br = /Edg\//.test(s)
    ? "Edge"
    : /Firefox\//.test(s)
    ? "Firefox"
    : /Chrome\//.test(s)
    ? "Chrome"
    : /Safari\//.test(s)
    ? "Safari"
    : "";
  return [os, br].filter(Boolean).join(" · ") || "unknown";
}
