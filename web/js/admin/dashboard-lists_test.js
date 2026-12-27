import { assertEquals } from "jsr:@std/assert@1";
import { fetchDashboardList } from "./dashboard-lists.js";

const { createClient } = new Function(
  await Deno.readTextFile(new URL("../vendor/supabase.js", import.meta.url)) + ";return supabase;",
)();

async function requestFor(key, page) {
  let request;
  const sb = createClient("https://example.supabase.co", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        request = { url: new URL(input), headers: new Headers(init.headers) };
        return Promise.resolve(
          new Response("[]", { headers: { "Content-Type": "application/json" } }),
        );
      },
    },
  });
  const { error } = await fetchDashboardList(sb, key, page);
  assertEquals(error, null);
  return request;
}

Deno.test("recent activity requests newest scans first, with a stable tie-break and exact total", async () => {
  const { url, headers } = await requestFor("activity", 0);
  assertEquals(url.pathname, "/rest/v1/gate_logs");
  assertEquals(url.searchParams.get("order"), "scanned_at.desc,id.desc");
  assertEquals(url.searchParams.get("deleted_at"), "is.null");
  assertEquals(url.searchParams.get("offset"), "0");
  assertEquals(url.searchParams.get("limit"), "10");
  assertEquals(headers.get("prefer"), "count=exact");
});

Deno.test("longest-inside requests the earliest entry first, with a stable vehicle tie-break", async () => {
  const { url } = await requestFor("inside", 0);
  assertEquals(url.pathname, "/rest/v1/v_vehicles_inside");
  assertEquals(url.searchParams.get("order"), "entered_at.asc,vehicle_id.asc");
  assertEquals(url.searchParams.get("limit"), "10");
});

Deno.test("each dashboard list can request later ten-record pages without a fixed preview cap", async () => {
  for (const key of ["activity", "inside"]) {
    const { url } = await requestFor(key, 20);
    assertEquals(url.searchParams.get("offset"), "200");
    assertEquals(url.searchParams.get("limit"), "10");
  }
});
