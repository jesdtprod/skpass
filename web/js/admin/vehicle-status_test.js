import { assertEquals } from "jsr:@std/assert@1";
import { filterVehicleStatus, vehicleStatus, vehicleToday } from "./vehicle-status.js";

// Exercise the same checked-in browser SDK, whose script exposes a global rather than ESM exports.
const { createClient } = new Function(
  await Deno.readTextFile(new URL("../vendor/supabase.js", import.meta.url)) + ";return supabase;",
)();

Deno.test("valid-until is inclusive; approval expires the next site day", () => {
  const vehicle = { status: "approved", valid_to: "2026-12-26" };
  assertEquals(vehicleStatus(vehicle, "2026-12-25"), "approved");
  assertEquals(vehicleStatus(vehicle, "2026-12-26"), "approved");
  assertEquals(vehicleStatus(vehicle, "2026-12-27"), "expired");
  assertEquals(vehicle.status, "approved");
});

Deno.test("expiry applies to every approved category and preserves other decisions", () => {
  for (const category of ["employee", "official", "visitor"]) {
    assertEquals(
      vehicleStatus({ status: "approved", category, valid_to: "2026-12-26" }, "2026-12-27"),
      "expired",
    );
  }
  for (const status of ["blocked", "pending", "rejected"]) {
    assertEquals(vehicleStatus({ status, valid_to: "2026-12-26" }, "2026-12-27"), status);
  }
  for (const valid_to of [null, undefined, ""]) {
    assertEquals(vehicleStatus({ status: "approved", valid_to }, "2026-12-27"), "approved");
  }
});

Deno.test("expiry follows site midnight rather than the browser or UTC date", () => {
  const vehicle = { status: "approved", valid_to: "2026-12-26" };
  const before = new Date("2026-12-26T15:59:59Z");
  const after = new Date("2026-12-26T16:00:00Z");
  assertEquals(vehicleStatus(vehicle, vehicleToday("Asia/Manila", before)), "approved");
  assertEquals(vehicleStatus(vehicle, vehicleToday("Asia/Manila", after)), "expired");
  assertEquals(vehicleStatus(vehicle, vehicleToday("America/Los_Angeles", after)), "approved");
});

async function queryUrl(status, search = []) {
  let url;
  const sb = createClient("https://example.supabase.co", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input) => {
        url = new URL(input);
        return Promise.resolve(
          new Response("[]", { headers: { "Content-Type": "application/json" } }),
        );
      },
    },
  });
  const query = sb.from("vehicles").select("id").order("created_at").order("id").range(10, 19);
  const { error } = await filterVehicleStatus(
    query,
    status,
    "2026-12-27",
    search,
    "2026-12-27T04:00:00.000Z",
  );
  assertEquals(error, null);
  return url.searchParams;
}

Deno.test("expired filtering queries approval records whose validity has ended before pagination", async () => {
  const params = await queryUrl("expired");
  assertEquals(params.get("status"), "eq.approved");
  assertEquals(
    params.get("or"),
    "(valid_to.lt.2026-12-27,access_valid_until.lte.2026-12-27T04:00:00.000Z)",
  );
  assertEquals(params.get("offset"), "10");
  assertEquals(params.get("limit"), "10");
  assertEquals(params.get("order"), "created_at.asc,id.asc");
});

Deno.test("approved filtering includes undated and valid-today passes", async () => {
  const params = await queryUrl("approved");
  assertEquals(params.get("status"), "eq.approved");
  assertEquals(
    params.get("or"),
    "(and(or(valid_to.is.null,valid_to.gte.2026-12-27),or(access_valid_until.is.null,access_valid_until.gt.2026-12-27T04:00:00.000Z)))",
  );
});

Deno.test("approved search combines validity and search instead of replacing either filter", async () => {
  const params = await queryUrl("approved", [
    "owner_name.ilike.*Marlon*",
    "plate_norm.ilike.*ABC*",
  ]);
  assertEquals(params.getAll("or"), [
    "(and(or(valid_to.is.null,valid_to.gte.2026-12-27),or(access_valid_until.is.null,access_valid_until.gt.2026-12-27T04:00:00.000Z),or(owner_name.ilike.*Marlon*,plate_norm.ilike.*ABC*)))",
  ]);
});

Deno.test("other status searches preserve their approval decision filter", async () => {
  for (const status of ["", "blocked", "pending", "rejected"]) {
    const params = await queryUrl(status, ["plate_norm.ilike.*ABC*"]);
    assertEquals(params.get("status"), status ? `eq.${status}` : null);
    assertEquals(params.get("valid_to"), null);
    assertEquals(params.get("or"), "(plate_norm.ilike.*ABC*)");
  }
});

Deno.test("precise visitor expiry changes effective status within the same calendar date", () => {
  const v = {
    status: "approved",
    valid_to: "2026-12-27",
    access_valid_until: "2026-12-27T04:00:00Z",
  };
  assertEquals(vehicleStatus(v, "2026-12-27", Date.parse("2026-12-27T03:59:59Z")), "approved");
  assertEquals(vehicleStatus(v, "2026-12-27", Date.parse(v.access_valid_until)), "expired");
});
