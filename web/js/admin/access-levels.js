import { confirmBox, pickMany } from "./dialog.js";
import { accessLabel } from "../access.js";
import { bone } from "./skeleton.js";
import { attempt, fetchAllRows, h, toast } from "./util.js";

function accessLevelsSkeleton() {
  const card = () =>
    h(
      "div",
      { class: "access-policy-card" },
      h(
        "div",
        { class: "access-policy-heading" },
        bone("84px", "24px", 7),
        bone("110px", "22px", 7),
      ),
      bone("100%", "12px", 4),
      bone("76%", "12px", 4),
      h(
        "div",
        { class: "access-policy-gates" },
        bone("108px", "24px", 6),
        bone("96px", "24px", 6),
      ),
      bone("112px", "36px", 10),
    );
  return h(
    "div",
    { class: "access-policy-grid", role: "status", "aria-label": "Loading gate access policies…" },
    card(),
    card(),
    card(),
  );
}

export async function renderAccessLevels(root, ctx, initial = {}) {
  const section = h(
    "section",
    {
      class: "set-card access-policy-panel",
      id: "qr-access-levels",
      "aria-label": "QR Access Level Configuration",
    },
    h(
      "div",
      { class: "set-card-head" },
      h("h2", {}, "QR Access Level Configuration"),
      h(
        "p",
        {},
        "Assign gates by access level. Saving applies to every existing and future QR pass using that level, without replacing its QR token. Gate policies are saved separately from the general settings. Passes labeled Existing Access stay unchanged until an administrator assigns their level.",
      ),
    ),
  );
  const body = h("div", {}, accessLevelsSkeleton());
  section.append(body);
  root.append(section);
  const { data: gates, error } = await fetchAllRows(() =>
    ctx.sb.from("gates").select("id,name,location,direction_mode,active").is("deleted_at", null)
      .order("name").order("id")
  );
  if (error) {
    body.replaceChildren(
      h(
        "p",
        { class: "set-error", role: "alert" },
        "Could not load gate configuration. Refresh this page to retry.",
      ),
    );
    return;
  }
  let policies = initial || {};
  const enabled = gates.filter((g) => g.active);
  function paint() {
    body.replaceChildren(
      h(
        "div",
        { class: "access-policy-grid" },
        ["regular", "vip", "vvip"].map((level) => {
          const all = level === "vvip";
          const ids = policies[level]?.gate_ids || [];
          const configured = all || ids.length > 0;
          const names = all
            ? enabled
            : ids.map((id) =>
              gates.find((g) => g.id === id) || { id, name: "Unavailable Gate", active: false }
            );
          const list = h(
            "div",
            { class: "access-policy-gates" },
            names.length
              ? names.map((g) =>
                h(
                  "span",
                  { class: `st-chip ${g.active ? "" : "is-unavailable"}` },
                  g.name,
                  g.active ? null : " (Disabled)",
                )
              )
              : h("span", { class: "set-hint" }, "No gates assigned yet."),
          );
          const button = all
            ? h("span", { class: "set-hint" }, "Automatic - includes newly enabled gates")
            : h("button", {
              type: "button",
              class: "ap-btn",
              "aria-label": `Configure ${accessLabel(level)} gates`,
              onclick: async () => {
                button.disabled = true;
                button.setAttribute("aria-busy", "true");
                try {
                  const lane = {
                    both: "Entrance + exit",
                    in: "Entrance only",
                    out: "Exit only",
                  };
                  const selected = await pickMany({
                    title: `${accessLabel(level)} Gate Access`,
                    eyebrow: "Access Level Policy",
                    intro:
                      "Select allowed gates. Saving updates every QR pass using this access level, including existing passes.",
                    options: enabled.map((g) => ({
                      value: g.id,
                      label: g.name,
                      hint: [g.location, lane[g.direction_mode]].filter(Boolean).join(" \u00b7 "),
                    })),
                    selected: ids.filter((id) => enabled.some((g) => g.id === id)),
                    okText: "Review Changes",
                    searchPlaceholder: "Search gates...",
                    minSelected: 1,
                  });
                  if (!selected) {
                    return;
                  }
                  if (!selected.length) {
                    toast("Select at least one enabled gate.", "error");
                    return;
                  }
                  const saved = await confirmBox({
                    title: `Apply to All ${accessLabel(level)} QR Passes?`,
                    eyebrow: "Access Level Policy",
                    subject: accessLabel(level),
                    message: `Allowed gates: ${
                      enabled.filter((g) => selected.includes(g.id)).map((g) => g.name).join(", ")
                    }.`,
                    note:
                      "Existing QR tokens stay unchanged. Offline scanners receive the new permissions after syncing. Blocked and expired passes remain denied.",
                    okText: "Apply to All Passes",
                    onConfirm: () =>
                      attempt(() =>
                        ctx.sb.rpc("set_access_level_gates", {
                          p_level: level,
                          p_gate_ids: selected,
                        })
                      ),
                  });
                  if (!saved) return;
                  policies = { ...policies, [level]: { gate_ids: saved.data.gate_ids } };
                  paint();
                  toast(
                    `${
                      accessLabel(level)
                    } gates saved. ${saved.data.updated_passes} existing QR pass${
                      saved.data.updated_passes === 1 ? "" : "es"
                    } updated.`,
                  );
                } finally {
                  button.disabled = false;
                  button.removeAttribute("aria-busy");
                }
              },
            }, configured ? "Edit Gates" : "Assign Gates");
          return h(
            "article",
            { class: "access-policy-card", "data-access-level": level },
            h(
              "div",
              { class: "access-policy-heading" },
              h("span", { class: `access-level is-${level}` }, accessLabel(level)),
              h(
                "span",
                { class: `st ${configured ? "approved" : "pending"}` },
                all
                  ? "All Enabled Gates"
                  : configured
                  ? `${ids.length} Assigned Gate${ids.length === 1 ? "" : "s"}`
                  : "Not Configured",
              ),
            ),
            h(
              "p",
              { class: "set-hint" },
              all
                ? "Access to every enabled gate. Validity and blocked status still apply."
                : configured
                ? `Every ${accessLabel(level)} QR uses this same gate assignment.`
                : "Configure this level to apply one gate policy to existing and future QR passes.",
            ),
            list,
            button,
          );
        }),
      ),
    );
  }
  paint();
  if (location.hash.includes("?access=1")) {
    section.scrollIntoView({ block: "start", behavior: "auto" });
  }
}
