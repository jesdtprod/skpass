import { requireStaff, sb, signOut } from "./auth.js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { createGateContact } from "./gate-contact.js";
import { enhanceGateSelect } from "./gate-dropdown.js";
import {
  createQueue,
  isNearExpiry,
  needsAttention,
  openStore,
  syncQueue,
} from "./offline-queue.js";
import { createPassList, openPassStore } from "./pass-list.js";
import { createPassSync } from "./pass-sync.js";
import { decideOffline, scanWithChoice, sendWithinBudget, within } from "./scan-request.js";
import {
  decisionChoices,
  describeFailure,
  describeResult,
  directionChoices,
  directionFor,
  isAuthError,
  isForbidden,
  isNetworkError,
  isToken,
  offlineDecided,
  offlineQuestion,
  offlineResult,
  readiness,
  resultVehicleDetails,
  SOUNDS,
  syncBarState,
  updatedText,
  VIBRATION,
} from "./scan-ui.js";

const $ = (id) => document.getElementById(id);
const video = $("video");
const gateSel = $("gate");
const startBtn = $("start");
const torchBtn = $("torch");
const camErr = $("camerr");
const banner = $("banner");
const overlay = $("overlay");

let stream = null;
let torchOn = false;
let busy = false; // a scan request or result screen is active
let started = false;
let starting = false;
let wantCamera = true;
let lastToken = "";
let lastTokenAt = 0;
let lastSaved = false; // that scan was saved on the phone
let audioCtx = null;
let wakeLock = null;
let overlayTimer = null;

const detector = "BarcodeDetector" in globalThis
  ? new BarcodeDetector({ formats: ["qr_code"] })
  : null;
const canvas = document.createElement("canvas");
const g2d = canvas.getContext("2d", { willReadFrequently: true });

// ------------------------------------------------------------------ setup
// allowOffline: a guard must be able to open the scanner with no signal.
const { user, profile } = await requireStaff(["guard", "admin"], { allowOffline: true });
$("who").textContent = profile.full_name;
$("session-card")?.classList.remove("is-loading");

const store = await openStore();
const queue = createQueue(store);
const passList = createPassList(await openPassStore(), { userId: user.id });
const passListReady = passList.load(); // not awaited: the camera does not need it
const MAX_AGE_HOURS = 72; // mirrors the offline_max_age_hours setting (server is the authority)

function setBanner(msg) {
  banner.textContent = msg;
  banner.hidden = !msg;
}

function updateNetworkBadge({ pending = 0, isSyncing = false } = {}) {
  const online = navigator.onLine;
  document.body.classList.toggle("is-offline", !online);
  const pill = $("net-status");
  if (!pill) return;
  const state = !online ? "offline" : isSyncing ? "syncing" : pending > 0 ? "queued" : "online";
  pill.dataset.state = state;
  $("net-label").textContent = !online
    ? "Offline Mode"
    : isSyncing
    ? "Syncing Queue"
    : pending > 0
    ? `${pending} Queued`
    : "Online";
  $("net-detail").textContent = !online
    ? pending > 0
      ? `${pending} scan${pending === 1 ? "" : "s"} saved locally`
      : "Local queue active"
    : isSyncing
    ? "Uploading saved scans…"
    : pending > 0
    ? "Ready to upload"
    : "Live gate verification";
}
updateNetworkBadge();

// ---- gate list: cached so the scanner can start offline
const GATES_KEY = "skpass.gates.v1";
function saveGates(list) {
  try {
    localStorage.setItem(GATES_KEY, JSON.stringify({ at: Date.now(), list }));
  } catch { /* ignore */ }
}
function cachedGates() {
  try {
    return JSON.parse(localStorage.getItem(GATES_KEY) ?? "null")?.list ?? null;
  } catch {
    return null;
  }
}

