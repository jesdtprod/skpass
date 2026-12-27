// Modal dialogs: a generic form dialog and a confirm box, built on <dialog>.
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

function dlgHeader({ title, eyebrow, danger = false, kind = "confirm", onClose }) {
  const iconPaths = danger
    ? [
      "M12 9v4",
      "M12 17h.01",
      "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z",
    ]
    : kind === "form"
    ? ["M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"]
    : kind === "pick"
    ? ["M9 11l3 3L22 4", "M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"]
    : ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "m9 12 2 2 4-4"];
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
      dlgIcon(["M18 6 6 18", "M6 6l12 12"], "2"),
    ),
  );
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
 * Ask for form input. fields: [{ name, label, type, required, value, options, hint, min, max,
 * maxlength, minlength, autocomplete }]. Resolves to an object of values, or null if cancelled.
 */
export async function ask({ title, intro, fields = [], okText = "Save", danger = false }) {
  const form = h("form", { method: "dialog", class: "dlg-form", novalidate: false });
  const inputs = {};
  for (const f of fields) {
    let input;
    if (f.type === "select") {
      input = h(
        "select",
        { name: f.name, id: `f-${f.name}` },
        f.options.map((o) =>
          h("option", { value: o.value, selected: String(o.value) === String(f.value) }, o.label)
        ),
      );
    } else if (f.type === "textarea") {
      input = h("textarea", { name: f.name, id: `f-${f.name}`, rows: 3 }, f.value ?? "");
    } else {
      input = h("input", { name: f.name, id: `f-${f.name}`, type: f.type ?? "text" });
      if (f.value != null) input.value = f.value;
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
      // Only real values: required:false must NOT become required="false" (which still means required).
      if (f[k] != null && f[k] !== false) input.setAttribute(k, f[k] === true ? "" : f[k]);
    }
    inputs[f.name] = input;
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
    form.append(
      h(
        "div",
        { class: "field" },
        h(
          "div",
          { class: "field-head" },
          h(
            "label",
            { for: `f-${f.name}` },
            f.label,
            f.required ? h("span", { class: "field-req", "aria-hidden": "true" }, "*") : null,
          ),
          counter,
        ),
        input,
        presetRow,
        f.hint ? h("p", { class: "field-hint-note" }, f.hint) : null,
      ),
    );
  }
  const err = h("p", { class: "field-error", hidden: true });
  const dlg = h(
    "dialog",
    { class: `dlg ${danger ? "is-danger" : ""}`.trim() },
    dlgHeader({
      title,
      eyebrow: danger ? "Security Action" : "Update Details",
      danger,
      kind: "form",
      onClose: () => dlg.close("cancel"),
    }),
    intro ? h("p", { class: "dlg-intro" }, intro) : null,
    form,
    err,
    h(
      "div",
      { class: "dlg-actions" },
      h(
        "button",
        { class: "btn ghost", type: "button", onclick: () => dlg.close("cancel") },
        "Cancel",
      ),
      h(
        "button",
        { class: `btn ${danger ? "danger" : "primary"}`, type: "submit", form: "dlg-form-id" },
        okText,
      ),
    ),
  );
  dlg.addEventListener("click", (event) => {
    if (event.target === dlg) dlg.close("cancel");
  });
  form.id = "dlg-form-id";
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    // minlength is only enforced by browsers for typed input; check it ourselves (paste, autofill).
    for (const f of fields) {
      if (f.minlength && inputs[f.name].value.length < Number(f.minlength)) {
        err.textContent = `${f.label} must be at least ${f.minlength} characters.`;
        err.hidden = false;
        return;
      }
    }
    err.hidden = true;
    dlg.close("ok");
  });
  const done = open(dlg);
  inputs[fields[0]?.name]?.focus();
  const result = await done;
  if (result !== "ok") return null;
  const out = {};
  for (const f of fields) out[f.name] = inputs[f.name].value;
  return out;
}

export async function confirmBox({ title, message, okText = "Confirm", danger = false }) {
  const dlg = h(
    "dialog",
    { class: `dlg ${danger ? "is-danger" : ""}`.trim(), tabindex: "-1" },
    dlgHeader({
      title,
      eyebrow: danger ? "Security Confirmation" : "Confirm Action",
      danger,
      kind: "confirm",
      onClose: () => dlg.close("cancel"),
    }),
    h("p", { class: "dlg-message" }, message),
    h(
      "div",
      { class: "dlg-actions" },
      h(
        "button",
        { class: "btn ghost", type: "button", onclick: () => dlg.close("cancel") },
        "Cancel",
      ),
      h("button", {
        class: `btn ${danger ? "danger" : "primary"}`,
        type: "button",
        onclick: () => dlg.close("ok"),
      }, okText),
    ),
  );
  dlg.addEventListener("click", (event) => {
    if (event.target === dlg) dlg.close("cancel");
  });
  const done = open(dlg);
  dlg.focus({ preventScroll: true });
  return (await done) === "ok";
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
export async function pickMany({ title, intro, options, selected = [], okText = "Save", empty }) {
  const picked = new Set(selected);
  const list = h(
    "div",
    { class: "pick-list" },
    options.length
      ? options.map((o) => {
        const box = h("input", { type: "checkbox", value: o.value });
        box.checked = picked.has(o.value);
        box.addEventListener("change", () =>
          box.checked ? picked.add(o.value) : picked.delete(o.value));
        return h(
          "label",
          { class: "pick-row" },
          box,
          h("span", {}, h("strong", {}, o.label), o.hint ? h("small", {}, o.hint) : null),
        );
      })
      : h("p", { class: "muted" }, empty ?? "Nothing to choose from."),
  );
  const dlg = h(
    "dialog",
    { class: "dlg", tabindex: "-1" },
    dlgHeader({
      title,
      eyebrow: "Select Options",
      kind: "pick",
      onClose: () => dlg.close("cancel"),
    }),
    intro ? h("p", { class: "dlg-intro" }, intro) : null,
    list,
    h(
      "div",
      { class: "dlg-actions" },
      h(
        "button",
        { class: "btn ghost", type: "button", onclick: () => dlg.close("cancel") },
        "Cancel",
      ),
      h(
        "button",
        { class: "btn primary", type: "button", onclick: () => dlg.close("ok") },
        okText,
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
