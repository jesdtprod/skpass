import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  createQueue,
  hasUnsent,
  isNearExpiry,
  memoryStore,
  needsAttention,
  syncQueue,
} from "./offline-queue.js";

const T = (n) => new Date(Date.UTC(2026, 10, 11, 8, 0, n)).toISOString();
const item = (key, n, extra = {}) => ({
  key,
  token: "tok" + key,
  gate_id: "G1",
  user_id: "u1",
  scanned_at: T(n),
  ...extra,
});
const ok = (extra = {}) => ({
  kind: "result",
  data: { result: "ok", code: "ok", direction: "IN", vehicle: { plate: "ABC-1" }, ...extra },
});

Deno.test("queue returns pending items oldest-first regardless of insertion order", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("c", 30));
  await q.add(item("a", 10));
  await q.add(item("b", 20));
  assertEquals((await q.pending("u1")).map((i) => i.key), ["a", "b", "c"]);
});

Deno.test("the same idempotency key is never queued twice", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("k1", 1));
  await q.add(item("k1", 2));
  assertEquals((await q.pending("u1")).length, 1);
});

Deno.test("the guard's direction is kept with the scan; older saved scans have none", async () => {
  const store = memoryStore();
  const q = createQueue(store);
  await q.add(item("a", 1, { direction: "OUT" }));
  await store.update((s) => {
    s.items.push({ ...item("old", 2), status: "pending", attempts: 0 });
    return s;
  });
  assertEquals((await q.pending("u1")).map((i) => i.direction), ["OUT", null]);
});

Deno.test("a scan the server had already recorded the other way needs attention", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("a", 1, { direction: "OUT" }));
  await q.add(item("b", 2, { direction: "IN" }));
  await q.add(item("c", 3)); // no choice was made
  const s = await syncQueue(q, "u1", () => Promise.resolve(ok({ replayed: true })));
  assertEquals(s.warnings.map((w) => [w.key, w.message]), [
    ["a", "Recorded as IN, but the guard chose OUT"],
  ]);
  assert(needsAttention(s));
  assertEquals([s.ok, s.sent], [2, 3]);
  assertEquals((await q.history()).find((h) => h.key === "a").result, "warning");
});

Deno.test("the QR itself is not kept on the phone, only its hash, with the decision", async () => {
  const store = memoryStore();
  const q = createQueue(store);
  await q.add(item("a", 1, { decision: "turned_away" }));
  await store.update((s) => {
    s.items.push({ ...item("old", 2), status: "pending", attempts: 0 }); // from an older version
    return s;
  });
  const [a, old] = await q.pending("u1");
  assertEquals([a.token, a.decision], [
    "sha256:ec7b8aa2e4b4c2e41052f8ababadc4bda596c52f696457384ef2009cc48a7c30",
    "turned_away",
  ]);
  assertEquals([old.token, old.decision], ["tokold", null]);
});

Deno.test("holds() finds this guard's unsent scan of the same QR", async () => {
  const store = memoryStore();
  const q = createQueue(store);
  await q.add(item("a", 1));
  await q.add(item("b", 2, { user_id: "u2" }));
  await store.update((s) => {
    s.items.push({ ...item("old", 3), status: "pending", attempts: 0 });
    return s;
  });
  assertEquals(
    await Promise.all(["toka", "tokb", "tokold", "tokx"].map((t) => q.holds("u1", t))),
    [true, false, true, false],
  );
  await q.done("a");
  assertEquals(await q.holds("u1", "toka"), false);
});

Deno.test("a vehicle turned away is sent and needs no attention", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("a", 1, { decision: "turned_away" }));
  const s = await syncQueue(
    q,
    "u1",
    () =>
      Promise.resolve(
        ok({ result: "recorded", code: "turned_away", direction: null, message: "Turned away." }),
      ),
  );
  assertEquals([s.sent, s.denied.length, needsAttention(s)], [1, 0, false]);
  assertEquals((await q.history())[0].result, "recorded");
});