async function loadGates() {
  gateSel.replaceChildren(new Option("Choose a gate…", ""));
  let list = null;
  let usedCache = false;
  const { data, error } = await sb.from("gates").select("id, code, name, location, direction_mode")
    .eq("active", true).order("name").retry(!cachedGates()); // a saved list is ready at once
  if (!error) {
    list = data;
    saveGates(list);
  } else {
    list = cachedGates();
    usedCache = !!list;
    if (!list) {
      $("gate-card")?.classList.remove("is-loading");
      return setBanner("Could not load gates. Check your connection.");
    }
  }
  for (const g of list) {
    const lane = g.direction_mode === "in"
      ? "entrance only"
      : g.direction_mode === "out"
      ? "exit only"
      : null;
    const extra = [g.location, lane].filter(Boolean).join(" \u00b7 ");
    const label = extra ? `${g.name} (${extra})` : g.name;
    const option = new Option(label, g.id);
    option.dataset.name = g.name;
    option.dataset.detail = extra;
    option.dataset.mode = g.direction_mode ?? "";
    gateSel.append(option);
  }
  let saved = "";
  try {
    saved = localStorage.getItem("skpass.gate") ?? "";
  } catch { /* ignore */ }
  if (list.some((g) => g.id === saved)) gateSel.value = saved;
  else if (list.length === 1) gateSel.value = list[0].id; // one assigned gate: nothing to choose
  if (list.length === 0) {
    setBanner("No gate is assigned to your account. Ask an administrator to assign one.");
  } else if (usedCache) setBanner("Offline: using the gate list saved on this device.");
  $("gate-card")?.classList.remove("is-loading");
  updateStart();
}
function updateStart() {
  startBtn.disabled = starting || !gateSel.value;
  $("camera-status").textContent = started
    ? "Camera active"
    : gateSel.value
    ? "Ready to scan"
    : "Select a gate";
}
gateSel.addEventListener("change", () => {
  try {
    localStorage.setItem("skpass.gate", gateSel.value);
  } catch { /* ignore */ }
  updateStart();
  updateContact();
  if (gateSel.value) {
    wantCamera = true;
    startCamera();
  } else {
    stopCamera();
    wakeLock?.release?.().catch(() => {});
  }
});
await loadGates();
enhanceGateSelect(gateSel);

// ------------------------------------------------------------------ feedback
function play(pattern) {
  if (!audioCtx) return;
  let t = audioCtx.currentTime;
  for (const [freq, ms, type] of pattern) {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = 0.25;
    o.connect(g).connect(audioCtx.destination);
    o.start(t);
    o.stop(t + ms / 1000);
    t += ms / 1000 + 0.06;
  }
}

// ------------------------------------------------------------------ camera
function showCamError(msg) {
  camErr.textContent = msg;
  camErr.hidden = !msg;
  if (msg) $("camera-status").textContent = "Camera unavailable";
}

async function startCamera() {
  if (started || starting || !gateSel.value || document.hidden) return;
  starting = true;
  startBtn.disabled = true;
  startBtn.setAttribute("aria-busy", "true");
  try {
    showCamError("");
    $("camera-status").textContent = "Starting camera…";
    if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      return showCamError("The camera needs a secure (HTTPS) connection.");
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
    } catch (e) {
      const name = e?.name ?? "";
      return showCamError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera permission was denied. Allow camera access for this site in your browser settings, then reload."
          : name === "NotFoundError" || name === "OverconstrainedError"
          ? "No camera was found on this device."
          : "The camera could not be started. Close other apps using the camera and try again.",
      );
    }
    if (!wantCamera || document.hidden || !gateSel.value) {
      stopCamera();
      return;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      stopCamera();
      return showCamError("Tap Start scanning to enable the camera on this device.");
    }
    if (!stream || !wantCamera || document.hidden || !gateSel.value) {
      stopCamera();
      return;
    }
    const track = stream.getVideoTracks()[0];
    torchBtn.hidden = !track.getCapabilities?.().torch;
    started = true;
    $("startbox").hidden = true;
    document.body.classList.add("scanning");
    $("camera-status").textContent = "Camera active";
    $("stop").hidden = false;
    try {
      wakeLock = await navigator.wakeLock?.request("screen");
    } catch { /* optional */ }
    loop(++loopId);
  } finally {
    starting = false;
    startBtn.disabled = !gateSel.value;
    startBtn.removeAttribute("aria-busy");
  }
}

function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  started = false;
  document.body.classList.remove("scanning");
  $("startbox").hidden = false;
  $("stop").hidden = true;
  torchBtn.hidden = true;
  torchOn = false;
  torchBtn.textContent = "Torch: Off";
  updateStart();
}

