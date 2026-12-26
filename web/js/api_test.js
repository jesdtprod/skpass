import { assert, assertEquals } from "jsr:@std/assert@1";

const source = Deno.readTextFileSync(new URL("./api.js", import.meta.url))
  .replace(/^import .*;\r?$/gm, "").replace(/^export /gm, "");
function client(fetch, setTimer = (fn) => setTimeout(fn, 5)) {
  return new Function(
    "fetch",
    "setTimeout",
    "clearTimeout",
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    source + ";return {myStatus, registerVehicle};",
  )(
    fetch,
    setTimer,
    clearTimeout,
    "https://app.test",
    "public-test-key",
  );
}

Deno.test("stalled pass status checks stop instead of holding the page open", async () => {
  let aborted = false;
  const api = client((_, { signal }) =>
    new Promise((_, reject) => {
      signal.addEventListener("abort", () => {
        aborted = true;
        reject(signal.reason);
      });
    })
  );
  assertEquals((await api.myStatus("id", "proof")).status, 0);
  assert(aborted);
});

Deno.test("a stalled status response body is a network failure, not an empty approved response", async () => {
  const api = client((_, { signal }) =>
    Promise.resolve({
      status: 200,
      json: () =>
        new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
    })
  );
  assertEquals(await api.myStatus("id", "proof"), { status: 0, data: { error: "network" } });
});

Deno.test("status timeouts do not interrupt registration writes", async () => {
  const api = client((_, init) => {
    assertEquals(init.signal, undefined);
    return Promise.resolve({ status: 201, json: () => Promise.resolve({ vehicle_id: "saved" }) });
  }, () => {
    throw new Error("Registration must not use a status timeout");
  });
  assertEquals((await api.registerVehicle(new FormData())).status, 201);
});
