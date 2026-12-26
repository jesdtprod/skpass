// A throwaway Postgres in memory (PGlite) with every migration applied, for the database tests.
// It never connects to a hosted project.
import { PGlite } from "npm:@electric-sql/pglite@0.6.4";
import { pgcrypto } from "npm:@electric-sql/pglite@0.6.4/contrib/pgcrypto";

const SUPABASE = new URL("../", import.meta.url);
const ADMIN = "00000000-0000-4000-8000-000000000001";

// What a hosted Supabase project has before our first migration.
const PLATFORM = `
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema extensions;
create schema storage;
create extension pgcrypto with schema extensions;
create table auth.users (id uuid primary key, email text, aud text, role text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_user::text $$;
create table storage.buckets (
  id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid
);
alter table storage.objects enable row level security;
grant usage on schema public, auth, extensions, storage to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;
create publication supabase_realtime;
alter database postgres set search_path = public, extensions;
set search_path = public, extensions;
`;

const read = (path) => Deno.readTextFile(new URL(path, SUPABASE));

/** Start a database: platform, migrations, one admin and the sample data. */
export async function openDb() {
  const pg = await PGlite.create({ extensions: { pgcrypto } });
  await pg.exec(PLATFORM);
  const files = [...Deno.readDirSync(new URL("migrations/", SUPABASE))]
    .map((f) => f.name).filter((n) => n.endsWith(".sql")).sort();
  for (const name of files) {
    try {
      await pg.exec(await read(`migrations/${name}`));
    } catch (e) {
      throw new Error(`${name}: ${e.message}`);
    }
  }
  await pg.query("insert into auth.users (id, email) values ($1, 'admin@example.invalid')", [
    ADMIN,
  ]);
  await pg.query("insert into profiles (id, full_name, role) values ($1, 'Admin', 'admin')", [
    ADMIN,
  ]);
  await pg.exec(await read("seed.sql"));

  return {
    /** Run fn(t), then always undo everything it wrote. */
    async inTransaction(fn) {
      await pg.exec("begin");
      try {
        return await fn(actor(pg));
      } finally {
        await pg.exec("rollback");
      }
    },
    /** Run a self-reporting SQL test file and return the summary it raises. */
    async runSqlTest(file) {
      try {
        await pg.exec(`begin;\n${await read(file)}`);
      } catch (e) {
        return e.message;
      } finally {
        await pg.exec("rollback");
      }
      return "the file finished without a summary";
    },
    close: () => pg.close(),
  };
}

function actor(pg) {
  // Each statement has its own savepoint, so a refused one can be asserted and the test goes on.
  // Rolling back or releasing to the outer level also ends the role change.
  const run = async (role, userId, sql, params = []) => {
    await pg.exec("savepoint one");
    try {
      await pg.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
      if (role) await pg.exec(`set local role ${role}`);
      const { rows } = await pg.query(sql, params);
      await pg.exec("reset role; release savepoint one");
      return rows;
    } catch (e) {
      await pg.exec("rollback to savepoint one; release savepoint one");
      throw e;
    }
  };

  let serial = 0;
  const t = {
    owner: (sql, params) => run(null, null, sql, params),
    as: (userId, sql, params) => run("authenticated", userId, sql, params),
    anon: (sql, params) => run("anon", null, sql, params),

    /** Call scan_vehicle with named arguments, as supabase-js does. */
    async scan(userId, args) {
      const names = Object.keys(args);
      const list = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
      const [row] = await t.as(
        userId,
        `select scan_vehicle(${list}) as r`,
        names.map((n) => args[n]),
      );
      return row.r;
    },

    /** An admin, a guard assigned to four gates, and a way to make approved vehicles. */
    async fixtures() {
      const guard = crypto.randomUUID();
      await t.owner("insert into auth.users (id, email) values ($1, 'guard@example.invalid')", [
        guard,
      ]);
      await t.owner("insert into profiles (id, full_name, role) values ($1, 'Guard', 'guard')", [
        guard,
      ]);
      const gate = async (code, mode) => {
        const [{ id }] = await t.owner(
          "insert into gates (code, name, direction_mode) values ($1, $1, $2) returning id",
          [code, mode],
        );
        await t.owner("insert into staff_gates (profile_id, gate_id) values ($1, $2)", [guard, id]);
        return id;
      };
      return {
        admin: ADMIN,
        guard,
        gateIn: await gate("T-IN", "in"),
        gateOut: await gate("T-OUT", "out"),
        gateBoth: await gate("T-BOTH", "both"),
        gateBoth2: await gate("T-BOTH2", "both"),
        async vehicle(overrides = {}) {
          const row = {
            category: "employee",
            status: "approved",
            plate: `TST-${++serial}`,
            owner_name: "Test Owner",
            phone: "09170000000",
            vehicle_type: "car",
            ...overrides,
          };
          const cols = Object.keys(row);
          const [made] = await t.owner(
            `insert into vehicles (${cols.join(", ")}, token)
             values (${cols.map((_, i) => `$${i + 1}`).join(", ")}, gen_token())
             returning id, token`,
            cols.map((c) => row[c]),
          );
          return made;
        },
      };
    },
  };
  return t;
}
