// Modal dialogs: form dialog (with smooth dropdown & custom calendar), confirm box, and pickers.
import { h } from "./util.js";

function dlgIcon(paths, strokeWidth = "1.9") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (
    const [key, value] of Object.entries({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": strokeWidth,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    })
  ) svg.setAttribute(key, value);
  for (const d of Array.isArray(paths) ? paths : [paths]) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const ICONS = {
  danger: [
    "M12 9v4",
    "M12 17h.01",
    "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z",
  ],
  form: ["M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"],
  plus: ["M12 5v14", "M5 12h14"],
  pass: [
    "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
    "M7 9h4v4H7V9Z",
    "M14 10h3",
    "M14 14h3",
  ],
  pick: ["M9 11l3 3L22 4", "M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"],
  confirm: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "m9 12 2 2 4-4"],
  trash: [
    "M3 6h18",
    "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6",
    "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2",
    "M10 11v6",
    "M14 11v6",
  ],
  refresh: [
    "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",
    "M3 3v5h5",
    "M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16",
    "M16 16h5v5",
  ],
  chevron: ["m6 9 6 6 6-6"],
  check: ["M20 6 9 17l-5-5"],
  calendar: [
    "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z",
    "M8 2v4",
    "M16 2v4",
    "M3 10h18",
  ],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"],
  search: ["M21 21l-5-5", "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0"],
  close: ["M18 6 6 18", "M6 6l12 12"],
};

function dlgHeader({ title, eyebrow, danger = false, kind = "confirm", onClose }) {
  const iconPaths = danger ? ICONS.danger : (ICONS[kind] ?? ICONS.confirm);
  return h(
    "div",
    { class: "dlg-top" },
    h(
      "div",
      { class: "dlg-top-info" },
      h("span", { class: `dlg-icon ${danger ? "is-danger" : ""}`.trim() }, dlgIcon(iconPaths)),
      h(
        "div",
        { class: "dlg-top-copy" },
        h("span", { class: "dlg-eyebrow" }, eyebrow),
        h("h2", {}, title),
      ),
    ),
    h(
      "button",
      {
        class: "dlg-x",
        type: "button",
        "aria-label": "Close dialog",
        onclick: onClose,
      },
      dlgIcon(ICONS.close, "2"),
    ),
  );
}

/** Position a fixed popover anchored to a trigger, flipping upward when space below is tight. */
function placePopover(trigger, popover, { matchWidth = true, width = 296 } = {}) {
  const rect = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const viewLeft = viewport?.offsetLeft || 0, viewTop = viewport?.offsetTop || 0;
  const viewWidth = viewport?.width || window.innerWidth,
    viewHeight = viewport?.height || window.innerHeight;
  const margin = 12, gap = 6;
  const availableHeight = Math.max(1, viewHeight - margin * 2);
  const popWidth = Math.min(matchWidth ? rect.width : width, Math.max(1, viewWidth - margin * 2));
  popover.style.width = `${popWidth}px`;
  popover.style.maxWidth = `${Math.max(1, viewWidth - margin * 2)}px`;
  popover.style.left = `${
    Math.max(viewLeft + margin, Math.min(rect.left, viewLeft + viewWidth - margin - popWidth))
  }px`;
  // Measure the complete panel after setting its width; a datetime calendar is taller than a date calendar.
  popover.style.removeProperty("max-height");
  const naturalHeight = popover.offsetHeight || 260;
  const height = Math.min(naturalHeight, availableHeight);
  const below = Math.max(0, viewTop + viewHeight - margin - rect.bottom - gap);
  const above = Math.max(0, rect.top - viewTop - margin - gap);
  const openUp = naturalHeight > below && (naturalHeight <= above || above > below);
  const desiredTop = openUp ? rect.top - gap - height : rect.bottom + gap;
  const top = Math.max(
    viewTop + margin,
    Math.min(desiredTop, viewTop + viewHeight - margin - height),
  );
  popover.classList.toggle("is-above", openUp);
  popover.style.top = `${top}px`;
  popover.style.bottom = "auto";
  popover.style.maxHeight = `${availableHeight}px`;
}

/** Smooth custom dropdown bound to a hidden native <select> so form values stay standard. */
function createDlgDropdown(select, field, scopeEl = document, onCleanup = () => {}) {
  const wrap = h("div", {
    class: `dlg-select-wrap ${field.fullWidth ? "is-full" : ""}`.trim(),
    style: field.minWidth ? `min-width:${field.minWidth}px;` : null,
  });
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

  const valueText = h("span", { class: "dlg-select-value" });
  const trigger = h(
    "button",
    {
      class: "dlg-select-trigger",
      type: "button",
      id: field.triggerId ?? (field.name ? `f-${field.name}-trigger` : null),
      "aria-label": field.ariaLabel ?? null,
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
    },
    valueText,
    h("span", { class: "dlg-select-chevron" }, dlgIcon(ICONS.chevron, "2")),
  );

  const menu = h("div", {
    class: "dlg-select-menu",
    role: "listbox",
    "aria-label": field.label ?? field.ariaLabel ?? "Options",
    hidden: true,
  });

  let opts = [];
  let itemBtns = [];
  let openState = false;
  let activeIdx = 0;

  function readOpts() {
    if (field.options?.length) return field.options;
    return [...select.options].map((o) => ({
      value: o.value,
      label: o.textContent ?? "",
      desc: o.dataset?.desc ?? "",
    }));
  }

  function syncDisplay() {
    const idx = Math.max(
      0,
      opts.findIndex((o) => String(o.value) === String(select.value)),
    );
    const current = opts[idx];
    valueText.textContent = current ? current.label : (field.placeholder ?? "Select option");
    valueText.classList.toggle("is-placeholder", !current);
    itemBtns.forEach((btn, i) => {
      const selected = i === idx;
      btn.setAttribute("aria-selected", String(selected));
      btn.classList.toggle("is-selected", selected);
    });
    activeIdx = idx;
  }

  function closeMenu(restoreFocus = false) {
    if (!openState) return;
    openState = false;
    trigger.setAttribute("aria-expanded", "false");
    menu.classList.remove("is-open");
    menu.hidden = true;
    if (restoreFocus) trigger.focus();
  }

  function openMenu() {
    if (openState) return;
    scopeEl.dispatchEvent(new CustomEvent("dlg:close-popovers", { detail: { except: menu } }));
    openState = true;
    menu.hidden = false;
    placePopover(trigger, menu, { matchWidth: true });
    placePopover(trigger, menu, { matchWidth: true });
    requestAnimationFrame(() => menu.classList.add("is-open"));
    trigger.setAttribute("aria-expanded", "true");
    itemBtns[activeIdx]?.scrollIntoView({ block: "nearest" });
    itemBtns[activeIdx]?.focus();
  }

  function choose(index) {
    const o = opts[index];
    if (!o) return;
    select.value = String(o.value);
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
    syncDisplay();
    closeMenu(true);
  }

  function syncOptions() {
    opts = readOpts();
    itemBtns = [];
    menu.replaceChildren();
    opts.forEach((o, idx) => {
      const item = h(
        "button",
        {
          class: "dlg-select-option",
          type: "button",
          role: "option",
          tabindex: "-1",
          "aria-selected": "false",
          onclick: () => choose(idx),
        },
        h(
          "span",
          { class: "dlg-select-opt-copy" },
          h("span", { class: "dlg-select-opt-label" }, o.label),
          o.desc ? h("span", { class: "dlg-select-opt-desc" }, o.desc) : null,
        ),
        h("span", { class: "dlg-select-check" }, dlgIcon(ICONS.check, "2.2")),
      );
      item.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          activeIdx = (idx + 1) % itemBtns.length;
          itemBtns[activeIdx].focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          activeIdx = (idx - 1 + itemBtns.length) % itemBtns.length;
          itemBtns[activeIdx].focus();
        } else if (e.key === "Home") {
          e.preventDefault();
          activeIdx = 0;
          itemBtns[activeIdx].focus();
        } else if (e.key === "End") {
          e.preventDefault();
          activeIdx = itemBtns.length - 1;
          itemBtns[activeIdx].focus();
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          choose(idx);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeMenu(true);
        } else if (e.key === "Tab") {
          closeMenu(false);
        }
      });
      itemBtns.push(item);
      menu.append(item);
    });
    syncDisplay();
  }

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (openState) closeMenu(true);
    else openMenu();
  });
  trigger.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openMenu();
    }
  });

  const onCloseAll = (e) => {
    if (e.detail?.except !== menu) closeMenu(false);
  };
  const onDocClick = (e) => {
    if (openState && !wrap.contains(e.target) && !menu.contains(e.target)) closeMenu(false);
  };
  const onReposition = () => {
    if (openState) {
      if (!wrap.isConnected) return closeMenu(false);
      placePopover(trigger, menu, { matchWidth: true });
    }
  };
  const onScrollClose = () => {
    if (openState) closeMenu(false);
  };
  scopeEl.addEventListener("dlg:close-popovers", onCloseAll);
  scopeEl.addEventListener("dlg:reposition-popovers", onReposition);
  scopeEl.addEventListener("click", onDocClick);
  window.addEventListener("resize", onReposition);
  window.visualViewport?.addEventListener("resize", onReposition);
  window.visualViewport?.addEventListener("scroll", onReposition);
  if (scopeEl === document) window.addEventListener("scroll", onScrollClose, { passive: true });
  onCleanup(() => {
    scopeEl.removeEventListener("dlg:close-popovers", onCloseAll);
    scopeEl.removeEventListener("dlg:reposition-popovers", onReposition);
    scopeEl.removeEventListener("click", onDocClick);
    window.removeEventListener("resize", onReposition);
    window.visualViewport?.removeEventListener("resize", onReposition);
    window.visualViewport?.removeEventListener("scroll", onReposition);
    if (scopeEl === document) window.removeEventListener("scroll", onScrollClose);
  });

  select.addEventListener("change", syncDisplay);
  syncOptions();
  wrap.append(select, trigger, menu);
  return { node: wrap, focusEl: trigger, close: closeMenu, syncOptions, syncDisplay };
}

