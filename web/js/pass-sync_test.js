import { assertEquals } from "jsr:@std/assert@1";
import { createPassSync } from "./pass-sync.js";

/** A pass list that only remembers what was done to it. */
function fakeList({ version = null, accept = () => true } = {}) {
  return {
    applied: [],
    cleared: 0,
    version: () => version,
    apply(data) {
      if (!accept(data)) return Promise.resolve(false);
      this.applied.push(data);
      version = data.version;
      return Promise.resolve(true);
    },
    clear() {
      this.cleared += 1;
      version = null;
      return Promise.resolve();
    },
  };
}
function setup({ list = fakeList(), answers = [], everyMs = 1e6, active } = {}) {
  const asked = [];
  let signal = () => {};
  let unsubscribed = 0;
  let updates = 0;
  let n = 0;
  const sync = createPassSync({
    list,
    everyMs,
    active,
    fetchList: (since) => {
      asked.push(since);
      const next = answers.shift() ?? { kind: "ok", data: { version: ++n } };
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    subscribe: (onChange) => {
      signal = onChange;
      return () => unsubscribed += 1;
    },
    onUpdate: () => updates += 1,
  });
  return {
    sync,
    list,
    asked,
    signal: () => signal(),
    unsubscribed: () => unsubscribed,
    updates: () => updates,
  };
}
const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms));

Deno.test("start asks for the full list, later checks only for changes", async () => {
  const s = setup({ list: fakeList({ version: 3 }) });
  await s.sync.start();
  await s.sync.refresh();
  assertEquals(s.asked, [null, 1]);
  assertEquals(s.updates(), 2);
  s.sync.stop();
});

Deno.test("fifty change signals during one request make one more request", async () => {
  const s = setup();
  const started = s.sync.start();
  for (let i = 0; i < 50; i++) s.signal();
  await started;
  await pause();
  assertEquals(s.asked, [null, 1]);
  s.sync.stop();
});

Deno.test("a full request that comes during another one stays full", async () => {
  const s = setup({ list: fakeList({ version: 3 }) });
  await Promise.all([s.sync.refresh(), s.sync.refresh({ full: true }), s.sync.refresh()]);
  assertEquals(s.asked, [3, null]);
});

Deno.test("a failed request keeps the list, and the next check tries again", async () => {
  const s = setup({
    list: fakeList({ version: 3 }),
    answers: [{ kind: "failed" }, new Error("no network")],
  });
  await s.sync.refresh();
  await s.sync.refresh();
  assertEquals([s.list.cleared, s.list.applied.length], [0, 0]);
  await s.sync.refresh();
  assertEquals([s.asked, s.list.applied.length], [[3, 3, 3], 1]);
});

Deno.test("start tries the full list again until it has arrived once", async () => {
  const s = setup({ list: fakeList({ version: 3 }), answers: [{ kind: "failed" }] });
  await s.sync.start();
  await s.sync.refresh();
  await s.sync.refresh();
  assertEquals(s.asked, [null, null, 1]);
  s.sync.stop();
});

Deno.test("refused changes are followed by one full request, not an endless loop", async () => {
  const s = setup({ list: fakeList({ version: 3, accept: () => false }) });
  await s.sync.refresh();
  assertEquals(s.asked, [3, null]);
});

Deno.test("a refused account erases the list", async () => {
  const s = setup({ list: fakeList({ version: 3 }), answers: [{ kind: "forbidden" }] });
  await s.sync.refresh();
  assertEquals([s.list.cleared, s.updates()], [1, 1]);
});

Deno.test("the timer checks regularly, but not while the page is hidden", async () => {
  let visible = true;
  const s = setup({ everyMs: 10, active: () => visible });
  await s.sync.start();
  await pause(35);
  const n = s.asked.length;
  assertEquals(n >= 3, true);
  visible = false;
  await pause(35);
  assertEquals(s.asked.length <= n + 1, true);
  s.sync.stop();
});

Deno.test("a start that comes after stop() does nothing", async () => {
  const s = setup();
  s.sync.stop(); // signed out while the camera question was still open
  await s.sync.start();
  s.signal();
  await pause();
  assertEquals([s.asked, s.list.applied.length], [[], 0]);
});

Deno.test("nothing runs after stop(), and a late answer is not saved", async () => {
  const s = setup({ everyMs: 5 });
  const started = s.sync.start();
  s.sync.stop();
  await started;
  s.signal();
  await pause(20);
  assertEquals([s.asked.length, s.list.applied.length, s.unsubscribed()], [1, 0, 1]);
});