Deno.test("turned away, but the server had already recorded a movement: needs attention", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("a", 1, { decision: "turned_away" }));
  const s = await syncQueue(q, "u1", () => Promise.resolve(ok({ replayed: true })));
  assertEquals(s.warnings[0].message, "Recorded as IN, but the vehicle was turned away");
});

Deno.test("items are only replayed by the user who scanned them", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("a", 1, { user_id: "u1" }));
  await q.add(item("b", 2, { user_id: "u2" }));
  assertEquals((await q.pending("u1")).map((i) => i.key), ["a"]);
  const c = await q.counts("u1");
  assertEquals([c.pending, c.others, c.leaving], [1, 1, 0]);
  await q.add(item("c", 3, { user_id: "u3" }));
  const d = await q.counts("u1", ["u2", "u1"]); // u2 signed out, and needs no new sign-in
  assertEquals([d.pending, d.others, d.leaving], [1, 1, 1]);
});

Deno.test("sync sends strictly in order and removes delivered items", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("c", 30));
  await q.add(item("a", 10));
  await q.add(item("b", 20));
  const sentOrder = [];
  const s = await syncQueue(q, "u1", (it) => {
    sentOrder.push(it.key);
    return Promise.resolve(ok());
  });
  assertEquals(sentOrder, ["a", "b", "c"]);
  assertEquals([s.sent, s.ok, s.stopped], [3, 3, null]);
  assertEquals((await q.pending("u1")).length, 0);
});

Deno.test("a network failure stops the run and keeps everything not yet delivered", async () => {
  const q = createQueue(memoryStore());
  for (const [k, n] of [["a", 1], ["b", 2], ["c", 3]]) await q.add(item(k, n));
  let calls = 0;
  const s = await syncQueue(q, "u1", () => {
    calls += 1;
    return Promise.resolve(calls === 1 ? ok() : { kind: "network" });
  });
  assertEquals(s.stopped, "network");
  assertEquals(calls, 2); // did not keep hammering after the failure
  assertEquals((await q.pending("u1")).map((i) => i.key), ["b", "c"]);
});

Deno.test("auth and forbidden also stop the run without touching the queue", async () => {
  for (const kind of ["auth", "forbidden"]) {
    const q = createQueue(memoryStore());
    await q.add(item("a", 1));
    const s = await syncQueue(q, "u1", () => Promise.resolve({ kind }));
    assertEquals(s.stopped, kind);
    assertEquals((await q.pending("u1")).length, 1);
  }
});

Deno.test("server decisions are classified: ok, warning, duplicate, denied, replayed", async () => {
  const q = createQueue(memoryStore());
  const decisions = [
    ok(),
    ok({ result: "warning", code: "double_in" }),
    ok({ result: "duplicate", code: "cooldown" }),
    ok({ result: "denied", code: "blocked", vehicle: { plate: "BLK-9", owner_name: "Bo" } }),
    ok({ replayed: true }),
  ];
  for (let i = 0; i < decisions.length; i++) await q.add(item("k" + i, i));
  let i = 0;
  const s = await syncQueue(q, "u1", () => Promise.resolve(decisions[i++]));
  assertEquals([s.ok, s.warnings.length, s.duplicates, s.denied.length, s.replayed], [
    2,
    1,
    1,
    1,
    1,
  ]);
  assertEquals(s.denied[0].plate, "BLK-9");
  assert(needsAttention(s));
  assertEquals((await q.pending("u1")).length, 0); // denied scans are not retried forever
});

Deno.test("an unexpected server answer is treated as needing attention, never as ok", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("a", 1));
  const s = await syncQueue(
    q,
    "u1",
    () => Promise.resolve({ kind: "result", data: { result: "weird" } }),
  );
  assertEquals([s.ok, s.denied.length], [0, 1]);
});

