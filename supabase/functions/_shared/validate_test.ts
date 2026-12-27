import { assert, assertEquals } from "jsr:@std/assert@1";
import { clean, validatePhoto, validateRegistration } from "./validate.ts";

const TODAY = "2026-11-11";
const KEY = "01M7432Y65RRKTMPBNCPQWHG2C";

const base = {
  category: "employee",
  plate: "abc-123",
  owner_name: "Juan Dela Cruz",
  phone: "+63 917 000 0001",
  vehicle_type: "car",
  office: "Records",
  idempotency_key: KEY,
};

Deno.test("valid employee passes and plate is upper-cased", () => {
  const r = validateRegistration(base, TODAY);
  assert(r.ok);
  if (r.ok) {
    assertEquals(r.value.plate, "ABC-123");
    assertEquals(r.value.office, "Records");
  }
});

Deno.test("non-object body is rejected", () => {
  assertEquals(validateRegistration(null, TODAY).ok, false);
  assertEquals(validateRegistration("x", TODAY).ok, false);
});

Deno.test("bad category, plate, phone, type, key are all reported", () => {
  const r = validateRegistration(
    { category: "vip", plate: "!", owner_name: "J", phone: "12", vehicle_type: "boat" },
    TODAY,
  );
  assert(!r.ok);
  if (!r.ok) {
    for (
      const f of ["category", "plate", "owner_name", "phone", "vehicle_type", "idempotency_key"]
    ) {
      assert(f in r.errors, `missing error for ${f}`);
    }
  }
});

Deno.test("employee needs office; official needs position and agency", () => {
  const e = validateRegistration({ ...base, office: "" }, TODAY);
  assert(!e.ok && "office" in e.errors);
  const o = validateRegistration({ ...base, category: "official" }, TODAY);
  assert(!o.ok && "position" in o.errors && "agency" in o.errors);
});

Deno.test("visitor needs host and purpose; validity is assigned at approval", () => {
  const v = validateRegistration({ ...base, category: "visitor" }, TODAY);
  assert(!v.ok);
  if (!v.ok) {
    for (const f of ["host_name", "purpose"]) assert(f in v.errors);
  }
});

Deno.test("visitor dates and access submitted by applicants are ignored", () => {
  const result = validateRegistration({
    ...base,
    category: "visitor",
    host_name: "Ana",
    purpose: "Meeting",
    valid_from: "2000-01-01",
    valid_to: "2099-01-01",
    access_level: "vvip",
    allowed_gate_ids: ["ANY"],
  }, TODAY);
  assert(result.ok);
  assertEquals(result.value.valid_from, null);
  assertEquals(result.value.valid_to, null);
  assertEquals("access_level" in result.value, false);
});

Deno.test("clean strips control characters and collapses spaces", () => {
  assertEquals(clean("  a\u0000b \n  c  "), "a b c");
  assertEquals(clean(42), "");
});

Deno.test("photo validation", () => {
  assertEquals(validatePhoto("image/jpeg", 1000), null);
  assert(validatePhoto("image/gif", 1000) !== null);
  assert(validatePhoto("image/png", 0) !== null);
  assert(validatePhoto("image/webp", 3 * 1024 * 1024) !== null);
});

Deno.test("normPlate / normPhone match the database normalizers", async () => {
  const { normPlate, normPhone } = await import("./validate.ts");
  assertEquals(normPlate("abc-123 x"), "ABC123X");
  // Philippine mobile formats all match each other
  assertEquals(normPhone("+63 912-345 6789"), "9123456789");
  assertEquals(normPhone("0912 345 6789"), "9123456789");
  assertEquals(normPhone("912 345 6789"), "9123456789");
  assertEquals(normPhone("63912 345 6789"), "9123456789");
  // anything else is only stripped to digits
  assertEquals(normPhone("(02) 8123-4567"), "0281234567");
  assertEquals(normPhone("12345"), "12345");
});
