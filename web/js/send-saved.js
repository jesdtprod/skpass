// Sends a scan that was saved on the phone. No DOM here, so it can be unit-tested.
import { isAuthError, isForbidden, isNetworkError } from "./scan-ui.js";

const SEND_MS = 10_000;

/** The server could not be reached, as opposed to answering "no". */
export const unreachable = (error) =>
  !!error && (error.name === "AuthRetryableFetchError" || isNetworkError(error));

/** `fetch` that gives up after `ms`, also when the answer starts to arrive and then stops. */
export const withLimit = (fetch, ms) => async (input, init = {}) => {
  if (init.signal) return fetch(input, init); // has a limit of its own
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const res = await fetch(input, { ...init, signal: ac.signal });
    const body = await res.arrayBuffer();
    const { status, statusText, headers } = res;
    return new Response(body.byteLength ? body : null, { status, statusText, headers });
  } finally {
    clearTimeout(t);
  }
};

/** One call to the server with a timeout, so a dead connection fails fast instead of hanging. */
export async function callRpc(client, name, params, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await client.rpc(name, params).abortSignal(ac.signal);
  } catch (e) {
    return { data: null, error: { message: String(e?.message ?? e), code: "" } };
  } finally {
    clearTimeout(t);
  }
}

/**
 * `send(item)` for syncQueue(), as the guard who is signed in on `client`.
 * Idempotent: the same key always returns the same answer.
 */
export function createSender(client) {
  return async (item) => {
    // Never under another guard who signed in meanwhile, and never without a session.
    const { data: { session }, error: noSession } = await client.auth.getSession();
    if (session?.user?.id !== item.user_id) {
      return { kind: unreachable(noSession) ? "network" : "auth" };
    }
    const params = {
      p_token: item.token,
      p_gate_id: item.gate_id,
      p_idempotency_key: item.key,
      p_scanned_at: item.scanned_at,
      p_offline: true,
      p_direction: item.direction,
    };
    if (item.decision) params.p_decision = item.decision;
    let { data, error } = await callRpc(client, "scan_vehicle", params, SEND_MS);
    if (error && isAuthError(error)) {
      const { error: refreshErr } = await client.auth.refreshSession();
      if (refreshErr) return { kind: unreachable(refreshErr) ? "network" : "auth" };
      ({ data, error } = await callRpc(client, "scan_vehicle", params, SEND_MS));
    }
    if (!error) return { kind: "result", data };
    if (isAuthError(error)) return { kind: "auth" };
    if (isForbidden(error)) return { kind: "forbidden" };
    if (isNetworkError(error)) return { kind: "network" };
    return { kind: "error", message: error.message };
  };
}
