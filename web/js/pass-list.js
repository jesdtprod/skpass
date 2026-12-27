// The list of passes kept on a guard's phone, so a QR can be checked with no connection.
// It holds no phone number, ID number, photo or QR code: a QR is recognised by its SHA-256 hash.
// It lives apart from the queue of unsent scans, which this file never touches.
// No DOM and no network here, so the rules can be unit-tested.

const HOUR = 3600_000;
const STALE_MS = 24 * HOUR;
const CLOCK_LIMIT_MS = 2 * 60_000;
// The phone's clock moved back past the last update: the age of the list cannot be trusted.
const BACKWARDS_LIMIT_MS = HOUR;

/** In-memory store (tests, and the fallback when IndexedDB is unavailable). */
export function memoryPassStore() {
  let state = null;
  return {
    read: () => Promise.resolve(structuredClone(state)),
    write: (next) => {
      state = structuredClone(next);
      return Promise.resolve();
    },
    clear: () => {
      state = null;
      return Promise.resolve();
    },
  };
}

/** The whole list is one record, so an update is saved completely or not at all. */
function idbPassStore(name = "skpass-passes") {
  const run = async (mode, act) => {
    const db = await new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) return reject(new Error("no indexedDB"));
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("state");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("state", mode);
        const req = act(tx.objectStore("state"));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error("aborted"));
      });
    } finally {
      db.close();
    }
  };
  return {
    read: async () => (await run("readonly", (s) => s.get("list"))) ?? null,
    write: (state) => run("readwrite", (s) => s.put(state, "list")),
    clear: () => run("readwrite", (s) => s.delete("list")),
  };
}

/** Try IndexedDB; if it is unusable (private mode, blocked), use memory and say so. */
export async function openPassStore() {
  try {
    const s = idbPassStore();
    await s.read();
    return s;
  } catch {
    return { ...memoryPassStore(), degraded: true };
  }
}

/** Remove the list from this phone (sign-out, or an account that may not scan). */
export async function erasePassList() {
  try {
    await idbPassStore().clear();
  } catch { /* nothing was saved */ }
}

/** The same value as token_hash() in the database. */
export async function hashToken(token) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** "2026-12-31" in the site's timezone. */
function dayIn(timezone, ms) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Whether an answer of pass_list() arrived complete and can be used. */
function isComplete(a) {
  if (
    !a || a.access_version !== 1 || !Number.isSafeInteger(a.version) || typeof a.full !== "boolean"
  ) return false;
  if (
    !Array.isArray(a.passes) || !Array.isArray(a.removed) || !Array.isArray(a.enabled_gate_ids) ||
    !a.enabled_gate_ids.every((id) => typeof id === "string")
  ) return false;
  if (
    a.access_level_policies &&
    (typeof a.access_level_policies !== "object" ||
      !Object.entries(a.access_level_policies).every(([level, p]) =>
        ["regular", "vip"].includes(level) && Array.isArray(p?.gate_ids) &&
        p.gate_ids.every((id) => typeof id === "string")
      ))
  ) return false;
  if (!(a.max_age_hours > 0) || Number.isNaN(Date.parse(a.server_time))) return false;
  if (
    !a.passes.every((p) =>
      typeof p?.id === "string" && /^[0-9a-f]{64}$/.test(p.h) && typeof p.status === "string" &&
      (!p.access_level ||
        (["regular", "vip", "vvip"].includes(p.access_level) && Array.isArray(p.gate_ids) &&
          p.gate_ids.every((id) => typeof id === "string"))) &&
      (!p.starts_at || Number.isFinite(Date.parse(p.starts_at))) &&
      (!p.ends_at || Number.isFinite(Date.parse(p.ends_at)))
    )
  ) return false;
  try {
    dayIn(a.timezone, 0);
    return typeof a.timezone === "string";
  } catch {
    return false;
  }
}

