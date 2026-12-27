// Pure helpers for the scanner screen (no DOM, no network) so they can be unit-tested.

/** A valid SKPass QR holds only a 128-bit URL-safe token (22 chars); accept 16-64 to be tolerant. */
export function isToken(text) {
  return typeof text === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(text.trim());
}

/** How the result overlay should look/behave for a server response. */
export function describeResult(r) {
  const dir = r.direction ?? null;
  switch (r.result) {
    case "ok":
      return { tone: "ok", title: dir === "IN" ? "IN" : "OUT", hold: 5000, sound: "ok" };
    case "warning":
      return { tone: "warn", title: dir === "IN" ? "IN" : "OUT", hold: 4500, sound: "warn" };
    case "duplicate":
      return { tone: "dup", title: "ALREADY SCANNED", hold: 1500, sound: "dup" };
    case "saved": // a valid pass, checked against the list on the phone
      return { tone: "ok", title: dir === "IN" ? "IN" : "OUT", hold: 5000, sound: "ok" };
    case "check": // not on the list, or no list: waits for the guard
      return {
        tone: "warn",
        title: r.code === "no_list" ? "NOT CHECKED" : "NOT ON THE LIST",
        hold: 0,
        sound: "warn",
      };
    case "decided":
      return r.code === "turned_away"
        ? { tone: "deny", title: "TURNED AWAY", hold: 2500, sound: "dup" }
        : { tone: "warn", title: `LET ${dir}`, hold: 2500, sound: "dup" };
    case "choose":
      return { tone: "warn", title: "IN OR OUT?", hold: 0, sound: "warn" }; // waits for the guard
    case "report":
      return {
        tone: r.code === "sync_denied" ? "deny" : "warn",
        title: "CHECK OFFLINE SCANS",
        hold: 0,
        sound: "deny",
      };
    default:
      return { tone: "deny", title: "DENIED", hold: 5000, sound: "deny" };
  }
}

/** The direction a gate decides by itself; null at a two-way gate, where someone must choose. */
export function directionFor(mode) {
  return mode === "in" ? "IN" : mode === "out" ? "OUT" : null;
}

/** Buttons for the IN / OUT question. A null value sends and saves nothing more. */
export function directionChoices(maybeRecorded = false) {
  return [
    { value: "IN", label: "IN" },
    { value: "OUT", label: "OUT" },
    { value: null, label: maybeRecorded ? "Cancel, do not save" : "Cancel, do not record" },
  ];
}

/** Buttons for a pass that the phone could not check. */
export function decisionChoices(direction) {
  return [
    { value: "let_through", label: `LET ${direction}` },
    { value: "turned_away", label: "TURN AWAY" },
  ];
}

const SAVED = "Saved on this phone. It will be sent when you reconnect.";
const ASK_DIRECTION = "Is the vehicle going in or out?";
// The server's own words, see _scan_message() in the database.
const REFUSED = {
  blocked: "Vehicle is blocked",
  invalid_gate: "This gate is not available",
  wrong_gate: "This pass is not allowed at this gate",
  expired: "Pass has expired",
  not_yet_valid: "Pass is not valid yet",
};

/** A result screen filled from the pass list. `offline` tells it apart from a server answer. */
function offlineScreen(result, code, message, direction, pass, gateName) {
  return {
    result,
    code,
    message,
    direction,
    vehicle: pass && {
      plate: pass.plate,
      owner_name: pass.owner,
      category: pass.category,
      ...(pass.access_level
        ? {
          access_level: pass.access_level,
          allowed_gate_ids: pass.gate_ids,
          access_valid_from: pass.starts_at,
          access_valid_until: pass.ends_at,
        }
        : {}),
      vehicle_type: pass.type,
      color: pass.color,
      valid_to: pass.to,
    },
    gate: gateName ? { name: gateName } : null,
    offline: true,
  };
}

