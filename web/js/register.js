import { mountCaptcha } from "./captcha.js";
import { registerVehicle } from "./api.js";
import { saveVehicle } from "./store.js";
import { shrinkImage } from "./image.js";
import { photoProblem, validateRegistrationFields } from "./registration-validation.js";

const form = document.getElementById("reg-form");
const submitBtn = document.getElementById("submit");
const alertBox = document.getElementById("alert");
const submittingSkeleton = document.getElementById("submitting-skeleton");
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${
  String(now.getDate()).padStart(2, "0")
}`;

// ---- category switch: show only the fields that apply
function showCategory(cat) {
  document.querySelectorAll("[data-cat]").forEach((el) => {
    const on = el.dataset.cat === cat;
    el.hidden = !on;
    el.querySelectorAll("input, select").forEach((i) => {
      i.disabled = !on;
      i.required = on && i.name !== "id_number";
    });
  });
  form.querySelectorAll(".role-btn").forEach((button) => {
    button.classList.toggle("tab-active", button.dataset.role === cat);
  });
  document.getElementById("category-hint").textContent = {
    employee: "Provide your office or department details.",
    official: "Provide your position and agency details.",
    visitor: "Tell us who you are visiting and choose your visit dates.",
  }[cat];
}
form.querySelectorAll('input[name="category"]').forEach((r) =>
  r.addEventListener("change", () => {
    showCategory(r.value);
    presentErrors({}, false);
  })
);
showCategory(form.querySelector('input[name="category"]:checked').value);

form.valid_from.min = today;
form.valid_to.min = today;
form.valid_from.addEventListener(
  "change",
  () => form.valid_to.min = form.valid_from.value || today,
);

// ---- idempotency key survives a failed attempt, so a retry is safe
function requestKey() {
  try {
    let k = sessionStorage.getItem("skpass.reqkey");
    if (!k) {
      k = crypto.randomUUID();
      sessionStorage.setItem("skpass.reqkey", k);
    }
    return k;
  } catch {
    return crypto.randomUUID();
  }
}
function clearRequestKey() {
  try {
    sessionStorage.removeItem("skpass.reqkey");
  } catch { /* ignore */ }
}

// ---- Turnstile
const captchaMessages = {
  loading: "Loading verification...",
  ready: "Complete the verification above.",
  verified: "Verification complete. You can submit your request.",
  expired: "Verification expired. Retry to continue.",
  error: "Verification could not load. Check your connection and retry.",
};
const captcha = mountCaptcha("#captcha", (state) => {
  document.getElementById("captcha-status").textContent = captchaMessages[state];
  document.getElementById("captcha-retry").hidden = !["error", "expired"].includes(state);
  if (state === "verified" && Object.values(captchaMessages).includes(alertBox.textContent)) {
    showAlert("");
  }
});
document.getElementById("captcha-retry").addEventListener("click", () => captcha.retry());

// ---- messages
let currentErrors = {};
function showAlert(msg, scroll = true) {
  alertBox.textContent = msg;
  alertBox.hidden = !msg;
  if (msg && scroll) alertBox.scrollIntoView({ block: "center" });
}
function control(name) {
  const input = [...form.elements].find((element) => element.name === name);
  return input?.closest(".custom-dropdown")?.querySelector(".dropdown-trigger") ??
    input?.closest(".calendar-control")?.querySelector(".calendar-trigger") ?? input;
}
function clearFieldErrors() {
  form.querySelectorAll(".field-error").forEach((e) => e.remove());
  form.querySelectorAll('[aria-invalid="true"]').forEach((input) => {
    input.removeAttribute("aria-invalid");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/)
      .filter((id) => id && !id.endsWith("-error"));
    if (ids.length) input.setAttribute("aria-describedby", ids.join(" "));
    else input.removeAttribute("aria-describedby");
  });
}
function fieldError(name, msg) {
  const input = [...form.elements].find((element) => element.name === name);
  if (!input) return;
  const p = document.createElement("p");
  p.id = `${input.id || name}-error`;
  p.className = "field-error";
  p.textContent = msg;
  (input.closest(".field") ?? input.parentElement).append(p);
  for (const target of new Set([input, control(name)])) {
    target?.setAttribute("aria-invalid", "true");
    const ids = target?.getAttribute("aria-describedby") ?? "";
    target?.setAttribute("aria-describedby", `${ids} ${p.id}`.trim());
  }
}
function presentErrors(errors, focus = true) {
  currentErrors = errors;
  clearFieldErrors();
  const entries = Object.entries(errors);
  showAlert(entries.length ? `Please check ${entries.length} highlighted field(s).` : "", focus);
  if (!entries.length) return;
  const summary = document.createElement("ul");
  for (const [name, message] of entries) {
    fieldError(name, message);
    const target = control(name);
    const item = document.createElement("li"), link = document.createElement("a");
    link.href = `#${target?.id || "reg-form"}`;
    link.textContent = message;
    link.addEventListener("click", (event) => {
      event.preventDefault();
      target?.focus();
      target?.scrollIntoView({ block: "center" });
    });
    item.append(link);
    summary.append(item);
  }
  alertBox.append(summary);
  if (focus) {
    const first = control(entries[0][0]) ?? alertBox;
    first?.focus();
    first?.scrollIntoView({ block: "center" });
  }
}
function clearCorrectedField(event) {
  const name = event.target.name;
  if (!currentErrors[name] || name === "photo") return;
  const errors = validateRegistrationFields(Object.fromEntries(new FormData(form)), today);
  if (!errors[name]) {
    const remaining = { ...currentErrors };
    delete remaining[name];
    presentErrors(remaining, false);
  }
}
form.addEventListener("input", clearCorrectedField);
form.addEventListener("change", clearCorrectedField);

