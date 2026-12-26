// Daily IN / OUT rules (migration 17). Times are minutes from yesterday's midnight at the site, so
// they are always in the past and inside the 72-hour limit for client-supplied times.
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { openDb } from "./local-db.js";

const db = await openDb();
const DAY = 24 * 60;

function dbTest(name, fn) {
  Deno.test(name, () =>
    db.inTransaction(async (t) => {
      const f = await t.fixtures();
      const [{ midnight }] = await t.owner(
        `select ((now() at time zone 'Asia/Manila')::date - 1)::timestamp
                at time zone 'Asia/Manila' as midnight`,
      );
      const at = (minutes) => new Date(midnight.getTime() + minutes * 60_000);
      const key = () => crypto.randomUUID();
      const scan = (v, minutes, gate, extra = {}) =>
        t.scan(f.guard, {
          p_token: v.token,
          p_gate_id: gate,
          p_idempotency_key: key(),
          p_scanned_at: at(minutes),
          ...extra,
        });
      const rows = (v) =>
        t.owner(
          `select direction, result, warning, missing_exit(l) as missing_exit
             from gate_logs l where vehicle_id = $1 order by scanned_at`,
          [v.id],
        );
      const inside = async (v) => {
        const [{ n }] = await t.as(
          f.admin,
          "select count(*)::int as n from v_vehicles_inside where vehicle_id = $1",
          [v.id],
        );
        return n;
      };
      await fn({ t, f, scan, rows, inside, key });
    }));
}
const brief = (r) => `${r.direction}/${r.result}/${r.code}`;

dbTest("the first scan of a new day at a two-way gate is IN again", async ({ f, scan }) => {
  const v = await f.vehicle();
  assertEquals(brief(await scan(v, -5, f.gateBoth)), "IN/ok/ok");
  assertEquals(brief(await scan(v, 5, f.gateBoth)), "IN/ok/ok");
  assertEquals(brief(await scan(v, 10, f.gateBoth)), "OUT/ok/ok");
  assertEquals(brief(await scan(v, 15, f.gateBoth)), "IN/ok/ok");
});

dbTest("an unclosed entry from an earlier day makes the server ask", async (c) => {
  const { f, scan, rows, key } = c;
  const v = await f.vehicle();
  await scan(v, -5, f.gateBoth);
  const p_idempotency_key = key();
  const asked = await scan(v, 5, f.gateBoth, { p_idempotency_key, p_can_ask: true });
  assertEquals(brief(asked), "null/choose/choose_direction");
  assertEquals(asked.vehicle.plate.startsWith("TST-"), true);
  assertEquals((await rows(v)).length, 1);

  const answer = { p_idempotency_key, p_can_ask: true, p_direction: "OUT" };
  assertEquals(brief(await scan(v, 5, f.gateBoth, answer)), "OUT/ok/ok");
  const again = await scan(v, 5, f.gateBoth, answer);
  assertEquals([brief(again), again.replayed], ["OUT/ok/ok", true]);
  assertEquals((await rows(v)).length, 2);
});

dbTest("the server does not ask when it can know, or when the scan was offline", async (c) => {
  const { f, scan } = c;
  const v = await f.vehicle();
  const ask = { p_can_ask: true };
  assertEquals(brief(await scan(v, 5, f.gateBoth, ask)), "IN/ok/ok");
  assertEquals(brief(await scan(v, 10, f.gateBoth, ask)), "OUT/ok/ok");
  assertEquals(brief(await scan(v, DAY + 1, f.gateBoth, { p_offline: true, ...ask })), "IN/ok/ok");
  const w = await f.vehicle();
  await scan(w, -5, f.gateIn);
  assertEquals(brief(await scan(w, 5, f.gateBoth, { p_offline: true, ...ask })), "IN/ok/ok");
  assertEquals(brief(await scan(w, 10, f.gateOut, ask)), "OUT/ok/ok");
});

dbTest("yesterday's entry does not warn at the exit or the entrance", async ({ f, scan }) => {
  const v = await f.vehicle();
  await scan(v, -5, f.gateIn);
  assertEquals(brief(await scan(v, 5, f.gateOut)), "OUT/ok/ok");
  const w = await f.vehicle();
  await scan(w, -5, f.gateIn);
  assertEquals(brief(await scan(w, 5, f.gateIn)), "IN/ok/ok");
});

dbTest("warnings at one-way gates look at today only", async ({ f, scan }) => {
  const v = await f.vehicle();
  assertEquals(brief(await scan(v, -20, f.gateOut)), "OUT/warning/no_entry_record");
  assertEquals(brief(await scan(v, -10, f.gateOut)), "OUT/warning/double_out");
  assertEquals(brief(await scan(v, 5, f.gateOut)), "OUT/warning/no_entry_record");
  assertEquals(brief(await scan(v, 10, f.gateIn)), "IN/ok/ok");
  assertEquals(brief(await scan(v, 15, f.gateIn)), "IN/warning/double_in");
});