Deno.test("a poison item is parked after MAX attempts so it cannot block the queue", async () => {
  const q = createQueue(memoryStore(), { maxAttempts: 3 });
  await q.add(item("bad", 1));
  await q.add(item("good", 2));
  const send = (it) =>
    Promise.resolve(
      it.key === "bad" ? { kind: "error", message: "invalid idempotency key" } : ok(),
    );
  let last;
  for (let run = 0; run < 3; run++) last = await syncQueue(q, "u1", send);
  assertEquals(last.parked, 1);
  assertEquals((await q.pending("u1")).length, 0);
  assertEquals((await q.failedItems("u1")).map((i) => i.key), ["bad"]);
  // the good one behind it was delivered on the first run
  assertEquals((await q.history()).some((h) => h.key === "good"), true);
  await q.retryFailed("u1");
  assertEquals((await q.pending("u1")).length, 1);
});

Deno.test("a sent scan stays on the phone for 3 days, however many there are", async () => {
  const DAY = 24 * 3600_000;
  let clock = Date.parse(T(0));
  const store = memoryStore();
  const q = createQueue(store, { now: () => new Date(clock) });
  for (let i = 0; i < 200; i++) await q.done("x" + i, { key: "x" + i, result: "ok" });
  clock += 3 * DAY - 1000;
  assertEquals((await q.history()).length, 200);
  await q.done("new", { key: "new", result: "ok" });
  clock += 2000;
  assertEquals((await q.history()).map((h) => h.key), ["new"]);
  assertEquals((await store.read()).history.length, 1); // erased, not only hidden
});

Deno.test("an unsent scan is never erased, whatever its age, and still reaches the server", async () => {
  let clock = Date.parse(T(0));
  const q = createQueue(memoryStore(), { now: () => new Date(clock), maxAttempts: 1 });
  await q.add(item("waiting", 1));
  await q.add(item("refused", 2));
  await q.attempted("refused", "server error");
  clock += 60 * 24 * 3600_000;
  await q.done("other", { key: "other", result: "ok" });
  await q.history();
  assertEquals((await q.pending("u1")).map((i) => i.key), ["waiting"]);
  assertEquals((await q.failedItems("u1")).map((i) => i.key), ["refused"]);
  await q.retryFailed("u1");
  const sent = [];
  await syncQueue(q, "u1", (it) => {
    sent.push([it.key, it.scanned_at]);
    return Promise.resolve(ok());
  });
  assertEquals(sent, [["waiting", T(1)], ["refused", T(2)]]); // with the time of the scan
});

Deno.test("counts and oldest timestamp", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("b", 20));
  await q.add(item("a", 10));
  const c = await q.counts("u1");
  assertEquals([c.pending, c.failed, c.oldest], [2, 0, T(10)]);
});

Deno.test("near-expiry warning uses 80% of the configured max age", () => {
  const now = Date.parse(T(0));
  assert(!isNearExpiry(null, 72, now));
  assert(!isNearExpiry(new Date(now - 10 * 3600_000).toISOString(), 72, now));
  assert(isNearExpiry(new Date(now - 60 * 3600_000).toISOString(), 72, now));
});

Deno.test("state returned to callers is a copy (callers cannot corrupt the store)", async () => {
  const q = createQueue(memoryStore());
  await q.add(item("a", 1));
  const p = await q.pending("u1");
  p[0].status = "hacked";
  assertEquals((await q.pending("u1")).length, 1);
});

Deno.test("unsent scans: refused ones count, and storage that cannot be read may hold some", async () => {
  const store = memoryStore();
  const q = createQueue(store, { maxAttempts: 1 });
  assertEquals(await hasUnsent(store, "u1"), false);
  await q.add(item("a", 1));
  assertEquals([await hasUnsent(store, "u1"), await hasUnsent(store, "u2")], [true, false]);
  await q.attempted("a", "refused");
  assertEquals(await hasUnsent(store, "u1"), true);
  assertEquals(await hasUnsent({ ...memoryStore(), degraded: true }, "u1"), true);
});
