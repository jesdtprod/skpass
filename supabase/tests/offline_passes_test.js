// Pass list for guards' phones, offline decisions and incidents (migration 18).
import { assert, assertEquals, assertNotEquals, assertRejects } from "jsr:@std/assert@1";
import { openDb } from "./local-db.js";

const db = await openDb();

function dbTest(name, fn) {
  Deno.test(name, () =>
    db.inTransaction(async (t) => {
      const f = await t.fixtures();
      const list = async (since = null, user = f.guard) => {
        const [{ r }] = await t.as(user, "select pass_list($1::bigint) as r", [since]);
        return r;
      };
      const [{ noon }] = await t.owner(
        `select ((now() at time zone 'Asia/Manila')::date - 1)::timestamp
                at time zone 'Asia/Manila' + interval '12 hours' as noon`,
      );
      // A saved scan as the phone sends it: yesterday at noon plus some minutes.
      const saved = (v, minutes, gate, extra = {}) =>
        t.scan(f.guard, {
          p_token: v.token,
          p_gate_id: gate,
          p_idempotency_key: crypto.randomUUID(),
          p_scanned_at: new Date(noon.getTime() + minutes * 60_000),
          p_offline: true,
          ...extra,
        });
      const incidents = () =>
        t.as(
          f.admin,
          `select kind, code, vehicle_id, gate_id, direction, reported_by, happened_at
             from gate_incidents order by created_at, id`,
        );
      const movements = async (v) => {
        const [{ n }] = await t.owner(
          "select count(*)::int as n from gate_logs where vehicle_id = $1",
          [v.id],
        );
        return n;
      };
      await fn({ t, f, list, saved, incidents, movements, noon });
    }));
}
const brief = (r) => `${r.direction}/${r.result}/${r.code}`;
const LET = { p_decision: "let_through" };
const TURN = { p_decision: "turned_away" };

// ---------------------------------------------------------------- pass list
dbTest("an administrator can still edit a vehicle from the dashboard", async ({ t, f, list }) => {
  const v = await f.vehicle();
  const { version } = await list();
  // The dashboard writes with the administrator's own rights, not the owner's.
  await t.as(f.admin, "update vehicles set phone = '09170000001' where id = $1", [v.id]);
  await t.as(
    f.admin,
    "update vehicles set plate = 'EDT 100', owner_name = 'New Name' where id = $1",
    [v.id],
  );
  const { passes } = await list(version);
  assertEquals(passes.map((p) => [p.plate, p.owner]), [["EDT 100", "New Name"]]);
});

dbTest("a guard gets the list but cannot read vehicles; others get nothing", async (c) => {
  const { t, f, list } = c;
  await f.vehicle();
  assert((await list()).passes.length > 0);
  assert((await list(null, f.admin)).passes.length > 0);
  assertEquals((await t.as(f.guard, "select id from vehicles")).length, 0);
  await assertRejects(() => t.anon("select pass_list()"), Error, "permission denied");
  await assertRejects(() => list(null, crypto.randomUUID()), Error, "forbidden");
  await t.owner("update profiles set active = false where id = $1", [f.guard]);
  await assertRejects(() => list(), Error, "forbidden");
});

dbTest("the list holds approved and blocked passes and only the agreed fields", async (c) => {
  const { t, f, list } = c;
  const v = await f.vehicle({
    phone: "09998887777",
    id_number: "ID-SECRET",
    photo_path: "secret.jpg",
    color: "red",
    valid_from: "2026-01-02",
    valid_to: "2030-03-04",
  });
  const blocked = await f.vehicle({ status: "blocked", blocked_reason: "x" });
  const rejected = await f.vehicle({ status: "rejected" });
  const r = await list();
  assertEquals(
    Object.keys(r).sort(),
    [
      "access_level_policies",
      "access_version",
      "enabled_gate_ids",
      "full",
      "max_age_hours",
      "passes",
      "removed",
      "server_time",
      "timezone",
      "version",
    ],
  );
  assertEquals([r.full, r.timezone, r.max_age_hours, r.removed], [true, "Asia/Manila", 72, []]);
  const p = r.passes.find((x) => x.id === v.id);
  const [{ h }] = await t.owner("select token_hash($1) as h", [v.token]);
  assertEquals(p, {
    id: v.id,
    h,
    plate: "TST-1",
    owner: "Test Owner",
    category: "employee",
    type: "car",
    color: "red",
    status: "approved",
    from: "2026-01-02",
    to: "2030-03-04",
    access_level: null,
    gate_ids: [],
    starts_at: null,
    ends_at: null,
  });
  assertEquals(r.passes.find((x) => x.id === blocked.id).status, "blocked");
  assertEquals(r.passes.some((x) => x.id === rejected.id), false);
  const text = JSON.stringify(r);
  for (const secret of [v.token, "09998887777", "9998887777", "ID-SECRET", "secret.jpg"]) {
    assertEquals(text.includes(secret), false, secret);
  }
});

