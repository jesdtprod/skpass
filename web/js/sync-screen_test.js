import { assertEquals } from "jsr:@std/assert@1";
import { createSyncScreen, passesLine, scansLine } from "./sync-screen.js";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const STEPS = [{ id: "a", text: "Loading A…" }, { id: "b", text: "Loading B…" }];
function setup(times = {}) {
  const seen = [];
  const screen = createSyncScreen((view) => seen.push(view), {
    doneMs: 20,
    failMs: 20,
    skipMs: 1000,
    maxMs: 2000,
    ...times,
  });
  return { screen, seen, last: () => seen.at(-1) };
}
const states = (view) => view.steps.map((s) => `${s.state} ${s.text}`);

Deno.test("the screen shows each step, says when all is done, then closes by itself", async () => {
  const { screen, last } = setup();
  screen.open(STEPS);
  assertEquals([last().open, last().state, last().canSkip], [true, "busy", false]);
  assertEquals(states(last()), ["busy Loading A…", "busy Loading B…"]);
  screen.settle("a", { ok: true, text: "A is ready" });
  assertEquals(states(last()), ["done A is ready", "busy Loading B…"]);
  screen.settle("b", { ok: true, text: "B is ready" });
  assertEquals([last().open, last().state], [true, "done"]);
  await pause(50);
  assertEquals([last().open, screen.isOpen()], [false, false]);
});

Deno.test("a step that failed is said, and does not keep the scanner closed", async () => {
  const { screen, last } = setup();
  screen.open(STEPS);
  screen.settle("a", { ok: false, text: "No answer" });
  screen.settle("b", { ok: true, text: "B is ready" });
  assertEquals([last().state, states(last())[0]], ["failed", "failed No answer"]);
  await pause(50);
  assertEquals(last().open, false);
});

Deno.test("on a slow signal the guard can continue, and it never stays open for good", async () => {
  const { screen, last } = setup({ skipMs: 20, maxMs: 90 });
  screen.open(STEPS);
  await pause(45);
  assertEquals([last().open, last().canSkip], [true, true]);
  await pause(90);
  assertEquals(last().open, false);
});

Deno.test("once closed, late answers and timers do not bring it back", async () => {
  const { screen, seen } = setup({ skipMs: 10, maxMs: 30 });
  screen.settle("a", { ok: true, text: "x" }); // was never open
  assertEquals(seen.length, 0);
  screen.open(STEPS);
  screen.close();
  const n = seen.length;
  screen.settle("a", { ok: true, text: "x" });
  screen.settle("b", { ok: true, text: "x" });
  screen.close();
  await pause(50);
  assertEquals(seen.length, n);
});

Deno.test("opening it twice keeps the first; it can be opened again after closing", async () => {
  const { screen, seen, last } = setup();
  assertEquals(screen.open(STEPS), true);
  assertEquals(screen.open([]), false);
  assertEquals(last().steps.length, 2);
  screen.settle("a", { ok: true, text: "x" });
  screen.settle("b", { ok: true, text: "x" });
  await pause(50);
  assertEquals(screen.open(STEPS), true);
  assertEquals([last().open, last().state, last().canSkip], [true, "busy", false]);
  await pause(50); // a timer of the first time must not close this one
  assertEquals(seen.at(-1).open, true);
  screen.close();
});

Deno.test("the pass list line says what the phone has now", () => {
  assertEquals(passesLine(100, { usable: true, checkedAt: 200, count: 1240 }), {
    ok: true,
    text: "Pass list updated · 1,240 passes",
  });
  assertEquals(
    passesLine(null, { usable: true, checkedAt: 1, count: 1 }).text,
    "Pass list updated · 1 pass",
  );
  assertEquals(passesLine(100, { usable: true, checkedAt: 100, count: 3 }), {
    ok: false,
    text: "Pass list not updated. The saved one is used.",
  });
  assertEquals(passesLine(null, { usable: false, checkedAt: null, count: 0 }), {
    ok: false,
    text: "Pass list not downloaded yet",
  });
});

Deno.test("the saved scans line", () => {
  assertEquals(scansLine(0, 0), { ok: true, text: "No saved scans to send" });
  assertEquals(scansLine(1, 0), { ok: true, text: "1 saved scan sent" });
  assertEquals(scansLine(3, 0), { ok: true, text: "3 saved scans sent" });
  assertEquals(scansLine(3, 2), { ok: false, text: "2 saved scans still waiting to be sent" });
});
