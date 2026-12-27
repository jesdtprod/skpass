// High-fidelity shimmer skeleton loading components for the SKPass Admin Console.
import { h } from "./util.js";

/** Shimmer helper building an animated bone element. */
export function bone(width, height, radius = 6, extraCls = "") {
  return h("div", {
    class: `sk-shimmer ${extraCls}`.trim(),
    style: `width:${width};height:${height};border-radius:${radius}px;`,
    "aria-hidden": "true",
  });
}

/** Brand-tinted lime shimmer bone. */
export function boneBrand(width, height, radius = 6, extraCls = "") {
  return h("div", {
    class: `sk-shimmer-brand ${extraCls}`.trim(),
    style: `width:${width};height:${height};border-radius:${radius}px;`,
    "aria-hidden": "true",
  });
}

/** Standard admin command header skeleton (matches .ap-head / .dash-head). */
export function headerSkeleton(
  titleWidth = "180px",
  subWidth = "340px",
  actions = [],
  { pillWidth = "112px" } = {},
) {
  return h(
    "div",
    { class: "admin-skeleton-head" },
    h(
      "div",
      { class: "admin-skeleton-head-info" },
      h(
        "div",
        { class: "admin-skeleton-title-row" },
        bone(titleWidth, "30px", 8, "admin-skeleton-title"),
        pillWidth ? bone(pillWidth, "24px", 999) : null,
      ),
      bone(subWidth, "15px", 6, "admin-skeleton-sub"),
    ),
    actions.length ? h("div", { class: "admin-skeleton-actions" }, ...actions) : null,
  );
}

/** 4- or 5-KPI cards strip skeleton used on Approvals, Vehicles, Inside, Logs, Gates, Staff, Health. */
export function kpiStripSkeleton(count = 4) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    cards.push(
      h(
        "div",
        { class: "admin-skeleton-kpi-card" },
        bone("96px", "11px", 4),
        h(
          "div",
          { class: "admin-skeleton-kpi-value-row" },
          bone("54px", "32px", 7),
          bone("88px", "12px", 4),
        ),
        bone("100%", "4px", 999),
      ),
    );
  }
  return h(
    "div",
    { class: `admin-skeleton-kpis ${count === 5 ? "is-five" : ""}`.trim() },
    ...cards,
  );
}

/** 6 stats cards grid skeleton used on Dashboard. */
export function statsGridSkeleton(count = 6) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    cards.push(
      h(
        "div",
        { class: "admin-skeleton-stat-card" },
        h(
          "div",
          { class: "admin-skeleton-stat-top" },
          bone("105px", "13px", 4),
          bone("36px", "36px", 10),
        ),
        bone("64px", "34px", 8),
        bone("130px", "12px", 4),
      ),
    );
  }
  return h("div", { class: "admin-skeleton-stats" }, ...cards);
}

/** 5 quick action cards skeleton used on Dashboard. */
export function quickActionsSkeleton(count = 5) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    cards.push(
      h(
        "div",
        { class: "admin-skeleton-quick-card" },
        bone("36px", "36px", 10),
        h(
          "div",
          { style: "flex:1;display:flex;flex-direction:column;gap:6px;min-width:0" },
          bone("92px", "13px", 4),
          bone("124px", "11px", 4),
        ),
      ),
    );
  }
  return h("div", { class: "admin-skeleton-quick" }, ...cards);
}