/** Custom obsidian calendar (+ optional time) picker bound to native date / datetime-local. */
function createDlgCalendar(input, field, scopeEl = document, onCleanup = () => {}) {
  const includeTime = input.type === "datetime-local" || field.type === "datetime-local";
  const wrap = h("div", { class: "dlg-date-wrap" });
  input.hidden = true;
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");

  const pad2 = (n) => String(n).padStart(2, "0");
  const toIso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const parseIso = (v) => new Date(`${String(v).slice(0, 10)}T12:00:00`);
  const clockNow = () => {
    const now = new Date();
    if (!field.timeZone) return { date: toIso(now), h24: now.getHours(), min: now.getMinutes() };
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: field.timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now).map((p) => [p.type, p.value]),
    );
    return { date: `${p.year}-${p.month}-${p.day}`, h24: Number(p.hour), min: Number(p.minute) };
  };
  const defaultTime = () => {
    const nm = String(field.name ?? "").toLowerCase();
    if (nm.includes("until") || nm.includes("to") || nm.includes("end")) {
      return { h24: 23, min: 59 };
    }
    const now = clockNow();
    return { h24: now.h24, min: now.min };
  };
  const splitValue = (raw) => {
    const s = String(raw ?? "").trim();
    if (!s) return { date: "", ...defaultTime() };
    const [dPart, tPart] = s.split("T");
    if (!tPart) return { date: dPart.slice(0, 10), ...defaultTime() };
    const [hh, mm] = tPart.split(":").map((x) => Number(x));
    return {
      date: dPart.slice(0, 10),
      h24: Number.isFinite(hh) ? Math.max(0, Math.min(23, hh)) : 0,
      min: Number.isFinite(mm) ? Math.max(0, Math.min(59, mm)) : 0,
    };
  };
  const fmtReadable = (raw) => {
    const { date, h24, min } = splitValue(raw);
    if (!date) return "";
    const dateTxt = parseIso(date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    if (!includeTime) return dateTxt;
    const ampm = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 || 12;
    return `${dateTxt} · ${h12}:${pad2(min)} ${ampm}`;
  };

  const valueText = h("span", { class: "dlg-date-value" });
  const trigger = h(
    "button",
    {
      class: "dlg-date-trigger",
      type: "button",
      id: field.triggerId ?? (field.name ? `f-${field.name}-trigger` : null),
      "aria-label": field.ariaLabel ?? null,
      "aria-haspopup": "dialog",
      "aria-expanded": "false",
    },
    h("span", { class: "dlg-date-icon" }, dlgIcon(ICONS.calendar, "1.8")),
    field.prefix ? h("span", { class: "dlg-date-prefix" }, field.prefix) : null,
    valueText,
    h("span", { class: "dlg-select-chevron" }, dlgIcon(ICONS.chevron, "2")),
  );

  const panelEl = h("div", {
    class: `dlg-cal-panel ${includeTime ? "has-time" : ""}`.trim(),
    role: "dialog",
    "aria-label": `${field.label ?? field.prefix ?? "Date"} calendar`,
    hidden: true,
  });

  let openState = false;
  let viewMonth = parseIso(clockNow().date);
  let focusIso = "";
  let draft = splitValue(input.value);

  const minDatePart = () => (input.min ? String(input.min).slice(0, 10) : "");
  const maxDatePart = () => (input.max ? String(input.max).slice(0, 10) : "");
  function isAllowed(iso) {
    const min = minDatePart();
    const max = maxDatePart();
    return (!min || iso >= min) && (!max || iso <= max);
  }

  function syncDisplay() {
    draft = splitValue(input.value);
    if (input.value) {
      valueText.textContent = fmtReadable(input.value);
      valueText.classList.remove("is-placeholder");
    } else {
      valueText.textContent = field.placeholder ??
        (includeTime ? "Select date & time" : "Select date");
      valueText.classList.add("is-placeholder");
    }
  }

  function closeCal(restoreFocus = false) {
    if (!openState) return;
    openState = false;
    trigger.setAttribute("aria-expanded", "false");
    panelEl.classList.remove("is-open");
    panelEl.hidden = true;
    if (restoreFocus) trigger.focus();
  }

  function commitValue(
    dateIso,
    h24 = draft.h24,
    min = draft.min,
    shouldClose = !includeTime,
    redraw = true,
  ) {
    if (!dateIso) {
      input.value = "";
    } else if (includeTime) {
      input.value = `${dateIso}T${pad2(h24)}:${pad2(min)}`;
    } else {
      input.value = dateIso;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    syncDisplay();
    if (shouldClose) closeCal(true);
    else if (openState && redraw) {
      if (dateIso) focusIso = dateIso;
      renderCalendar(true);
    } else if (openState) {
      const hour = panelEl.querySelector('[aria-label="Hour"]'),
        minute = panelEl.querySelector('[aria-label="Minute"]');
      if (hour) hour.value = pad2(draft.h24 % 12 || 12);
      if (minute) minute.value = pad2(draft.min);
      panelEl.querySelectorAll(".dlg-time-ampm button").forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String((button.textContent === "PM") === (draft.h24 >= 12)),
        )
      );
      panelEl.querySelectorAll(".dlg-cal-day").forEach((button) => {
        const selected = button.dataset.date === draft.date;
        button.classList.toggle("is-selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
    }
  }

  function renderCalendar(focusDay = false) {
    panelEl.replaceChildren();
    const year = viewMonth.getFullYear();
    const monthIdx = viewMonth.getMonth();
    const title = h(
      "strong",
      { class: "dlg-cal-title", "aria-live": "polite" },
      viewMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    );
    const makeNav = (offset, label, path) => {
      const nextMonth = new Date(year, monthIdx + offset, 1);
      const endOfNext = toIso(new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0));
      const minD = minDatePart();
      const maxD = maxDatePart();
      const disabled = (minD && endOfNext < minD) || (maxD && toIso(nextMonth) > maxD);
      return h(
        "button",
        {
          class: "dlg-cal-nav",
          type: "button",
          "aria-label": label,
          disabled,
          onclick: (e) => {
            e.stopPropagation();
            viewMonth = nextMonth;
            renderCalendar(false);
            panelEl.querySelector(`.dlg-cal-nav[aria-label="${label}"]`)?.focus({
              preventScroll: true,
            });
          },
        },
        dlgIcon(path, "2.1"),
      );
    };

    panelEl.append(
      h(
        "div",
        { class: "dlg-cal-head" },
        title,
        h(
          "div",
          { class: "dlg-cal-navs" },
          makeNav(-1, "Previous month", ["m15 18-6-6 6-6"]),
          makeNav(1, "Next month", ["m9 18 6-6-6-6"]),
        ),
      ),
    );

    const grid = h("div", { class: "dlg-cal-grid" });
    for (const d of ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]) {
      grid.append(h("span", { class: "dlg-cal-dow" }, d));
    }
    const firstDow = new Date(year, monthIdx, 1).getDay();
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    for (let i = 0; i < firstDow; i++) grid.append(h("span", { class: "dlg-cal-blank" }));

    const todayIso = clockNow().date;
    const selectedDate = draft.date;
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, monthIdx, day);
      const iso = toIso(d);
      const allowed = isAllowed(iso);
      const selected = iso === selectedDate;
      const cell = h(
        "button",
        {
          class: `dlg-cal-day ${selected ? "is-selected" : ""}`.trim(),
          type: "button",
          "data-date": iso,
          disabled: !allowed,
          "aria-label": d.toLocaleDateString("en-US", { dateStyle: "full" }),
          "aria-current": iso === todayIso ? "date" : null,
          "aria-pressed": selected ? "true" : null,
          onclick: (e) => {
            e.stopPropagation();
            commitValue(iso, draft.h24, draft.min, !includeTime);
          },
        },
        String(day),
      );
      cell.addEventListener("keydown", (e) => {
        const shift = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (shift != null) {
          e.preventDefault();
          const next = new Date(year, monthIdx, day + shift);
          const nextIso = toIso(next);
          if (!isAllowed(nextIso)) return;
          viewMonth = next;
          focusIso = nextIso;
          renderCalendar(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeCal(true);
        }
      });
      grid.append(cell);
    }
    panelEl.append(grid);

    if (includeTime) {
      const ensureDate = () =>
        draft.date || (isAllowed(todayIso) ? todayIso : minDatePart() || todayIso);
      const isPm = draft.h24 >= 12;
      const h12 = draft.h24 % 12 || 12;
      const setHour12 = (nextH12) => {
        const wrapped = ((nextH12 - 1) % 12 + 12) % 12 + 1;
        const h24 = (wrapped % 12) + (draft.h24 >= 12 ? 12 : 0);
        commitValue(ensureDate(), h24, draft.min, false, false);
      };
      const setMinute = (nextMin) => {
        const wrapped = (nextMin % 60 + 60) % 60;
        commitValue(ensureDate(), draft.h24, wrapped, false, false);
      };
      const setPeriod = (pm) => {
        if (pm === (draft.h24 >= 12) && draft.date) return;
        const h24 = (draft.h24 % 12) + (pm ? 12 : 0);
        commitValue(ensureDate(), h24, draft.min, false, false);
      };

      const hourInput = h("input", {
        class: "dlg-time-num",
        type: "text",
        inputmode: "numeric",
        maxlength: "2",
        value: pad2(h12),
        "aria-label": "Hour",
      });
      hourInput.addEventListener("change", () => {
        const n = Number(hourInput.value.replace(/\D/g, ""));
        if (n >= 1 && n <= 12) setHour12(n);
        else hourInput.value = pad2(draft.h24 % 12 || 12);
      });

      const minInput = h("input", {
        class: "dlg-time-num",
        type: "text",
        inputmode: "numeric",
        maxlength: "2",
        value: pad2(draft.min),
        "aria-label": "Minute",
      });
      minInput.addEventListener("change", () => {
        const n = Number(minInput.value.replace(/\D/g, ""));
        if (n >= 0 && n <= 59) setMinute(n);
        else minInput.value = pad2(draft.min);
      });

      const stepper = (inputEl, onDec, onInc, label) =>
        h(
          "div",
          { class: "dlg-time-step" },
          h(
            "button",
            {
              class: "dlg-time-step-btn",
              type: "button",
              "aria-label": `Decrease ${label}`,
              onclick: (e) => {
                e.stopPropagation();
                onDec();
              },
            },
            "−",
          ),
          inputEl,
          h(
            "button",
            {
              class: "dlg-time-step-btn",
              type: "button",
              "aria-label": `Increase ${label}`,
              onclick: (e) => {
                e.stopPropagation();
                onInc();
              },
            },
            "+",
          ),
        );

      panelEl.append(
        h(
          "div",
          { class: "dlg-cal-time" },
          h(
            "span",
            { class: "dlg-cal-time-label" },
            dlgIcon(ICONS.clock, "1.9"),
            "Time",
          ),
          h(
            "div",
            { class: "dlg-cal-time-controls" },
            stepper(
              hourInput,
              () => setHour12((draft.h24 % 12 || 12) - 1),
              () => setHour12((draft.h24 % 12 || 12) + 1),
              "hour",
            ),
            h("span", { class: "dlg-time-colon", "aria-hidden": "true" }, ":"),
            stepper(
              minInput,
              () => setMinute(draft.min - 5),
              () => setMinute(draft.min + 5),
              "minute",
            ),
            h(
              "div",
              { class: "dlg-time-ampm", role: "group", "aria-label": "AM or PM" },
              h(
                "button",
                {
                  type: "button",
                  "aria-pressed": String(!isPm),
                  onclick: (e) => {
                    e.stopPropagation();
                    setPeriod(false);
                  },
                },
                "AM",
              ),
              h(
                "button",
                {
                  type: "button",
                  "aria-pressed": String(isPm),
                  onclick: (e) => {
                    e.stopPropagation();
                    setPeriod(true);
                  },
                },
                "PM",
              ),
            ),
          ),
        ),
      );
    }

    const foot = h("div", { class: "dlg-cal-foot" });
    if (!field.required && input.value) {
      foot.append(
        h(
          "button",
          {
            class: "dlg-cal-action",
            type: "button",
            onclick: (e) => {
              e.stopPropagation();
              commitValue("", 0, 0, true);
            },
          },
          "Clear",
        ),
      );
    } else {
      foot.append(h("span"));
    }
    const footRight = h("div", { class: "dlg-cal-foot-end" });
    if (isAllowed(todayIso)) {
      footRight.append(
        h(
          "button",
          {
            class: "dlg-cal-action is-today",
            type: "button",
            onclick: (e) => {
              e.stopPropagation();
              const now = clockNow();
              if (!isAllowed(now.date)) return;
              viewMonth = parseIso(now.date);
              commitValue(now.date, now.h24, now.min, !includeTime);
            },
          },
          includeTime ? "Now" : "Today",
        ),
      );
    }
    if (includeTime) {
      footRight.append(
        h(
          "button",
          {
            class: "dlg-cal-done",
            type: "button",
            onclick: (e) => {
              e.stopPropagation();
              if (!draft.date && isAllowed(todayIso)) {
                commitValue(todayIso, draft.h24, draft.min, true);
              } else {
                closeCal(true);
              }
            },
          },
          "Done",
        ),
      );
    }
    foot.append(footRight);
    panelEl.append(foot);

    if (openState) {
      placePopover(trigger, panelEl, { matchWidth: false, width: includeTime ? 324 : 296 });
    }
    if (focusDay) {
      (panelEl.querySelector(`[data-date="${focusIso}"]`) ||
        grid.querySelector("button:not(:disabled)"))?.focus({ preventScroll: true });
    }
  }

  function openCal() {
    if (openState) return;
    scopeEl.dispatchEvent(new CustomEvent("dlg:close-popovers", { detail: { except: panelEl } }));
    draft = splitValue(input.value);
    const todayIso = clockNow().date;
    const minD = minDatePart();
    const initial = draft.date || (minD && todayIso < minD ? minD : todayIso);
    viewMonth = parseIso(initial);
    focusIso = initial;
    openState = true;
    panelEl.hidden = false;
    renderCalendar(false);
    requestAnimationFrame(() => panelEl.classList.add("is-open"));
    trigger.setAttribute("aria-expanded", "true");
    renderCalendar(true);
  }

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (openState) closeCal(true);
    else openCal();
  });

  const onCloseAll = (e) => {
    if (e.detail?.except !== panelEl) closeCal(false);
  };
  const onDocClick = (e) => {
    if (openState && !wrap.contains(e.target) && !panelEl.contains(e.target)) closeCal(false);
  };
  const onReposition = (event) => {
    if (event?.target instanceof Element && panelEl.contains(event.target)) return;
    if (openState) {
      if (!wrap.isConnected) return closeCal(false);
      placePopover(trigger, panelEl, { matchWidth: false, width: includeTime ? 324 : 296 });
    }
  };
  const onScrollClose = () => {
    if (openState) closeCal(false);
  };
  panelEl.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeCal(true);
    }
  });
  scopeEl.addEventListener("dlg:close-popovers", onCloseAll);
  scopeEl.addEventListener("dlg:reposition-popovers", onReposition);
  scopeEl.addEventListener("click", onDocClick);
  window.addEventListener("resize", onReposition);
  window.visualViewport?.addEventListener("resize", onReposition);
  window.visualViewport?.addEventListener("scroll", onReposition);
  if (scopeEl === document) window.addEventListener("scroll", onScrollClose, { passive: true });
  onCleanup(() => {
    scopeEl.removeEventListener("dlg:close-popovers", onCloseAll);
    scopeEl.removeEventListener("dlg:reposition-popovers", onReposition);
    scopeEl.removeEventListener("click", onDocClick);
    window.removeEventListener("resize", onReposition);
    window.visualViewport?.removeEventListener("resize", onReposition);
    window.visualViewport?.removeEventListener("scroll", onReposition);
    if (scopeEl === document) window.removeEventListener("scroll", onScrollClose);
  });

  input.addEventListener("change", syncDisplay);
  syncDisplay();
  wrap.append(input, trigger, panelEl);
  return { node: wrap, focusEl: trigger, close: closeCal, syncDisplay };
}

