import { renderAccessLevels } from "./access-levels.js";
import { enhanceSelect } from "./dialog.js";
import { bone } from "./skeleton.js";
import { attempt, h, toast } from "./util.js";

const ICON_RESET =
  "M4 4v6h6M20 20v-6h-6M5.6 9a8 8 0 0 1 13.6-2.4L20 10M18.4 15a8 8 0 0 1-13.6 2.4L4 14";
const ICON_SAVE =
  "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2ZM17 21v-8H7v8M7 3v5h8";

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

// Grouped definitions: key -> how to edit/validate it. Values are stored as JSON in settings.value.
const GROUPS = [
  {
    title: "General & Identity",
    sub: "Organization branding and reference time zone for daily totals.",
    fields: [
      {
        key: "org_name",
        label: "Organisation name",
        kind: "text",
        max: 100,
        hint: "Official name of the organisation managing this system. Maximum 100 characters.",
      },
      {
        key: "timezone",
        label: "Time zone",
        kind: "tz",
        hint: "Used for validity dates and daily totals, e.g. Asia/Manila.",
      },
    ],
  },
  {
    title: "Gate Scanning & Security",
    sub: "Duplicate scan prevention and anti-passback rules at checkpoints.",
    fields: [
      {
        key: "cooldown_seconds",
        label: "Duplicate-scan cooldown (seconds)",
        kind: "int",
        min: 0,
        max: 60,
        hint: "A second scan of the same vehicle within this time is ignored.",
      },
      {
        key: "anti_passback_mode",
        label: "Double entry / exit",
        kind: "select",
        options: [["warn", "Warn (record it, flag it)"], ["block", "Block (refuse the scan)"]],
        hint: "Applies to entry-only and exit-only gates.",
      },
    ],
  },
  {
    title: "Passes, Offline Sync & Retention",
    sub: "Visitor pass limits, offline scanner tolerances, and log retention policy.",
    wide: true,
    fields: [
      {
        key: "visitor_max_days",
        label: "Longest visitor pass (days)",
        kind: "int",
        min: 1,
        max: 365,
        hint: "Maximum visitor pass duration, from 1 to 365 days.",
      },
      {
        key: "offline_max_age_hours",
        label: "Offline scan age limit (hours)",
        kind: "int",
        min: 1,
        max: 168,
        hint:
          "Scans saved offline keep their real timestamp if synced within this limit; older ones use sync time.",
      },
      {
        key: "log_retention_days",
        label: "Log retention (days)",
        kind: "int",
        min: 30,
        max: 3650,
        hint: "Recorded for policy. Automatic deletion is not enabled yet.",
      },
    ],
  },
];

const DEFS = GROUPS.flatMap((g) => g.fields);

function validTz(tz) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function settingsSkeleton() {
  const card = () =>
    h(
      "div",
      { class: "admin-skeleton-settings-card" },
      bone("160px", "16px", 5),
      bone("240px", "12px", 4),
      bone("100%", "44px", 11),
      bone("100%", "44px", 11),
    );
  const wideCard = () =>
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
  return h(
    "div",
    { class: "admin-skeleton-settings-grid", style: "margin-top:20px" },
    card(),
    card(),
    wideCard(),
  );
}

