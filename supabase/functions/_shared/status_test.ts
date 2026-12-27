import { assert, assertEquals } from "jsr:@std/assert@1";
import { ownerStatus, siteDate, siteToday, type VehicleRow } from "./status.ts";

const base: VehicleRow = {
  status: "approved",
  category: "employee",
  plate: "ABC-123",
  owner_name: "Juan",
  token: "tok123",
  valid_from: null,
  valid_to: null,
  reject_reason: null,
};
const TODAY = "2026-11-11";

Deno.test("owner receives vehicle and registration details while pending without a token", () => {
  const details = {
    vehicle_type: "suv",
    color: "Silver",
    office: "Treasury",
    position: null,
    agency: null,
    host_name: null,
    purpose: null,
    created_at: "2026-11-11T02:00:00Z",
  };
  const result = ownerStatus({ ...base, ...details, status: "pending" }, TODAY);
  for (const [key, value] of Object.entries(details)) {
    assertEquals(result[key as keyof typeof result], value);
  }
  assert(!("token" in result));
});

Deno.test("approved vehicle exposes its token", () => {
  assertEquals(ownerStatus(base, TODAY).token, "tok123");
});

Deno.test("pending vehicle never exposes a token", () => {
  const s = ownerStatus({ ...base, status: "pending", token: "leak" }, TODAY);
  assert(!("token" in s));
});

Deno.test("blocked vehicle hides token and block reason", () => {
  const s = ownerStatus({ ...base, status: "blocked" }, TODAY);
  assert(!("token" in s) && !("reject_reason" in s));
  assertEquals(s.status, "blocked");
});

Deno.test("rejected vehicle shows the reason, no token", () => {
  const s = ownerStatus(
    { ...base, status: "rejected", token: null, reject_reason: "Bad plate" },
    TODAY,
  );
  assertEquals(s.reject_reason, "Bad plate");
  assert(!("token" in s));
});

Deno.test("visitor validity flags", () => {
  assertEquals(ownerStatus({ ...base, valid_to: "2026-11-10" }, TODAY).expired, true);
  assertEquals(ownerStatus({ ...base, valid_from: "2026-11-12" }, TODAY).not_yet_valid, true);
  const ok = ownerStatus({ ...base, valid_from: "2026-11-11", valid_to: "2026-11-18" }, TODAY);
  assert(!ok.expired && !ok.not_yet_valid);
});

Deno.test("the site's date is already the next day from midnight to 8 AM in Manila", () => {
  const justAfterMidnight = new Date("2026-11-11T16:30:00Z"); // 00:30 on the 12th in Manila
  assertEquals(siteDate(justAfterMidnight), "2026-11-12");
  assertEquals(siteDate(justAfterMidnight, "UTC"), "2026-11-11");
  assertEquals(siteDate(justAfterMidnight, "Not/AZone"), "2026-11-12");
});

Deno.test("siteToday follows the timezone setting and survives a missing one", async () => {
  const now = new Date("2026-11-11T16:30:00Z");
  const db = (value: unknown) => {
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
      maybeSingle: () => Promise.resolve({ data: value === null ? null : { value } }),
    };
    return { from: () => query };
  };
  assertEquals(await siteToday(db("UTC"), now), "2026-11-11");
  assertEquals(await siteToday(db(null), now), "2026-11-12");
});

Deno.test("owner QR exposes its assigned access and exact expiry without admin-only fields", () => {
  const v = {
    ...base,
    access_level: "vip",
    allowed_gate_ids: ["G1"],
    access_valid_from: "2026-12-27T00:00:00Z",
    access_valid_until: "2026-12-27T09:00:00Z",
  };
  const before = ownerStatus(v, "2026-12-27", Date.parse("2026-12-27T08:59:59Z"));
  assertEquals(before.access_level, "vip");
  assertEquals(before.allowed_gate_ids, ["G1"]);
  assertEquals(before.expired, undefined);
  assertEquals(ownerStatus(v, "2026-12-27", Date.parse(v.access_valid_until)).expired, true);
});
