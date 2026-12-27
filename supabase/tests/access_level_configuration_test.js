import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { openDb } from "./local-db.js";
const db = await openDb();
Deno.test("saving a level updates all issued QRs and future approvals without replacing tokens", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures();
    const a = await f.vehicle({ access_level: "regular", allowed_gate_ids: [f.gateIn] });
    const b = await f.vehicle({
      access_level: "regular",
      allowed_gate_ids: [f.gateIn],
      status: "blocked",
    });
    const vip = await f.vehicle({ access_level: "vip", allowed_gate_ids: [f.gateIn] });
    const legacy = await f.vehicle();
    const [{ r: snapshot }] = await t.as(f.guard, "select pass_list() as r");
    const [{ r }] = await t.as(f.admin, "select set_access_level_gates('regular',$1) as r", [[
      f.gateBoth,
    ]]);
    assertEquals(r.updated_passes, 2);
    const rows = await t.owner(
      "select id,token,allowed_gate_ids,status from vehicles where id=any($1)",
      [[a.id, b.id, vip.id, legacy.id]],
    );
    for (const v of [a, b]) {
      const row = rows.find((x) => x.id === v.id);
      assertEquals(row.token, v.token);
      assertEquals(row.allowed_gate_ids, [f.gateBoth]);
      assertEquals(row.status, v.id === b.id ? "blocked" : "approved");
    }
    assertEquals(rows.find((x) => x.id === vip.id).allowed_gate_ids, [f.gateIn]);
    assertEquals(rows.find((x) => x.id === legacy.id).allowed_gate_ids, []);
    const [{ r: delta }] = await t.as(f.guard, "select pass_list($1) as r", [snapshot.version]);
    assertEquals(delta.passes.length, 2);
    assertEquals(delta.access_level_policies.regular.gate_ids, [f.gateBoth]);
    const [pending] = await t.owner(
      "insert into vehicles(category,plate,owner_name,phone,vehicle_type,access_level) values('employee','GLOBAL-NEW','Owner','09170000000','car','regular') returning id",
    );
    await t.as(f.admin, "select approve_vehicle_access($1,'regular',$2)", [[pending.id], [
      f.gateIn,
    ]]);
    const [issued] = await t.owner("select allowed_gate_ids from vehicles where id=$1", [
      pending.id,
    ]);
    assertEquals(issued.allowed_gate_ids, [f.gateBoth]);
  }));
Deno.test("policy changes are admin-only, cannot disable VVIP rules, and reject unavailable gates atomically", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures();
    await assertRejects(
      () => t.as(f.guard, "select set_access_level_gates('vip',$1)", [[f.gateIn]]),
      Error,
      "forbidden",
    );
    await assertRejects(
      () => t.as(f.admin, "select set_access_level_gates('vvip',$1)", [[f.gateIn]]),
      Error,
      "VVIP",
    );
    await assertRejects(
      () => t.as(f.admin, "select set_access_level_gates('vip','{}')"),
      Error,
      "at least one",
    );
    await t.owner("update gates set active=false where id=$1", [f.gateIn]);
    await assertRejects(
      () => t.as(f.admin, "select set_access_level_gates('vip',$1)", [[f.gateIn]]),
      Error,
      "enabled",
    );
    const [{ value }] = await t.owner("select value from settings where key='qr_access_policies'");
    assertEquals(value, {});
  }));
Deno.test("a configured level cannot be bypassed by individual assignments; disabled-gate passes can be blocked", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures(),
      v = await f.vehicle({ access_level: "vip", allowed_gate_ids: [f.gateIn] });
    await t.as(f.admin, "select set_access_level_gates('vip',$1)", [[f.gateBoth]]);
    await t.as(f.admin, "select set_vehicle_access($1,'vip',$2)", [v.id, [f.gateOut]]);
    const [row] = await t.owner("select allowed_gate_ids from vehicles where id=$1", [v.id]);
    assertEquals(row.allowed_gate_ids, [f.gateBoth]);
    const r = await t.scan(f.guard, {
      p_token: v.token,
      p_gate_id: f.gateOut,
      p_idempotency_key: crypto.randomUUID(),
    });
    assertEquals(r.code, "wrong_gate");
    await t.owner("update gates set active=false where id=$1", [f.gateBoth]);
    await t.as(f.admin, "select block_vehicle($1,'Gate policy test')", [v.id]);
    const [blocked] = await t.owner("select status from vehicles where id=$1", [v.id]);
    assertEquals(blocked.status, "blocked");
  }));

Deno.test("changing gate policy preserves a visitor validity approved under an earlier maximum", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures();
    const [v] = await t.owner(
      `insert into vehicles(category,status,token,plate,owner_name,phone,vehicle_type,access_level,allowed_gate_ids,valid_from,valid_to,access_valid_from,access_valid_until)
 values('visitor','approved',public.gen_token(),'HISTORIC-PASS','Owner','09170000000','car','vip',$1,public.site_day(now()),public.site_day(now()+interval '2 days'),now(),now()+interval '2 days') returning id,access_valid_until`,
      [[f.gateIn]],
    );
    await t.as(f.admin, "update settings set value='1'::jsonb where key='visitor_max_days'");
    await t.as(f.admin, "select set_access_level_gates('vip',$1)", [[f.gateBoth]]);
    const [after] = await t.owner(
      "select access_valid_until,allowed_gate_ids from vehicles where id=$1",
      [v.id],
    );
    assertEquals(after.access_valid_until, v.access_valid_until);
    assertEquals(after.allowed_gate_ids, [f.gateBoth]);
  }));