/** Reuse the smooth obsidian dropdown on any admin page (filter bars, settings, etc.). */
export function enhanceSelect(select, opts = {}) {
  return createDlgDropdown(select, opts, document);
}

/** Reuse the custom obsidian calendar picker on any admin page (Logs, Incidents, etc.). */
export function enhanceDate(input, opts = {}) {
  return createDlgCalendar(input, opts, document);
}

function open(dlg) {
  document.body.append(dlg);
  dlg.showModal();
  return new Promise((resolve) =>
    dlg.addEventListener("close", () => {
      dlg.remove();
      resolve(dlg.returnValue);
    })
  );
}

/**
 * Ask for form input.
 * fields: [{ name, label, type, required, value, options, hint, min, max, maxlength, minlength,
 *   autocomplete, placeholder, span, uppercase, presets } | { section, note }]
 * Optional: eyebrow, icon, size ("wide"), columns (2), backText, onSubmit(values) -> Promise<boolean|any>.
 * Resolves to an object of values (or onSubmit's truthy return value), or null if cancelled.
 */
export async function ask({
  title,
  eyebrow,
  icon = "form",
  intro,
  fields = [],
  okText = "Save",
  backText = "",
  danger = false,
  size = "",
  columns = 1,
  onSubmit = null,
}) {
  const formId = `dlg-form-${Math.random().toString(36).slice(2, 8)}`;
  const form = h("form", {
    id: formId,
    method: "dialog",
    class: `dlg-form ${columns === 2 ? "is-two-col" : ""}`.trim(),
    novalidate: true,
  });
  const err = h("p", { class: "field-error", role: "alert", hidden: true });
  const dlg = h("dialog", {
    class: `dlg ${size === "wide" ? "is-wide" : ""} ${danger ? "is-danger" : ""}`.trim(),
  });

  const cleanups = [];
  const onCleanup = (fn) => cleanups.push(fn);
  const inputs = {};
  const focusables = {};
  const realFields = [];

  for (const f of fields) {
    if (f.section) {
      form.append(
        h(
          "div",
          { class: "dlg-section-head" },
          h("span", {}, f.section),
          f.note ? h("small", {}, f.note) : null,
        ),
      );
      continue;
    }
    realFields.push(f);
    let input;
    let controlNode;
    let focusTarget;

    if (f.type === "select") {
      input = h(
        "select",
        { name: f.name, id: `f-${f.name}` },
        f.options.map((o) =>
          h("option", { value: o.value, selected: String(o.value) === String(f.value) }, o.label)
        ),
      );
      const dd = createDlgDropdown(input, f, dlg, onCleanup);
      controlNode = dd.node;
      focusTarget = dd.focusEl;
    } else if (f.type === "date" || f.type === "datetime-local") {
      input = h("input", { name: f.name, id: `f-${f.name}`, type: f.type });
      if (f.value != null) input.value = f.value;
      if (f.min) input.min = f.min;
      if (f.max) input.max = f.max;
      const cal = createDlgCalendar(input, f, dlg, onCleanup);
      controlNode = cal.node;
      focusTarget = cal.focusEl;
    } else if (f.type === "textarea") {
      input = h("textarea", { name: f.name, id: `f-${f.name}`, rows: 3 }, f.value ?? "");
      controlNode = input;
      focusTarget = input;
    } else {
      input = h("input", {
        name: f.name,
        id: `f-${f.name}`,
        type: f.type ?? "text",
        class: f.uppercase ? "is-upper" : "",
      });
      if (f.value != null) input.value = f.value;
      if (f.uppercase) {
        input.addEventListener("input", () => {
          const s = input.selectionStart;
          const e = input.selectionEnd;
          input.value = input.value.toLocaleUpperCase("en");
          if (s != null && e != null) input.setSelectionRange(s, e);
        });
      }
      controlNode = input;
      focusTarget = input;
    }

    for (
      const k of [
        "required",
        "min",
        "max",
        "maxlength",
        "minlength",
        "autocomplete",
        "pattern",
        "placeholder",
      ]
    ) {
      if (f[k] != null && f[k] !== false) input.setAttribute(k, f[k] === true ? "" : f[k]);
    }
    inputs[f.name] = input;
    focusables[f.name] = focusTarget;

    let counter = null;
    if (f.maxlength && (f.type === "textarea" || !f.type || f.type === "text")) {
      counter = h("span", { class: "field-counter" }, `${input.value.length} / ${f.maxlength}`);
      const syncCounter = () => {
        const len = input.value.length;
        counter.textContent = `${len} / ${f.maxlength}`;
        counter.classList.toggle("is-near", len >= Number(f.maxlength) * 0.85);
      };
      input.addEventListener("input", syncCounter);
    }

    const presetRow = f.presets?.length
      ? h(
        "div",
        { class: "field-presets", role: "group", "aria-label": `Suggested ${f.label}` },
        ...f.presets.map((text) =>
          h(
            "button",
            {
              class: "field-preset",
              type: "button",
              onclick: () => {
                input.value = text;
                input.dispatchEvent(new Event("input", { bubbles: true }));
                input.focus();
              },
            },
            text,
          )
        ),
      )
      : null;

    const labelFor = f.type === "select" || f.type === "date" || f.type === "datetime-local"
      ? `f-${f.name}-trigger`
      : `f-${f.name}`;
    form.append(
      h(
        "div",
        { class: `field ${f.span === 2 || f.type === "textarea" ? "is-span-2" : ""}`.trim() },
        h(
          "div",
          { class: "field-head" },
          h(
            "label",
            { for: labelFor },
            f.label,
            f.required ? h("span", { class: "field-req", "aria-hidden": "true" }, "*") : null,
          ),
          counter,
        ),
        controlNode,
        presetRow,
        f.hint ? h("p", { class: "field-hint-note" }, f.hint) : null,
      ),
    );
  }

  // Link valid_from -> valid_to automatically so valid_to cannot precede valid_from.
  if (inputs.valid_from && inputs.valid_to) {
    const syncRange = () => {
      if (inputs.valid_from.value) {
        inputs.valid_to.min = inputs.valid_from.value;
        if (inputs.valid_to.value && inputs.valid_to.value < inputs.valid_from.value) {
          inputs.valid_to.value = inputs.valid_from.value;
          inputs.valid_to.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
    };
    inputs.valid_from.addEventListener("change", syncRange);
    syncRange();
  }

  const cancelBtn = h(
    "button",
    { class: "btn ghost", type: "button", onclick: () => dlg.close("cancel") },
    "Cancel",
  );
  const backBtn = backText
    ? h(
      "button",
      { class: "btn ghost dlg-back-btn", type: "button", onclick: () => dlg.close("back") },
      backText,
    )
    : null;
  const submitBtn = h(
    "button",
    { class: `btn ${danger ? "danger" : "primary"}`, type: "submit", form: formId },
    h("span", {}, okText),
  );

  const bodyScroll = h(
    "div",
    { class: "dlg-body" },
    intro ? h("p", { class: "dlg-intro" }, intro) : null,
    form,
    err,
  );
  bodyScroll.addEventListener("scroll", () => {
    dlg.dispatchEvent(new CustomEvent("dlg:reposition-popovers"));
  });

  dlg.append(
    dlgHeader({
      title,
      eyebrow: eyebrow ?? (danger ? "Security Action" : "Update Details"),
      danger,
      kind: icon,
      onClose: () => dlg.close("cancel"),
    }),
    bodyScroll,
    h(
      "div",
      { class: "dlg-actions" },
      backBtn,
      h("div", { class: "dlg-actions-end" }, cancelBtn, submitBtn),
    ),
  );

  dlg.addEventListener("click", (event) => {
    if (event.target === dlg) dlg.close("cancel");
  });

  let submittedResult = null;
  let busy = false;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    err.hidden = true;

    for (const f of realFields) {
      const inp = inputs[f.name];
      const val = inp.value.trim();
      if (f.required && !val) {
        err.textContent = `${f.label} is required.`;
        err.hidden = false;
        focusables[f.name]?.focus();
        return;
      }
      if (f.minlength && val.length < Number(f.minlength)) {
        err.textContent = `${f.label} must be at least ${f.minlength} characters.`;
        err.hidden = false;
        focusables[f.name]?.focus();
        return;
      }
      if (f.type === "email" && val && !inp.checkValidity()) {
        err.textContent = "Please enter a valid email address.";
        err.hidden = false;
        focusables[f.name]?.focus();
        return;
      }
      if (f.type === "date" && val) {
        if (inp.min && val < inp.min) {
          err.textContent = `${f.label} cannot be earlier than ${inp.min}.`;
          err.hidden = false;
          focusables[f.name]?.focus();
          return;
        }
        if (inp.max && val > inp.max) {
          err.textContent = `${f.label} cannot be after ${inp.max}.`;
          err.hidden = false;
          focusables[f.name]?.focus();
          return;
        }
      }
    }

    const out = {};
    for (const f of realFields) out[f.name] = inputs[f.name].value;

    if (!onSubmit) {
      submittedResult = out;
      dlg.close("ok");
      return;
    }

    busy = true;
    submitBtn.disabled = true;
    cancelBtn.disabled = true;
    if (backBtn) backBtn.disabled = true;
    submitBtn.classList.add("is-busy");
    try {
      const res = await onSubmit(out);
      if (res) {
        submittedResult = res;
        dlg.close("ok");
      }
    } finally {
      busy = false;
      submitBtn.disabled = false;
      cancelBtn.disabled = false;
      if (backBtn) backBtn.disabled = false;
      submitBtn.classList.remove("is-busy");
    }
  });

  const done = open(dlg);
  focusables[realFields[0]?.name]?.focus();
  const result = await done;
  cleanups.forEach((fn) => fn());
  if (result === "back") return { __back: true };
  if (result !== "ok") return null;
  return submittedResult;
}