// Photo controls stay outside the file input's overlay so Remove is always tappable.
const photoInput = form.photo;
const photoText = document.getElementById("file-chosen-text");
const removePhoto = document.getElementById("remove-photo");
const preview = document.createElement("img");
preview.className = "upload-preview";
preview.alt = "Selected vehicle photo";
preview.hidden = true;
photoText.parentElement.prepend(preview);
let previewUrl;
function updatePhoto() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
  preview.hidden = true;
  preview.removeAttribute("src");
  const file = photoInput.files?.[0], problem = photoProblem(file);
  removePhoto.hidden = !file;
  photoText.textContent = file
    ? `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`
    : "Choose a photo showing the vehicle and plate";
  const errors = { ...currentErrors };
  if (problem) errors.photo = problem;
  else delete errors.photo;
  presentErrors(errors, false);
  if (file && !problem) {
    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;
    preview.hidden = false;
  }
}
photoInput.addEventListener("change", updatePhoto);
removePhoto.addEventListener("click", () => {
  photoInput.value = "";
  updatePhoto();
  photoInput.focus();
});
preview.addEventListener("error", () => preview.hidden = true);
globalThis.addEventListener("pagehide", () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
});

function progress(message) {
  submitBtn.textContent = message;
  document.getElementById("submission-status").textContent = message;
}

