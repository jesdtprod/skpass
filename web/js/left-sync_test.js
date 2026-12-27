// The real bundled Supabase client against a server that is played here, because what matters is
// what that client does to the stored session.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { createQueue, memoryStore } from "./offline-queue.js";
import { leaveSession, leftSessions } from "./left-sessions.js";
import { memoryStorage } from "./memory-storage_test.js";
import { connectLeft, createLeftSync } from "./left-sync.js";

const code = await Deno.readTextFile(new URL("./vendor/supabase.js", import.meta.url));
const supabase = new Function(`${code}\n;return supabase;`)();

const HOUR = 3600_000;
const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-");
const inHour = () => Math.floor(Date.now() / 1000) + 3600;
const token = (sub, n = 0) => `${b64({ alg: "HS256" })}.${b64({ sub, n, exp: inHour() })}.eA`;
const stored = (id, { expired = false } = {}) => ({
  access_token: token(id),
  refresh_token: `refresh-${id}`,
  token_type: "bearer",
  expires_in: 3600,
  expires_at: expired ? 1000 : inHour(),
  user: { id },
});

/** Who asked for what, in order. `rules` can refuse or drop a kind of request. */
function server(rules = {}) {
  const log = [];
  const whoIs = (h) => JSON.parse(atob(h.get("authorization").split(".")[1])).sub;
  const json = (body, status = 200) =>
    new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const fetch = (url, init) => {
    const headers = new Headers(init.headers);
    const kind = String(url).includes("/token")
      ? "refresh"
      : String(url).includes("/logout")
      ? "logout"
      : "scan";
    const body = init.body ? JSON.parse(init.body) : {};
    const who = kind === "refresh" ? body.refresh_token.split("-")[1] : whoIs(headers);
    const detail = kind === "scan"
      ? body.p_idempotency_key
      : kind === "logout"
      ? new URL(url).searchParams.get("scope")
      : body.refresh_token;
    log.push(`${kind} ${who} ${detail}`);
    const rule = rules[kind]?.(who, detail);
    if (rule === "down") return Promise.reject(new TypeError("Failed to fetch"));
    if (rule) return Promise.resolve(json(...rule));
    if (kind === "refresh") {
      return Promise.resolve(json({
        ...stored(who),
        access_token: token(who, 1),
        refresh_token: `refresh-${who}-new`,
      }));
    }
    if (kind === "logout") return Promise.resolve(json(null, 204));
    return Promise.resolve(json({ result: "ok", code: "ok", direction: "IN" }));
  };
  return { log, fetch, rules };
}

async function phone(guards, srv) {
  const storage = memoryStorage();
  const queue = createQueue(memoryStore());
  let clock = Date.now();
  let n = 0;
  for (const { id, scans = 0, expired } of guards) {
    storage.setItem("skpass.auth", JSON.stringify(stored(id, { expired })));
    leaveSession(storage, ++n);
    for (let i = 1; i <= scans; i++) {
      await queue.add({
        key: `${id}${i}`,
        token: `t${id}${i}`,
        gate_id: "G1",
        user_id: id,
        scanned_at: new Date(Date.UTC(2026, 11, 27, n, i)).toISOString(),
      });
    }
  }
  const sync = createLeftSync({
    queue,
    storage,
    now: () => clock,
    connect: (key) =>
      connectLeft(key, {
        supabase,
        url: "https://x.invalid",
        anonKey: "anon",
        storage,
        fetch: srv.fetch,
      }),
  });
  const pending = async (id) => (await queue.pending(id)).map((i) => i.key);
  return { storage, queue, sync, pending, wait: (ms) => clock += ms };
}
const test = (name, fn) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

test("a signed-out guard's scans are sent as that guard, then that one session ends", async () => {
  const srv = server();
  const p = await phone([{ id: "u1", scans: 2 }], srv);
  await p.sync.run("u9");
  assertEquals(srv.log, ["scan u1 u11", "scan u1 u12", "logout u1 local"]);
  assertEquals([await p.pending("u1"), p.storage.keys()], [[], []]);
  await p.sync.run("u9");
  assertEquals(srv.log.length, 3);
});

test("two guards: the one who left first is sent first", async () => {
  const srv = server();
  const p = await phone([{ id: "u1", scans: 1 }, { id: "u2", scans: 1 }], srv);
  await p.sync.run();
  assertEquals(srv.log, [
    "scan u1 u11",
    "logout u1 local",
    "scan u2 u21",
    "logout u2 local",
  ]);
});

