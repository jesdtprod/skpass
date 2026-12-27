import { assertEquals } from "jsr:@std/assert@1";
import { siteDayStart, siteLocalInstant, siteToday } from "./date-range.js";

Deno.test("log day boundaries follow the site zone rather than the device", () => {
  assertEquals(siteToday("Asia/Manila", new Date("2026-12-26T16:00:00Z")), "2026-12-27");
  assertEquals(siteDayStart("2026-12-27", "Asia/Manila"), "2026-12-26T16:00:00.000Z");
  assertEquals(siteDayStart("2026-12-27", "Asia/Kathmandu"), "2026-12-26T18:15:00.000Z");
  assertEquals(siteDayStart("2026-12-27", "UTC"), "2026-12-27T00:00:00.000Z");
});

Deno.test("inclusive calendar date ranges retain 23 and 25 hour DST days", () => {
  const start = (day) => Date.parse(siteDayStart(day, "America/New_York"));
  assertEquals(start("2026-03-09") - start("2026-03-08"), 23 * 3600000);
  assertEquals(start("2026-11-02") - start("2026-11-01"), 25 * 3600000);
  assertEquals(siteDayStart("2026-11-01", "America/New_York"), "2026-11-01T04:00:00.000Z");
});

Deno.test("a day with a midnight DST jump starts at its first valid instant", () => {
  assertEquals(siteDayStart("2018-11-04", "America/Sao_Paulo"), "2018-11-04T03:00:00.000Z");
});

Deno.test("approval wall time is converted in the configured zone, not device time", () => {
  assertEquals(siteLocalInstant("2026-12-27T08:30", "Asia/Manila"), "2026-12-27T00:30:00.000Z");
  assertEquals(
    siteLocalInstant("2026-07-01T09:00", "America/New_York"),
    "2026-07-01T13:00:00.000Z",
  );
});