function notCheckedMessage({ state, checkedAt }, timeText, maybeRecorded) {
  return (maybeRecorded ? "No answer from the server. The scan may already be recorded. " : "") +
    (state === "no_list"
      ? "There is no usable pass list. "
      : `List updated ${timeText(checkedAt)}. `) +
    "Check the ID and the vehicle.";
}

/**
 * The screen for a pass that was looked up on the phone. `checked` comes from the pass list.
 * `maybeRecorded`: the request was sent but its answer never came, so the server may have
 * recorded the scan already.
 */
export function offlineResult(checked, gateName, direction, timeText, maybeRecorded = false) {
  const { state, pass } = checked;
  if (state === "valid") {
    return offlineScreen("saved", state, SAVED, direction, pass, gateName);
  }
  if (REFUSED[state]) return offlineScreen("denied", state, REFUSED[state], null, pass, gateName);
  const message = notCheckedMessage(checked, timeText, maybeRecorded);
  return offlineScreen("check", state, message, direction, null, gateName);
}

/** The IN / OUT question at a two-way gate when the server did not decide. */
export function offlineQuestion(checked, gateName, timeText, maybeRecorded = false) {
  const { state, pass } = checked;
  if (state === "valid") {
    const message = maybeRecorded
      ? `No answer from the server. The pass is valid, but the scan may already be recorded. ${ASK_DIRECTION}`
      : `The pass is valid. ${ASK_DIRECTION}`;
    return offlineScreen("choose", "choose_direction", message, null, pass, gateName);
  }
  const message = `${notCheckedMessage(checked, timeText, maybeRecorded)} ${ASK_DIRECTION}`;
  return offlineScreen("check", state, message, null, null, gateName);
}

/** Confirms what the guard chose for a pass that the phone could not check. */
export function offlineDecided(decision, direction, gateName) {
  return offlineScreen("decided", decision, SAVED, direction, null, gateName);
}

/** "1:40 PM", or "Dec 25, 1:40 PM" when that was not today. */
export function updatedText(ms, now = Date.now()) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    .replace(/\s/g, " "); // newer browsers use a narrow space here
  if (d.toDateString() === new Date(now).toDateString()) return time;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

/** Display registration details without substituting invented vehicle data. */
export function resultVehicleDetails(vehicle) {
  const proper = (value) =>
    String(value ?? "").trim().toLocaleLowerCase().replace(
      /\b\p{L}/gu,
      (letter) => letter.toLocaleUpperCase(),
    );
  const types = {
    car: "Car (Sedan / Hatchback)",
    suv: "SUV / Crossover",
    van: "Van / MPV",
    truck: "Pickup / Truck",
    motorcycle: "Motorcycle / Scooter",
    tricycle: "Tricycle / Three-Wheeler",
    other: "Other",
  };
  return {
    type: types[vehicle?.vehicle_type] ?? (proper(vehicle?.vehicle_type) || "Not provided"),
    color: proper(vehicle?.color) || "Not provided",
    category: proper(vehicle?.category),
  };
}

/** Overlay content for failures that are not a server decision (offline, expired session...). */
export function describeFailure(kind) {
  const map = {
    notQr: "Not an SKPass QR code",
    offline: "No connection. Check the network and scan again.",
    forbidden: "This account is not allowed to scan.",
    session: "Session expired. Please sign in again.",
    server: "Server error. Please scan again.",
  };
  return {
    result: "denied",
    code: kind,
    message: map[kind] ?? map.server,
    direction: null,
    vehicle: null,
    gate: null,
  };
}

/** Beep patterns: [frequency Hz, duration ms, waveform]. */
export const SOUNDS = {
  ok: [[880, 140, "sine"]],
  warn: [[660, 120, "square"], [660, 120, "square"]],
  dup: [[440, 60, "sine"]],
  deny: [[200, 450, "sawtooth"]],
};

export const VIBRATION = {
  ok: [80],
  warn: [100, 60, 100],
  dup: [30],
  deny: [300, 100, 300],
};

