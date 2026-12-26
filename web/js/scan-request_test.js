import { assert, assertEquals } from "jsr:@std/assert@1";
import { decideOffline, scanWithChoice, sendWithinBudget } from "./scan-request.js";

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

// ---- the IN / OUT question
const flow = ({ online = true, direction = null, sent = [], choice = null, decided = null }) => {
  const log = [];
  return scanWithChoice({
    online,
    direction,
    send: (d) => {
      log.push(`send ${d}`);
      return Promise.resolve(sent.shift());
    },
    askServer: () => {
      log.push("ask server question");
      return Promise.resolve(choice);
    },
    decide: (d, maybeRecorded) => {
      log.push(`decide ${d}, maybe recorded: ${maybeRecorded}`);
      return Promise.resolve(decided);
    },
  }).then((r) => ({ ...r, log }));
};
const answer = (result) => ({ kind: "result", data: { result } });
const letOut = { direction: "OUT", decision: "let_through" };

Deno.test("a clear answer needs no question", async () => {
  const r = await flow({ sent: [answer("ok")] });
  assertEquals([r.kind, r.data.result, r.log], ["result", "ok", ["send null"]]);
});

Deno.test("the server's question: the choice is sent, Cancel sends nothing more", async () => {
  const out = await flow({ sent: [answer("choose"), answer("ok")], choice: "OUT" });
  assertEquals([out.kind, out.log], ["result", ["send null", "ask server question", "send OUT"]]);
  const none = await flow({ sent: [answer("choose")] });
  assertEquals([none.kind, none.log], ["cancelled", ["send null", "ask server question"]]);
});

Deno.test("connection lost after the choice: the server had checked the pass, so no list", async () => {
  const r = await flow({ sent: [answer("choose"), { kind: "queue" }], choice: "IN" });
  assertEquals([r.kind, r.direction, r.decision, r.question, r.log.length], [
    "queue",
    "IN",
    "let_through",
    { result: "choose" },
    3,
  ]);
});

Deno.test("answer lost: the list is used, knowing that the scan may be recorded", async () => {
  const out = await flow({ sent: [{ kind: "queue" }], decided: letOut });
  assertEquals([out.kind, out.direction, out.decision, out.log[1]], [
    "queue",
    "OUT",
    "let_through",
    "decide null, maybe recorded: true",
  ]);
  assertEquals((await flow({ sent: [{ kind: "queue" }] })).kind, "cancelled");
});

Deno.test("offline from the start: nothing was sent, so nothing can be recorded", async () => {
  const r = await flow({ online: false, decided: letOut });
  assertEquals([r.kind, r.log], ["queue", ["decide null, maybe recorded: false"]]);
  const lane = await flow({ online: false, direction: "IN", decided: letOut });
  assertEquals(lane.log, ["decide IN, maybe recorded: false"]);
});

Deno.test("a refusal is passed on", async () => {
  const r = await flow({ sent: [{ kind: "failure", failure: "session" }] });
  assertEquals([r.kind, r.failure], ["failure", "session"]);
});

// ---- the decision from the saved list
const decide = async (
  state,
  { direction = null, chosen = "OUT", decision = "turned_away" } = {},
) => {
  const log = [];
  const result = await decideOffline({
    state,
    direction,
    askDirection: () => {
      log.push("in or out");
      return Promise.resolve(chosen);
    },
    askDecision: (d) => {
      log.push(`let ${d}`);
      return Promise.resolve(decision);
    },
  });
  return [result, log];
};

Deno.test("a valid pass is let through; only a two-way gate asks", async () => {
  assertEquals(await decide("valid", { direction: "IN" }), [
    { direction: "IN", decision: "let_through" },
    [],
  ]);
  assertEquals(await decide("valid"), [letOut, ["in or out"]]);
  assertEquals(await decide("valid", { chosen: null }), [null, ["in or out"]]);
});

Deno.test("a refused pass is turned away with no question and no direction", async () => {
  for (const state of ["blocked", "expired", "not_yet_valid"]) {
    assertEquals(await decide(state, { direction: "IN" }), [
      { direction: null, decision: "turned_away" },
      [],
    ]);
    assertEquals((await decide(state))[1], []);
  }
});

Deno.test("an unknown pass, or no list: the direction first, then the guard decides", async () => {
  for (const state of ["unknown", "no_list"]) {
    assertEquals(await decide(state), [
      { direction: "OUT", decision: "turned_away" },
      ["in or out", "let OUT"],
    ]);
    assertEquals(await decide(state, { direction: "IN", decision: "let_through" }), [
      { direction: "IN", decision: "let_through" },
      ["let IN"],
    ]);
  }
});