/**
 * Modern confirmation & destructive delete dialog.
 * Supports tone ("ok" | "warn" | "danger"), semantic icon, target subject badge, impact note,
 * and optional async onConfirm() with in-modal loading spinner.
 */
export async function confirmBox({
  title,
  message,
  okText = "Confirm",
  cancelText = "Cancel",
  danger = false,
  tone = "",
  icon = "",
  eyebrow = "",
  subject = "",
  note = "",
  onConfirm = null,
}) {
  const resolvedTone = tone || (danger ? "danger" : "ok");
  const isDanger = resolvedTone === "danger";
  const isWarn = resolvedTone === "warn";
  const textHint = `${title} ${okText}`;
  const isDelete = isDanger && /\b(delete|remove|revoke)\b/i.test(textHint);
  const isReissue = /\breissue\b/i.test(textHint);

  const badgeIconKey = icon ||
    (isDelete ? "trash" : isReissue ? "refresh" : isDanger || isWarn ? "danger" : "confirm");
  const btnIconKey = isDelete ? "trash" : isReissue ? "refresh" : isWarn ? "danger" : "check";
  const resolvedEyebrow = eyebrow ||
    (isDelete
      ? "Permanent Action"
      : isDanger
      ? "Security Confirmation"
      : isWarn
      ? "Attention Required"
      : "Confirm Action");

  const cancelBtn = h(
    "button",
    { class: "btn ghost", type: "button", onclick: () => dlg.close("cancel") },
    cancelText,
  );
  const okBtn = h(
    "button",
    {
      class: `btn ${isDanger ? "danger" : isWarn ? "warn" : "primary"} dlg-confirm-cta`,
      type: "button",
    },
    dlgIcon(ICONS[btnIconKey] ?? ICONS.check, "2.1"),
    h("span", {}, okText),
  );
  const closeBtn = h(
    "button",
    {
      class: "dlg-x",
      type: "button",
      "aria-label": "Close dialog",
      onclick: () => dlg.close("cancel"),
    },
    dlgIcon(ICONS.close, "2"),
  );

  const dlg = h(
    "dialog",
    {
      class: `dlg is-confirm is-tone-${resolvedTone} ${isDanger ? "is-danger" : ""}`.trim(),
      tabindex: "-1",
    },
    h(
      "div",
      { class: "dlg-confirm-body" },
      h(
        "div",
        { class: "dlg-confirm-top" },
        h(
          "span",
          { class: `dlg-confirm-medallion is-tone-${resolvedTone}`, "aria-hidden": "true" },
          dlgIcon(ICONS[badgeIconKey] ?? ICONS.confirm, "1.9"),
        ),
        closeBtn,
      ),
      h(
        "div",
        { class: "dlg-confirm-copy" },
        h("span", { class: "dlg-eyebrow" }, resolvedEyebrow),
        h("h2", { class: "dlg-confirm-title" }, title),
        subject ? h("div", { class: "dlg-confirm-subject" }, subject) : null,
        message ? h("p", { class: "dlg-confirm-text" }, message) : null,
        note ? h("div", { class: `dlg-confirm-note is-tone-${resolvedTone}` }, note) : null,
      ),
    ),
    h(
      "div",
      { class: "dlg-actions dlg-confirm-actions" },
      h("div", { class: "dlg-actions-end" }, cancelBtn, okBtn),
    ),
  );

  let busy = false;
  let confirmedResult = true;
  okBtn.addEventListener("click", async () => {
    if (busy) return;
    if (!onConfirm) {
      dlg.close("ok");
      return;
    }
    busy = true;
    okBtn.disabled = true;
    cancelBtn.disabled = true;
    closeBtn.disabled = true;
    okBtn.classList.add("is-busy");
    try {
      const res = await onConfirm();
      if (res !== false) {
        confirmedResult = res ?? true;
        dlg.close("ok");
      }
    } finally {
      busy = false;
      okBtn.disabled = false;
      cancelBtn.disabled = false;
      closeBtn.disabled = false;
      okBtn.classList.remove("is-busy");
    }
  });

  dlg.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });
  dlg.addEventListener("click", (event) => {
    if (!busy && event.target === dlg) dlg.close("cancel");
  });
  const done = open(dlg);
  dlg.focus({ preventScroll: true });
  return (await done) === "ok" ? (onConfirm ? confirmedResult : true) : false;
}

