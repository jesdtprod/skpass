// Staff authentication (Supabase Auth) + role guard. Requires vendor/supabase.js loaded first.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { AUTH_KEY, leaveSession } from "./left-sessions.js";
import { hasUnsent, openStore } from "./offline-queue.js";
import { erasePassList } from "./pass-list.js";

export const sb = globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_KEY },
});

// Where each role lands after login.
export const HOME = { guard: "../scan/", admin: "../admin/" };

const PROFILE_KEY = "skpass.profile";

/** A failed fetch (no signal, DNS, timeout), as opposed to the server answering "no". */
export function isNetworkFailure(err) {
  if (!err) return false;
  return err.status === 0 || err.name === "AuthRetryableFetchError" ||
    (!err.code && /fetch|network|load failed|abort|timed? ?out/i.test(err.message ?? ""));
}

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function cacheProfile(p) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...p, cached_at: Date.now() }));
  } catch { /* storage unavailable */ }
}
function cachedProfile(id) {
  const p = readJson(PROFILE_KEY);
  return p?.id === id ? p : null;
}

/**
 * { profile, networkError }. Caches a good answer so the scanner can start offline later.
 * `retry: false` fails at once with no connection, instead of after 7 seconds of new attempts.
 */
export async function fetchProfile(userId, { retry = true } = {}) {
  const { data, error, status } = await sb.from("profiles").select("id, full_name, role, active")
    .eq("id", userId).maybeSingle().retry(retry);
  // A server that is busy (5xx) said nothing about this account: treat it like no connection.
  if (error) return { profile: null, networkError: isNetworkFailure(error) || status >= 500 };
  if (data) cacheProfile(data);
  return { profile: data ?? null, networkError: false };
}

export async function myProfile(userId) {
  return (await fetchProfile(userId)).profile;
}

function offlineWall() {
  document.body.innerHTML =
    '<main style="font-family:system-ui,sans-serif;max-width:420px;margin:15vh auto;padding:0 20px;text-align:center">' +
    "<h1>You are offline</h1><p>This page needs a connection. Reconnect and reload.</p></main>";
  return new Promise(() => {});
}

/**
 * Returns { user, profile, offline } or redirects to the login page.
 * With { allowOffline: true } (the scanner) a stored session and cached profile are trusted when
 * the network is down, so guards can keep scanning. This only decides which page to show: the
 * database enforces the real permissions on every request.
 */
export async function requireStaff(roles = ["guard", "admin"], { allowOffline = false } = {}) {
  let session = null;
  let sessionError = null;
  try {
    const r = await sb.auth.getSession();
    session = r.data.session;
    sessionError = r.error;
  } catch (e) {
    sessionError = e;
  }

  let user = session?.user ?? null;
  let offline = false;
  if (!user) {
    const stored = readJson(AUTH_KEY)?.user ?? null;
    if (stored && (!navigator.onLine || isNetworkFailure(sessionError))) {
      if (!allowOffline) return offlineWall();
      user = stored;
      offline = true;
    } else {
      return goLogin();
    }
  }

  let profile = null;
  if (!offline) {
    const r = await fetchProfile(user.id, { retry: !(allowOffline && cachedProfile(user.id)) });
    profile = r.profile;
    if (r.networkError) {
      profile = cachedProfile(user.id);
      if (!allowOffline || !profile) return offlineWall();
      offline = true;
    }
  } else {
    profile = cachedProfile(user.id);
    if (!profile) return offlineWall();
  }

  if (!profile || !profile.active || !HOME[profile.role]) {
    await endSession();
    return goLogin("noaccess");
  }
  if (!roles.includes(profile.role)) {
    // Valid staff member on the wrong page (e.g. a guard opening /admin/): send them home.
    location.replace(HOME[profile.role]);
    return new Promise(() => {});
  }
  return { user, profile, offline };
}

export function goLogin(reason) {
  const q = reason ? `?r=${reason}` : "";
  location.replace(`../login/${q}`);
  return new Promise(() => {}); // never resolves; the page is navigating away
}

/** Phone storage and dead connections can hang; signing out does not wait for them. */
const atMost = (ms, promise, fallback) =>
  Promise.race([promise.catch(() => fallback), new Promise((r) => setTimeout(r, ms, fallback))]);

/**
 * End the session on this phone, with or without a connection. Unsent scans stay on the phone and
 * left-sync.js sends them; it also tells the server when that was not possible here.
 */
export async function endSession() {
  const userId = readJson(AUTH_KEY)?.user?.id;
  const [unsent] = await Promise.all([
    userId ? atMost(1000, openStore().then((store) => hasUnsent(store, userId)), true) : false,
    atMost(1000, erasePassList()),
  ]);
  if (!unsent && navigator.onLine) await atMost(3000, sb.auth.signOut());
  try {
    leaveSession(localStorage); // nothing is left to move when the server was told
    localStorage.removeItem(PROFILE_KEY);
  } catch { /* storage unavailable */ }
}

export async function signOut() {
  await endSession();
  location.replace("../login/");
}
