import { assertEquals } from "jsr:@std/assert@1";

const source = Deno.readTextFileSync(new URL("./store.js", import.meta.url))
  .replace(/^export /gm, "");
function loadStore(records, indexedDB) {
  const data = new Map([["skpass.vehicles", JSON.stringify(records)]]);
  return new Function(
    "globalThis",
    "indexedDB",
    "localStorage",
    "setTimeout",
    "clearTimeout",
    source + ";return {listVehicles, readCachedVehicles, saveVehicle};",
  )(
    { indexedDB },
    indexedDB,
    { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) },
    (fn) => setTimeout(fn, 5),
    clearTimeout,
  );
}
const record = { vehicle_id: "saved", plate: "ABC-1234", saved_at: "2026-12-26" };

Deno.test("saved passes can be read before a stalled IndexedDB connection returns", async () => {
  let request, closed = 0;
  const store = loadStore([record], { open: () => request = {} });
  assertEquals(store.readCachedVehicles(), [record]);
  assertEquals(await store.listVehicles(), [record]);
  request.result = { close: () => closed++ };
  request.onsuccess();
  assertEquals(closed, 1);
});

Deno.test("blocked database upgrades fall back to the saved mirror", async () => {
  const store = loadStore([record], {
    open: () => {
      const request = {};
      queueMicrotask(() => request.onblocked());
      return request;
    },
  });
  assertEquals(await store.listVehicles(), [record]);
});

Deno.test("stalled transactions are aborted and their connection is closed", async () => {
  let aborted = 0, closed = 0;
  const store = loadStore([record], {
    open: () => {
      const request = {
        result: {
          close: () => closed++,
          transaction: () => ({
            objectStore: () => ({ getAll: () => ({}) }),
            abort: () => aborted++,
          }),
        },
      };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  assertEquals(await store.listVehicles(), [record]);
  assertEquals(aborted, 1);
  assertEquals(closed, 1);
});

Deno.test("saving still keeps a mirror when browser storage throws", async () => {
  const store = loadStore([], {
    open: () => {
      throw new Error("Storage denied");
    },
  });
  await store.saveVehicle(record);
  assertEquals(store.readCachedVehicles(), [record]);
});