$("stop").addEventListener("click", () => {
  // Ignore a tap that lands right after a result screen closes (a finger still on its way down).
  if (Date.now() - lastDismissAt < 800) return;
  wantCamera = false;
  stopCamera();
  wakeLock?.release?.().catch(() => {});
});

torchBtn.addEventListener("click", async () => {
  const track = stream?.getVideoTracks()[0];
  if (!track) return;
  torchOn = !torchOn;
  try {
    await track.applyConstraints({ advanced: [{ torch: torchOn }] });
    torchBtn.textContent = torchOn ? "Torch: On" : "Torch: Off";
  } catch {
    torchOn = false;
  }
});

// Release the camera when the page is hidden (battery, privacy) and resume when it returns.
document.addEventListener("visibilitychange", async () => {
  updateContact();
  if (document.visibilityState === "hidden") {
    stopCamera();
    wakeLock?.release?.().catch(() => {});
  } else {
    if (wantCamera && !started) await startCamera();
    syncNow("visible");
    if (navigator.onLine) passSync.refresh();
  }
});

async function decodeFrame() {
  if (!video.videoWidth) return null;
  if (detector) {
    const codes = await detector.detect(video);
    return codes[0]?.rawValue ?? null;
  }
  const scale = Math.min(1, 640 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  g2d.drawImage(video, 0, 0, canvas.width, canvas.height);
  const img = g2d.getImageData(0, 0, canvas.width, canvas.height);
  return globalThis.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })
    ?.data ?? null;
}

// Every camera start begins a new loop. An older one can still be waiting for the guard's choice
// (the phone was locked meanwhile); it must stop, or two loops would open screens over each other.
let loopId = 0;
async function loop(id) {
  if (!started || id !== loopId) return;
  if (!busy) {
    try {
      const text = await decodeFrame();
      if (text && !busy && id === loopId) await onCode(text.trim());
    } catch { /* transient decode error: keep scanning */ }
  }
  setTimeout(() => loop(id), 120);
}

// ------------------------------------------------------------------ scanning
async function onCode(text) {
  const now = Date.now();
  if (text === lastToken && now - lastTokenAt < 4000) { // same QR still in view
    // Once saved, it must leave the view first: a pass on a windshield would be saved again and again.
    if (lastSaved) lastTokenAt = now;
    return;
  }
  lastToken = text;
  lastTokenAt = now;
  lastSaved = false;
  busy = true;
  if (!isToken(text)) return showResult(describeFailure("notQr"));
  showCheckingSoon();
  try {
    const r = await scan(text);
    clearTimeout(slowTimer);
    if (r) showResult(r, !r.offline);
    else cancelScan();
  } catch {
    clearTimeout(slowTimer);
    showResult(describeFailure("server")); // never leave the guard on "Checking…"
  }
}

/** The guard chose not to record this scan. The same QR may still be in view: give it a moment. */
function cancelScan() {
  lastTokenAt = Date.now();
  checking = false;
  dismiss();
}

let slowTimer = null;
/** Only shown when the answer is not immediate, so a good signal does not flash a second screen. */
function showCheckingSoon() {
  clearTimeout(slowTimer);
  slowTimer = setTimeout(showChecking, 300);
}

function showChecking() {
  checking = true;
  clearTimeout(overlayTimer);
  overlay.className = "overlay checking";
  overlay.dataset.direction = "";
  $("ov-dir").textContent = "CHECKING…";
  $("ov-msg").textContent = "Wait for the result before letting the vehicle through.";
  for (
    const id of [
      "ov-media",
      "ov-identity",
      "ov-meta",
      "ov-list",
      "ov-gate-row",
      "ov-choices",
      "ov-continue",
    ]
  ) {
    $(id).hidden = true;
  }
  overlay.hidden = false;
}

/** One call to the server with a timeout, so a dead connection fails fast instead of hanging. */
async function callRpc(name, params, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await sb.rpc(name, params).abortSignal(ac.signal);
  } catch (e) {
    return { data: null, error: { message: String(e?.message ?? e), code: "" } };
  } finally {
    clearTimeout(t);
  }
}

