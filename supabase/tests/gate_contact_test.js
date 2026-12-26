// Which gates are in contact with the server (migration 19).
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { openDb } from "./local-db.js";

const db = await openDb();
const PHONE = "device-one-0000000001";
const PHONE2 = "device-two-0000000002";

function dbTest(name, fn) {
  Deno.test(name, () =>
    db.inTransaction(async (t) => {
      const f = await t.fixtures();
      const [{ noon }] = await t.owner(
        `select (now() at time zone 'Asia/Manila')::date::timestamp
                at time zone 'Asia/Manila' + interval '12 hours' as noon`,
      );
      const report = (gate, device = PHONE, closed = false, user = f.guard) =>
        t.as(user, "select report_gate_contact($1, $2, $3)", [gate, device, closed]);
      /** Pretend that the last report came `seconds` before noon. */
      const seen = (device, seconds) =>
        t.owner(
          "update gate_contacts set last_seen = $1::timestamptz - make_interval(secs => $2) where device_id = $3",
          [noon, seconds, device],
        );
      /** The state of a gate at noon. */
      const state = async (gate) => {
        const [row] = await t.owner(
          "select state, since from _gate_states($1) where gate_id = $2",
          [noon, gate],
        );
        return row;
      };
      await fn({ t, f, noon, report, seen, state });
    }));
}

dbTest("a gate that nobody opened is closed; a report connects it for 90 seconds", async (c) => {
  const { f, noon, report, seen, state } = c;
  assertEquals(await state(f.gateIn), { state: "closed", since: null });
  await report(f.gateIn);
  await seen(PHONE, 89);
  assertEquals((await state(f.gateIn)).state, "connected");
  await seen(PHONE, 91);
  const lost = await state(f.gateIn);
  assertEquals(lost.state, "no_contact");
  assertEquals(noon - lost.since, 91_000);
  await report(f.gateIn, PHONE); // back again
  await seen(PHONE, 1);
  assertEquals((await state(f.gateIn)).state, "connected");
});

dbTest("two phones at one gate: one that reports is enough", async (c) => {
  const { f, report, seen, state } = c;
  await report(f.gateIn, PHONE);
  await report(f.gateIn, PHONE2);
  await seen(PHONE, 600);
  await seen(PHONE2, 10);
  assertEquals((await state(f.gateIn)).state, "connected");
  await seen(PHONE2, 300);
  assertEquals((await state(f.gateIn)).state, "no_contact");
  await report(f.gateIn, PHONE2, true); // closed properly, but the other is still silent
  assertEquals((await state(f.gateIn)).state, "no_contact");
  await report(f.gateIn, PHONE, true);
  assertEquals((await state(f.gateIn)).state, "closed");
});

dbTest("closed when the scanner closes, when the phone moves, and on a new day", async (c) => {
  const { f, report, seen, state } = c;
  await report(f.gateIn);
  await report(f.gateIn, PHONE, true);
  assertEquals((await state(f.gateIn)).state, "closed");
  await report(f.gateIn);
  await report(f.gateOut); // the same phone, now at another gate
  await seen(PHONE, 10);
  assertEquals((await state(f.gateIn)).state, "closed");
  assertEquals((await state(f.gateOut)).state, "connected");
  await seen(PHONE, 13 * 3600); // yesterday, never closed
  assertEquals((await state(f.gateOut)).state, "closed");
});

dbTest("only active gates are listed", async ({ t, f, noon, report }) => {
  await report(f.gateIn);
  await t.owner("update gates set active = false where id = $1", [f.gateIn]);
  const rows = await t.owner("select gate_id from _gate_states($1)", [noon]);
  assertEquals(rows.some((r) => r.gate_id === f.gateIn), false);
});

