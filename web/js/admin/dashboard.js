import { fetchDashboardList } from "./dashboard-lists.js";
import { tablePage, tablePager } from "./table-pagination.js";
import { dailyChart, gateBars, hourChart } from "./charts.js";
import {
  dashboardPanelsSkeleton,
  quickActionsSkeleton,
  statsGridSkeleton,
  tableSkeleton,
} from "./skeleton.js";
import { confirmBox } from "./dialog.js";
import {
  attentionItems,
  dailyTotals,
  fmtDuration,
  gateState,
  greeting,
  hourBuckets,
  incidentsToday,
  insideNote,
  localParts,
  pct,
  peakHour,
  relTime,
} from "./dashboard-calc.js";
import { attempt, errMsg, fetchAllRows, fmtClock, h, liveRefresh } from "./util.js";

const PERIODS = [7, 14, 30];
const DAY_KEY = "skpass.dash.days";
const CATEGORY_COLORS = { employee: "#a3e635", official: "#e7c57a", visitor: "#7dd3fc" };
const CATEGORY_LABEL = { employee: "Employees", official: "Officials", visitor: "Visitors" };
const WARNING_LABELS = {
  double_in: "Duplicate Entry",
  double_out: "Duplicate Exit",
  no_entry_record: "Missing Entry Record",
  missing_exit: "Missing Exit Scan",
};
const LONG_INSIDE_MS = 12 * 3600_000;
const AUTO_REFRESH_MS = 30_000;
const LIVE_REFRESH_MS = 120_000; // with live updates connected the timer is only a safety net
const statIcons = {
  inside: "M3 21h18M5 21V3h10v18M9 11h2m6-3 4 4-4 4m-3-4h7",
  scans: "M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16",
  pending: "M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  warnings: "m12 3 10 18H2L12 3Zm0 6v5m0 3h.01",
  approved:
    "m5 10 2-5h10l2 5M3 17v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5H3Zm2 0v3m14-3v3M8 13h.01m8 0h.01",
  blocked: "m6 6 12 12M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
};

const METRIC_LABELS = {
  inside: "Vehicles Inside",
  scans: "Scans Today",
  pending: "Pending Approvals",
  warnings: "Warnings Today",
  approved: "Approved Vehicles",
  blocked: "Blocked Vehicles",
};

function durationText(ms) {
  const units = { min: ["minute", "minutes"], h: ["hour", "hours"], d: ["day", "days"] };
  return fmtDuration(ms).replace(
    /(\d+)\s+(min|h|d)\b/g,
    (_, value, unit) => `${Number(value)} ${units[unit][Number(value) === 1 ? 0 : 1]}`,
  );
}