const callScan = (params, ms) => callRpc("scan_vehicle", params, ms);

async function scan(token) {
  const key = crypto.randomUUID(); // reused on every retry AND on offline replay: never recorded twice
  const at = new Date().toISOString();
  const gate = gateSel.selectedOptions[0];
  const gateName = gate?.textContent ?? null;
  const params = {
    p_token: token,
    p_gate_id: gateSel.value,
    p_idempotency_key: key,
    p_can_ask: true,
  };
  // An unsent scan of the same vehicle must reach the server first, so this one waits behind it.
  // Phone storage can fail or hang (iPhones, after a time in the background): then do not wait.
  const behind = await within(queue.holds(user.id, token).catch(() => false), 500, false);
  let show = null; // the last screen when the server gave no answer
  const r = await scanWithChoice({
    online: navigator.onLine && !behind,
    direction: directionFor(gate?.dataset.mode),
    send: (direction) => {
      if (direction) {
        params.p_direction = direction;
        showCheckingSoon();
      }
      return sendWithinBudget({
        call: (ms) => callScan(params, ms),
        refresh: () => sb.auth.refreshSession(),
      });
    },
    askServer: (question) => askGuard(question, directionChoices(), true),
    decide: async (direction, maybeRecorded) => {
      await within(passListReady, 1000);
      const checked = await passList.check(token);
      const screen = (dir) => offlineResult(checked, gateName, dir, updatedText, maybeRecorded);
      const decided = await decideOffline({
        state: checked.state,
        direction,
        askDirection: () =>
          askGuard(
            offlineQuestion(checked, gateName, updatedText, maybeRecorded),
            directionChoices(maybeRecorded),
          ),
        askDecision: (dir) => askGuard(screen(dir), decisionChoices(dir)),
      });
      if (decided) {
        show = screen(decided.direction);
        if (show.result === "check") {
          show = offlineDecided(decided.decision, decided.direction, gateName);
        }
      }
      return decided;
    },
  });
  if (r.kind === "cancelled") return null;
  if (r.kind === "failure") return describeFailure(r.failure);
  if (r.kind === "result") {
    if (!document.hidden) setTimeout(() => syncNow("scan"), 400); // also flush any backlog
    return r.data;
  }

  // No connection, or no answer in time: keep the scan on the phone and send it later.
  await queue.add({
    key,
    token,
    gate_id: params.p_gate_id,
    gate_name: gateName,
    user_id: user.id,
    scanned_at: at,
    direction: r.direction,
    decision: r.decision,
  });
  lastSaved = true;
  unsent += 1;
  refreshBar();
  if (behind) syncNow("behind");
  // The server had checked the pass and asked for the direction before the connection was lost.
  return show ?? {
    ...offlineResult({ state: "valid", pass: null }, gateName, r.direction, updatedText),
    vehicle: r.question.vehicle,
  };
}

// ------------------------------------------------------------------ offline sync
let syncing = false;
let stopped = null; // why the last run stopped early: network | auth | forbidden
let syncedJustNow = 0;
let syncedTimer = null;
const reports = [];

/** Send one queued scan. Idempotent: the same key always returns the same answer. */
async function send(item) {
  const params = {
    p_token: item.token,
    p_gate_id: item.gate_id,
    p_idempotency_key: item.key,
    p_scanned_at: item.scanned_at,
    p_offline: true,
    p_direction: item.direction,
  };
  if (item.decision) params.p_decision = item.decision;
  let { data, error } = await callScan(params, 10000);
  if (error && isAuthError(error)) {
    const { error: refreshErr } = await sb.auth.refreshSession();
    if (refreshErr) return { kind: isNetworkError(refreshErr) ? "network" : "auth" };
    ({ data, error } = await callScan(params, 10000));
  }
  if (!error) return { kind: "result", data };
  if (isAuthError(error)) return { kind: "auth" };
  if (isForbidden(error)) return { kind: "forbidden" };
  if (isNetworkError(error)) return { kind: "network" };
  return { kind: "error", message: error.message };
}

