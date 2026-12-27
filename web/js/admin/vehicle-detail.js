// Vehicle detail panel + the admin actions on a vehicle (shared by Approvals and Vehicles).
import { downloadQr, drawQr } from "../qr.js";
import { ask, confirmBox, panel } from "./dialog.js";
import { notifyDecision } from "./notify-owner.js";
import { bone } from "./skeleton.js";
import { attempt, fmtTime, h, toast } from "./util.js";
import { vehicleStatus, vehicleToday } from "./vehicle-status.js";

export const COLS =
  "id,category,status,token,plate,owner_name,phone,vehicle_type,color,photo_path," +
  "valid_from,valid_to,office,id_number,position,agency,host_name,purpose,registered_via," +
  "reject_reason,blocked_reason,approved_at,created_at";

export const VEHICLE_TYPES = ["car", "suv", "van", "truck", "motorcycle", "tricycle", "other"]
  .map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }));

const VEHICLE_TYPE_LABELS = {
  car: "Car",
  suv: "SUV",
  van: "Van",
  truck: "Truck",
  motorcycle: "Motorcycle",
  tricycle: "Tricycle",
  other: "Other",
};

const CATEGORY_LABELS = {
  employee: "Employee",
  official: "Official",
  visitor: "Visitor",
};

export const statusBadge = (s) => h("span", { class: `st ${s}` }, s);

