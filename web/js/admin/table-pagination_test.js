import { assertEquals } from "jsr:@std/assert@1";
import { tablePage } from "./table-pagination.js";

Deno.test("table pagination handles an empty grid and the ten-record boundary", () => {
  assertEquals(tablePage(0, 0), { page: 0, pages: 1, offset: 0, start: 0, end: 0 });
  assertEquals(tablePage(0, 10), { page: 0, pages: 1, offset: 0, start: 1, end: 10 });
  assertEquals(tablePage(1, 11), { page: 1, pages: 2, offset: 10, start: 11, end: 11 });
});

Deno.test("table pagination describes complete and partial pages without skipping rows", () => {
  const pages = [0, 1, 2].map((page) => tablePage(page, 21));
  assertEquals(pages.map(({ start, end }) => [start, end]), [[1, 10], [11, 20], [21, 21]]);
  assertEquals(pages.map(({ pages }) => pages), [3, 3, 3]);
});

Deno.test("filtering or deleting records clamps the current page to the available range", () => {
  assertEquals(tablePage(2, 20), { page: 1, pages: 2, offset: 10, start: 11, end: 20 });
  assertEquals(tablePage(2, 1), { page: 0, pages: 1, offset: 0, start: 1, end: 1 });
  assertEquals(tablePage(-1, 21).page, 0);
});