const GENERIC = {
  captcha_failed: "Captcha check failed. Please try again.",
  rate_limited: "Too many attempts. Please wait a while and try again.",
  plate_already_registered: "This plate number is already registered or waiting for approval.",
  request_key_conflict:
    "This request may already have been received. Find your existing pass before starting another request.",
  retry: "Please press Submit once more.",
  network: "No connection. Check your internet and try again.",
  photo_upload_failed: "The photo could not be saved. Try another photo.",
};

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showAlert("");
  clearFieldErrors();
  const errors = validateRegistrationFields(Object.fromEntries(new FormData(form)), today);
  const photo = form.photo.files[0];
  const problem = photoProblem(photo);
  if (problem) errors.photo = problem;
  if (Object.keys(errors).length) return presentErrors(errors);
  currentErrors = {};
  if (!captcha.getToken()) {
    showAlert(captchaMessages[captcha.getState()]);
    document.getElementById("captcha").focus();
    document.getElementById("captcha").scrollIntoView({ block: "center" });
    return;
  }

  submitBtn.disabled = true;
  form.setAttribute("aria-busy", "true");
  progress(photo ? "Preparing photo..." : "Submitting...");
  if (submittingSkeleton) {
    submittingSkeleton.hidden = false;
    submittingSkeleton.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  try {
    const fd = new FormData(form);
    fd.set("idempotency_key", requestKey());
    fd.set("turnstile_token", captcha.getToken());
    fd.delete("photo");
    if (photo) {
      const processed = await shrinkImage(photo);
      const photoError = photoProblem(processed, true);
      if (photoError) return presentErrors({ photo: photoError });
      fd.set("photo", processed, processed.type === "image/jpeg" ? "photo.jpg" : photo.name);
    }
    progress("Submitting...");

    const { status, data } = await registerVehicle(fd);

    if (status === 201 || status === 200) {
      progress("Saving your request...");
      await saveVehicle({
        vehicle_id: data.vehicle_id,
        claim_secret: data.claim_secret,
        plate: fd.get("plate").toString().toUpperCase(),
        category: fd.get("category"),
        status: data.status,
        details: Object.fromEntries(
          [
            "owner_name",
            "vehicle_type",
            "color",
            "office",
            "position",
            "agency",
            "host_name",
            "purpose",
            "valid_from",
            "valid_to",
          ].filter((key) => fd.has(key)).map((key) => [key, fd.get(key)]),
        ),
      });
      clearRequestKey();
      form.hidden = true;
      alertBox.hidden = true;
      const success = document.getElementById("registration-success");
      const plateText = fd.get("plate").toString().toUpperCase();
      document.getElementById("success-reference").textContent =
        `Plate: ${plateText} · Reference: ${data.vehicle_id}`;
      const plateEl = document.getElementById("success-plate");
      const refEl = document.getElementById("success-ref-id");
      const statusPill = document.getElementById("success-status-pill");
      const badgeText = document.getElementById("success-badge-text");
      if (plateEl) plateEl.textContent = plateText;
      if (refEl) refEl.textContent = data.vehicle_id;
      const copyBtn = document.getElementById("copy-reference");
      if (copyBtn) {
        copyBtn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(String(data.vehicle_id));
            const label = copyBtn.querySelector("span");
            if (label) label.textContent = "Copied";
            copyBtn.classList.add("is-copied");
            setTimeout(() => {
              if (label) label.textContent = "Copy";
              copyBtn.classList.remove("is-copied");
            }, 2000);
          } catch { /* clipboard unavailable */ }
        };
      }
      document.getElementById("open-registered-pass").href = `../my-qr/?v=${
        encodeURIComponent(data.vehicle_id)
      }&new=1`;
      if (data.status === "approved") {
        document.getElementById("success-title").textContent = "Your pass is approved";
        document.getElementById("success-description").textContent =
          "Open My QR to view and present your active gate pass.";
        if (badgeText) badgeText.textContent = "Pass approved";
        if (statusPill) {
          statusPill.textContent = "Approved";
          statusPill.classList.add("is-approved");
        }
      }
      success.hidden = false;
      success.focus();
      success.scrollIntoView({ block: "center" });
      return;
    }
    if (status === 422 && data.fields) {
      presentErrors(data.fields);
    } else {
      showAlert(GENERIC[data.error] ?? "Something went wrong. Please try again.");
      if (["plate_already_registered", "request_key_conflict"].includes(data.error)) {
        const recovery = document.createElement("a");
        recovery.className = "registration-secondary";
        recovery.href = `../find/?plate=${encodeURIComponent(form.plate.value.toUpperCase())}`;
        recovery.textContent = "Find existing pass";
        alertBox.append(recovery);
      }
    }
    captcha.reset();
  } catch (error) {
    showAlert(
      "Your request could not be completed. Check your connection and try again; your details are kept here.",
    );
    alertBox.focus();
    console.error("Registration could not complete", error);
  } finally {
    form.removeAttribute("aria-busy");
    submitBtn.disabled = false;
    submitBtn.textContent = "Submit for Approval";
    if (submittingSkeleton) submittingSkeleton.hidden = true;
  }
});