export function createPassList(store, { userId, now = () => Date.now() }) {
  let state = null; // { user_id, version, timezone, max_age_hours, checked_at, clock_off, passes }
  let byHash = new Map();
  let degraded = !!store.degraded;

  const use = (next) => {
    state = next;
    byHash = new Map((next?.passes ?? []).map((p) => [p.h, p]));
  };
  /** Storage may fail at any time; the list in memory keeps working until the page closes. */
  const save = async (write) => {
    try {
      await write();
      degraded = !!store.degraded;
    } catch {
      degraded = true;
    }
  };
  const usable = () => {
    if (!state) return false;
    const age = now() - state.checked_at;
    return age >= -BACKWARDS_LIMIT_MS && age <= state.max_age_hours * HOUR;
  };
  const clear = async () => {
    use(null);
    await save(() => store.clear());
  };

  return {
    clear,

    /** Read the saved list. One that is too old, or belongs to another guard, is erased. */
    async load() {
      let saved = null;
      try {
        saved = await store.read();
      } catch {
        degraded = true;
      }
      if (!saved) return;
      use(saved);
      if (saved.access_version !== 1 || saved.user_id !== userId || !usable()) await clear();
    },

    /** Take an answer of pass_list(). False when it was refused; the list is then unchanged. */
    async apply(answer) {
      if (!isComplete(answer)) return false;
      let passes = answer.passes;
      if (!answer.full) {
        if (!state || answer.version < state.version) return false;
        const byId = new Map(state.passes.map((p) => [p.id, p]));
        for (const id of answer.removed) byId.delete(id);
        for (const p of answer.passes) byId.set(p.id, p);
        passes = [...byId.values()];
      }
      const at = now();
      use({
        access_version: answer.access_version,
        enabled_gate_ids: answer.enabled_gate_ids,
        access_level_policies: answer.access_level_policies || {},
        user_id: userId,
        version: answer.version,
        timezone: answer.timezone,
        max_age_hours: answer.max_age_hours,
        checked_at: at,
        clock_off: Math.abs(at - Date.parse(answer.server_time)) > CLOCK_LIMIT_MS,
        passes,
      });
      await save(() => store.write(state));
      return true;
    },

    /** The version to ask changes for, or null when the phone has no usable list. */
    version: () => usable() ? state.version : null,

    status: () => ({
      count: state?.passes.length ?? 0,
      checkedAt: state?.checked_at ?? null,
      usable: usable(),
      stale: !!state && now() - state.checked_at > STALE_MS,
      clockOff: !!state?.clock_off,
      degraded,
    }),

    /**
     * Look up a scanned QR. `state`: valid, blocked, expired, not_yet_valid, unknown (not on the
     * list) or no_list (nothing to compare with).
     */
    async check(token, gateId) {
      if (!usable()) return { state: "no_list", pass: null, checkedAt: null };
      const { checked_at: checkedAt, timezone } = state;
      const passes = byHash;
      const pass = passes.get(await hashToken(token)) ?? null;
      if (!pass) return { state: "unknown", pass, checkedAt };
      if (gateId && state.enabled_gate_ids && !state.enabled_gate_ids.includes(gateId)) {
        return { state: "invalid_gate", pass, checkedAt };
      }
      const today = dayIn(timezone, now());
      const verdict = pass.status !== "approved"
        ? "blocked"
        : pass.ends_at && now() >= Date.parse(pass.ends_at)
        ? "expired"
        : pass.starts_at && now() < Date.parse(pass.starts_at)
        ? "not_yet_valid"
        : pass.to && pass.to < today
        ? "expired"
        : pass.from && pass.from > today
        ? "not_yet_valid"
        : pass.access_level && pass.access_level !== "vvip" &&
            !(state.access_level_policies?.[pass.access_level]?.gate_ids || pass.gate_ids)
              ?.includes(gateId)
        ? "wrong_gate"
        : "valid";
      return { state: verdict, pass, checkedAt };
    },
  };
}