export async function render(root, ctx) {
  root.classList.add("approvals-view", "vehicles-view", "settings-view");

  const pill = h("span", { class: "ap-pill clear", role: "status" }, "Loading…");
  const resetBtn = h(
    "button",
    { class: "ap-btn", type: "button", disabled: true },
    svgIcon(ICON_RESET),
    "Reset",
  );
  const saveBtn = h(
    "button",
    { class: "ap-btn primary", type: "submit", form: "sk-settings-form", disabled: true },
    svgIcon(ICON_SAVE),
    "Save Settings",
  );

  const body = h("div", {}, settingsSkeleton());

  root.append(
    h(
      "header",
      { class: "ap-head" },
      h(
        "div",
        {},
        h("div", { class: "ap-title" }, h("h1", {}, "Settings"), pill),
        h(
          "p",
          { class: "ap-sub" },
          "System-wide rules for gate scanning, pass validity, offline sync, and retention. Changes take effect after saving.",
        ),
      ),
      h("div", { class: "ap-actions" }, resetBtn, saveBtn),
    ),
    body,
  );

  const { data, error } = await ctx.sb.from("settings").select("key,value");
  if (error) {
    pill.textContent = "Unavailable";
    pill.classList.remove("clear");
    return body.replaceChildren(
      h("div", { class: "alert error" }, "Could not load settings."),
    );
  }
  const cur = Object.fromEntries(data.map((r) => [r.key, r.value]));

  const form = h("form", { id: "sk-settings-form", class: "set-form", novalidate: true });
  const grid = h("div", { class: "set-grid" });
  const inputs = {};

  function isDirty() {
    for (const d of DEFS) {
      const raw = inputs[d.key].value.trim();
      const val = d.kind === "int" && raw !== "" ? Number(raw) : raw;
      if (JSON.stringify(val) !== JSON.stringify(cur[d.key])) return true;
    }
    return false;
  }

  let saving = false;
  function syncDirty() {
    const dirty = isDirty();
    resetBtn.disabled = saving || !dirty;
    saveBtn.disabled = saving || !dirty;
    pill.textContent = dirty ? "Unsaved Changes" : "All Changes Saved";
    pill.classList.toggle("clear", !dirty);
  }

  for (const group of GROUPS) {
    const fieldsWrap = h("div", { class: `set-fields ${group.wide ? "is-three" : ""}`.trim() });
    for (const d of group.fields) {
      let control;
      if (d.kind === "select") {
        const select = h(
          "select",
          { id: `s-${d.key}`, class: "vh-select set-select" },
          d.options.map(([v, l]) => h("option", { value: v, selected: cur[d.key] === v }, l)),
        );
        inputs[d.key] = select;
        control = enhanceSelect(select, {
          label: d.label,
          triggerId: `s-${d.key}-trigger`,
          fullWidth: true,
        }).node;
      } else {
        const input = h("input", {
          id: `s-${d.key}`,
          class: "set-input",
          type: d.kind === "int" ? "number" : "text",
        });
        input.value = cur[d.key] ?? "";
        if (d.kind === "int") {
          input.min = d.min;
          input.max = d.max;
          input.step = 1;
        }
        if (d.max && d.kind === "text") input.maxLength = d.max;
        inputs[d.key] = input;
        control = input;
      }
      if (d.hint) {
        const hintId = `s-${d.key}-hint`;
        inputs[d.key].setAttribute("aria-describedby", hintId);
        if (d.kind === "select") {
          control.querySelector(`#s-${d.key}-trigger`)?.setAttribute("aria-describedby", hintId);
        }
      }
      inputs[d.key].addEventListener("input", syncDirty);
      inputs[d.key].addEventListener("change", syncDirty);
      fieldsWrap.append(
        h(
          "div",
          { class: "set-field" },
          h("label", { for: d.kind === "select" ? `s-${d.key}-trigger` : `s-${d.key}` }, d.label),
          control,
          d.hint ? h("p", { id: `s-${d.key}-hint`, class: "set-hint" }, d.hint) : null,
        ),
      );
    }
    grid.append(
      h(
        "section",
        { class: `set-card ${group.wide ? "is-wide" : ""}`.trim() },
        h(
          "div",
          { class: "set-card-head" },
          h("h2", {}, group.title),
          h("p", {}, group.sub),
        ),
        fieldsWrap,
      ),
    );
  }

  const err = h("div", { class: "set-error", role: "alert", hidden: true });
  form.append(err, grid);
  body.replaceChildren(form);
  syncDirty();
  void renderAccessLevels(body, ctx, cur.qr_access_policies).catch(() =>
    toast("Could not load access level configuration.", "error")
  );

  resetBtn.addEventListener("click", () => {
    err.hidden = true;
    for (const d of DEFS) {
      inputs[d.key].value = cur[d.key] ?? "";
      inputs[d.key].dispatchEvent(new Event("change", { bubbles: true }));
    }
    syncDirty();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (saveBtn.disabled) return;
    err.hidden = true;
    const changes = [];
    for (const d of DEFS) {
      const raw = inputs[d.key].value.trim();
      let val = raw;
      if (d.kind === "int") {
        val = Number(raw);
        if (!Number.isInteger(val) || val < d.min || val > d.max) {
          err.textContent = `${d.label} must be a whole number from ${d.min} to ${d.max}.`;
          err.hidden = false;
          inputs[d.key].focus();
          return;
        }
      } else if (d.kind === "tz" && !validTz(raw)) {
        err.textContent = "That is not a valid time zone (try Asia/Manila).";
        err.hidden = false;
        inputs[d.key].focus();
        return;
      } else if (d.kind === "text" && !raw) {
        err.textContent = `${d.label} cannot be empty.`;
        err.hidden = false;
        inputs[d.key].focus();
        return;
      }
      if (JSON.stringify(val) !== JSON.stringify(cur[d.key])) changes.push([d.key, val]);
    }
    if (!changes.length) return toast("Nothing changed.");

    saving = true;
    saveBtn.disabled = true;
    resetBtn.disabled = true;
    saveBtn.setAttribute("aria-busy", "true");
    try {
      let ok = true;
      for (const [key, value] of changes) {
        const r = await attempt(() => ctx.sb.from("settings").update({ value }).eq("key", key));
        if (!r) ok = false;
        else cur[key] = value;
      }
      if (ok) {
        toast("Settings saved.");
      } else {
        err.textContent =
          "Some changes could not be saved. Your unsaved values are still here. Retry Save Settings to save the remaining changes.";
        err.hidden = false;
      }
      ctx.tz = cur.timezone;
    } finally {
      saving = false;
      saveBtn.removeAttribute("aria-busy");
      syncDirty();
    }
  });
}
