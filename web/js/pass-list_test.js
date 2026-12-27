import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { createPassList, hashToken, memoryPassStore } from "./pass-list.js";

const HOUR = 3600_000;
const T0 = Date.parse("2026-12-26T05:40:00Z"); // 1:40 PM in Manila
const TOKENS = { a: "a".repeat(22), b: "b".repeat(22), c: "c".repeat(22), d: "d".repeat(22) };
const pass = async (id, token, extra = {}) => ({
  id,
  h: await hashToken(token),
  plate: `P-${id}`,
  owner: "Owner",
  category: "employee",
  type: "car",
  color: "red",
  status: "approved",
  from: null,
  to: null,
  ...extra,
});
const answer = (passes, extra = {}) => ({
  access_version: 1,
  enabled_gate_ids: ["G1", "G2"],
  version: 5,
  full: true,
  server_time: new Date(T0).toISOString(),
  timezone: "Asia/Manila",
  max_age_hours: 72,
  passes,
  removed: [],
  ...extra,
});
const at = (ms) => new Date(T0 + ms).toISOString();

async function setup({ store = memoryPassStore(), userId = "u1", passes } = {}) {
  const clock = { now: T0 };
  const list = createPassList(store, { userId, now: () => clock.now });
  await list.load();
  if (passes) assertEquals(await list.apply(answer(passes)), true);
  return { list, clock, store };
}
const stateOf = async (list, token) => (await list.check(token)).state;