async function doSync() {
  const before = await queue.counts(user.id);
  if (!before.pending) return refreshBar();
  syncing = true;
  stopped = null;
  let done = 0;
  refreshBar({ pending: before.pending });
  let summary;
  try {
    summary = await syncQueue(queue, user.id, send, {
      onItem: () => {
        done += 1;
        refreshBar({ pending: Math.max(0, before.pending - done) });
      },
    });
  } catch { // the phone's storage failed: leave the rest for the next try
    syncing = false;
    return refreshBar();
  }
  syncing = false;
  stopped = summary.stopped;
  if (summary.sent > 0) {
    syncedJustNow = summary.sent;
    clearTimeout(syncedTimer);
    syncedTimer = setTimeout(() => {
      syncedJustNow = 0;
      refreshBar();
    }, 8000);
  }
  if (needsAttention(summary)) {
    reports.push(summary);
    maybeShowReport();
  }
  await refreshBar();
  await refreshHistory();
}

let syncAgain = false; // a scan was saved while the others were being sent
/** Run a sync once at a time, even with several tabs open (Web Locks where available). */
async function syncNow(_reason) {
  if (!navigator.onLine) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncAgain = false;
  if (navigator.locks?.request) {
    await navigator.locks.request("skpass-sync", { ifAvailable: true }, async (lock) => {
      if (lock) await doSync();
    });
  } else await doSync();
  if (syncAgain && !stopped) syncNow("again");
}

// ------------------------------------------------------------------ pass list for offline use
function showReadiness() {
  const line = readiness(passList.status(), updatedText);
  $("readiness").textContent = line.text;
  $("readiness").dataset.tone = line.tone;
  $("readiness").hidden = false;
}

async function fetchPassList(since) {
  const { data, error } = await callRpc("pass_list", { p_since: since }, 60_000);
  if (!error) return { kind: "ok", data };
  // Only the function's own refusal erases the list. "Permission denied" can also mean that the
  // session could not be renewed on a weak signal.
  return { kind: error.message === "forbidden" ? "forbidden" : "failed" };
}

const passSync = createPassSync({
  list: passList,
  fetchList: fetchPassList,
  subscribe: (onChange) => {
    const channel = sb.channel("pass-list")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "pass_list_version" },
        onChange,
      )
      // Also after a lost connection: changes were missed meanwhile.
      .subscribe((status) => status === "SUBSCRIBED" && onChange());
    return () => sb.removeChannel(channel);
  },
  onUpdate: showReadiness,
  active: () => navigator.onLine && !document.hidden,
});

async function startPassSync() {
  await passListReady;
  showReadiness();
  setInterval(showReadiness, 60_000); // the list also gets old with no connection
  navigator.storage?.persist?.().catch(() => {});
  passSync.start();
}

// ------------------------------------------------------------------ gate contact
/** A random id for this browser: the command center counts phones, it does not identify them. */
function deviceId() {
  let id = null;
  try {
    id = localStorage.getItem("skpass.device");
    if (!id) localStorage.setItem("skpass.device", id = crypto.randomUUID());
  } catch { /* storage unavailable: a new id for each visit */ }
  return id ?? crypto.randomUUID();
}
const device = deviceId();
let accessToken = null; // kept at hand: a page that is closing cannot wait for the session
let unsent = 0; // the same: this guard's scans that the server does not have, as last counted