test("an expired session is renewed and its new tokens are saved before anything else", async () => {
  const srv = server({ scan: () => "down" });
  const p = await phone([{ id: "u1", scans: 1, expired: true }], srv);
  await p.sync.run();
  assertEquals(srv.log.slice(0, 2), ["refresh u1 refresh-u1", "scan u1 u11"]);
  const [left] = leftSessions(p.storage);
  assertEquals(JSON.parse(p.storage.getItem(left.key)).refresh_token, "refresh-u1-new");
  srv.rules.scan = null;
  await p.sync.run();
  assertEquals([await p.pending("u1"), p.storage.keys()], [[], []]);
});

test("no connection keeps the scans and the session, and the next run tries again", async () => {
  for (const down of ["scan", "logout"]) {
    const srv = server({ [down]: () => "down" });
    const p = await phone([{ id: "u1", scans: 1 }, { id: "u2", scans: 1 }], srv);
    await p.sync.run();
    assertEquals(leftSessions(p.storage).length, 2);
    assert(!srv.log.some((l) => l.includes("u2")), "stops at the first sign of no connection");
    srv.rules[down] = null;
    await p.sync.run();
    assertEquals([await p.pending("u1"), await p.pending("u2")], [[], []]);
    assertEquals(p.storage.keys(), []);
  }
});

test("a session the server no longer accepts is erased; the scans stay", async () => {
  const srv = server({
    refresh: () => [{ code: "refresh_token_not_found", message: "Invalid Refresh Token" }, 400],
  });
  const p = await phone([{ id: "u1", scans: 1, expired: true }], srv);
  await p.sync.run();
  assertEquals([p.storage.keys(), await p.pending("u1")], [[], ["u11"]]);
  assert(!srv.log.some((l) => l.startsWith("scan")), "never sent without the guard's session");
});

test("a disabled account keeps its scans and is tried again after an hour", async () => {
  const srv = server({ scan: () => [{ code: "42501", message: "forbidden" }, 403] });
  const p = await phone([{ id: "u1", scans: 1 }, { id: "u2" }], srv);
  await p.sync.run();
  assertEquals(srv.log, ["scan u1 u11", "logout u2 local"]); // the next guard is not held up
  p.wait(HOUR - 1000);
  await p.sync.run();
  assertEquals(srv.log.length, 2);
  p.wait(2000);
  srv.rules.scan = null; // the administrator enabled the account
  await p.sync.run();
  assertEquals([await p.pending("u1"), p.storage.keys()], [[], []]);
});

test("a scan the server cannot take is set aside, and is tried again every hour", async () => {
  const srv = server({
    scan: (_, key) => key === "u11" && [{ code: "22023", message: "bad" }, 400],
  });
  const p = await phone([{ id: "u1", scans: 2 }], srv);
  for (let i = 0; i < 9; i++) await p.sync.run();
  assertEquals(srv.log.filter((l) => l === "scan u1 u11").length, 5);
  assertEquals(srv.log.filter((l) => l === "scan u1 u12").length, 1);
  assertEquals(leftSessions(p.storage).length, 1);
  p.wait(HOUR + 1000);
  srv.rules.scan = null;
  await p.sync.run();
  assertEquals([(await p.queue.failedItems("u1")).length, p.storage.keys()], [0, []]);
});

test("a guard who signed in again sends the scans themself; only the old session ends", async () => {
  const srv = server();
  const p = await phone([{ id: "u1", scans: 1 }], srv);
  p.storage.setItem("skpass.auth", "the new session");
  await p.sync.run("u1");
  assertEquals(srv.log, ["logout u1 local"]);
  assertEquals([await p.pending("u1"), p.storage.keys()], [["u11"], ["skpass.auth"]]);
});

test("a run that is still going is not started a second time", async () => {
  const srv = server();
  const p = await phone([{ id: "u1", scans: 1 }], srv);
  await Promise.all([p.sync.run(), p.sync.run()]);
  assertEquals(srv.log, ["scan u1 u11", "logout u1 local"]);
});

test("when phone storage cannot be read, a session is not taken for finished", async () => {
  const srv = server();
  const p = await phone([{ id: "u1" }], srv);
  p.queue.store.degraded = true; // the real queue may hold scans
  await p.sync.run();
  assertEquals([srv.log, leftSessions(p.storage).length], [[], 1]);
});
