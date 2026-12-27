import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { openDb } from "./local-db.js";
const db = await openDb();
const pending = async (t, category = "employee", plate = "ACCESS-1") =>
  (await t.owner(
    `insert into vehicles(category,plate,owner_name,phone,vehicle_type,access_level) values($1,$2,'Access Test','09170000000','car','regular') returning *`,
    [category, plate],
  ))[0];
const approve = (t, f, v, level, gates, from = null, until = null) =>
  t.as(f.admin, "select approve_vehicle_access($1,$2,$3,$4,$5) as r", [
    [v.id],
    level,
    gates,
    from,
    until,
  ]);
const scan = (t, f, v, gate) =>
  t.scan(f.guard, {
    p_token: v.token,
    p_gate_id: gate,
    p_idempotency_key: crypto.randomUUID(),
    p_direction: "IN",
    p_can_ask: true,
  });
const row = async (t, id) => (await t.owner("select * from vehicles where id=$1", [id]))[0];

Deno.test("Regular and VIP require enabled assignments; wrong-gate scans are denied", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures();
    for (const [i, level] of ["regular", "vip"].entries()) {
      const v = await pending(t, "employee", `ACCESS-${i}`);
      await assertRejects(() => approve(t, f, v, level, []), Error, "at least one");
      await approve(t, f, v, level, [f.gateIn]);
      const pass = await row(t, v.id);
      assertEquals((await scan(t, f, pass, f.gateOut)).code, "wrong_gate");
      assertEquals((await scan(t, f, pass, f.gateIn)).result, "ok");
    }
  }));
Deno.test("VVIP includes newly created gates but never overrides blocked or disabled gates", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures(), v = await pending(t);
    await approve(t, f, v, "vvip", []);
    const pass = await row(t, v.id);
    const [{ id: g }] = await t.owner(
      "insert into gates(name,code) values('New Gate','NEW-ACCESS') returning id",
    );
    await t.owner("insert into staff_gates(profile_id,gate_id) values($1,$2)", [f.guard, g]);
    assertEquals((await scan(t, f, pass, g)).result, "ok");
    await t.owner("update gates set active=false where id=$1", [g]);
    assertEquals((await scan(t, f, pass, g)).code, "invalid_gate");
    await t.owner("update vehicles set status='blocked' where id=$1", [v.id]);
    assertEquals((await scan(t, f, pass, f.gateBoth)).code, "blocked");
  }));
Deno.test("visitor registration has no dates; approval enforces precise validity and max duration", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures(), v = await pending(t, "visitor");
    await assertRejects(() => approve(t, f, v, "regular", [f.gateIn]), Error, "date and time");
    await assertRejects(
      () =>
        approve(
          t,
          f,
          v,
          "regular",
          [f.gateIn],
          new Date().toISOString(),
          new Date(Date.now() + 40 * 86400000).toISOString(),
        ),
      Error,
      "maximum",
    );
    const from = new Date(Date.now() + 3600000).toISOString(),
      until = new Date(Date.now() + 7200000).toISOString();
    await approve(t, f, v, "vip", [f.gateIn], from, until);
    let pass = await row(t, v.id);
    assertEquals((await scan(t, f, pass, f.gateIn)).code, "not_yet_valid");
    await t.owner(
      "update vehicles set access_valid_from=now()-interval '2 hours',access_valid_until=now()-interval '1 minute',valid_from=public.site_day(now()),valid_to=public.site_day(now()) where id=$1",
      [v.id],
    );
    pass = await row(t, v.id);
    assertEquals((await scan(t, f, pass, f.gateIn)).code, "expired");
  }));
Deno.test("batch approval is atomic; guard cannot grant access; existing QR can be reassigned", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures(),
      a = await pending(t, "employee", "BATCH-A"),
      b = await pending(t, "visitor", "BATCH-B");
    await assertRejects(
      () =>
        t.as(f.admin, "select approve_vehicle_access($1,'regular',$2)", [[a.id, b.id], [f.gateIn]]),
      Error,
      "date and time",
    );
    assertEquals((await row(t, a.id)).status, "pending");
    await assertRejects(
      () => t.as(f.guard, "select approve_vehicle_access($1,'vvip','{}')", [[a.id]]),
      Error,
      "forbidden",
    );
    await approve(t, f, a, "regular", [f.gateIn]);
    const before = await row(t, a.id);
    const [{ r: snapshot }] = await t.as(f.guard, "select pass_list() as r");
    assertEquals(snapshot.access_version, 1);
    await t.as(f.admin, "select set_vehicle_access($1,'vip',$2)", [a.id, [f.gateOut]]);
    const after = await row(t, a.id);
    assertEquals(after.token, before.token);
    const [{ r: delta }] = await t.as(f.guard, "select pass_list($1) as r", [snapshot.version]);
    assertEquals(delta.passes.find((v) => v.id === a.id).gate_ids, [f.gateOut]);
    assertEquals((await scan(t, f, after, f.gateIn)).code, "wrong_gate");
  }));
Deno.test("legacy passes retain access, defaults are category-specific, admin creation is atomic", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures(), legacy = await f.vehicle();
    assertEquals((await scan(t, f, legacy, f.gateIn)).result, "ok");
    await t.as(f.admin, "select set_regular_gate_defaults('visitor',$1)", [[f.gateIn]]);
    const [{ value }] = await t.as(
      f.admin,
      "select value from settings where key='regular_gate_defaults'",
    );
    assertEquals(value.visitor, [f.gateIn]);
    const p = {
      category: "employee",
      plate: "ADMIN-ACCESS",
      owner_name: "Admin Test",
      phone: "09170000000",
      vehicle_type: "car",
      office: "ICT",
      access_level: "regular",
      allowed_gate_ids: [],
    };
    await assertRejects(
      () => t.as(f.admin, "select admin_create_vehicle_access($1)", [p]),
      Error,
      "at least one",
    );
    assertEquals((await t.owner("select id from vehicles where plate='ADMIN-ACCESS'")).length, 0);
    p.allowed_gate_ids = [f.gateBoth];
    const [{ r }] = await t.as(f.admin, "select admin_create_vehicle_access($1) as r", [p]);
    assert(r.token);
    assertEquals((await row(t, r.id)).access_level, "regular");
  }));