const contact = createGateContact({
  send: async (gateId, closed) => {
    const params = { p_gate_id: gateId, p_device_id: device, p_closed: closed };
    if (!closed) {
      const { data } = await sb.auth.getSession();
      accessToken = data.session?.access_token ?? null;
      return callRpc("report_gate_contact", params, 10_000);
    }
    if (!accessToken) return;
    await fetch(`${SUPABASE_URL}/rest/v1/rpc/report_gate_contact`, {
      method: "POST",
      keepalive: true, // is still sent when the page goes away
      headers: {
        apikey: SUPABASE_ANON_KEY,
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(params),
    });
  },
  pending: () =>
    within(queue.counts(user.id).then((c) => c.pending + c.failed).catch(() => 0), 500, 0),
  waiting: () => unsent,
});
/** Reported as open only while a guard can scan here; a locked phone is closed, not lost. */
function updateContact() {
  if (document.hidden) contact.close();
  else contact.open(gateSel.value);
}
addEventListener("pagehide", () => contact.close());
addEventListener("pageshow", (event) => event.persisted && updateContact());

// ---- sync bar + review list
const bar = $("syncbar");
async function refreshBar(override = {}) {
  const c = await queue.counts(user.id);
  unsent = c.pending + c.failed;
  const s = syncBarState({
    online: navigator.onLine,
    pending: override.pending ?? c.pending,
    failed: c.failed,
    others: c.others,
    syncing,
    syncedJustNow,
    nearExpiry: isNearExpiry(c.oldest, MAX_AGE_HOURS),
    stopped,
    degraded: !!store.degraded,
  });
  bar.hidden = !s.visible;
  bar.dataset.tone = s.tone;
  bar.classList.toggle("is-syncing", syncing);
  $("sync-text").textContent = s.text;
  $("sync-now").hidden = !s.canSync;
  $("sync-retry").hidden = !s.canRetry;
  updateNetworkBadge({ pending: override.pending ?? c.pending, isSyncing: syncing });
}

const fmtTime = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
/** The time, with the date when it was not today. */
function fmtWhen(iso) {
  const at = new Date(iso);
  if (at.toDateString() === new Date().toDateString()) return fmtTime(iso);
  return `${at.toLocaleDateString([], { month: "short", day: "numeric" })}, ${fmtTime(iso)}`;
}

const HISTORY_SHOWN = 100; // more are kept, but a longer list is slow to draw
async function refreshHistory() {
  const h = await queue.history();
  const list = $("synclist");
  list.replaceChildren();
  $("synchist").hidden = h.length === 0;
  const countEl = $("synchist-count");
  if (countEl) countEl.textContent = String(h.length);
  for (const e of h.slice(0, HISTORY_SHOWN)) {
    const li = document.createElement("li");
    li.dataset.result = e.result;
    li.textContent = `${fmtWhen(e.scanned_at)} · ${e.plate ?? "unknown QR"}${
      e.gate ? ` · ${e.gate}` : ""
    } · ${
      e.result === "ok"
        ? (e.direction === "IN"
          ? "Entry Recorded"
          : e.direction === "OUT"
          ? "Exit Recorded"
          : "Recorded")
        : (e.message ?? e.result)
    }`;
    list.append(li);
  }
}

$("sync-now").addEventListener("click", () => syncNow("button"));
$("sync-retry").addEventListener("click", async () => {
  await queue.retryFailed(user.id);
  await refreshBar();
  syncNow("retry");
});

addEventListener("online", () => {
  setBanner("");
  refreshBar();
  syncNow("online");
  passSync.refresh();
});
addEventListener("offline", () => {
  setBanner("You are offline. Scans are saved on this device and sent when you reconnect.");
  refreshBar();
});
if (!navigator.onLine) {
  setBanner("You are offline. Scans are saved on this device and sent when you reconnect.");
}
/** Scans the server refused are tried again by themselves, not only when the guard taps Retry. */
const RETRY_EVERY_MS = 3600_000;
let retriedAt = 0;
async function retryRefused() {
  if (!navigator.onLine || Date.now() - retriedAt < RETRY_EVERY_MS) return;
  retriedAt = Date.now();
  await queue.retryFailed(user.id).catch(() => {});
}
setInterval(async () => {
  if (document.hidden) return;
  await retryRefused();
  syncNow("timer");
}, 20000);

// ---- sign out: do not silently strand saved scans
$("signout").addEventListener("click", async () => {
  const c = await queue.counts(user.id);
  if (
    c.pending + c.failed > 0 &&
    !confirm(
      `${
        c.pending + c.failed
      } saved scan(s) have not been sent yet. They stay on this device and ` +
        "are sent after you sign in again. Sign out anyway?",
    )
  ) return;
  passSync.stop(); // or a late answer would save the list again
  contact.close();
  signOut();
});

// ------------------------------------------------------------------ result screen
let resultVersion = 0;
let checking = false; // waiting for the server: the screen cannot be dismissed
let asking = false; // waiting for the guard's choice: only its buttons close the screen
function showResult(r, fromServer = false) {
  const version = ++resultVersion;
  const d = describeResult(r);
  checking = false;
  asking = false; // askGuard sets it again once the question is complete
  $("ov-continue").hidden = false;
  $("ov-choices").hidden = true;
  overlay.className = `overlay ${d.tone}`;
  // The direction colours the screen only when it is the result, not on an amber warning.
  overlay.dataset.direction = d.title === r.direction ? r.direction : "";
  $("ov-dir").textContent = d.title;
  $("ov-msg").textContent = r.message ?? "";
  $("ov-gate").textContent = r.gate?.name ?? "";
  const v = r.vehicle;
  const details = resultVehicleDetails(v);
  $("ov-identity").hidden = !v;
  $("ov-media").hidden = !v;
  $("ov-gate-row").hidden = !r.gate?.name;
  $("ov-type").textContent = details.type;
  $("ov-color").textContent = details.color;
  $("ov-plate").textContent = v?.plate ?? "";
  $("ov-owner").textContent = v?.owner_name ?? "";
  const cat = $("ov-cat");
  cat.textContent = details.category;
  cat.className = `badge cat-${v?.category ?? "none"}`;
  cat.hidden = !v;
  const meta = [];
  if (v?.category === "visitor" && v.host_name) meta.push(`Visiting ${v.host_name}`);
  if (v?.valid_to) meta.push(`Valid until ${v.valid_to}`);
  $("ov-meta").textContent = meta.join(" · ");
  $("ov-meta").hidden = !meta.length;
  const list = $("ov-list");
  list.replaceChildren();
  for (const line of r.list ?? []) {
    const li = document.createElement("li");
    li.textContent = line;
    list.append(li);
  }
  list.hidden = !(r.list?.length);
  const photo = $("ov-photo");
  const media = $("ov-media");
  const loadingPhoto = !!(fromServer && v?.photo_path);
  photo.hidden = true;
  photo.removeAttribute("src");
  photo.alt = v?.plate ? `Registered vehicle ${v.plate}` : "Registered vehicle";
  media.classList.toggle("is-photo-loading", loadingPhoto);
  $("ov-photo-empty").hidden = false;
  $("ov-photo-status").textContent = loadingPhoto
    ? "Loading vehicle photo…"
    : r.offline
    ? "Photos need a connection"
    : "No vehicle photo provided";
  photo.onload = () => {
    if (version !== resultVersion || overlay.hidden) return;
    media.classList.remove("is-photo-loading");
    photo.hidden = false;
    $("ov-photo-empty").hidden = true;
  };
  photo.onerror = () => {
    if (version !== resultVersion) return;
    media.classList.remove("is-photo-loading");
    photo.hidden = true;
    $("ov-photo-empty").hidden = false;
    $("ov-photo-status").textContent = "Vehicle photo unavailable";
  };
  overlay.hidden = false;
  overlay.querySelector(".scan-result-card").scrollTop = 0; // where the last screen was left
  $("ov-continue").focus({ preventScroll: true });

  play(SOUNDS[d.sound]);
  navigator.vibrate?.(VIBRATION[d.sound]);

  if (fromServer && v?.photo_path) {
    sb.storage.from("vehicle-photos").createSignedUrl(v.photo_path, 60).then(({ data }) => {
      if (version !== resultVersion || overlay.hidden) return;
      if (data?.signedUrl) {
        photo.src = data.signedUrl;
      } else {
        media.classList.remove("is-photo-loading");
        $("ov-photo-status").textContent = "Vehicle photo unavailable";
      }
    }).catch(() => {
      if (version === resultVersion) {
        media.classList.remove("is-photo-loading");
        $("ov-photo-status").textContent = "Vehicle photo unavailable";
      }
    });
  }
  clearTimeout(overlayTimer);
  if (d.hold > 0) overlayTimer = setTimeout(dismiss, d.hold); // reports stay until tapped
}

/** Show a question and wait for the guard. Resolves to the value of the button that was tapped. */
function askGuard(result, choices, fromServer = false) {
  clearTimeout(slowTimer);
  return new Promise((resolve) => {
    showResult(result, fromServer);
    const shownAt = performance.now();
    const box = $("ov-choices");
    box.replaceChildren(...choices.map(({ value, label }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.dataset.choice = value ?? "";
      b.addEventListener("click", () => {
        // A double tap must not answer the next question, which has its buttons in the same place.
        if (!asking || performance.now() - shownAt < 500) return;
        asking = false;
        for (const other of box.children) other.disabled = true;
        resolve(value);
      });
      return b;
    }));
    box.hidden = false;
    $("ov-continue").hidden = true;
    asking = true;
    // Focus the question, not a button: a stray Enter must not choose for the guard.
    const title = $("ov-dir");
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  });
}

/** After offline scans were replayed: anything denied or flagged must be seen by a person. */
function maybeShowReport() {
  if (!reports.length || !overlay.hidden || busy) return; // after the current scan or screen
  const merged = reports.splice(0).reduce((a, s) => ({
    sent: a.sent + s.sent,
    denied: a.denied.concat(s.denied),
    warnings: a.warnings.concat(s.warnings),
    parked: a.parked + s.parked,
  }), { sent: 0, denied: [], warnings: [], parked: 0 });
  const line = (e, label) =>
    `${fmtWhen(e.scanned_at)} · ${e.plate ?? "unknown QR"}${
      e.gate ? ` · ${e.gate}` : ""
    } · ${label}: ${e.message ?? e.code ?? ""}`;
  const list = [
    ...merged.denied.map((e) => line(e, "NOT ALLOWED")),
    ...merged.warnings.map((e) => line(e, "Warning")),
  ];
  if (merged.parked) {
    list.push(`${merged.parked} scan(s) could not be sent. Tap "Retry" under the camera.`);
  }
  busy = true;
  showResult({
    result: "report",
    code: merged.denied.length ? "sync_denied" : "sync_warn",
    message: `${merged.sent} saved scan(s) were sent. ${list.length} need your attention:`,
    list,
    vehicle: null,
    gate: null,
  });
}

let lastDismissAt = 0;
function dismiss() {
  if (checking || asking) return; // an answer is still coming
  clearTimeout(overlayTimer);
  overlay.hidden = true;
  resultVersion++;
  busy = false;
  if (lastSaved) lastTokenAt = Date.now(); // the QR may still be in view, see onCode
  maybeShowReport();
  lastDismissAt = Date.now();
  if (overlay.hidden) {
    // While scanning, never park focus on "Stop Camera": a stray Enter/Space (or a scanner
    // wedge) would switch the camera off. Drop focus on the camera view instead, which does
    // nothing when activated.
    if (started) {
      const view = $("video").closest(".viewport") ?? $("video");
      view.tabIndex = -1;
      view.focus({ preventScroll: true });
    } else startBtn.focus({ preventScroll: true });
  }
}
overlay.addEventListener("click", (event) => {
  if (event.target === overlay || event.target.closest("#ov-continue")) dismiss();
});
overlay.addEventListener("keydown", (event) => {
  if (event.key === "Escape") dismiss();
  if (event.key === "Tab") {
    event.preventDefault();
    const buttons = [...overlay.querySelectorAll("button")].filter((b) =>
      !b.disabled && b.offsetParent
    );
    const at = buttons.indexOf(document.activeElement);
    const next = event.shiftKey ? (at <= 0 ? buttons.length : at) - 1 : (at + 1) % buttons.length;
    buttons[next]?.focus();
  }
});

startBtn.addEventListener("click", async () => {
  if (startBtn.disabled) return;
  unlockFeedbackAudio();
  wantCamera = true;
  await startCamera();
});

function unlockFeedbackAudio() {
  try {
    audioCtx ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    audioCtx.resume?.().catch(() => {});
  } catch { /* Camera scanning does not depend on audio support. */ }
}
document.addEventListener("pointerdown", unlockFeedbackAudio, { once: true });
document.addEventListener("keydown", unlockFeedbackAudio, { once: true });

// First paint of the offline status, then flush anything left from an earlier session.
await refreshBar();
await refreshHistory();
retryRefused().then(() => syncNow("start"));
updateContact();
const cameraReady = gateSel.value && !document.hidden ? startCamera() : null;
// The list must not slow the camera down, but a camera question left open must not stop the list.
Promise.race([cameraReady, new Promise((r) => setTimeout(r, 4000))]).finally(startPassSync);
