import { dailyChart, gateBars, hourChart } from "./charts.js";
import { dashboardPanelsSkeleton, statsGridSkeleton } from "./skeleton.js";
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
const LONG_INSIDE_MS = 12 * 3600_000;
const AUTO_REFRESH_MS = 30_000;
const LIVE_REFRESH_MS = 120_000; // with live updates connected the timer is only a safety net
const LOG_SELECT =
  "id,direction,result,warning,scanned_at,vehicles!inner(plate,category),gates(name),profiles:scanned_by(full_name)";

const statIcons = {
  "Inside now": "M3 21h18M5 21V3h10v18M9 11h2m6-3 4 4-4 4m-3-4h7",
  "Scans today": "M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16",
  "Waiting for approval": "M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  "Warnings today": "m12 3 10 18H2L12 3Zm0 6v5m0 3h.01",
  "Approved vehicles":
    "m5 10 2-5h10l2 5M3 17v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5H3Zm2 0v3m14-3v3M8 13h.01m8 0h.01",
  "Blocked vehicles": "m6 6 12 12M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
};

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
function stat(href, n, label, cls = "", sub = null) {
  const tone = label === "Blocked vehicles" && n
    ? "critical"
    : label === "Approved vehicles"
    ? "positive"
    : cls;
  return h(
    "a",
    { class: `stat metric-card ${tone}`, href },
    h(
      "div",
      { class: "metric-heading" },
      h("div", { class: "l" }, label),
      h("span", { class: "metric-icon", "aria-hidden": "true" }, svgIcon(statIcons[label])),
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

/** A keyboard-accessible alternative to the visual chart. */
function chartData(rows, caption) {
  return h(
    "details",
    { class: "chart-data" },
    h("summary", {}, "View chart data"),
    h(
      "div",
      { class: "chart-data-scroll", tabindex: "0", role: "region", "aria-label": caption },
      h(
        "table",
        {},
        h("caption", {}, caption),
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            ["Date / time", "Entries", "Exits", "Total"].map((label) =>
              h("th", { scope: "col" }, label)
            ),
          ),
        ),
        h(
          "tbody",
          {},
          rows.map((row) =>
            h(
              "tr",
              {},
              h("th", { scope: "row" }, row.label),
              h("td", {}, row.in),
              h("td", {}, row.out),
              h("td", {}, row.in + row.out),
            )
          ),
        ),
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
async function fetchAll(sb, days) {
  const approvedIn = (cat) =>
    sb.from("vehicles").select("id", { count: "exact", head: true })
      .is("deleted_at", null).eq("status", "approved").eq("category", cat);
  const [stats, inside, pending, activity, hourly, e, o, v, new7, gates, states, incidents] =
    await Promise
      .all([
        sb.rpc("admin_stats", { p_days: days }),
        sb.from("v_vehicles_inside").select(
          "vehicle_id,plate,owner_name,category,gate_id,entered_at",
        )
          .order("entered_at", { ascending: true }).limit(200),
        sb.from("vehicles").select("id,plate,owner_name,category,created_at,valid_from,valid_to")
          .is("deleted_at", null).eq("status", "pending")
          .order("created_at", { ascending: true }).limit(6),
        sb.from("gate_logs").select(LOG_SELECT).is("deleted_at", null)
          .order("scanned_at", { ascending: false }).limit(8),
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
    hourly,
    categories: { employee: e.count, official: o.count, visitor: v.count },
    new7: new7.error ? null : new7.count,
    gates: new Map((gates.data ?? []).map((g) => [g.id, g.name])),
    states: states.data ?? null, // null: could not be loaded, so nothing is said about contact
    incidents: incidents.data ?? [],
  };
}

// ------------------------------------------------------------------ small building blocks
const panelIcons = {
  "Activity": "M4 19h16M7 15v-4m5 4V5m5 10v-7",
  "Today by gate": "M3 21h18M5 21V7l7-4 7 4v14M9 21V10h6v11",
  "Today by hour": "M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  "Approved vehicles": statIcons["Approved vehicles"],
  "Recent activity": "M3 12h4l3-7 4 14 3-7h4",
  "Waiting for approval": statIcons["Waiting for approval"],
  "Longest inside": "M3 21h18M5 21V3h10v18M9 11h2m6-3 4 4-4 4m-3-4h7",
  "Denied scans": "M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7l-9-4ZM9 9l6 6m0-6-6 6",
};
function panelIcon(title) {
  const key = Object.keys(panelIcons).find((key) => title.startsWith(key));
  return svgIcon(panelIcons[key] ?? "M4 19h16M7 15v-4m5 4V5m5 10v-7");
}

const panel = (cls, title, note, linkHref, linkText, ...body) => {
  const headKids = [
    h(
      "div",
      { class: "panel-title-wrap" },
      h("span", { class: "panel-heading-icon", "aria-hidden": "true" }, panelIcon(title)),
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
        svgIcon("M7 17 17 7M7 7h10v10"),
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
  return h(
    "div",
    { class: "panel-empty occupancy-empty" },
    h(
      "span",
      { class: "occupancy-empty-icon", "aria-hidden": "true" },
      svgIcon(statIcons["Approved vehicles"]),
    ),
    h(
      "div",
      { class: "occupancy-empty-copy" },
      h("h3", {}, "No vehicles inside"),
      h("p", {}, "Recorded entries will appear here until an exit is logged."),
      h(
        "a",
        { class: "btn ghost occupancy-empty-action", href: "#/logs" },
        "View Gate Logs",
        h("span", { "aria-hidden": "true" }, svgIcon("M5 12h14m-5-5 5 5-5 5")),
      ),
    ),
  );
}

const empty = (text) =>
  h(
    "div",
    { class: "panel-empty" },
    h(
      "span",
      { class: "empty-icon", "aria-hidden": "true" },
      svgIcon(
        text.includes("denied")
          ? panelIcons["Denied scans"]
          : text.includes("inside")
          ? statIcons["Approved vehicles"]
          : panelIcons["Recent activity"],
      ),
    ),
    h("span", {}, text),
  );
const emptyChart = (title, detail) =>
  h(
    "div",
    { class: "chart-empty" },
    svgIcon("M4 19h16M7 15v-4m5 4V5m5 10v-7"),
    h("strong", {}, title),
    h("span", {}, detail),
  );
const catTag = (c) => h("span", { class: `tag cat-${c}` }, c);

function skeleton() {
  return [statsGridSkeleton(6), dashboardPanelsSkeleton()];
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
    { class: "dash-btn", type: "button", title: "Refresh now" },
    svgIcon(
      "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14",
      "2",
    ),
    "Refresh",
  );
  const seg = h(
    "div",
    { class: "seg", role: "group", "aria-label": "Activity period" },
    PERIODS.map((d) =>
      h(
        "button",
        { type: "button", "data-days": d, "aria-pressed": String(d === state.days) },
        `${d} days`,
      )
    ),
  );
  const activityControls = h(
    "div",
    { class: "activity-filter" },
    h("span", {}, "Activity period"),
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
  let chartObserver;
  let shownStates = "";
  async function load() {
    if (busy) return;
    busy = true;
    const restorePeriodFocus = seg.contains(document.activeElement);
    seg.querySelectorAll("button").forEach((button) => button.disabled = true);
    refreshBtn.setAttribute("aria-busy", "true");
    try {
      const d = await fetchAll(ctx.sb, state.days);
      state.updated = new Date();
      shownStates = JSON.stringify(d.states);
      chartObserver?.disconnect();
      body.replaceChildren(...paint(d, ctx, state.days));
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
  const ok = await confirmBox({
    title: `Mark ${name} as closed?`,
    message: "Do this only when the phone there will not come back today, for example when it is " +
      "broken or its battery is empty. Scans still saved on it are not known here. If the phone " +
      "connects again, its scans are sent and the gate shows as connected.",
    okText: "Mark as closed",
  });
  if (!ok) return;
  await attempt(
    () => ctx.sb.rpc("close_gate_contact", { p_gate_id: gateId }),
    `${name} is marked as closed.`,
  );
  dispatchEvent(new CustomEvent("skpass:refresh"));
}

function paint(d, ctx, days) {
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
    { class: "actions", "aria-label": "Quick actions" },
    act(
      "#/pending",
      "M5 13l4 4L19 7",
      "Review approvals",
      s.pending ? `${s.pending} waiting` : "Queue is clear",
      s.pending > 0,
    ),
    act("#/vehicles?add=1", "M12 5v14M5 12h14", "Add a pass", "Visitor, official or employee"),
    act(
      "../scan/",
      "M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16",
      "Open scanner",
      "Guard camera view",
    ),
    act("#/logs", "M4 6h16M4 10h16M4 14h16M4 18h10", "Export logs", "CSV for any date range"),
    act(
      "#/gates",
      "M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z",
      "Manage gates",
      `${d.gates.size} gate${d.gates.size === 1 ? "" : "s"}`,
    ),
  );

  // Operational priorities first; registration totals are secondary context.
  const metricSection = (title, cls, ...cards) =>
    h(
      "section",
      { class: `metric-section ${cls}`, "aria-label": title },
      h("h2", { class: "dashboard-section-title" }, title),
      h("div", { class: "stats" }, cards),
    );
  const stats = metricSection(
    "Operations now",
    "primary-metrics",
    stat(
      "#/pending",
      s.pending,
      "Waiting for approval",
      s.pending ? "warn" : "",
      pend[0] ? ["Oldest waiting ", h("b", {}, fmtDuration(oldestPendingMs))] : "Queue is clear",
    ),
    stat(
      "#/inside",
      s.inside,
      "Inside now",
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
      s.warnings_today,
      "Warnings today",
      s.warnings_today ? "warn" : "",
      s.scans_today ? `From ${s.scans_today} scans today` : "No scans yet today",
    ),
  );
  const secondaryStats = metricSection(
    "Registration and scan totals",
    "secondary-metrics",
    stat(
      "#/logs",
      s.scans_today,
      "Scans today",
      "",
      `${daily.reduce((sum, row) => sum + row.in + row.out, 0)} movements in the last ${days} days`,
    ),
    stat(
      "#/vehicles",
      s.approved,
      "Approved vehicles",
      "",
      `${totalVehicles} current registrations`,
    ),
    stat(
      "#/vehicles",
      s.blocked,
      "Blocked vehicles",
      "",
      totalVehicles ? `${totalVehicles} current registrations` : "No vehicles registered",
    ),
  );

  // ---- what the command center must know before trusting the numbers
  const alerts = [
    ...(note ? [{ text: `Inside now: ${note}`, href: "#/inside", cta: "See who" }] : []),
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
    `Activity, last ${days} days`,
    null,
    "#/logs",
    "Open logs →",
    h(
      "div",
      { class: "totals" },
      h(
        "div",
        { class: "total-chip total-all" },
        h("span", { class: "total-dot" }),
        h("b", {}, tot.total),
        h("span", { class: "total-lbl" }, "movements"),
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
      } movements per day${
        tot.busiest
          ? ` \u00b7 Peak ${shortDay(tot.busiest.day)}: ${
            tot.busiest.in + tot.busiest.out
          } movements`
          : ""
      }`,
    ),
    tot.total ? h("div", { class: "daily-chart-slot" }, dailyChart(daily)) : emptyChart(
      "No activity in this period",
      "Entries and exits will appear here after a gate scan.",
    ),
    legend(),
    chartData(
      daily.map((row) => ({ ...row, label: row.day })),
      `Daily activity, last ${days} days`,
    ),
  );
  const gatePanel = panel(
    "span-4",
    "Today by gate",
    null,
    "#/gates",
    "Manage →",
    s.by_gate_today.length
      ? gateBars(s.by_gate_today.map((g) => {
        const row = stateByName.get(g.gate);
        return {
          ...g,
          state: gateState(row, (iso) => fmtClock(iso, ctx.tz)),
          onClose: row?.state === "no_contact" ? () => closeGate(ctx, row.gate_id, g.gate) : null,
        };
      }))
      : empty("No gates yet. Add one under Gates."),
    legend(),
  );

  // ---- hour chart
  const buckets = hourBuckets(d.hourly.data ?? [], ctx.tz, s.today);
  const peak = peakHour(buckets);
  const hourPanel = panel(
    "span-7",
    `Today by hour (${buckets.reduce((total, b) => total + b.in + b.out, 0)})`,
    peak ? `Peak ${peak.label} · ${peak.count} movements` : "No movements yet today",
    null,
    null,
    d.hourly.error ? failed("hourly activity") : peak
      ? h(
        "div",
        { class: "hour-chart-slot" },
        hourChart(buckets, { nowHour: localParts(new Date(), ctx.tz).hour, peak }),
      )
      : emptyChart("No scans today", "Hourly activity updates as vehicles enter and exit."),
    legend(),
    chartData(
      buckets.map((row, hour) => ({ ...row, label: `${String(hour).padStart(2, "0")}:00` })),
      "Today's hourly activity",
    ),
  );

  // ---- category mix
  const cats = d.categories;
  const catTotal = (cats.employee ?? 0) + (cats.official ?? 0) + (cats.visitor ?? 0);
  const catPanel = panel(
    "span-5 category-panel",
    "Approved vehicles by category",
    null,
    "#/vehicles",
    "All vehicles →",
    catTotal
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
              h("span", { class: "cat-detail" }, "Approved vehicles"),
              h("div", {
                class: "cat-progress",
                role: "meter",
                "aria-label": `${CATEGORY_LABEL[k]} share of approved vehicles`,
                "aria-valuemin": 0,
                "aria-valuemax": 100,
                "aria-valuenow": pct(cats[k] ?? 0, catTotal),
              }, h("span", { style: `width:${pct(cats[k] ?? 0, catTotal)}%` })),
              h("span", { class: "cat-context" }, `Of ${catTotal} total approved`),
            )
          ),
        ),
        h(
          "dl",
          { class: "cat-overview", "aria-label": "Registration overview" },
          h(
            "div",
            {},
            h("dt", {}, "Approved past 7 days"),
            h("dd", {}, d.new7 == null ? "—" : String(d.new7)),
          ),
          h(
            "div",
            { class: "warn" },
            h("dt", {}, "Pending review"),
            h("dd", {}, String(s.pending)),
          ),
          h(
            "div",
            { class: "blocked" },
            h("dt", {}, "Blocked vehicles"),
            h("dd", {}, String(s.blocked)),
          ),
        ),
        h(
          "div",
          { class: "cattotal" },
          h("span", {}, "Total approved"),
          h("b", {}, String(catTotal)),
        ),
      ]
      : empty("No approved vehicles yet."),
  );

  // ---- recent activity feed
  const acts = d.activity.data ?? [];
  const activityFeed = panel(
    "span-6",
    "Recent activity",
    null,
    "#/logs",
    "View all →",
    d.activity.error ? failed("recent activity") : acts.length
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
                r.warning ? h("span", { class: "tag warn" }, r.warning.replaceAll("_", " ")) : null,
              ),
              h(
                "div",
                { class: "s" },
                `${r.gates?.name ?? "(removed gate)"}${
                  r.profiles?.full_name ? ` · ${r.profiles.full_name}` : ""
                }`,
              ),
            ),
            h("div", { class: "end" }, relTime(r.scanned_at, now)),
          )
        ),
      )
      : empty("No movements recorded yet."),
  );

  // ---- longest inside
  const lon = inside.slice(0, 5);
  const insidePanel = panel(
    "span-6",
    "Longest inside",
    s.inside ? `${s.inside} vehicle${s.inside === 1 ? "" : "s"} inside now` : null,
    "#/inside",
    "Inside now →",
    d.inside.error ? failed("who is inside") : lon.length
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
      activityFeed,
      insidePanel,
    ),
    secondaryStats,
  ];
}