/** Retry only network-level failures (same idempotency key makes retries safe). */
export function isNetworkError(err) {
  if (!err) return false;
  // supabase-js reports a failed fetch as an error with an empty code and a fetch-style message;
  // real database/PostgREST errors always carry a code.
  return err.status === 0 ||
    (!err.code && /fetch|network|load failed|abort|timed? ?out/i.test(err.message ?? ""));
}

export function isAuthError(err) {
  return !!err && (err.status === 401 || err.code === "PGRST301" || /jwt/i.test(err.message ?? ""));
}

export function isForbidden(err) {
  return !!err && (err.code === "42501" || /forbidden/i.test(err.message ?? ""));
}

/**
 * The line under the gate choice: can this phone check passes without a connection?
 * `status` comes from the pass list; `timeText(ms)` writes a time for the guard.
 */
export function readiness({ count, checkedAt, usable, stale, clockOff, degraded }, timeText) {
  const warn = (text) => ({ tone: "warn", text });
  if (!usable) return warn("Not ready for offline. Connect once to download the pass list.");
  if (clockOff) return warn("This phone's clock is wrong. Offline dates may be wrong.");
  const updated = `updated ${timeText(checkedAt)}`;
  if (stale) return warn(`Pass list is old \u00b7 ${updated}. Connect to update it.`);
  if (degraded) return warn("Pass list is kept only until this page closes.");
  const passes = `${count.toLocaleString("en-US")} pass${count === 1 ? "" : "es"}`;
  return { tone: "ok", text: `Ready for offline \u00b7 ${passes} \u00b7 ${updated}` };
}

/** What to tell the guard about the offline queue. Pure, so it is unit-tested. */
export function syncBarState(
  {
    online,
    pending = 0,
    failed = 0,
    others = 0,
    leaving = 0,
    syncing = false,
    syncedJustNow = 0,
    nearExpiry = false,
    stopped = null,
    degraded = false,
  },
) {
  const plural = (n) => `${n} scan${n === 1 ? "" : "s"}`;
  const parts = [];
  const rank = { ok: 0, info: 1, warn: 2, error: 3 };
  let tone = "info";
  const raise = (t) => {
    if (rank[t] > rank[tone]) tone = t;
  };
  let canSync = false;
  let canRetry = false;
  if (degraded && !online) {
    parts.push("This device cannot save scans offline. Do not close this page.");
    raise("error");
  }
  if (syncing) {
    parts.push(`Syncing ${plural(pending)}…`);
  } else if (pending > 0) {
    if (!online) {
      parts.push(`Offline. ${plural(pending)} saved on this device.`);
      raise("warn");
    } else if (stopped === "auth") {
      parts.push(`Sign in again to send ${plural(pending)} saved on this device.`);
      raise("error");
    } else if (stopped === "forbidden") {
      parts.push(`This account cannot send ${plural(pending)}. Ask an administrator.`);
      raise("error");
    } else {
      parts.push(`${plural(pending)} waiting to sync.`);
      raise("warn");
      canSync = true;
    }
    if (nearExpiry) {
      parts.push(
        "Some are close to the age limit; sync soon or the time will be set to the sync time.",
      );
      raise("error");
    }
  } else if (!online && !degraded) {
    parts.push("Offline. Scans will be saved on this device.");
    raise("warn");
  } else if (syncedJustNow > 0) {
    parts.push(`${plural(syncedJustNow)} synced.`);
    tone = "ok";
  }
  if (failed > 0) {
    parts.push(`${plural(failed)} could not be sent.`);
    raise("error");
    canRetry = true;
  }
  if (others > 0) {
    parts.push(`${plural(others)} from another user are saved here and sync when they sign in.`);
  }
  if (leaving > 0) {
    parts.push(`${plural(leaving)} from a guard who signed out will be sent automatically.`);
  }
  // Routine offline status and saved counts already appear in the network badge.
  const visible = parts.length > 0 && (online || tone === "error" || others > 0);
  return { text: parts.join(" "), tone, canSync, canRetry, visible };
}