dbTest("guards report only for their own gates and cannot read states", async (c) => {
  const { t, f, report, state } = c;
  await t.owner("delete from staff_gates where gate_id = $1", [f.gateOut]);
  await assertRejects(() => report(f.gateOut), Error, "invalid gate");
  await assertRejects(() => report("nope"), Error, "invalid gate");
  await assertRejects(() => report(f.gateIn, "short"), Error, "invalid device");
  await assertRejects(
    () => report(f.gateIn, PHONE, false, crypto.randomUUID()),
    Error,
    "forbidden",
  );
  await assertRejects(() => t.as(f.guard, "select * from gate_states()"), Error, "forbidden");
  await assertRejects(() => t.anon("select * from gate_states()"), Error, "permission denied");
  await assertRejects(
    () => t.anon("select report_gate_contact($1, $2)", [f.gateIn, PHONE]),
    Error,
    "permission denied",
  );
  for (const user of [f.guard, f.admin]) {
    await assertRejects(
      () => t.as(user, "select * from _gate_states(now())"),
      Error,
      "permission denied",
    );
    await assertRejects(
      () => t.as(user, "update gate_contacts set closed_at = now()"),
      Error,
      "permission denied",
    );
  }
  await report(f.gateIn);
  assertEquals((await t.as(f.guard, "select * from gate_contacts")).length, 0);
  assertEquals((await t.as(f.admin, "select * from gate_contacts")).length, 1);
  const rows = await t.as(f.admin, "select * from gate_states()");
  assertEquals(rows.find((r) => r.gate_id === f.gateIn).state, "connected");
  // An administrator took the gate away: the phone can still say that it closed.
  await t.owner("delete from staff_gates where gate_id = $1", [f.gateIn]);
  await report(f.gateIn, PHONE, true);
  assertEquals((await state(f.gateIn)).state, "closed");
  // The same when the account was switched off while the scanner was open.
  await report(f.gateBoth);
  await t.owner("update profiles set active = false where id = $1", [f.guard]);
  await assertRejects(() => report(f.gateBoth), Error, "forbidden");
  await report(f.gateBoth, PHONE, true);
  assertEquals((await state(f.gateBoth)).state, "closed");
});

dbTest("an administrator can close a gate whose phone will not come back", async (c) => {
  const { t, f, report } = c;
  const live = async (gate) =>
    (await t.as(f.admin, "select * from gate_states()")).find((r) => r.gate_id === gate).state;
  const close = (user) => t.as(user, "select close_gate_contact($1)", [f.gateIn]);
  await report(f.gateIn, PHONE); // the battery died
  await t.owner("update gate_contacts set last_seen = now() - interval '95 seconds'");
  await report(f.gateIn, PHONE2); // its replacement
  await report(f.gateOut, "device-three-00000003");
  await assertRejects(() => close(f.guard), Error, "forbidden");
  await assertRejects(
    () => t.anon("select close_gate_contact($1)", [f.gateIn]),
    Error,
    "permission denied",
  );
  await close(f.admin);
  assertEquals(await live(f.gateIn), "connected"); // a phone that reports is not touched
  await report(f.gateIn, PHONE2, true);
  assertEquals(await live(f.gateIn), "closed"); // no longer held open by the dead one
  assertEquals(await live(f.gateOut), "connected");
  await report(f.gateIn, PHONE); // it did come back
  assertEquals(await live(f.gateIn), "connected");
});

dbTest(
  "a silent gate makes the other two-way gates ask for IN or OUT",
  async ({ t, f, report }) => {
    const [{ early }] = await t.owner(
      "select site_day(now() - interval '100 seconds') <> site_day(now()) as early",
    );
    if (early) return; // in the first moments of a day every gate counts as closed
    const v = await f.vehicle();
    const scan = (gate, extra = {}) =>
      t.scan(f.guard, {
        p_token: v.token,
        p_gate_id: gate,
        p_idempotency_key: crypto.randomUUID(),
        ...extra,
      });
    await report(f.gateBoth, PHONE);
    await t.owner("update gate_contacts set last_seen = now() - interval '95 seconds'");
    assertEquals((await scan(f.gateBoth, { p_can_ask: true })).code, "ok"); // only itself is silent
    await t.owner("delete from gate_logs where vehicle_id = $1", [v.id]);
    assertEquals((await scan(f.gateBoth2, { p_can_ask: true })).code, "choose_direction");
    assertEquals((await scan(f.gateBoth2)).direction, "IN"); // an older scanner is not asked
    await t.owner("delete from gate_logs where vehicle_id = $1", [v.id]);
    assertEquals((await scan(f.gateIn, { p_can_ask: true })).direction, "IN"); // one-way: no question
  },
);
