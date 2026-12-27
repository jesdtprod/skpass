// How long the guard waits for the server before a scan is saved on the phone instead.
// No DOM, no Supabase client here, so the timing rules can be unit-tested.
import { isAuthError, isForbidden, isNetworkError } from "./scan-ui.js";

/** Total time for every attempt, session refresh and pause together. */
export const SCAN_BUDGET_MS = 5000;
const MAX_ATTEMPTS = 2;

/** Resolves to `fallback` if `promise` has not settled within `ms`. */
export function within(promise, ms, fallback) {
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
 * shows the server's question and returns "IN", "OUT" or null (cancelled).
 * `decide(direction, maybeRecorded)` is decideOffline for this scan; `maybeRecorded` is true when a
 * request was sent and its answer never came.
 * Returns `{ kind: "result", data }`, `{ kind: "failure", failure }`, `{ kind: "cancelled" }` or
 * `{ kind: "queue", direction, decision }`, with the server's `question` when it had checked the
 * pass before the connection was lost.
 */
export async function scanWithChoice({ online, direction, send, askServer, decide }) {
  if (online) {
    let sent = await send(null);
    if (sent.kind === "result" && sent.data.result === "choose") {
      const question = sent.data;
      direction = await askServer(question);
      if (!direction) return { kind: "cancelled" };
      sent = await send(direction);
      // The server only asks about a valid pass, and its answer counts more than the saved list.
      if (sent.kind === "queue") return { ...sent, direction, decision: "let_through", question };
    }
    if (sent.kind !== "queue") return sent;
  }
  const decided = await decide(direction, online);
  return decided ? { kind: "queue", ...decided } : { kind: "cancelled" };
}

/**
 * What to save for a scan that only the phone could check. `state` comes from the pass list.
 * `askDirection()` returns "IN", "OUT" or null (cancelled); `askDecision(direction)` returns
 * "let_through" or "turned_away". Returns `{ direction, decision }`, or null when cancelled.
 */
export async function decideOffline({ state, direction, askDirection, askDecision }) {
  if (
    state === "blocked" || state === "expired" || state === "not_yet_valid" ||
    state === "wrong_gate" || state === "invalid_gate"
  ) {
    return { direction: null, decision: "turned_away" };
  }
  direction ??= await askDirection();
  if (!direction) return null;
  const decision = state === "valid" ? "let_through" : await askDecision(direction);
  return { direction, decision };
}