/** Data table skeleton matching .tablewrap + .ap-table-bar + .ap-table + .table-pager. */
export function tableSkeleton({
  cols = ["110px", "150px", "90px", "100px", "120px"],
  rows = 6,
  showBar = true,
  showPager = true,
  actions = 0,
} = {}) {
  const theadTr = h("tr");
  for (const w of cols) {
    theadTr.append(h("th", {}, bone(w, "11px", 4)));
  }
  if (actions > 0) {
    theadTr.append(h("th", { style: "text-align:right" }, bone("64px", "11px", 4)));
  }

  const tbody = h("tbody");
  for (let r = 0; r < rows; r++) {
    const tr = h("tr");
    cols.forEach((w, cIdx) => {
      if (cIdx === 0) {
        tr.append(
          h(
            "td",
            {},
            bone("92px", "15px", 5),
            h("div", { style: "height:5px" }),
            bone("68px", "11px", 4),
          ),
        );
      } else if (cIdx === 1) {
        tr.append(
          h(
            "td",
            {},
            bone("130px", "14px", 4),
            h("div", { style: "height:5px" }),
            bone("86px", "11px", 4),
          ),
        );
      } else if (cIdx === 2) {
        tr.append(h("td", {}, bone("74px", "22px", 7)));
      } else {
        tr.append(h("td", {}, bone(w, "13px", 4)));
      }
    });
    if (actions > 0) {
      const actWrap = h("div", { class: "admin-skeleton-row-actions" });
      for (let a = 0; a < actions; a++) {
        actWrap.append(bone("34px", "34px", 10));
      }
      tr.append(h("td", {}, actWrap));
    }
    tbody.append(tr);
  }

  return h(
    "div",
    { class: "admin-skeleton-tablewrap" },
    showBar
      ? h(
        "div",
        { class: "admin-skeleton-tablebar" },
        bone("148px", "14px", 5),
        bone("132px", "12px", 4),
      )
      : null,
    h(
      "div",
      { class: "admin-skeleton-table-scroll" },
      h(
        "table",
        { class: "admin-skeleton-table" },
        h("thead", {}, theadTr),
        tbody,
      ),
    ),
    showPager
      ? h(
        "div",
        { class: "admin-skeleton-pager" },
        h(
          "div",
          { style: "display:flex;align-items:center;gap:10px" },
          bone("118px", "13px", 4),
          bone("76px", "22px", 999),
        ),
        bone("178px", "38px", 11),
      )
      : null,
  );
}

/** Notification feed item skeletons for the alerts dropdown. */
export function notifFeedSkeleton(count = 3) {
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push(
      h(
        "div",
        { class: "admin-skeleton-notif-item" },
        bone("32px", "32px", 8),
        h(
          "div",
          { style: "flex:1;display:flex;flex-direction:column;gap:5px" },
          bone("140px", "13px", 4),
          bone("80px", "10px", 4),
        ),
        bone("40px", "10px", 4),
      ),
    );
  }
  return items;
}

/** Dashboard main panels skeleton (Activity chart + Today by gate). */
export function dashboardPanelsSkeleton() {
  // Activity Panel
  const activityPanel = h(
    "div",
    { class: "admin-skeleton-panel" },
    h(
      "div",
      { class: "admin-skeleton-panel-head" },
      bone("160px", "18px", 6),
      bone("32px", "32px", 9),
    ),
    // KPI summary chips
    h(
      "div",
      { style: "display:flex;flex-wrap:wrap;gap:8px;margin-bottom:6px" },
      bone("110px", "28px", 8),
      bone("60px", "28px", 8),
      bone("65px", "28px", 8),
      bone("90px", "28px", 8),
    ),
    // Chart slot simulation with 14 vertical bar slots
    h(
      "div",
      {
        style:
          "height:200px;border-radius:12px;background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.07);display:flex;align-items:flex-end;justify-content:space-between;padding:16px 20px;gap:8px",
      },
      ...Array.from({ length: 14 }).map((_, i) => bone("18px", `${30 + ((i * 17) % 110)}px`, 4)),
    ),
    // Legend
    h(
      "div",
      {
        style: "display:flex;gap:16px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.06)",
      },
      bone("90px", "12px", 4),
      bone("80px", "12px", 4),
    ),
  );

  // Today by gate Panel
  const gateRows = [];
  for (let i = 0; i < 2; i++) {
    gateRows.push(
      h(
        "div",
        {
          style:
            "padding:12px 14px;border-radius:12px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);display:flex;flex-direction:column;gap:10px",
        },
        h(
          "div",
          { style: "display:flex;justify-content:space-between;align-items:center" },
          h(
            "div",
            { style: "display:flex;align-items:center;gap:8px" },
            bone("8px", "8px", 999),
            bone(i === 0 ? "85px" : "95px", "14px", 4),
          ),
          h(
            "div",
            { style: "display:flex;gap:6px" },
            bone("42px", "18px", 6),
            bone("46px", "18px", 6),
          ),
        ),
        bone("100%", "6px", 3),
      ),
    );
  }

  const gatePanel = h(
    "div",
    { class: "admin-skeleton-panel" },
    h(
      "div",
      { class: "admin-skeleton-panel-head" },
      bone("120px", "18px", 6),
      bone("32px", "32px", 9),
    ),
    h(
      "div",
      { style: "display:flex;flex-direction:column;gap:10px;flex:1" },
      ...gateRows,
    ),
    h(
      "div",
      {
        style: "display:flex;gap:16px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.06)",
      },
      bone("90px", "12px", 4),
      bone("80px", "12px", 4),
    ),
  );

  return h("div", { class: "admin-skeleton-panels" }, activityPanel, gatePanel);
}