/** Show arbitrary content in a closeable panel. Returns { close, el }. */
export function panel(title, content, { className = "", hideHeader = false } = {}) {
  const dlg = h(
    "dialog",
    { class: `dlg wide ${className}`.trim() },
    hideHeader ? null : h(
      "div",
      { class: "dlg-head" },
      h("h2", {}, title),
      h("button", {
        class: "link-btn",
        type: "button",
        "aria-label": "Close",
        onclick: () => dlg.close(),
      }, "✕"),
    ),
    content,
  );
  dlg.addEventListener("click", (event) => {
    if (event.target === dlg) dlg.close();
  });
  open(dlg);
  return { close: () => dlg.close(), el: dlg };
}

/**
 * Tick any number of options. options: [{ value, label, hint }]. Resolves to an array of the
 * ticked values, or null if cancelled.
 */
export async function pickMany({
  title,
  eyebrow = "Select Options",
  intro,
  options,
  selected = [],
  okText = "Save",
  minSelected = 0,
  searchPlaceholder = "Search options...",
  empty,
}) {
  const picked = new Set(selected);
  const countEl = h("span", { class: "pick-count" });
  const reqHint = minSelected > 0
    ? h(
      "span",
      { class: "pick-req-hint" },
      `Select at least ${minSelected}`,
    )
    : null;
  const checkboxes = [];
  let toggleAllBtn = null;
  const saveButton = h(
    "button",
    {
      class: "btn primary",
      type: "button",
      disabled: picked.size < minSelected,
      onclick: () => {
        if (picked.size >= minSelected) dlg.close("ok");
      },
    },
    okText,
  );

  function syncCount() {
    const valid = picked.size >= minSelected;
    countEl.textContent = `${picked.size} of ${options.length} selected`;
    countEl.classList.toggle("is-active", picked.size > 0);
    if (reqHint) reqHint.hidden = valid;
    if (saveButton) saveButton.disabled = !valid;
    if (toggleAllBtn) {
      toggleAllBtn.textContent = picked.size === options.length ? "Clear all" : "Select all";
    }
  }

  const noMatch = h(
    "p",
    { class: "pick-no-match", role: "status", hidden: true },
    "No matching options found.",
  );

  const list = h(
    "div",
    { class: "pick-list" },
    options.length
      ? [
        ...options.map((o) => {
          const box = h("input", { class: "pick-native", type: "checkbox", value: o.value });
          box.checked = picked.has(o.value);
          const row = h(
            "label",
            {
              class: `pick-row ${box.checked ? "is-checked" : ""} ${o.hint ? "has-hint" : ""}`
                .trim(),
            },
            box,
            h("span", { class: "pick-box", "aria-hidden": "true" }, dlgIcon(ICONS.check, "2.6")),
            h(
              "span",
              { class: "pick-copy" },
              h("strong", {}, o.label),
              o.hint ? h("small", {}, o.hint) : null,
            ),
          );
          box.addEventListener("change", () => {
            if (box.checked) picked.add(o.value);
            else picked.delete(o.value);
            row.classList.toggle("is-checked", box.checked);
            syncCount();
          });
          checkboxes.push({ box, row, value: o.value });
          return row;
        }),
        noMatch,
      ]
      : h("p", { class: "muted" }, empty ?? "Nothing to choose from."),
  );

  if (options.length > 1) {
    toggleAllBtn = h(
      "button",
      {
        class: "pick-toggle-all",
        type: "button",
        onclick: () => {
          const selectAll = picked.size < options.length;
          for (const item of checkboxes) {
            item.box.checked = selectAll;
            item.row.classList.toggle("is-checked", selectAll);
            if (selectAll) picked.add(item.value);
            else picked.delete(item.value);
          }
          syncCount();
        },
      },
      "Select all",
    );
  }

  const search = h("input", {
    type: "search",
    placeholder: searchPlaceholder,
    "aria-label": searchPlaceholder,
  });
  search.addEventListener("input", () => {
    const term = search.value.trim().toLowerCase();
    let visible = 0;
    for (const item of checkboxes) {
      const hit = item.row.textContent.toLowerCase().includes(term);
      item.row.hidden = !hit;
      if (hit) visible++;
    }
    noMatch.hidden = visible > 0;
  });

  const searchWrap = options.length > 3
    ? h("div", { class: "pick-search" }, dlgIcon(ICONS.search, "2"), search)
    : null;

  syncCount();

  const dlg = h(
    "dialog",
    { class: "dlg is-pick", tabindex: "-1" },
    dlgHeader({
      title,
      eyebrow,
      kind: "pick",
      onClose: () => dlg.close("cancel"),
    }),
    h(
      "div",
      { class: "dlg-body" },
      intro ? h("p", { class: "dlg-intro" }, intro) : null,
      options.length
        ? h(
          "div",
          { class: "pick-toolbar" },
          searchWrap,
          h("div", { class: "pick-meta-bar" }, countEl, toggleAllBtn),
        )
        : null,
      list,
    ),
    h(
      "div",
      { class: "dlg-actions" },
      reqHint,
      h(
        "div",
        { class: "dlg-actions-end" },
        h(
          "button",
          { class: "btn ghost", type: "button", onclick: () => dlg.close("cancel") },
          "Cancel",
        ),
        saveButton,
      ),
    ),
  );
  dlg.addEventListener("click", (event) => {
    if (event.target === dlg) dlg.close("cancel");
  });
  const done = open(dlg);
  dlg.focus({ preventScroll: true });
  return (await done) === "ok" ? [...picked] : null;
}
