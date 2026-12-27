import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { openDb } from "./local-db.js";

const db = await openDb();

Deno.test("the pass-list trigger satisfies the hosted safe-update predicate requirement", () =>
  db.inTransaction(async (t) => {
    // PGlite cannot load the hosted C extension; also enforce its required SQL contract.
    const [{ source }] = await t.owner(
      "select pg_get_functiondef('public.track_pass_list_change()'::regprocedure) as source",
    );
    const statement = source.match(/update\s+public\.pass_list_version\b[^;]+;/i)?.[0];
    assert(statement);
    assertMatch(statement, /\bwhere\b/i);
  }));

Deno.test("single and batch approvals issue passes and advance only the singleton version", () =>
  db.inTransaction(async (t) => {
    const f = await t.fixtures();
    const pending = [];
    for (const [i, category] of ["employee", "official", "visitor", "employee"].entries()) {
      const [v] = await t.owner(
        `insert into vehicles
          (category, plate, owner_name, phone, vehicle_type, valid_from, valid_to)
         values ($1, $2, 'Approval test', '09170000000', 'car',
                 case when $1 = 'visitor' then current_date end,
                 case when $1 = 'visitor' then current_date + 1 end)
         returning id`,
        [category, `APV-${i}`],
      );
      pending.push(v);
    }
    const [{ version: before }] = await t.owner("select version::int from pass_list_version");
    for (const [index, v] of pending.slice(0, 3).entries()) {
      const [{ approved }] = await t.as(
        f.admin,
        "select approve_vehicle($1) as approved",
        [v.id],
      );
      assertEquals(approved.status, "approved");
      assert(approved.token);
      const [{ version }] = await t.owner("select version::int from pass_list_version");
      assertEquals(version, before + index + 1);
      const [change] = await t.owner(
        "select version::int from pass_list_changes where vehicle_id = $1",
        [v.id],
      );
      assertEquals(change.version, version);
      const [row] = await t.as(
        f.admin,
        "select status, approved_by, token is not null as has_token from vehicles where id = $1",
        [v.id],
      );
      assertEquals(row, { status: "approved", approved_by: f.admin, has_token: true });
    }
    const [untouched] = await t.owner(
      "select status, token, approved_by from vehicles where id = $1",
      [pending[3].id],
    );
    assertEquals(untouched, { status: "pending", token: null, approved_by: null });
    const [{ count }] = await t.owner("select count(*)::int as count from pass_list_version");
    assertEquals(count, 1);
  }));
