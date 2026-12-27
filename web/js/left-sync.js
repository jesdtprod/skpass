// Finishes what guards who signed out left on this phone: sends their unsent scans under their own
// account, then ends their session on the server and erases it here.
// Runs on the scanner (whoever is signed in) and on the sign-in page.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { AUTH_KEY, leftSessions } from "./left-sessions.js";
import { createQueue, openStore, syncQueue } from "./offline-queue.js";
import { createSender, unreachable, withLimit } from "./send-saved.js";

const RETRY_REFUSED_MS = 3600_000;
const REQUEST_MS = 10_000;

/** A client of its own for a session put aside. It saves renewed tokens under the same key. */
export function connectLeft(
  key,
  {
    supabase = globalThis.supabase,
    url = SUPABASE_URL,
    anonKey = SUPABASE_ANON_KEY,
    storage = localStorage,
    fetch = globalThis.fetch,
  } = {},
) {
  return supabase.createClient(url, anonKey, {
    auth: { storage, storageKey: key, autoRefreshToken: false, detectSessionInUrl: false },
    // A dead connection must not block the guards behind this one.
    global: { fetch: withLimit(fetch, REQUEST_MS) },
  });
}

export function createLeftSync(
  { queue, storage = localStorage, connect = connectLeft, now = () => Date.now() },
) {
  const clients = new Map();
  // Per session: when to try again after a refusal; null while it is being worked on.
  const notBefore = new Map();
  let running = null;

  /** Resolves to false when there is no connection, so the rest can wait. */
  async function finish({ key, userId }, activeUserId) {
    const due = notBefore.get(key);
    if (due > now()) return true;
    const later = () => {
      notBefore.set(key, now() + RETRY_REFUSED_MS);
      return true;
    };
    if (!clients.has(key)) clients.set(key, connect(key));
    const client = clients.get(key);

    // Asked first: without a valid session the client would send the scans as nobody.
    const { data, error } = await client.auth.getSession();
    if (!data.session) {
      if (unreachable(error)) return false;
      // The client erases a session the server no longer accepts. The scans wait for the guard.
      return later();
    }

    if (userId !== activeUserId) { // otherwise the guard is back and sends them themself
      if (due !== null) await queue.retryFailed(userId);
      notBefore.set(key, null);
      const { stopped } = await syncQueue(queue, userId, createSender(client));
      if (stopped === "network") return false;
      if (stopped) return later();
      const left = await queue.counts(userId);
      if (left.pending) return true; // the server had a problem: again at the next run
      if (left.failed) return later();
    }

    const ended = await client.auth.admin.signOut(data.session.access_token, "local");
    if (unreachable(ended.error)) return false;
    if (ended.error && ![401, 403, 404].includes(ended.error.status)) return later();
    storage.removeItem(key);
    return true;
  }

  async function runAll(activeUserId) {
    // Without the real queue, "no unsent scans" would be a guess.
    if (queue.store.degraded) return;
    for (const left of leftSessions(storage)) {
      if (!await finish(left, activeUserId)) return;
    }
  }

  return {
    /** `activeUserId`: the guard who is signed in now, if any. */
    run: (activeUserId = null) =>
      running ??= runAll(activeUserId).finally(() => {
        running = null;
      }),
  };
}

let sync = null;
/** For the sign-in page. The scanner takes the same lock for its own queue. */
export async function sendLeftScans() {
  sync ??= createLeftSync({ queue: createQueue(await openStore()) });
  // A guard may have signed in meanwhile, in another tab.
  const active = () => JSON.parse(localStorage.getItem(AUTH_KEY) ?? "null")?.user?.id;
  if (!navigator.locks?.request) return sync.run(active());
  await navigator.locks.request(
    "skpass-sync",
    { ifAvailable: true },
    (lock) => lock && sync.run(active()),
  );
}
