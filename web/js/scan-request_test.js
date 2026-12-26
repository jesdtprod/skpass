import { assert, assertEquals } from "jsr:@std/assert@1";
import { sendWithinBudget } from "./scan-request.js";

const netError = { data: null, error: { code: "", message: "Failed to fetch" } };
const ok = { data: { result: "ok" }, error: null };
const hang = () => new Promise(() => {});
const noRefresh = () => Promise.reject(new Error("refresh must not be called"));

/** A fake server call that answers from a list, one entry per attempt. */
function script(...answers) {
  const calls = [];
  const call = (ms) => {
    calls.push(ms);
    return Promise.resolve(answers[calls.length - 1]);
  };
  return { call, calls };
}

Deno.test("an answered scan returns the server result", async () => {
  const { call } = script(ok);
  const r = await sendWithinBudget({ call, refresh: noRefresh });
  assertEquals(r, { kind: "result", data: { result: "ok" } });
});

Deno.test("a dead connection is given up after the total budget, not per attempt", async () => {
  const started = performance.now();
  const r = await sendWithinBudget({ call: hang, refresh: noRefresh, budgetMs: 150 });
  assertEquals(r, { kind: "queue" });
  assert(performance.now() - started < 400, "took longer than the budget");
});

Deno.test("a quick network failure is retried once", async () => {
  const { call, calls } = script(netError, ok);
  const r = await sendWithinBudget({ call, refresh: noRefresh, pauseMs: 1 });
  assertEquals(r.kind, "result");
  assertEquals(calls.length, 2);
  assert(calls[1] <= calls[0], "the retry gets only the time that is left");
});

Deno.test("two network failures queue the scan", async () => {
  const { call, calls } = script(netError, netError, ok);
  const r = await sendWithinBudget({ call, refresh: noRefresh, pauseMs: 1 });
  assertEquals(r, { kind: "queue" });
  assertEquals(calls.length, 2);
});

Deno.test("an expired session is refreshed and the scan sent again", async () => {
  const { call } = script({ data: null, error: { status: 401, message: "JWT expired" } }, ok);
  const r = await sendWithinBudget({ call, refresh: () => Promise.resolve({ error: null }) });
  assertEquals(r.kind, "result");
});

Deno.test("a session refresh that never answers still queues within the budget", async () => {
  const { call } = script({ data: null, error: { status: 401, message: "JWT expired" } });
  const r = await sendWithinBudget({ call, refresh: hang, budgetMs: 100 });
  assertEquals(r, { kind: "queue" });
});

Deno.test("server refusals are reported, never queued", async () => {
  const cases = [
    [{ code: "42501", message: "forbidden" }, "forbidden"],
    [{ code: "XX000", message: "boom" }, "server"],
  ];
  for (const [error, failure] of cases) {
    const { call } = script({ data: null, error });
    assertEquals(await sendWithinBudget({ call, refresh: noRefresh }), {
      kind: "failure",
      failure,
    });
  }
  const { call } = script({ data: null, error: { status: 401, message: "JWT expired" } });
  const refresh = () => Promise.resolve({ error: { code: "x", message: "invalid grant" } });
  assertEquals(await sendWithinBudget({ call, refresh }), { kind: "failure", failure: "session" });
});
