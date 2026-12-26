import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  addDays,
  csvCell,
  digits,
  fetchAllRows,
  liveRefresh,
  normPlate,
  phoneSearch,
  safeTerm,
  toCsv,
} from "./util.js";

Deno.test("csvCell quotes special characters", () => {
  assertEquals(csvCell("plain"), "plain");
  assertEquals(csvCell('say "hi"'), '"say ""hi"""');
  assertEquals(csvCell("a,b"), '"a,b"');
  assertEquals(csvCell("line\nbreak"), '"line\nbreak"');
  assertEquals(csvCell(null), "");
  assertEquals(csvCell(5), "5");
});

Deno.test("csvCell neutralises spreadsheet formulas", () => {
  for (const evil of ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\tx", '=HYPERLINK("http://x","y")']) {
    assert(csvCell(evil).replace(/^"/, "").startsWith("'"), evil);
  }
  assertEquals(csvCell("SMP-1001"), "SMP-1001"); // dash inside is fine
});

Deno.test("toCsv joins rows with CRLF", () => {
  assertEquals(toCsv([["a", "b"], ["1", "x,y"]]), 'a,b\r\n1,"x,y"');
});

Deno.test("safeTerm strips PostgREST filter syntax", () => {
  assertEquals(safeTerm("a,b)(c*%d"), "a b  c  d");
  assertEquals(safeTerm("  hi  "), "hi");
  assertEquals(safeTerm(null), "");
  assertEquals(safeTerm("x".repeat(100)).length, 60);
});

Deno.test("normalisers match the database", () => {
  assertEquals(normPlate("abc-123 x"), "ABC123X");
  assertEquals(digits("+63 912-345"), "63912345");
  assertEquals(phoneSearch("0917 000"), "917000");
  assertEquals(phoneSearch("+63 917 000"), "917000");
  assertEquals(phoneSearch("917000"), "917000");
});

Deno.test("addDays crosses month and year boundaries", () => {
  assertEquals(addDays("2026-11-30", 1), "2026-12-01");
  assertEquals(addDays("2026-12-31", 1), "2027-01-01");
  assertEquals(addDays("2026-03-01", -1), "2026-02-28");
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ping = (target) => target.dispatchEvent(new Event("skpass:refresh"));

Deno.test("liveRefresh turns a burst of events into one reload", async () => {
  const target = new EventTarget();
  let loads = 0;
  const live = liveRefresh(() => loads++, { target, delayMs: 20 });
  for (let i = 0; i < 5; i++) ping(target);
  await wait(60);
  assertEquals(loads, 1);
  live.stop();
});

Deno.test("liveRefresh still reloads when events never pause", async () => {
  const target = new EventTarget();
  let loads = 0;
  const live = liveRefresh(() => loads++, { target, delayMs: 30 });
  for (let i = 0; i < 20; i++) {
    ping(target);
    await wait(10);
  }
  assert(loads >= 2, `only ${loads} reloads`);
  live.stop();
});

Deno.test("liveRefresh runs once more for events that arrive during a reload", async () => {
  const target = new EventTarget();
  let loads = 0;
  let running = 0;
  let overlapped = false;
  const live = liveRefresh(async () => {
    overlapped ||= ++running > 1;
    loads++;
    await wait(40);
    running--;
  }, { target, delayMs: 10 });
  ping(target);
  await wait(25);
  ping(target);
  ping(target);
  await wait(150);
  assertEquals(loads, 2);
  assertEquals(overlapped, false);
  live.stop();
});

Deno.test("liveRefresh.stop cancels the listener and any pending reload", async () => {
  const target = new EventTarget();
  let loads = 0;
  const live = liveRefresh(() => loads++, { target, delayMs: 10 });
  ping(target);
  live.stop();
  ping(target);
  await wait(30);
  assertEquals(loads, 0);
});

/** A fake PostgREST query over `total` rows that never returns more than 1000 at once. */
const table = (total) => () => ({
  range: (from, to) =>
    Promise.resolve({
      data: Array.from(
        { length: Math.max(0, Math.min(total, to + 1, from + 1000) - from) },
        (_, i) => from + i,
      ),
      error: null,
    }),
});

Deno.test("fetchAllRows reads past the server's 1000-row limit", async () => {
  const { data, error } = await fetchAllRows(table(2500));
  assertEquals(error, null);
  assertEquals(data.length, 2500);
  assertEquals(data[2499], 2499);
  assertEquals((await fetchAllRows(table(2000))).data.length, 2000);
  assertEquals((await fetchAllRows(table(0))).data.length, 0);
});

Deno.test("fetchAllRows stops at max and reports an error instead of a partial list", async () => {
  assertEquals((await fetchAllRows(table(9000), { max: 2500 })).data.length, 2500);
  const failing = () => ({ range: () => Promise.resolve({ data: null, error: { code: "x" } }) });
  assertEquals(await fetchAllRows(failing), { data: null, error: { code: "x" } });
});