function svgIcon(paths, strokeWidth = "1.9") {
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

function formatVehicleSpec(v) {
  const type = VEHICLE_TYPE_LABELS[v.vehicle_type] ??
    (v.vehicle_type ? v.vehicle_type[0].toUpperCase() + v.vehicle_type.slice(1) : "");
  const color = v.color ? v.color.trim().replace(/\b\w/g, (ch) => ch.toUpperCase()) : "";
  return [type, color].filter(Boolean).join(" · ") || "Not specified";
}

function vehicleDetailSkeleton() {
  return h(
    "div",
    { class: "vd-shell vd-skeleton" },
    h("div", { class: "vd-glow", "aria-hidden": "true" }),
    h(
      "div",
      { class: "vd-head" },
      h(
        "div",
        { class: "vd-head-left" },
        bone("42px", "42px", 12),
        h(
          "div",
          { class: "vd-head-copy" },
          bone("120px", "10px", 4),
          bone("160px", "24px", 6),
        ),
      ),
      bone("36px", "36px", 10),
    ),
    h(
      "div",
      { class: "vd-body" },
      h(
        "div",
        { class: "vd-main" },
        h(
          "div",
          { class: "vd-section" },
          h(
            "div",
            { class: "vd-grid" },
            ...Array.from(
              { length: 4 },
              () =>
                h("div", { class: "vd-field" }, bone("72px", "10px", 4), bone("130px", "15px", 5)),
            ),
          ),
        ),
        h(
          "div",
          { class: "vd-photo-card" },
          bone("100px", "10px", 4),
          bone("100%", "180px", 10),
        ),
      ),
      h(
        "div",
        { class: "vd-side" },
        h(
          "div",
          { class: "vd-qr-card" },
          bone("110px", "11px", 4),
          bone("184px", "184px", 12),
          bone("100%", "38px", 10),
        ),
        h(
          "div",
          { class: "vd-timeline is-compact" },
          bone("150px", "12px", 4),
          bone("135px", "12px", 4),
        ),
      ),
    ),
    h(
      "div",
      { class: "vd-footer" },
      h(
        "div",
        { class: "vd-actions-primary" },
        bone("96px", "40px", 10),
        bone("110px", "40px", 10),
        bone("104px", "40px", 10),
      ),
      bone("88px", "40px", 10),
    ),
  );
}

/** Confirm approval; visitor confirmation also asks for the pass validity dates. */
export async function approveVehicle(ctx, v) {
  let from = null, to = null;
  if (v.category !== "visitor") {
    const sure = await confirmBox({
      title: `Approve ${v.plate}?`,
      eyebrow: "Approve Registration",
      subject: `${v.plate} · ${v.owner_name}`,
      message:
        `${v.owner_name} can access the approved pass in My QR. Notifications depend on notification availability.`,
      note: "You can suspend or block this vehicle at any time from Vehicles.",
      okText: "Approve Pass",
    });
    if (!sure) return false;
  }
  if (v.category === "visitor") {
    const a = await ask({
      title: `Approve ${v.plate}?`,
      intro:
        `Confirm the visitor pass for ${v.owner_name}. It will only be valid within the dates below.`,
      okText: "Approve",
      fields: [
        { name: "from", label: "Valid from", type: "date", required: true, value: v.valid_from },
        { name: "to", label: "Valid until", type: "date", required: true, value: v.valid_to },
      ],
    });
    if (!a) return false;
    from = a.from;
    to = a.to;
  }
  const r = await attempt(
    () => ctx.sb.rpc("approve_vehicle", { p_vehicle_id: v.id, p_valid_from: from, p_valid_to: to }),
    `Registration approved for ${v.plate}. The vehicle access pass is now available.`,
  );
  if (r) notifyDecision(ctx, v.id); // push the decision to the owner (not awaited)
  return !!r;
}

export async function rejectVehicle(ctx, v) {
  const a = await ask({
    title: `Reject ${v.plate}?`,
    intro: "Confirm the rejection. The owner will see this reason on their My QR page.",
    okText: "Reject",
    danger: true,
    fields: [{
      name: "reason",
      label: "Reason",
      type: "textarea",
      required: true,
      maxlength: 200,
      placeholder: "Describe why this registration is being rejected…",
      presets: [
        "Plate not readable in the photo",
        "Vehicle details do not match photo",
        "Incomplete or invalid credentials",
      ],
      hint: "For example: plate not readable in the photo.",
    }],
  });
  if (!a) return false;
  const r = await attempt(
    () => ctx.sb.rpc("reject_vehicle", { p_vehicle_id: v.id, p_reason: a.reason }),
    `${v.plate} rejected.`,
  );
  if (r) notifyDecision(ctx, v.id); // push the decision to the owner (not awaited)
  return !!r;
}

function detailFields(v) {
  const fields = [
    { label: "Owner", value: v.owner_name, prominent: true },
    {
      label: "Phone",
      value: v.phone
        ? h("a", { class: "vd-phone-link", href: `tel:${v.phone.replace(/\s+/g, "")}` }, v.phone)
        : "Not provided",
      mono: true,
    },
    { label: "Vehicle", value: formatVehicleSpec(v) },
  ];
  if (v.category === "employee") {
    fields.push({ label: "Office", value: v.office }, {
      label: "Employee ID",
      value: v.id_number,
      mono: true,
    });
  }
  if (v.category === "official") {
    fields.push({ label: "Position", value: v.position }, { label: "Agency", value: v.agency });
  }
  if (v.category === "visitor") {
    fields.push({ label: "Visiting", value: v.host_name }, { label: "Purpose", value: v.purpose });
  }
  if (v.valid_from || v.valid_to) {
    fields.push({
      label: "Valid Period",
      value: `${v.valid_from ?? "…"} → ${v.valid_to ?? "…"}`,
      mono: true,
    });
  }
  return fields.filter((f) => f.value != null && f.value !== "");
}

export async function openVehicle(ctx, id, onChange) {
  const container = h("div", { class: "vd-root" }, vehicleDetailSkeleton());
  const p = panel("Vehicle details", container, { className: "veh-detail-dlg", hideHeader: true });

  const { data: v, error } = await ctx.sb.from("vehicles").select(COLS).eq("id", id).maybeSingle();
  if (error || !v) {
    p.close();
    return toast("Could not load this vehicle.", "error");
  }
  if (!p.el.open) return;

  const displayStatus = vehicleStatus(v, vehicleToday(ctx.tz));
  p.el.dataset.status = displayStatus;
  const done = (reopen = true) => {
    p.close();
    onChange?.();
    if (reopen) openVehicle(ctx, id, onChange);
  };

  const closeBtn = h(
    "button",
    {
      class: "vd-close",
      type: "button",
      "aria-label": "Close vehicle details",
      onclick: () => p.close(),
    },
    svgIcon("M18 6 6 18M6 6l12 12", "2"),
  );

  const badgeIcon = svgIcon(
    v.status === "blocked" || v.status === "rejected"
      ? ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "m15 9-6 6", "m9 9 6 6"]
      : displayStatus === "pending" || displayStatus === "expired"
      ? ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"]
      : ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "m9 12 2 2 4-4"],
    "1.9",
  );

  const header = h(
    "header",
    { class: "vd-head" },
    h(
      "div",
      { class: "vd-head-left" },
      h("span", { class: `vd-badge is-${displayStatus}`, "aria-hidden": "true" }, badgeIcon),
      h(
        "div",
        { class: "vd-head-copy" },
        h("span", { class: "vd-eyebrow" }, "Vehicle Access Pass"),
        h(
          "div",
          { class: "vd-title-row" },
          h("h2", { class: "vd-plate" }, v.plate),
          statusBadge(displayStatus),
          h(
            "span",
            { class: `vd-cat is-${v.category}` },
            CATEGORY_LABELS[v.category] ?? v.category,
          ),
        ),
      ),
    ),
    closeBtn,
  );

  const mainCol = h("div", { class: "vd-main" });

  if (v.blocked_reason || v.reject_reason) {
    const isBlocked = !!v.blocked_reason;
    mainCol.append(
      h(
        "div",
        { class: "vd-reason-box", role: "note" },
        h(
          "span",
          { class: "vd-reason-icon", "aria-hidden": "true" },
          svgIcon([
            "M12 9v4",
            "M12 17h.01",
            "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z",
          ], "1.9"),
        ),
        h(
          "div",
          { class: "vd-reason-copy" },
          h(
            "span",
            { class: "vd-reason-label" },
            isBlocked ? "Blocked Reason" : "Rejection Reason",
          ),
          h("p", { class: "vd-reason-text" }, isBlocked ? v.blocked_reason : v.reject_reason),
        ),
      ),
    );
  }

  const grid = h("dl", { class: "vd-grid" });
  for (const field of detailFields(v)) {
    grid.append(
      h(
        "div",
        { class: `vd-field ${field.prominent ? "is-prominent" : ""}`.trim() },
        h("dt", {}, field.label),
        h("dd", { class: field.mono ? "is-mono" : "" }, field.value),
      ),
    );
  }
  mainCol.append(h("section", { class: "vd-section", "aria-label": "Vehicle details" }, grid));

  const hasQr = Boolean(v.token && (v.status === "approved" || v.status === "blocked"));
  const hasPhoto = Boolean(v.photo_path);
  const sideCol = h("aside", { class: "vd-side" });

  const timeline = h(
    "div",
    { class: `vd-timeline ${hasQr && hasPhoto ? "is-compact" : ""}`.trim() },
    h(
      "div",
      { class: "vd-time-item" },
      h(
        "span",
        { class: "vd-time-head" },
        h("span", { class: "vd-time-label" }, "Registered"),
        v.registered_via ? h("span", { class: "vd-via-pill" }, v.registered_via) : null,
      ),
      h("span", { class: "vd-time-value" }, fmtTime(v.created_at, ctx.tz)),
    ),
    v.approved_at
      ? h(
        "div",
        { class: "vd-time-item" },
        h("span", { class: "vd-time-label" }, "Approved"),
        h("span", { class: "vd-time-value" }, fmtTime(v.approved_at, ctx.tz)),
      )
      : null,
  );

  if (hasQr) {
    const c = h("canvas", { "aria-label": `QR for ${v.plate}` });
    drawQr(c, v.token);
    const isSuspended = v.status === "blocked";
    const isExpired = displayStatus === "expired";
    const qrState = isSuspended ? "is-suspended" : isExpired ? "is-expired" : "is-active";
    sideCol.append(
      h(
        "div",
        {
          class: `vd-qr-card ${isSuspended ? "is-suspended" : isExpired ? "is-expired" : ""}`
            .trim(),
        },
        h(
          "div",
          { class: "vd-qr-head" },
          h("span", { class: "vd-qr-label" }, "Digital Gate Pass"),
          h(
            "span",
            { class: `vd-qr-state ${qrState}` },
            isSuspended ? "Suspended" : isExpired ? "Expired" : "Active",
          ),
        ),
        h(
          "div",
          { class: "vd-qr-frame" },
          c,
          h(
            "div",
            { class: "vd-qr-logo-wrap", "aria-hidden": "true" },
            h(
              "div",
              { class: "vd-qr-logo-backing" },
              h("img", {
                src: new URL("../../icons/logo.webp", import.meta.url).href,
                alt: "",
                draggable: "false",
              }),
            ),
          ),
        ),
        h(
          "button",
          {
            class: "btn ghost sm vd-dl-btn",
            type: "button",
            onclick: () => downloadQr(v.token, v.plate),
          },
          svgIcon(["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5", "M12 15V3"], "2"),
          h("span", {}, "Download QR"),
        ),
      ),
    );
  }

  let photoWrap = null;
  if (hasPhoto) {
    photoWrap = h("div", { class: `vd-photo-card is-loading ${hasQr ? "is-wide" : ""}`.trim() });
    const openLink = h(
      "a",
      {
        class: "vd-photo-open",
        target: "_blank",
        rel: "noopener noreferrer",
        hidden: true,
      },
      "Full photo",
      svgIcon([
        "M15 3h6v6",
        "M10 14 21 3",
        "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
      ], "2"),
    );
    const img = h("img", { class: "photo", alt: `Vehicle photo for ${v.plate}`, hidden: true });
    const dropPhoto = () => {
      photoWrap.remove();
      if (hasQr) {
        timeline.classList.remove("is-compact");
        mainCol.append(timeline);
      } else if (sideCol.childElementCount === 0) {
        body.classList.add("is-single");
      }
    };
    img.onload = () => {
      photoWrap.classList.remove("is-loading");
      img.hidden = false;
    };
    img.onerror = dropPhoto;
    photoWrap.append(
      h(
        "div",
        { class: "vd-qr-head" },
        h("span", { class: "vd-qr-label" }, "Vehicle Photo"),
        openLink,
      ),
      h("div", { class: "vd-photo-frame" }, img),
    );
    ctx.sb.storage.from("vehicle-photos").createSignedUrl(v.photo_path, 300).then(({ data }) => {
      if (data?.signedUrl) {
        img.src = data.signedUrl;
        openLink.href = data.signedUrl;
        openLink.hidden = false;
      } else {
        dropPhoto();
      }
    }).catch(dropPhoto);
  }

  // Balance both columns: when both QR and photo exist, photo sits below details on the left
  // and the compact timeline sits below the QR card on the right so neither column leaves a void.
  if (hasQr && photoWrap) {
    mainCol.append(photoWrap);
    sideCol.append(timeline);
  } else {
    mainCol.append(timeline);
    if (photoWrap) sideCol.append(photoWrap);
  }

  const primaryGroup = h("div", { class: "vd-actions-primary" });
  const dangerGroup = h("div", { class: "vd-actions-danger" });

  const makeBtn = (group, label, iconPaths, fn, cls = "") => {
    const button = h(
      "button",
      {
        class: `btn vd-btn ${cls}`.trim(),
        type: "button",
      },
      iconPaths ? svgIcon(iconPaths, "2") : null,
      h("span", {}, label),
    );
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      button.disabled = true;
      button.classList.add("is-busy");
      try {
        await fn();
      } finally {
        button.disabled = false;
        button.classList.remove("is-busy");
      }
    });
    group.append(button);
  };

  if (v.status === "pending" || v.status === "rejected") {
    makeBtn(
      primaryGroup,
      "Approve",
      ["M20 6 9 17l-5-5"],
      async () => await approveVehicle(ctx, v) && done(),
      "vd-primary",
    );
  }
  if (v.status === "pending") {
    makeBtn(
      primaryGroup,
      "Reject",
      ["M18 6 6 18", "M6 6l12 12"],
      async () => await rejectVehicle(ctx, v) && done(),
      "danger",
    );
  }
  if (v.status === "approved") {
    makeBtn(
      primaryGroup,
      "Block",
      ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "m4.93 4.93 14.14 14.14"],
      async () => {
        const a = await ask({
          title: `Block ${v.plate}`,
          intro: "Blocking immediately suspends this vehicle's QR pass at all checkpoints.",
          okText: "Block",
          danger: true,
          fields: [{
            name: "reason",
            label: "Reason",
            type: "textarea",
            required: true,
            maxlength: 200,
            placeholder: "Describe why this vehicle pass is being blocked…",
            presets: [
              "Gate security protocol violation",
              "Expired or revoked credentials",
              "Owner requested pass suspension",
            ],
          }],
        });
        if (
          a && await attempt(
            () => ctx.sb.rpc("block_vehicle", { p_vehicle_id: v.id, p_reason: a.reason }),
            "Vehicle blocked.",
          )
        ) done();
      },
      "danger",
    );
  }
  if (v.status === "blocked") {
    makeBtn(
      primaryGroup,
      "Unblock",
      ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "m9 12 2 2 4-4"],
      async () => {
        if (
          await attempt(
            () => ctx.sb.rpc("unblock_vehicle", { p_vehicle_id: v.id }),
            "Vehicle unblocked.",
          )
        ) done();
      },
      "vd-primary",
    );
  }
  if (v.token) {
    makeBtn(
      primaryGroup,
      "Reissue QR",
      [
        "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",
        "M3 3v5h5",
        "M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16",
        "M16 16h5v5",
      ],
      async () => {
        const reissued = await confirmBox({
          title: "Reissue QR code?",
          eyebrow: "Security Action",
          subject: `${v.plate} · ${v.owner_name}`,
          message:
            "A new digital QR pass will be generated for this vehicle. The owner can download the replacement from My QR or Find my QR.",
          note: "The existing QR code stops working immediately at every gate.",
          okText: "Reissue QR",
          tone: "warn",
          onConfirm: () =>
            attempt(() => ctx.sb.rpc("reissue_token", { p_vehicle_id: v.id }), "New QR issued."),
        });
        if (reissued) done();
      },
      "ghost",
    );
  }
  makeBtn(
    primaryGroup,
    "Edit details",
    ["M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"],
    async () => {
      const a = await ask({
        title: `Edit ${v.plate}`,
        fields: [
          {
            name: "owner_name",
            label: "Owner",
            required: true,
            value: v.owner_name,
            maxlength: 100,
          },
          {
            name: "phone",
            label: "Phone",
            type: "tel",
            required: true,
            value: v.phone,
            maxlength: 20,
          },
          {
            name: "vehicle_type",
            label: "Vehicle type",
            type: "select",
            options: VEHICLE_TYPES,
            value: v.vehicle_type,
          },
          { name: "color", label: "Color", value: v.color ?? "", maxlength: 30 },
          {
            name: "valid_from",
            label: "Valid from",
            type: "date",
            value: v.valid_from ?? "",
            required: v.category === "visitor",
          },
          {
            name: "valid_to",
            label: "Valid until",
            type: "date",
            value: v.valid_to ?? "",
            required: v.category === "visitor",
          },
        ],
      });
      if (!a) return;
      const patch = {
        owner_name: a.owner_name.trim(),
        phone: a.phone.trim(),
        vehicle_type: a.vehicle_type,
        color: a.color.trim() || null,
        valid_from: a.valid_from || null,
        valid_to: a.valid_to || null,
      };
      if (await attempt(() => ctx.sb.from("vehicles").update(patch).eq("id", v.id), "Saved.")) {
        done();
      }
    },
    "ghost",
  );
  makeBtn(
    dangerGroup,
    "Delete",
    ["M3 6h18", "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"],
    async () => {
      const deleted = await confirmBox({
        title: "Delete vehicle?",
        eyebrow: "Permanent Removal",
        subject: `${v.plate} · ${v.owner_name}`,
        message:
          `${v.plate} will be removed from all active lists and its QR gate pass will stop working immediately.`,
        note: "Past entry and exit scan history will remain in the audit logs.",
        okText: "Delete Vehicle",
        danger: true,
        onConfirm: () =>
          attempt(
            () => ctx.sb.rpc("soft_delete", { p_table: "vehicles", p_id: v.id }),
            "Vehicle deleted.",
          ),
      });
      if (deleted) {
        done(false);
      }
    },
    "ghost danger-text",
  );

  const hasSide = sideCol.childElementCount > 0;
  const body = h("div", { class: `vd-body ${hasSide ? "" : "is-single"}`.trim() }, mainCol);
  if (hasSide) body.append(sideCol);

  const footer = h("footer", { class: "vd-footer" }, primaryGroup, dangerGroup);

  const shell = h(
    "div",
    { class: "vd-shell", tabindex: "-1" },
    h("div", { class: "vd-glow", "aria-hidden": "true" }),
    header,
    body,
    footer,
  );
  container.replaceChildren(shell);
  shell.focus({ preventScroll: true });
}
