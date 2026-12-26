// How long the guard waits for the server before a scan is saved on the phone instead.
// No DOM, no Supabase client here, so the timing rules can be unit-tested.
import { isAuthError, isForbidden, isNetworkError } from "./scan-ui.js";

/** Total time for every attempt, session refresh and pause together. */
export const SCAN_BUDGET_MS = 5000;
const MAX_ATTEMPTS = 2;

/** Resolves to `fallback` if `promise` has not settled within `ms`. */
function within(promise, ms, fallback) {
  let timer;
  const late = new Promise((resolve) => timer = setTimeout(() => resolve(fallback), ms));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * `call(ms)` sends the scan and `refresh()` renews the session; both return `{ data, error }`.
 * Returns `{ kind: "result", data }`, `{ kind: "queue" }` (no usable connection: save it) or
 * `{ kind: "failure", failure }` (the server said no).
 * Queuing after a timeout is safe: the idempotency key stops a second record.
 */
export async function sendWithinBudget(
  { call, refresh, budgetMs = SCAN_BUDGET_MS, pauseMs = 300 },
) {
  const deadline = Date.now() + budgetMs;
  const left = () => Math.max(0, deadline - Date.now());
  const timedOut = { data: null, error: { code: "", message: "timeout" } };

  for (let attempt = 0; attempt < MAX_ATTEMPTS && left() > 0; attempt++) {
    const ms = left();
    const { data, error } = await within(call(ms), ms, timedOut);
    if (!error) return { kind: "result", data };
    if (isAuthError(error)) {
      const { error: refreshError } = await within(refresh(), left(), timedOut);
      if (!refreshError) continue;
      if (isNetworkError(refreshError)) break;
      return { kind: "failure", failure: "session" };
    }
    if (isForbidden(error)) return { kind: "failure", failure: "forbidden" };
    if (!isNetworkError(error)) return { kind: "failure", failure: "server" };
    await new Promise((r) => setTimeout(r, Math.min(pauseMs, left())));
  }
  return { kind: "queue" };
}

/**
 * One scan from start to end, with the IN / OUT question when it is needed.
 * `send(direction)` is sendWithinBudget for this scan, always with the same key. `askServer(data)`
 * and `askOffline(maybeRecorded)` show the question and return "IN", "OUT" or null (cancelled).
 * `maybeRecorded` is true when a request was sent and its answer never came.
 * Returns `{ kind: "result", data }`, `{ kind: "failure", failure }`, `{ kind: "cancelled" }` or
 * `{ kind: "queue", direction }`.
 */
export async function scanWithChoice({ online, direction, send, askServer, askOffline }) {
  if (online) {
    let sent = await send(null);
    if (sent.kind === "result" && sent.data.result === "choose") {
      direction = await askServer(sent.data);
      if (!direction) return { kind: "cancelled" };
      sent = await send(direction);
    }
    if (sent.kind !== "queue") return sent;
  }
  direction ??= await askOffline(online);
  return direction ? { kind: "queue", direction } : { kind: "cancelled" };
}
