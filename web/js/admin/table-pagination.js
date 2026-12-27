import { h } from "./util.js";

export const TABLE_PAGE_SIZE = 10;

export function tablePage(page, total) {
  const pages = Math.max(1, Math.ceil(total / TABLE_PAGE_SIZE));
  page = Math.max(0, Math.min(Math.trunc(page) || 0, pages - 1));
  const offset = page * TABLE_PAGE_SIZE;
  return {
    page,
    pages,
    offset,
    start: total ? offset + 1 : 0,
    end: Math.min(total, offset + TABLE_PAGE_SIZE),
  };
}

function chevron(d) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (
    const [k, v] of Object.entries({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2.2",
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

/** Build a compact window of page indices (0-based) with "…" ellipses when pages > 5. */
function pageWindow(current, totalPages) {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i);
  const items = [0];
  const start = Math.max(1, Math.min(current - 1, totalPages - 4));
  const end = Math.min(totalPages - 2, Math.max(current + 1, 3));
  if (start > 1) items.push("…");
  for (let i = start; i <= end; i++) items.push(i);
  if (end < totalPages - 2) items.push("…");
  items.push(totalPages - 1);
  return items;
}

export function tablePager({ page, total, onPage, label = "Records" }) {
  const info = tablePage(page, total);
  const name = `${label} pagination`;
  const nav = h("nav", { class: "pager table-pager", "aria-label": name });

  async function goTo(targetPage, focusSelector) {
    const scope = nav.closest(".view") ?? nav.parentElement;
    await onPage(targetPage);
    const updated = [...scope.querySelectorAll(".table-pager")]
      .find((el) => el.getAttribute("aria-label") === name);
    const target = updated?.querySelector(focusSelector) ??
      updated?.querySelector("button:not(:disabled)") ??
      updated?.querySelector(".table-page-label");
    target?.focus({ preventScroll: true });
  }

  const prevBtn = h(
    "button",
    {
      class: "tp-btn tp-nav",
      type: "button",
      disabled: info.page === 0,
      "data-page-step": -1,
      "aria-label": "Previous page",
      onclick: () => goTo(info.page - 1, '[data-page-step="-1"]:not(:disabled)'),
    },
    chevron("m15 18-6-6 6-6"),
    h("span", {}, "Prev"),
  );

  const nextBtn = h(
    "button",
    {
      class: "tp-btn tp-nav",
      type: "button",
      disabled: info.page + 1 >= info.pages,
      "data-page-step": 1,
      "aria-label": "Next page",
      onclick: () => goTo(info.page + 1, '[data-page-step="1"]:not(:disabled)'),
    },
    h("span", {}, "Next"),
    chevron("m9 18 6-6-6-6"),
  );

  const numNodes = pageWindow(info.page, info.pages).map((item) => {
    if (item === "…") return h("span", { class: "tp-ellipsis", "aria-hidden": "true" }, "…");
    const isCurrent = item === info.page;
    return h(
      "button",
      {
        class: `tp-btn tp-num ${isCurrent ? "is-active" : ""}`.trim(),
        type: "button",
        "data-page-index": item,
        "aria-label": `Page ${item + 1}`,
        "aria-current": isCurrent ? "page" : null,
        onclick: () => {
          if (!isCurrent) goTo(item, `[data-page-index="${item}"]`);
        },
      },
      String(item + 1),
    );
  });

  nav.append(
    h(
      "div",
      { class: "table-page-info" },
      h(
        "span",
        { class: "table-page-range" },
        "Showing ",
        h("b", {}, `${info.start}\u2013${info.end}`),
        " of ",
        h("b", {}, String(total)),
      ),
      h(
        "span",
        { class: "table-page-label vh-page-label", tabindex: -1 },
        `Page ${info.page + 1} of ${info.pages}`,
      ),
    ),
    h(
      "div",
      { class: "table-page-actions" },
      prevBtn,
      h("div", { class: "tp-nums" }, ...numNodes),
      h(
        "span",
        { class: "tp-compact-ind", "aria-hidden": "true" },
        `${info.page + 1} / ${info.pages}`,
      ),
      nextBtn,
    ),
  );
  return nav;
}

/** Page filtered DOM rows while retaining the complete queue for totals and bulk actions. */
export function paginateTableRows(table, matching, state, label) {
  if (!table) return;
  const info = tablePage(state.page, matching.length);
  state.page = info.page;
  const visible = new Set(matching.slice(info.offset, info.offset + TABLE_PAGE_SIZE));
  for (const row of table.tBodies[0].rows) row.hidden = !visible.has(row);
  const wrap = table.closest(".tablewrap");
  wrap.querySelector(":scope > .table-pager")?.remove();
  wrap.append(tablePager({
    page: state.page,
    total: matching.length,
    label,
    onPage: (page) => {
      state.page = page;
      paginateTableRows(table, matching, state, label);
    },
  }));
}