/** Route-specific skeleton generator. */
export function renderRouteSkeleton(routeId) {
  const root = h("div", {
    class: "admin-skeleton",
    role: "status",
    "aria-label": "Loading page content…",
  });

  switch (routeId) {
    case "dashboard": {
      root.append(
        headerSkeleton(
          "185px",
          "360px",
          [
            bone("132px", "36px", 10),
            bone("96px", "36px", 10),
          ],
          { pillWidth: "74px" },
        ),
        statsGridSkeleton(6),
        quickActionsSkeleton(5),
        dashboardPanelsSkeleton(),
        h(
          "div",
          { class: "admin-skeleton-panels is-equal" },
          tableSkeleton({ cols: ["90px", "120px", "95px", "75px"], rows: 4, showPager: true }),
          tableSkeleton({
            cols: ["90px", "130px", "95px"],
            rows: 4,
            showPager: true,
            actions: 1,
          }),
        ),
      );
      break;
    }

    case "pending": {
      root.append(
        headerSkeleton(
          "150px",
          "340px",
          [
            bone("128px", "36px", 10),
            boneBrand("132px", "36px", 10),
          ],
          { pillWidth: "152px" },
        ),
        kpiStripSkeleton(4),
        h(
          "div",
          { class: "admin-skeleton-toolbar" },
          bone("260px", "44px", 11, "admin-skeleton-input"),
          bone("380px", "44px", 11),
        ),
        tableSkeleton({
          cols: ["95px", "145px", "80px", "78px", "125px", "105px"],
          rows: 6,
          actions: 3,
        }),
      );
      break;
    }

    case "vehicles": {
      root.append(
        headerSkeleton(
          "140px",
          "360px",
          [
            bone("110px", "36px", 10),
            boneBrand("115px", "36px", 10),
          ],
          { pillWidth: "118px" },
        ),
        kpiStripSkeleton(4),
        h(
          "div",
          { class: "admin-skeleton-toolbar" },
          bone("260px", "44px", 11, "admin-skeleton-input"),
          bone("156px", "44px", 11),
          bone("340px", "44px", 11),
        ),
        tableSkeleton({
          cols: ["100px", "160px", "90px", "90px", "120px", "110px"],
          rows: 6,
          actions: 1,
        }),
      );
      break;
    }

    case "inside": {
      root.append(
        headerSkeleton(
          "150px",
          "360px",
          [
            bone("95px", "36px", 10),
            boneBrand("135px", "36px", 10),
          ],
          { pillWidth: "112px" },
        ),
        kpiStripSkeleton(4),
        h(
          "div",
          { class: "admin-skeleton-toolbar" },
          bone("260px", "44px", 11, "admin-skeleton-input"),
          bone("156px", "44px", 11),
          bone("340px", "44px", 11),
        ),
        tableSkeleton({
          cols: ["100px", "150px", "85px", "110px", "115px", "80px"],
          rows: 6,
          actions: 1,
        }),
      );
      break;
    }

    case "logs": {
      root.append(
        headerSkeleton(
          "110px",
          "360px",
          [
            bone("95px", "36px", 10),
            boneBrand("120px", "36px", 10),
          ],
          { pillWidth: "120px" },
        ),
        kpiStripSkeleton(4),
        h(
          "div",
          { style: "display:flex;align-items:center;gap:10px" },
          bone("272px", "44px", 11),
        ),
        h(
          "div",
          { class: "admin-skeleton-toolbar" },
          bone("220px", "44px", 11, "admin-skeleton-input"),
          bone("140px", "44px", 11),
          bone("140px", "44px", 11),
          bone("140px", "44px", 11),
          bone("130px", "44px", 11),
        ),
        tableSkeleton({
          cols: ["115px", "95px", "130px", "80px", "65px", "85px", "105px", "105px"],
          rows: 8,
        }),
      );
      break;
    }

    case "gates": {
      root.append(
        headerSkeleton(
          "120px",
          "360px",
          [
            bone("95px", "36px", 10),
            boneBrand("115px", "36px", 10),
          ],
          { pillWidth: "110px" },
        ),
        kpiStripSkeleton(4),
        h(
          "div",
          { class: "admin-skeleton-toolbar" },
          bone("260px", "44px", 11, "admin-skeleton-input"),
          bone("340px", "44px", 11),
        ),
        tableSkeleton({
          cols: ["160px", "80px", "120px", "150px", "80px"],
          rows: 4,
          actions: 3,
        }),
      );
      break;
    }

    case "staff": {
      root.append(
        headerSkeleton(
          "120px",
          "360px",
          [
            bone("95px", "36px", 10),
            boneBrand("115px", "36px", 10),
          ],
          { pillWidth: "110px" },
        ),
        kpiStripSkeleton(4),
        h(
          "div",
          { class: "admin-skeleton-toolbar" },
          bone("260px", "44px", 11, "admin-skeleton-input"),
          bone("320px", "44px", 11),
        ),
        tableSkeleton({
          cols: ["165px", "90px", "145px", "80px", "110px"],
          rows: 5,
          actions: 3,
        }),
      );
      break;
    }

    case "health": {
      root.append(
        headerSkeleton(
          "170px",
          "360px",
          [
            bone("95px", "36px", 10),
            bone("110px", "36px", 10),
          ],
          { pillWidth: "118px" },
        ),
        kpiStripSkeleton(5),
        tableSkeleton({
          cols: ["120px", "90px", "260px", "120px"],
          rows: 5,
        }),
      );
      break;
    }

    case "settings": {
      const settingsCard = () =>
        h(
          "div",
          { class: "admin-skeleton-settings-card" },
          bone("160px", "16px", 5),
          bone("240px", "12px", 4),
          bone("100%", "44px", 11),
          bone("100%", "44px", 11),
        );
      const wideSettingsCard = () =>
        h(
          "div",
          { class: "admin-skeleton-settings-card is-wide" },
          bone("210px", "16px", 5),
          bone("300px", "12px", 4),
          h(
            "div",
            { class: "admin-skeleton-settings-row" },
            bone("100%", "44px", 11),
            bone("100%", "44px", 11),
            bone("100%", "44px", 11),
          ),
        );
      const accessPoliciesCard = () =>
        h(
          "div",
          { class: "admin-skeleton-settings-card is-wide" },
          bone("230px", "16px", 5),
          bone("340px", "12px", 4),
          h(
            "div",
            { class: "admin-skeleton-settings-row" },
            bone("100%", "148px", 14),
            bone("100%", "148px", 14),
            bone("100%", "148px", 14),
          ),
        );
      root.append(
        headerSkeleton(
          "130px",
          "360px",
          [
            bone("90px", "36px", 10),
            boneBrand("130px", "36px", 10),
          ],
          { pillWidth: "114px" },
        ),
        h(
          "div",
          { class: "admin-skeleton-settings-grid" },
          settingsCard(),
          settingsCard(),
          wideSettingsCard(),
          accessPoliciesCard(),
        ),
      );
      break;
    }

    default: {
      root.append(
        headerSkeleton("160px", "300px"),
        tableSkeleton({ cols: ["100px", "140px", "90px", "120px"], rows: 6 }),
      );
      break;
    }
  }

  return root;
}