dbTest("the guard's direction counts at a two-way gate only", async ({ f, scan }) => {
  const v = await f.vehicle();
  const out = { p_direction: "OUT" };
  assertEquals(brief(await scan(v, 5, f.gateBoth, out)), "OUT/warning/no_entry_record");
  assertEquals(brief(await scan(v, 10, f.gateIn, out)), "IN/ok/ok");
  assertEquals(brief(await scan(v, 15, f.gateBoth, { p_direction: "IN" })), "IN/warning/double_in");
  assertEquals(brief(await scan(v, 20, f.gateOut, { p_direction: "IN" })), "OUT/ok/ok");
  await assertRejects(
    () => scan(v, 25, f.gateBoth, { p_direction: "SIDEWAYS" }),
    Error,
    "invalid direction",
  );
});

dbTest("a late scan corrects the next warning but no direction", async ({ f, scan, rows }) => {
  const v = await f.vehicle();
  assertEquals(brief(await scan(v, 60, f.gateOut)), "OUT/warning/no_entry_record");
  await scan(v, 90, f.gateOut);
  assertEquals(brief(await scan(v, 30, f.gateIn, { p_offline: true })), "IN/ok/ok");
  assertEquals((await rows(v)).map((r) => [r.direction, r.result, r.warning]), [
    ["IN", "ok", null],
    ["OUT", "ok", null],
    ["OUT", "warning", "double_out"],
  ]);
  const w = await f.vehicle();
  await scan(w, 60, f.gateBoth);
  await scan(w, 30, f.gateIn, { p_offline: true });
  assertEquals((await rows(w)).map((r) => r.warning), [null, "double_in"]);
});

dbTest("a late scan from the day before does not touch today's warning", async (c) => {
  const { f, scan, rows } = c;
  const v = await f.vehicle();
  await scan(v, 60, f.gateIn);
  await scan(v, -30, f.gateIn, { p_offline: true });
  assertEquals((await rows(v)).map((r) => r.warning), [null, null]);
});

dbTest("block mode never refuses a two-way gate", async ({ t, f, scan }) => {
  await t.owner(`update settings set value = '"block"' where key = 'anti_passback_mode'`);
  const v = await f.vehicle();
  const out = { p_direction: "OUT" };
  assertEquals(brief(await scan(v, 5, f.gateBoth, out)), "OUT/warning/no_entry_record");
  assertEquals(brief(await scan(v, 10, f.gateOut)), "null/denied/double_out");
});

dbTest("inside now holds only today's entries", async ({ t, f, scan, inside }) => {
  const stats = async () => {
    const [{ r }] = await t.as(f.admin, "select admin_stats(1) as r");
    return r.inside;
  };
  const before = await stats();
  const v = await f.vehicle();
  await scan(v, DAY - 1, f.gateIn);
  assertEquals([await inside(v), await stats()], [0, before]);
  await scan(v, 0, f.gateIn, { p_scanned_at: null });
  assertEquals([await inside(v), await stats()], [1, before + 1]);
});

dbTest("missing_exit marks only the last IN of a finished day", async ({ f, scan, rows }) => {
  const marks = async (v) => (await rows(v)).map((r) => r.missing_exit);
  const a = await f.vehicle();
  await scan(a, 5, f.gateIn);
  await scan(a, 10, f.gateIn);
  assertEquals(await marks(a), [false, true]);
  const b = await f.vehicle();
  await scan(b, 5, f.gateIn);
  await scan(b, 10, f.gateOut);
  assertEquals(await marks(b), [false, false]);
  const c = await f.vehicle();
  await scan(c, 0, f.gateIn, { p_scanned_at: null });
  assertEquals(await marks(c), [false]);
  const d = await f.vehicle();
  await scan(d, -5, f.gateIn);
  await scan(d, 5, f.gateOut);
  assertEquals(await marks(d), [true, false]);
});

dbTest("the site's timezone setting decides the day", async ({ t, f, scan }) => {
  await t.owner(`update settings set value = '"UTC"' where key = 'timezone'`);
  const v = await f.vehicle();
  await scan(v, -5, f.gateIn); // 15:55 UTC, so the same UTC day as the next one
  assertEquals(brief(await scan(v, 5, f.gateIn)), "IN/warning/double_in");
});

dbTest("internal helpers are closed to app users", async ({ t, f }) => {
  for (
    const sql of [
      "select _movement_warning('IN', null, false)",
      "select _other_gate_out_of_contact('x')",
    ]
  ) {
    await assertRejects(() => t.as(f.guard, sql), Error, "permission denied");
  }
  await assertRejects(() => t.anon("select site_day_start()"), Error, "permission denied");
});
