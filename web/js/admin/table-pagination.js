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

export function tablePager({ page, total, onPage, label = "Records" }) {
  const info = tablePage(page, total);
  const name = `${label} pagination`;
  const nav = h("nav", { class: "pager table-pager", "aria-label": name });
  const turn = (text, step, disabled) =>
    h("button", {
      class: "btn sm ghost",
      type: "button",
      disabled,
      "data-page-step": step,
      onclick: async () => {
        const scope = nav.closest(".view") ?? nav.parentElement;
        await onPage(info.page + step);
        const updated = [...scope.querySelectorAll(".table-pager")]
          .find((el) => el.getAttribute("aria-label") === name);
        const target = updated?.querySelector(`[data-page-step="${step}"]:not(:disabled)`) ??
          updated?.querySelector("button:not(:disabled)") ??
          updated?.querySelector(".table-page-label");
        target?.focus({ preventScroll: true });
      },
    }, text);
  nav.append(
    h(
      "div",
      { class: "table-page-info" },
      h(
        "span",
        { class: "table-page-range" },
        `Showing ${info.start}\u2013${info.end} of ${total}`,
      ),
      h(
        "span",
        { class: "table-page-label vh-page-label", tabindex: -1 },
        `Page ${info.page + 1} of ${info.pages}`,
      ),
    ),
    h(
      "div",
      { class: "row-actions table-page-actions" },
      turn("Previous", -1, info.page === 0),
      turn("Next", 1, info.page + 1 >= info.pages),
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