Deno.test("hashToken gives the server's hash", async () => {
  assertEquals(
    await hashToken("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

Deno.test("each state of a pass", async () => {
  const { list } = await setup({
    passes: [
      await pass("1", TOKENS.a),
      await pass("2", TOKENS.b, { status: "blocked", to: "2026-01-01" }), // blocked wins
      await pass("3", TOKENS.c, { to: "2026-12-25" }),
      await pass("4", TOKENS.d, { from: "2026-12-27" }),
    ],
  });
  assertEquals(await stateOf(list, TOKENS.a), "valid");
  assertEquals(await stateOf(list, TOKENS.b), "blocked");
  assertEquals(await stateOf(list, TOKENS.c), "expired");
  assertEquals(await stateOf(list, TOKENS.d), "not_yet_valid");
  const unknown = await list.check("z".repeat(22));
  assertEquals([unknown.state, unknown.pass, unknown.checkedAt], ["unknown", null, T0]);
  const valid = await list.check(TOKENS.a);
  assertEquals([valid.pass.plate, valid.pass.owner], ["P-1", "Owner"]);
  const empty = (await setup()).list;
  assertEquals(await empty.check(TOKENS.a), { state: "no_list", pass: null, checkedAt: null });
});

Deno.test("the last valid day counts in the site's timezone, without reloading the list", async () => {
  const { list, clock } = await setup({
    passes: [await pass("1", TOKENS.a, { to: "2026-12-27", from: "2026-12-27" })],
  });
  assertEquals(await stateOf(list, TOKENS.a), "not_yet_valid");
  clock.now = Date.parse("2026-12-26T16:00:00Z"); // midnight in Manila
  assertEquals(await stateOf(list, TOKENS.a), "valid");
  clock.now = Date.parse("2026-12-27T15:59:59Z");
  assertEquals(await stateOf(list, TOKENS.a), "valid");
  clock.now = Date.parse("2026-12-27T16:00:00Z");
  assertEquals(await stateOf(list, TOKENS.a), "expired");
});

Deno.test("changes update, remove and replace by vehicle", async () => {
  const { list } = await setup({
    passes: [await pass("1", TOKENS.a), await pass("2", TOKENS.b)],
  });
  const changes = answer([await pass("1", TOKENS.c)], { version: 7, full: false, removed: ["2"] });
  assertEquals(await list.apply(changes), true);
  assertEquals(await stateOf(list, TOKENS.a), "unknown"); // the replaced QR
  assertEquals(await stateOf(list, TOKENS.c), "valid");
  assertEquals(await stateOf(list, TOKENS.b), "unknown");
  assertEquals([list.version(), list.status().count], [7, 1]);
  // A full list replaces everything.
  await list.apply(answer([await pass("9", TOKENS.d)], { version: 8 }));
  assertEquals([await stateOf(list, TOKENS.c), list.status().count], ["unknown", 1]);
});

Deno.test("a damaged or out-of-order answer leaves the list as it was", async () => {
  const { list } = await setup({ passes: [await pass("1", TOKENS.a)] });
  const good = await pass("2", TOKENS.b);
  const bad = [
    null,
    {},
    answer("cut off"),
    answer([good], { version: undefined }),
    answer([{ ...good, h: "short" }]),
    answer([{ ...good, id: undefined }]),
    answer([good], { full: false, removed: undefined }),
    answer([good], { version: 4, full: false }), // older than what the phone has
    answer([good], { timezone: "Nowhere/Land" }),
  ];
  for (const payload of bad) assertEquals(await list.apply(payload), false);
  assertEquals([await stateOf(list, TOKENS.a), list.version()], ["valid", 5]);
  const empty = (await setup()).list;
  assertEquals(await empty.apply(answer([good], { full: false })), false); // changes to nothing
});

Deno.test("stale after 24 hours, unusable after the limit, then erased", async () => {
  const { list, clock, store } = await setup({ passes: [await pass("1", TOKENS.a)] });
  clock.now = T0 + 24 * HOUR;
  assertEquals([list.status().usable, list.status().stale], [true, false]);
  clock.now = T0 + 24 * HOUR + 1;
  assertEquals([list.status().usable, list.status().stale], [true, true]);
  assertEquals(await stateOf(list, TOKENS.a), "valid");
  clock.now = T0 + 72 * HOUR + 1;
  assertEquals(list.status().usable, false);
  assertEquals(await stateOf(list, TOKENS.a), "no_list");
  const again = createPassList(store, { userId: "u1", now: () => clock.now });
  await again.load();
  assertEquals([again.version(), await store.read()], [null, null]);
});

Deno.test("an answer without changes still renews the time of the last check", async () => {
  const { list, clock } = await setup({ passes: [await pass("1", TOKENS.a)] });
  clock.now = T0 + 30 * HOUR;
  await list.apply(answer([], { full: false, server_time: at(30 * HOUR) }));
  assertEquals([list.status().checkedAt, list.status().stale], [T0 + 30 * HOUR, false]);
  assertEquals(await stateOf(list, TOKENS.a), "valid");
});

Deno.test("the list survives a reload, but not another guard", async () => {
  const { store } = await setup({ passes: [await pass("1", TOKENS.a)] });
  const same = (await setup({ store })).list;
  assertEquals([await stateOf(same, TOKENS.a), same.version()], ["valid", 5]);
  const other = (await setup({ store, userId: "u2" })).list;
  assertEquals([await stateOf(other, TOKENS.a), await store.read()], ["no_list", null]);
});

Deno.test("clear() empties the list and the storage", async () => {
  const { list, store } = await setup({ passes: [await pass("1", TOKENS.a)] });
  await list.clear();
  assertEquals([await stateOf(list, TOKENS.a), await store.read()], ["no_list", null]);
});

Deno.test("a list erased or replaced during a check does not break that check", async () => {
  const { list } = await setup({ passes: [await pass("1", TOKENS.a)] });
  const checking = list.check(TOKENS.a);
  await list.clear();
  assertEquals((await checking).state, "valid"); // judged by the list it started with
});

Deno.test("storage that fails leaves a working list in memory and says so", async () => {
  const broken = {
    read: () => Promise.reject(new Error("blocked")),
    write: () => Promise.reject(new Error("full")),
    clear: () => Promise.reject(new Error("blocked")),
  };
  const { list } = await setup({ store: broken, passes: [await pass("1", TOKENS.a)] });
  assertEquals([await stateOf(list, TOKENS.a), list.status().degraded], ["valid", true]);
  await list.clear();
  assertEquals(await stateOf(list, TOKENS.a), "no_list");
  assertEquals((await setup({ passes: [] })).list.status().degraded, false);
});

Deno.test("clockOff when the phone and the server differ by more than 2 minutes", async () => {
  const { list } = await setup();
  await list.apply(answer([], { server_time: at(120_000) }));
  assertEquals(list.status().clockOff, false);
  await list.apply(answer([], { server_time: at(-121_000) }));
  assertEquals(list.status().clockOff, true);
});

Deno.test("a phone clock set back does not keep an old list alive", async () => {
  const { list, clock } = await setup({ passes: [await pass("1", TOKENS.a)] });
  clock.now = T0 - 5 * 60_000;
  assertEquals(await stateOf(list, TOKENS.a), "valid"); // small corrections are normal
  clock.now = T0 - 25 * HOUR;
  assertEquals(list.status().usable, false);
});

Deno.test("nothing saved contains a QR token", async () => {
  const { store } = await setup({ passes: [await pass("1", TOKENS.a)] });
  const text = JSON.stringify(await store.read());
  assert(!text.includes(TOKENS.a));
  assertNotEquals(text, "null");
});

Deno.test("offline QR permissions include VVIP and assigned gates without changing tokens", async () => {
  const restricted = await pass("a", TOKENS.a, { access_level: "vip", gate_ids: ["G1"] });
  const { list } = await setup({
    passes: [restricted, await pass("b", TOKENS.b, { access_level: "vvip", gate_ids: [] })],
  });
  assertEquals((await list.check(TOKENS.a, "G1")).state, "valid");
  assertEquals((await list.check(TOKENS.a, "G2")).state, "wrong_gate");
  assertEquals((await list.check(TOKENS.b, "G2")).state, "valid");
  assertEquals((await list.check(TOKENS.b, "DISABLED")).state, "invalid_gate");
});
Deno.test("offline validity uses exact instants and refuses a pre-access snapshot", async () => {
  const { list, clock } = await setup({
    passes: [
      await pass("a", TOKENS.a, {
        access_level: "regular",
        gate_ids: ["G1"],
        starts_at: at(60000),
        ends_at: at(120000),
      }),
    ],
  });
  assertEquals((await list.check(TOKENS.a, "G1")).state, "not_yet_valid");
  clock.now = T0 + 60000;
  assertEquals((await list.check(TOKENS.a, "G1")).state, "valid");
  clock.now = T0 + 120000;
  assertEquals((await list.check(TOKENS.a, "G1")).state, "expired");
  assertEquals(await list.apply(answer([], { access_version: undefined })), false);
});

Deno.test("central policy changes apply offline after sync even without individual pass updates", async () => {
  const { list } = await setup({
    passes: [await pass("a", TOKENS.a, { access_level: "vip", gate_ids: ["G1"] })],
  });
  assertEquals((await list.check(TOKENS.a, "G1")).state, "valid");
  await list.apply(
    answer([], { version: 6, full: false, access_level_policies: { vip: { gate_ids: ["G2"] } } }),
  );
  assertEquals((await list.check(TOKENS.a, "G1")).state, "wrong_gate");
  assertEquals((await list.check(TOKENS.a, "G2")).state, "valid");
  assertEquals(
    await list.apply(
      answer([], { version: 7, access_level_policies: { vip: { gate_ids: "G1" } } }),
    ),
    false,
  );
});
