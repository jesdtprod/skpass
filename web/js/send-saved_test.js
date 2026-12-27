import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { callRpc, createSender, withLimit } from "./send-saved.js";

const item = {
  key: "k1",
  user_id: "u1",
  token: "sha256:aa",
  gate_id: "G1",
  scanned_at: "2026-12-27T01:00:00.000Z",
  direction: "IN",
  decision: "let_through",
};
/** A client whose rpc gives these answers in turn. */
function client(answers, refreshError = null, session = { user: { id: "u1" } }, error = null) {
  const calls = [];
  return {
    calls,
    rpc: (name, params) => ({
      abortSignal: () => {
        calls.push([name, params]);
        const a = answers.shift();
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
      },
    }),
    auth: {
      getSession: () => Promise.resolve({ data: { session }, error }),
      refreshSession: () => {
        calls.push(["refresh"]);
        return Promise.resolve({ error: refreshError });
      },
    },
  };
}
const ok = { data: { result: "ok" }, error: null };
const no = (error) => ({ data: null, error });
const expired = no({ code: "PGRST301", message: "JWT expired" });

Deno.test("a saved scan is sent with its key, time, direction and decision", async () => {
  const c = client([ok, ok]);
  assertEquals(await createSender(c)(item), { kind: "result", data: { result: "ok" } });
  assertEquals(c.calls, [["scan_vehicle", {
    p_token: "sha256:aa",
    p_gate_id: "G1",
    p_idempotency_key: "k1",
    p_scanned_at: "2026-12-27T01:00:00.000Z",
    p_offline: true,
    p_direction: "IN",
    p_decision: "let_through",
  }]]);
  await createSender(c)({ ...item, decision: null });
  assertEquals("p_decision" in c.calls[1][1], false);
});

Deno.test("a session that ended is renewed once", async () => {
  const c = client([expired, ok]);
  assertEquals((await createSender(c)(item)).kind, "result");
  assertEquals(c.calls.map(([name]) => name), ["scan_vehicle", "refresh", "scan_vehicle"]);
  assertEquals((await createSender(client([expired, expired]))(item)).kind, "auth");
});

Deno.test("why a saved scan could not be sent", async () => {
  const kind = async (...a) => (await createSender(client(...a))(item)).kind;
  assertEquals(await kind([new TypeError("Failed to fetch")]), "network");
  assertEquals(await kind([expired], { status: 0, message: "x" }), "network");
  assertEquals(await kind([expired], { status: 400, message: "Invalid Refresh Token" }), "auth");
  assertEquals(await kind([no({ code: "42501", message: "forbidden" })]), "forbidden");
  assertEquals(await createSender(client([no({ code: "22023", message: "bad" })]))(item), {
    kind: "error",
    message: "bad",
  });
});

Deno.test("a call with no answer is given up after its time", async () => {
  const c = {
    rpc: () => ({
      abortSignal: (signal) =>
        new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
    }),
  };
  const { error } = await callRpc(c, "scan_vehicle", {}, 10);
  assertEquals(/abort/i.test(error.message), true);
});

Deno.test("a scan only goes out in the session of the guard who made it", async () => {
  const none = async (...session) => {
    const c = client([ok], null, ...session);
    const { kind } = await createSender(c)(item);
    assertEquals(c.calls, []);
    return kind;
  };
  assertEquals(await none({ user: { id: "u2" } }), "auth"); // another guard signed in meanwhile
  assertEquals(await none(null), "auth");
  // The session could not be renewed on a weak signal: try again soon.
  assertEquals(await none(null, { name: "AuthRetryableFetchError", status: 503 }), "network");
});

Deno.test("the time limit also covers an answer that stops halfway", async () => {
  const stalls = (_url, { signal }) =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode("{"));
            signal.addEventListener("abort", () => c.error(signal.reason));
          },
        }),
      ),
    );
  await assertRejects(() => withLimit(stalls, 20)("https://x.invalid"));
  const whole = () => Promise.resolve(new Response('{"a":1}', { status: 201 }));
  const r = await withLimit(whole, 1000)("https://x.invalid");
  assertEquals([r.status, await r.json()], [201, { a: 1 }]);
  const empty = () => Promise.resolve(new Response(null, { status: 204 }));
  assertEquals((await withLimit(empty, 1000)("https://x.invalid")).status, 204);
});