function svgIcon(d, stroke = "1.7") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (
    const [k, v] of Object.entries({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": stroke,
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

/** One metric card. `sub` is the context line shown under the number. */
function stat(href, n, key, cls = "", sub = null) {
  const label = METRIC_LABELS[key];
  const tone = key === "blocked" && n ? "critical" : key === "approved" ? "positive" : cls;
  return h(
    "a",
    { class: `stat metric-card ${tone}`, href },
    h(
      "div",
      { class: "metric-heading" },
      h("div", { class: "l" }, label),
      h("span", { class: "metric-icon", "aria-hidden": "true" }, svgIcon(statIcons[key])),
    ),
    h("div", { class: "metric-value-row" }, h("div", { class: "n" }, String(n))),
    h(
      "div",
      { class: "metric-total" },
      h("span", {}, sub),
      h(
        "span",
        { class: "metric-link-icon", "aria-hidden": "true" },
        svgIcon("M7 17 17 7M7 7h10v10"),
      ),
    ),
  );
}

const legend = () =>
  h(
    "div",
    { class: "legend" },
    h(
      "span",
      { class: "legend-item" },
      h("i", { class: "legend-dot in", style: "background:#a3e635" }),
      "Entries (IN)",
    ),
    h(
      "span",
      { class: "legend-item" },
      h("i", { class: "legend-dot out", style: "background:#748995" }),
      "Exits (OUT)",
    ),
  );

// ------------------------------------------------------------------ formatting
function clockText(now, tz) {
  const time = new Intl.DateTimeFormat("en-PH", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(now);
  let off = "";
  try {
    off = new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" })
      .formatToParts(now).find((p) => p.type === "timeZoneName")?.value.replace("GMT", "UTC") ?? "";
  } catch { /* unknown zone */ }
  return { time, off };
}
const dateText = (now, tz) =>
  new Intl.DateTimeFormat("en-PH", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
const shortDay = (day) =>
  new Date(`${day}T00:00:00`).toLocaleDateString("en", { month: "short", day: "numeric" });

// ------------------------------------------------------------------ data
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/** Everything the page shows, fetched in parallel. A failing part never blocks the others. */
async function fetchAll(sb, days, pages) {
  const approvedIn = (cat) =>
    sb.from("vehicles").select("id", { count: "exact", head: true })
      .is("deleted_at", null).eq("status", "approved").eq("category", cat);
  const [
    stats,
    inside,
    pending,
    activity,
    insidePage,
    hourly,
    e,
    o,
    v,
    new7,
    gates,
    states,
    incidents,
  ] = await Promise
    .all([
      sb.rpc("admin_stats", { p_days: days }),
      sb.from("v_vehicles_inside").select(
        "vehicle_id,plate,owner_name,category,gate_id,entered_at",
      )
        .order("entered_at", { ascending: true }).order("vehicle_id").limit(1),
      sb.from("vehicles").select("id,plate,owner_name,category,created_at,valid_from,valid_to")
        .is("deleted_at", null).eq("status", "pending")
        .order("created_at", { ascending: true }).limit(6),
      fetchDashboardList(sb, "activity", pages.activity),
      fetchDashboardList(sb, "inside", pages.inside),
      fetchAllRows(
        () =>
          sb.from("gate_logs").select("scanned_at,direction").is("deleted_at", null)
            .gte("scanned_at", ago(36 * 3600_000))
            .order("scanned_at", { ascending: false }).order("id"),
        { max: 5000 },
      ),
      approvedIn("employee"),
      approvedIn("official"),
      approvedIn("visitor"),
      sb.from("vehicles").select("id", { count: "exact", head: true }).is("deleted_at", null)
        .eq("status", "approved").gte("approved_at", ago(7 * 86400_000)),
      sb.from("gates").select("id,name").is("deleted_at", null),
      sb.rpc("gate_states"),
      // An incident is received after it happened, so this holds everything from today.
      sb.from("gate_incidents").select("happened_at,created_at").is("deleted_at", null)
        .gte("created_at", ago(36 * 3600_000)).limit(1000),
    ]);
  return {
    stats,
    inside,
    pending,
    activity,
    insidePage,
    hourly,
    categories: { employee: e.count, official: o.count, visitor: v.count },
    new7: new7.error ? null : new7.count,
    categoriesError: e.error || o.error || v.error,
    gatesError: gates.error,
    gates: new Map((gates.data ?? []).map((g) => [g.id, g.name])),
    states: states.data ?? null, // null: could not be loaded, so nothing is said about contact
    incidents: incidents.data ?? [],
  };
}

// ------------------------------------------------------------------ small building blocks
const panelIcons = {
  activity: "M4 19h16M7 15v-4m5 4V5m5 10v-7",
  gates: "M3 21h18M5 21V7l7-4 7 4v14M9 21V10h6v11",
  hourly: "M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  categories: statIcons.approved,
  recent: "M3 12h4l3-7 4 14 3-7h4",
  pending: statIcons.pending,
  inside: "M3 21h18M5 21V3h10v18M9 11h2m6-3 4 4-4 4m-3-4h7",
  denied: "M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7l-9-4ZM9 9l6 6m0-6-6 6",
};
const panel = (cls, icon, title, note, linkHref, linkText, ...body) => {
  const headKids = [
    h(
      "div",
      { class: "panel-title-wrap" },
      h("span", { class: "panel-heading-icon", "aria-hidden": "true" }, svgIcon(panelIcons[icon])),
      h("h2", { class: "panel-title" }, title),
      note ? h("span", { class: "sub-note" }, note) : null,
    ),
  ];
  if (linkHref) {
    const cleanLabel = (linkText ?? "View").replace("→", "").trim();
    headKids.push(
      h(
        "a",
        {
          class: "panel-action-btn",
          href: linkHref,
          title: cleanLabel,
          "aria-label": cleanLabel,
        },
        h("span", {}, cleanLabel),
        svgIcon("M5 12h14m-6-6 6 6-6 6"),
      ),
    );
  }
  return h(
    "section",
    { class: `panel ${cls}` },
    h("div", { class: "panel-head" }, headKids),
    ...body,
  );
};

const failed = (what) => h("div", { class: "panel-error" }, `Could not load ${what}.`);
function emptyInside() {
  return empty(
    "No Vehicles Inside",
    "Recorded entries will appear here until an exit is logged.",
    "categories",
  );
}

const empty = (title, detail, icon = "recent") =>
  h(
    "div",
    { class: "dashboard-empty" },
    h("span", { class: "dashboard-empty-icon", "aria-hidden": "true" }, svgIcon(panelIcons[icon])),
    h("strong", { class: "dashboard-empty-title" }, title),
    h("p", { class: "dashboard-empty-description" }, detail),
  );
const emptyChart = (title, detail) => empty(title, detail, "activity");

const catTag = (c) =>
  h(
    "span",
    { class: `tag cat-${c}` },
    ({ employee: "Employee", official: "Official", visitor: "Visitor" })[c] ?? c,
  );

function skeleton() {
  return [
    statsGridSkeleton(6),
    quickActionsSkeleton(5),
    dashboardPanelsSkeleton(),
    h(
      "div",
      { class: "admin-skeleton-panels is-equal" },
      tableSkeleton({ cols: ["90px", "120px", "95px", "75px"], rows: 4, showPager: true }),
      tableSkeleton({ cols: ["90px", "130px", "95px"], rows: 4, showPager: true, actions: 1 }),
    ),
  ];
}

// ------------------------------------------------------------------ render
export async function render(root, ctx) {
  root.classList.add("dashboard-view");
  let saved = 14;
  try {
    saved = Number(localStorage.getItem(DAY_KEY)) || 14;
  } catch { /* storage unavailable */ }
  const state = {
    days: PERIODS.includes(saved) ? saved : 14,
    updated: null,
    live: ctx.live ?? "connecting",
    pages: { activity: 0, inside: 0 },
  };
  const first = (ctx.profile?.full_name ?? "").split(" ")[0] || "there";

  // ---- header (built once; the clock and pills inside it update in place)
  const clockEl = h("span", { class: "dash-clock" });
  const offEl = h("span", {}, "");
  const dateEl = h("span", {});
  const greetEl = h("p", { class: "dash-sub" });
  const liveEl = h(
    "span",
    { class: "live-pill", role: "status" },
    h("i", { "aria-hidden": "true" }),
    h("span", {}),
  );
  const updatedEl = h("span", { class: "dash-updated" }, "Loading…");
  const refreshBtn = h(
    "button",
    { class: "dash-btn", type: "button", title: "Refresh Dashboard" },
    svgIcon(
      "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14",
      "2",
    ),
    "Refresh",
  );
  const seg = h(
    "div",
    { class: "seg", role: "group", "aria-label": "Activity Period" },
    PERIODS.map((d) =>
      h(
        "button",
        { type: "button", "data-days": d, "aria-pressed": String(d === state.days) },
        `${d} Days`,
      )
    ),
  );
  const activityControls = h(
    "div",
    { class: "activity-filter" },
    h("span", {}, "Activity Period"),
    seg,
  );
  const head = h(
    "header",
    { class: "dash-head" },
    h(
      "div",
      { class: "dash-top" },
      h(
        "div",
        {},
        h("div", { class: "dash-title" }, h("h1", {}, "Dashboard"), liveEl),
        h(
          "p",
          { class: "dash-sub" },
          "Live overview of gate activity, vehicle access, and pending requests.",
        ),
      ),
      h(
        "div",
        { class: "dash-controls" },
        updatedEl,
        refreshBtn,
      ),
    ),
  );
  const body = h("div", { class: "dash" }, ...skeleton());
  root.append(head, body);

  const tick = () => {
    const now = new Date();
    const c = clockText(now, ctx.tz);
    clockEl.textContent = c.time;
    offEl.textContent = c.off;
    dateEl.textContent = dateText(now, ctx.tz);
    greetEl.replaceChildren(
      `${greeting(localParts(now, ctx.tz).hour)}, `,
      h("b", {}, first),
      ". Here is what is happening at the gates.",
    );
    updatedEl.textContent = state.updated
      ? `Updated ${clockText(state.updated, ctx.tz).time}`
      : "Loading…";
    const labels = {
      live: "Live",
      connecting: "Connecting…",
      closed: "Reconnecting…",
      problem: "Reconnecting…",
    };
    liveEl.dataset.state = state.live;
    liveEl.lastChild.textContent = labels[state.live] ?? "Reconnecting…";
  };
  tick();
  const clock = setInterval(tick, 1000);
  const onLive = (e) => {
    state.live = e.detail;
    tick();
  };
  addEventListener("skpass:live", onLive);

  // ---- data + body
  let busy = false;
  let disposed = false;
  let shownData;
  const listRequests = { activity: 0, inside: 0 };
  let chartObserver;
  let shownStates = "";
  async function load() {
    if (busy || disposed) return;
    busy = true;
    ++listRequests.activity;
    ++listRequests.inside;
    body.querySelectorAll(".dashboard-list .table-pager button").forEach((button) =>
      button.disabled = true
    );
    const restorePeriodFocus = seg.contains(document.activeElement);
    seg.querySelectorAll("button").forEach((button) => button.disabled = true);
    refreshBtn.setAttribute("aria-busy", "true");
    try {
      const d = await fetchAll(ctx.sb, state.days, state.pages);
      if (disposed) return;
      for (const [key, field] of [["activity", "activity"], ["inside", "insidePage"]]) {
        if (d[field].error) continue;
        const page = tablePage(state.pages[key], d[field].count ?? d[field].data.length).page;
        if (page !== state.pages[key]) {
          state.pages[key] = page;
          d[field] = await fetchDashboardList(ctx.sb, key, page);
        }
      }
      if (disposed) return;
      shownData = d;
      state.updated = new Date();
      shownStates = JSON.stringify(d.states);
      chartObserver?.disconnect();
      body.replaceChildren(...paint(d, ctx, state.days, state.pages, changeListPage));
      body.querySelector(".activity-panel .panel-head")?.after(activityControls);

      const chartSlot = body.querySelector(".daily-chart-slot");
      const hourSlot = body.querySelector(".hour-chart-slot");
      const buckets = hourBuckets(d.hourly.data ?? [], ctx.tz, d.stats.data?.today);
      chartObserver = new ResizeObserver((entries) => {
        for (const { target, contentRect: { width, height } } of entries) {
          if (width <= 0 || height <= 0) continue;
          target.replaceChildren(
            target === chartSlot
              ? dailyChart(d.stats.data.daily, { width, height })
              : hourChart(buckets, {
                width,
                nowHour: localParts(new Date(), ctx.tz).hour,
                peak: peakHour(buckets),
              }),
          );
        }
      });
      if (chartSlot) chartObserver.observe(chartSlot);
      if (hourSlot) chartObserver.observe(hourSlot);
    } catch (e) {
      body.replaceChildren(
        h("div", { class: "alert error" }, `Could not load the dashboard. ${errMsg(e)}`),
      );
    } finally {
      busy = false;
      refreshBtn.removeAttribute("aria-busy");
      seg.querySelectorAll("button").forEach((button) => button.disabled = false);
      if (restorePeriodFocus) {
        seg.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      }
      tick();
    }
  }
  async function changeListPage(key, page) {
    if (busy || disposed || !shownData) return;
    const field = key === "activity" ? "activity" : "insidePage";
    const request = ++listRequests[key];
    state.pages[key] = page;
    const currentPanel = body.querySelector(`[data-dashboard-list="${key}"]`);
    currentPanel?.setAttribute("aria-busy", "true");
    currentPanel?.querySelectorAll(".table-pager button").forEach((button) =>
      button.disabled = true
    );
    let result = await fetchDashboardList(ctx.sb, key, page);
    if (disposed || request !== listRequests[key]) return;
    if (!result.error) {
      const clamped = tablePage(page, result.count ?? result.data.length).page;
      if (clamped !== page) {
        state.pages[key] = clamped;
        result = await fetchDashboardList(ctx.sb, key, clamped);
      }
    }
    if (disposed || request !== listRequests[key]) return;
    shownData[field] = { ...result, count: result.count ?? shownData[field].count };
    const replacement = key === "activity"
      ? activityListPanel(shownData, state.pages, changeListPage, ctx.tz)
      : insideListPanel(shownData, state.pages, changeListPage, ctx.tz);
    currentPanel?.replaceWith(replacement);
  }
  refreshBtn.addEventListener("click", load);
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-days]");
    if (!b || busy) return;
    state.days = Number(b.dataset.days);
    try {
      localStorage.setItem(DAY_KEY, String(state.days));
    } catch { /* ignore */ }
    seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    load();
  });
  // A gate that loses contact sends nothing, so its state has to be asked for.
  const contact = setInterval(async () => {
    if (document.hidden) return;
    const { data } = await ctx.sb.rpc("gate_states");
    if (data && JSON.stringify(data) !== shownStates) load();
  }, AUTO_REFRESH_MS);
  const auto = setInterval(() => {
    const every = state.live === "live" ? LIVE_REFRESH_MS : AUTO_REFRESH_MS;
    if (!document.hidden && Date.now() - (state.updated?.getTime() ?? 0) >= every - 1000) {
      load();
      ctx.refreshBadge?.();
    }
  }, AUTO_REFRESH_MS);
  // Live pushes (realtime scans/registrations, service-worker push messages) refresh in place.
  const live = liveRefresh(load, { events: ["skpass:refresh", "online"], delayMs: 2000 });
  const onVisible = () => !document.hidden && live.trigger(); // timers are throttled while hidden
  document.addEventListener("visibilitychange", onVisible);
  await load();

  return () => {
    disposed = true;
    ++listRequests.activity;
    ++listRequests.inside;
    chartObserver?.disconnect();
    clearInterval(clock);
    clearInterval(auto);
    clearInterval(contact);
    live.stop();
    removeEventListener("skpass:live", onLive);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

// ------------------------------------------------------------------ the page body
/** For a phone that will not come back: it would hold its gate at "No contact" until midnight. */
async function closeGate(ctx, gateId, name) {
  const closed = await confirmBox({
    title: `Mark ${name} as closed?`,
    eyebrow: "Gate Status Override",
    subject: name,
    tone: "warn",
    message:
      "Do this only when the scanner device at this gate will not come back online today (e.g. broken phone or dead battery).",
    note:
      "Pending offline scans on that phone are unknown until it reconnects and syncs automatically.",
    okText: "Mark as Closed",
    onConfirm: () =>
      attempt(
        () => ctx.sb.rpc("close_gate_contact", { p_gate_id: gateId }),
        `${name} is marked as closed.`,
      ),
  });
  if (!closed) return;
  dispatchEvent(new CustomEvent("skpass:refresh"));
}

function paint(d, ctx, days, pages, onPage) {
  const s = d.stats.data;
  if (d.stats.error || !s) {
    return [
      h("div", { class: "alert error" }, `Could not load statistics. ${errMsg(d.stats.error)}`),
    ];
  }
  const now = Date.now();
  const inside = d.inside.data ?? [];
  const longest = inside[0] ?? null; // ordered oldest entry first
  const pend = d.pending.data ?? [];
  const oldestPendingMs = pend[0] ? now - new Date(pend[0].created_at).getTime() : 0;
  const daily = s.daily ?? [];
  const totalVehicles = s.approved + s.pending + s.blocked;
  const note = insideNote(d.states);
  // Gate names are not unique; when two are the same, the one without contact counts.
  const stateByName = new Map();
  for (const row of d.states ?? []) {
    const name = d.gates.get(row.gate_id);
    if (!stateByName.has(name) || row.state === "no_contact") stateByName.set(name, row);
  }

  // ---- quick actions
  const act = (href, icon, title, hint, hot = false) =>
    h(
      "a",
      { class: `action${hot ? " hot" : ""}`, href },
      h("span", { class: "ai" }, svgIcon(icon)),
      h("span", { class: "action-copy" }, h("strong", {}, title), h("small", {}, hint)),
      h("span", { class: "action-chevron" }, svgIcon("m9 5 7 7-7 7")),
    );
  const actions = h(
    "nav",
    { class: "actions", "aria-label": "Quick Actions" },
    act(
      "#/pending",
      "M5 13l4 4L19 7",
      "Review Approvals",
      s.pending
        ? `${s.pending} pending approval${s.pending === 1 ? "" : "s"}`
        : "No pending approvals",
      s.pending > 0,
    ),
    act(
      "#/vehicles?add=1",
      "M12 5v14M5 12h14",
      "Add a Pass",
      "For visitors, officials, and employees",
    ),
    act(
      "../scan/",
      "M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16",
      "Open Scanner",
      "Scan vehicle QR passes",
    ),
    act("#/logs", "M4 6h16M4 10h16M4 14h16M4 18h10", "View Logs", "Filter logs or export CSV"),
    act(
      "#/gates",
      "M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z",
      "Manage Gates",
      `${d.gates.size} configured gate${d.gates.size === 1 ? "" : "s"}`,
    ),
  );

  // Keep every summary metric together before actions and detailed panels.
  const metricSection = (title, cls, ...cards) =>
    h(
      "section",
      { class: `metric-section ${cls}`, "aria-label": title },
      h("h2", { class: "dashboard-section-title" }, title),
      h("div", { class: "stats" }, cards),
    );
  const stats = metricSection(
    "Key Metrics",
    "primary-metrics",
    stat(
      "#/inside",
      s.inside,
      "inside",
      "",
      longest
        ? [
          "Longest: ",
          h("b", {}, longest.plate),
          ` \u00b7 ${fmtDuration(now - new Date(longest.entered_at).getTime())}`,
        ]
        : "No vehicles inside",
    ),
    stat(
      "#/logs",
      s.scans_today,
      "scans",
      "",
      "Entry and exit scans today",
    ),
    stat(
      "#/pending",
      s.pending,
      "pending",
      s.pending ? "warn" : "",
      pend[0]
        ? ["Oldest request: ", h("b", {}, durationText(oldestPendingMs))]
        : "No pending approvals",
    ),
    stat(
      "#/logs",
      s.warnings_today,
      "warnings",
      s.warnings_today ? "warn" : "",
      s.scans_today
        ? `Based on ${s.scans_today} scan${s.scans_today === 1 ? "" : "s"} today`
        : "No scans recorded today",
    ),
    stat(
      "#/vehicles",
      s.approved,
      "approved",
      "",
      `${totalVehicles} current vehicle registration${totalVehicles === 1 ? "" : "s"}`,
    ),
    stat(
      "#/vehicles",
      s.blocked,
      "blocked",
      "",
      totalVehicles
        ? `${totalVehicles} current vehicle registration${totalVehicles === 1 ? "" : "s"}`
        : "No vehicles registered",
    ),
  );
  // ---- what the command center must know before trusting the numbers
  const alerts = [
    ...(note
      ? [{ text: `Inside Now: ${note}`, href: "#/inside", cta: "View Vehicles Inside" }]
      : []),
    ...attentionItems({ incidents: incidentsToday(d.incidents, s.today, ctx.tz) }),
  ];
  const attention = alerts.length
    ? h(
      "div",
      { class: "dash-alerts", role: "status" },
      alerts.map((a) => h("a", { href: a.href }, h("span", {}, a.text), h("b", {}, a.cta))),
    )
    : null;

  // ---- activity chart
  const tot = dailyTotals(daily);
  const activityPanel = panel(
    "span-8 activity-panel",
    "activity",
    `Activity Trend \u2014 Last ${days} Days`,
    "Daily entry and exit scans over the selected period.",
    "#/logs",
    "View Logs",
    h(
      "div",
      { class: "totals" },
      h(
        "div",
        { class: "total-chip total-all" },
        h("span", { class: "total-dot" }),
        h("b", {}, tot.total),
        h("span", { class: "total-lbl" }, "Movements"),
      ),
      h(
        "div",
        { class: "total-chip total-in" },
        h("span", { class: "total-arrow" }, "↑"),
        h("b", {}, tot.in),
        h("span", { class: "total-lbl" }, "IN"),
      ),
      h(
        "div",
        { class: "total-chip total-out" },
        h("span", { class: "total-arrow" }, "↓"),
        h("b", {}, tot.out),
        h("span", { class: "total-lbl" }, "OUT"),
      ),
    ),
    h(
      "p",
      { class: "activity-context" },
      `${
        (daily.length ? tot.total / daily.length : 0).toLocaleString("en-PH", {
          maximumFractionDigits: 2,
        })
      } movement${(daily.length ? tot.total / daily.length : 0) === 1 ? "" : "s"} per day${
        tot.busiest
          ? ` \u00b7 Peak ${shortDay(tot.busiest.day)}: ${
            tot.busiest.in + tot.busiest.out
          } movement${tot.busiest.in + tot.busiest.out === 1 ? "" : "s"}`
          : ""
      }`,
    ),
    tot.total ? h("div", { class: "daily-chart-slot" }, dailyChart(daily)) : emptyChart(
      "No Gate Activity",
      "Entries and exits will appear here after a gate scan.",
    ),
    legend(),
  );
  const gatePanel = panel(
    "span-4",
    "gates",
    "Gate Activity Today",
    "Today's entries, exits, and connection status by gate.",
    "#/gates",
    "Manage Gates",
    d.gatesError
      ? failed("gate activity")
      : s.by_gate_today.length
      ? gateBars(s.by_gate_today.map((g) => {
        const row = stateByName.get(g.gate);
        return {
          ...g,
          state: gateState(row, (iso) => fmtClock(iso, ctx.tz)),
          onClose: row?.state === "no_contact" ? () => closeGate(ctx, row.gate_id, g.gate) : null,
        };
      }))
      : empty(
        "No Gates Configured",
        "Add a gate from Manage Gates to start tracking activity.",
        "gates",
      ),
    legend(),
  );

  // ---- hour chart
  const buckets = hourBuckets(d.hourly.data ?? [], ctx.tz, s.today);
  const peak = peakHour(buckets);
  const hourlyTotal = buckets.reduce((total, bucket) => total + bucket.in + bucket.out, 0);
  const hourPanel = panel(
    "span-7",
    "hourly",
    `Hourly Activity Today (${hourlyTotal} Movement${hourlyTotal === 1 ? "" : "s"})`,
    "Entry and exit scans by hour throughout today.",
    null,
    null,
    peak
      ? h(
        "p",
        { class: "activity-context" },
        `Peak ${peak.label} · ${peak.count} movement${peak.count === 1 ? "" : "s"}`,
      )
      : null,
    d.hourly.error ? failed("hourly activity") : peak
      ? h(
        "div",
        { class: "hour-chart-slot" },
        hourChart(buckets, { nowHour: localParts(new Date(), ctx.tz).hour, peak }),
      )
      : emptyChart("No Scans Today", "Hourly activity updates as vehicles enter and exit."),
    legend(),
  );

  // ---- category mix
  const cats = d.categories;
  const catTotal = (cats.employee ?? 0) + (cats.official ?? 0) + (cats.visitor ?? 0);
  const catPanel = panel(
    "span-5 category-panel",
    "categories",
    "Approved Vehicles by Category",
    "Approved registrations grouped by pass category.",
    "#/vehicles",
    "View All Vehicles",
    d.categoriesError ? failed("vehicle categories") : catTotal
      ? [
        h(
          "div",
          { class: "catbar", role: "img", "aria-label": "Share of approved vehicles by category" },
          Object.keys(CATEGORY_COLORS).map((k) =>
            h("span", {
              style: `width:${pct(cats[k] ?? 0, catTotal)}%;background:${CATEGORY_COLORS[k]}`,
              title: `${CATEGORY_LABEL[k]}: ${cats[k] ?? 0}`,
            })
          ),
        ),
        h(
          "ul",
          { class: "catlist" },
          Object.keys(CATEGORY_COLORS).map((k) =>
            h(
              "li",
              { style: `--category-color:${CATEGORY_COLORS[k]}` },
              h("i", { style: `background:${CATEGORY_COLORS[k]}` }),
              h("span", { class: "cat-label" }, CATEGORY_LABEL[k]),
              h("span", { class: "n" }, String(cats[k] ?? 0)),
              h("span", { class: "p" }, `${pct(cats[k] ?? 0, catTotal)}%`),
              h("span", { class: "cat-detail" }, "Approved Vehicles"),
              h("div", {
                class: "cat-progress",
                role: "meter",
                "aria-label": `${CATEGORY_LABEL[k]} share of approved vehicles`,
                "aria-valuemin": 0,
                "aria-valuemax": 100,
                "aria-valuenow": pct(cats[k] ?? 0, catTotal),
              }, h("span", { style: `width:${pct(cats[k] ?? 0, catTotal)}%` })),
              h(
                "span",
                { class: "cat-context" },
                `Out of ${catTotal} approved vehicle${catTotal === 1 ? "" : "s"}`,
              ),
            )
          ),
        ),
        h(
          "dl",
          { class: "cat-overview", "aria-label": "Registration overview" },
          h(
            "div",
            {},
            h("dt", {}, "Approved in the Last 7 Days"),
            h("dd", {}, d.new7 == null ? "—" : String(d.new7)),
          ),
          h(
            "div",
            { class: "warn" },
            h("dt", {}, "Pending Approvals"),
            h("dd", {}, String(s.pending)),
          ),
          h(
            "div",
            { class: "blocked" },
            h("dt", {}, "Blocked Vehicles"),
            h("dd", {}, String(s.blocked)),
          ),
        ),
        h(
          "div",
          { class: "cattotal" },
          h("span", {}, "Total Approved Vehicles"),
          h("b", {}, String(catTotal)),
        ),
      ]
      : empty(
        "No Approved Vehicles",
        "Approved vehicle registrations will appear here.",
        "categories",
      ),
  );

  return [
    ...(attention ? [attention] : []),
    stats,
    actions,
    h(
      "div",
      { class: "dash-grid" },
      activityPanel,
      gatePanel,
      hourPanel,
      catPanel,
      activityListPanel(d, pages, onPage, ctx.tz),
      insideListPanel(d, pages, onPage, ctx.tz),
    ),
  ];
}

function listTimestamp(iso, tz) {
  const instant = new Date(iso);
  return h(
    "div",
    { class: "list-timestamp" },
    h(
      "time",
      { datetime: iso },
      h(
        "strong",
        {},
        instant.toLocaleTimeString("en-PH", {
          timeZone: tz,
          hour: "numeric",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        }),
      ),
      h(
        "span",
        {},
        instant.toLocaleDateString("en-PH", {
          timeZone: tz,
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
      ),
    ),
  );
}

function activityListPanel(d, pages, onPage, tz) {
  const now = Date.now();
  const total = d.activity.count ?? d.activity.data?.length ?? 0;
  const acts = d.activity.data ?? [];
  const activityFeed = panel(
    "span-6 dashboard-list",
    "recent",
    "Recent Gate Activity",
    "Latest entry and exit scans.",
    "#/logs",
    "View All Activity",
    d.activity.error ? failed("recent gate activity") : acts.length
      ? h(
        "ul",
        { class: "rows" },
        acts.map((r) =>
          h(
            "li",
            {},
            h("span", { class: `lead ${r.direction === "IN" ? "in" : "out"}` }, r.direction),
            h(
              "div",
              { class: "main" },
              h(
                "div",
                { class: "t" },
                h("span", { class: "plate" }, r.vehicles.plate),
                catTag(r.vehicles.category),
                r.warning
                  ? h(
                    "span",
                    { class: "tag warn" },
                    WARNING_LABELS[r.warning] ??
                      r.warning.replaceAll("_", " ").replace(
                        /\b[a-z]/g,
                        (letter) => letter.toUpperCase(),
                      ),
                  )
                  : null,
              ),
              h(
                "div",
                { class: "s" },
                `${r.gates?.name ?? "(removed gate)"}${
                  r.profiles?.full_name ? ` · ${r.profiles.full_name}` : ""
                }`,
              ),
            ),
            listTimestamp(r.scanned_at, tz),
            h("div", { class: "end" }, relTime(r.scanned_at, now)),
          )
        ),
      )
      : empty("No Gate Activity", "Entry and exit records will appear here after a gate scan."),
    total
      ? tablePager({
        page: pages.activity,
        total,
        label: "Recent Gate Activity",
        onPage: (page) => onPage("activity", page),
      })
      : null,
  );

  activityFeed.dataset.dashboardList = "activity";
  return activityFeed;
}

function insideListPanel(d, pages, onPage, tz) {
  const now = Date.now();
  const total = d.insidePage.count ?? d.stats.data.inside;
  const lon = d.insidePage.data ?? [];
  const insidePanel = panel(
    "span-6 dashboard-list",
    "inside",
    "Longest Time Inside",
    `${total} inside \u00b7 Longest first.`,
    "#/inside",
    "View Vehicles Inside",
    d.insidePage.error ? failed("vehicles inside") : lon.length
      ? h(
        "ul",
        { class: "rows" },
        lon.map((r) => {
          const ms = now - new Date(r.entered_at).getTime();
          return h(
            "li",
            {},
            h("span", { class: "lead in" }, "IN"),
            h(
              "div",
              { class: "main" },
              h("div", { class: "t" }, h("span", { class: "plate" }, r.plate), catTag(r.category)),
              h("div", { class: "s" }, `${d.gates.get(r.gate_id) ?? "—"} · ${r.owner_name}`),
            ),
            listTimestamp(r.entered_at, tz),
            h(
              "div",
              { class: "end" },
              h("b", { class: ms > LONG_INSIDE_MS ? "long" : "" }, fmtDuration(ms)),
              "inside",
            ),
          );
        }),
      )
      : emptyInside(),
    total
      ? tablePager({
        page: pages.inside,
        total,
        label: "Longest Time Inside",
        onPage: (page) => onPage("inside", page),
      })
      : null,
  );

  insidePanel.dataset.dashboardList = "inside";
  return insidePanel;
}