dbTest("token_hash is SHA-256 in lowercase hex", async ({ t }) => {
  const [{ h }] = await t.owner("select token_hash('abc') as h");
  assertEquals(h, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

dbTest("only changes since a version are sent: approve, block, new QR, delete", async (c) => {
  const { t, f, list } = c;
  const v = await f.vehicle();
  const [{ id: pending }] = await t.owner(
    `insert into vehicles (category, plate, owner_name, phone, vehicle_type)
     values ('employee', 'NEW-1', 'New', '0917', 'car') returning id`,
  );
  let at = (await list()).version;
  const next = async () => {
    const r = await list(at);
    assertEquals(r.full, false);
    assert(r.version >= at);
    at = r.version;
    return { passes: r.passes.map((p) => [p.id, p.status]), removed: r.removed, raw: r };
  };
  let n = await next();
  assertEquals([n.passes, n.removed], [[], []]);

  await t.as(f.admin, "select approve_vehicle($1)", [pending]);
  assertEquals((await next()).passes, [[pending, "approved"]]);
  await t.as(f.admin, "select block_vehicle($1, 'test')", [v.id]);
  assertEquals((await next()).passes, [[v.id, "blocked"]]);
  const before = (await list()).passes.find((p) => p.id === v.id).h;
  await t.as(f.admin, "select unblock_vehicle($1)", [v.id]);
  await t.as(f.admin, "select reissue_token($1)", [v.id]);
  n = await next();
  assertEquals(n.passes, [[v.id, "approved"]]);
  assertNotEquals(n.raw.passes[0].h, before);
  await t.as(f.admin, "select soft_delete('vehicles', $1)", [v.id]);
  n = await next();
  assertEquals([n.passes, n.removed], [[], [v.id]]);
  n = await next();
  assertEquals([n.passes, n.removed], [[], []]);
});

dbTest("changes that guards never see do not change the version", async ({ t, f, list }) => {
  const v = await f.vehicle();
  const { version } = await list();
  await t.owner(
    `insert into vehicles (category, plate, owner_name, phone, vehicle_type)
     values ('employee', 'WAIT-1', 'Waiting', '0917', 'car')`,
  );
  await t.owner("update vehicles set phone = '09170001111' where id = $1", [v.id]);
  await t.owner("update vehicles set plate = 'WAIT-2' where plate = 'WAIT-1'");
  assertEquals((await list()).version, version);
  await t.owner("update vehicles set color = 'green' where id = $1", [v.id]);
  assert((await list()).version > version);
});

dbTest("an unknown newer version gets the full list", async ({ list }) => {
  assertEquals((await list(999999)).full, true);
});

dbTest("staff can watch the version; nobody can change it or read the change log", async (c) => {
  const { t, f, list } = c;
  const { version } = await list();
  const [row] = await t.as(f.guard, "select version::int from pass_list_version");
  assertEquals(row.version, version);
  const denied = async (user, sql) => {
    await assertRejects(() => t.as(user, sql), Error, "permission denied");
  };
  await denied(f.guard, "update pass_list_version set version = 0");
  await denied(f.admin, "update pass_list_version set version = 0");
  await denied(f.guard, "select * from pass_list_changes");
  await assertRejects(
    () => t.anon("select * from pass_list_version"),
    Error,
    "permission denied",
  );
  const published = await t.owner(
    `select tablename from pg_publication_tables where pubname = 'supabase_realtime'
      and tablename in ('pass_list_version', 'gate_incidents') order by 1`,
  );
  assertEquals(published.map((p) => p.tablename), ["gate_incidents", "pass_list_version"]);
});

// ------------------------------------------------------------ offline decisions
dbTest("let through with a valid pass is a normal movement", async (c) => {
  const { f, saved, incidents, movements } = c;
  const v = await f.vehicle();
  assertEquals(brief(await saved(v, 0, f.gateBoth, { ...LET, p_direction: "IN" })), "IN/ok/ok");
  assertEquals([await movements(v), (await incidents()).length], [1, 0]);
});

dbTest("let through in block mode is recorded with a warning, never refused", async (c) => {
  const { t, f, saved, incidents } = c;
  await t.owner(`update settings set value = '"block"' where key = 'anti_passback_mode'`);
  const v = await f.vehicle();
  await saved(v, 0, f.gateIn, LET);
  assertEquals(brief(await saved(v, 5, f.gateIn, LET)), "IN/warning/double_in");
  assertEquals(brief(await saved(v, 10, f.gateIn)), "null/denied/double_in");
  assertEquals((await incidents()).length, 0);
});

dbTest("let through without a valid pass is an incident, not a movement", async (c) => {
  const { f, saved, incidents, movements, noon } = c;
  const cases = [
    [{ status: "blocked" }, "blocked"],
    [{ valid_to: "2026-01-01" }, "expired"],
    [{ valid_from: "2999-01-01" }, "not_yet_valid"],
  ];
  for (const [overrides, code] of cases) {
    const v = await f.vehicle(overrides);
    const r = await saved(v, 3, f.gateBoth, { ...LET, p_direction: "OUT" });
    assertEquals(brief(r), `null/denied/${code}`);
    assertEquals(await movements(v), 0);
    assertEquals((await incidents()).at(-1), {
      kind: "let_through_invalid",
      code,
      vehicle_id: v.id,
      gate_id: f.gateBoth,
      direction: "OUT",
      reported_by: f.guard,
      happened_at: new Date(noon.getTime() + 180_000),
    });
  }
  const unknown = { id: null, token: "x".repeat(22) };
  assertEquals(brief(await saved(unknown, 0, f.gateIn, LET)), "null/denied/unregistered");
  const last = (await incidents()).at(-1);
  assertEquals([last.code, last.vehicle_id, last.direction], ["unregistered", null, "IN"]);
});

dbTest("turned away is an incident whether or not the pass was valid", async (c) => {
  const { f, saved, incidents, movements } = c;
  const good = await f.vehicle();
  const r = await saved(good, 0, f.gateOut, TURN);
  assertEquals([brief(r), r.message], ["null/recorded/turned_away", "Turned away. Recorded."]);
  assertEquals(await movements(good), 0);
  const bad = await f.vehicle({ status: "blocked" });
  assertEquals(brief(await saved(bad, 0, f.gateBoth, TURN)), "null/recorded/turned_away");
  assertEquals((await incidents()).map((i) => [i.kind, i.code, i.vehicle_id, i.direction]), [
    ["turned_away", "valid", good.id, "OUT"],
    ["turned_away", "blocked", bad.id, null],
  ]);
});

dbTest("the same key twice gives one incident and the same answer", async (c) => {
  const { t, f, saved, incidents } = c;
  const v = await f.vehicle({ status: "blocked" });
  for (const decision of [TURN, LET]) {
    const key = { ...decision, p_idempotency_key: crypto.randomUUID() };
    const first = await saved(v, 0, f.gateIn, key);
    const n = (await incidents()).length;
    // The pass may have changed meanwhile; the answer may not.
    await t.owner("update vehicles set status = 'approved' where id = $1", [v.id]);
    const again = await saved(v, 0, f.gateIn, key);
    await t.owner("update vehicles set status = 'blocked' where id = $1", [v.id]);
    assertEquals([brief(again), again.replayed], [brief(first), true]);
    assertEquals((await incidents()).length, n);
  }
});

dbTest("another guard cannot replay an incident's key", async ({ t, f, saved }) => {
  const v = await f.vehicle();
  const p_idempotency_key = crypto.randomUUID();
  await saved(v, 0, f.gateIn, { ...TURN, p_idempotency_key });
  const other = crypto.randomUUID();
  await t.owner("insert into auth.users (id, email) values ($1, 'other@example.invalid')", [other]);
  await t.owner("insert into profiles (id, full_name, role) values ($1, 'Other', 'guard')", [
    other,
  ]);
  const args = { p_token: v.token, p_gate_id: f.gateIn, p_idempotency_key, p_offline: true };
  await assertRejects(
    () => t.scan(other, { ...args, ...TURN }),
    Error,
    "idempotency_conflict",
  );
});

dbTest("a decision is accepted for offline scans only", async ({ f, saved }) => {
  const v = await f.vehicle();
  for (const extra of [{ ...LET, p_offline: false }, { p_decision: "maybe" }]) {
    await assertRejects(() => saved(v, 0, f.gateIn, extra), Error, "invalid decision");
  }
});

dbTest("an offline scan can carry the hash in place of the QR token", async (c) => {
  const { t, f, saved, movements } = c;
  const v = await f.vehicle();
  const [{ h }] = await t.owner("select token_hash($1) as h", [v.token]);
  const hashed = { token: `sha256:${h}` };
  const r = await saved(hashed, 0, f.gateIn, LET);
  assertEquals([brief(r), r.vehicle.id, await movements(v)], ["IN/ok/ok", v.id, 1]);
  // Online, only the QR itself opens the gate.
  assertEquals(
    brief(await saved(hashed, 5, f.gateIn, { p_offline: false })),
    "null/denied/unregistered",
  );
  await t.as(f.admin, "select reissue_token($1)", [v.id]);
  assertEquals(brief(await saved(hashed, 9, f.gateIn, LET)), "null/denied/unregistered");
});

dbTest("only administrators read incidents, and nobody writes them directly", async (c) => {
  const { t, f, saved, incidents } = c;
  await saved(await f.vehicle(), 0, f.gateIn, TURN);
  assertEquals((await incidents()).length, 1);
  assertEquals((await t.as(f.guard, "select * from gate_incidents")).length, 0);
  await assertRejects(() => t.anon("select * from gate_incidents"), Error, "permission denied");
  const insert = `insert into gate_incidents (kind, code, reported_by, happened_at, idempotency_key)
                  values ('turned_away', 'valid', '${f.admin}', now(), 'k')`;
  for (const user of [f.guard, f.admin]) {
    await assertRejects(() => t.as(user, insert), Error, "permission denied");
  }
});

dbTest("scans from phones that are not updated are unchanged", async ({ f, saved, incidents }) => {
  const v = await f.vehicle({ status: "blocked" });
  assertEquals(brief(await saved(v, 0, f.gateIn)), "null/denied/blocked");
  assertEquals((await incidents()).length, 0);
});
