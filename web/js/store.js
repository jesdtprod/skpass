// Keeps the owner's registrations in the browser (IndexedDB, with a localStorage fallback),
// so the QR can be reopened without logging in.
const DB_NAME = "skpass";
const STORE = "vehicles";
const LS_KEY = "skpass.vehicles";

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error("no indexedDB"));
    let finished = false;
    const fail = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      reject(error);
    };
    const timeout = setTimeout(() => fail(new Error("Storage open timed out")), 1500);
    let req;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch (error) {
      fail(error);
      return;
    }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "vehicle_id" });
    req.onsuccess = () => {
      if (finished) return req.result.close();
      finished = true;
      clearTimeout(timeout);
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => fail(req.error);
    req.onblocked = () => fail(new Error("Storage open blocked"));
  });
}

function tx(mode, fn) {
  return openDb().then((db) =>
    new Promise((resolve, reject) => {
      let t, timeout, finished = false;
      const finish = (error, value) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        db.close();
        if (error) reject(error);
        else resolve(value);
      };
      try {
        t = db.transaction(STORE, mode);
        const result = fn(t.objectStore(STORE));
        timeout = setTimeout(() => {
          finish(new Error("Storage transaction timed out"));
          try {
            t.abort();
          } catch { /* already completed */ }
        }, 1500);
        t.oncomplete = () => finish(null, result.result);
        t.onerror = () => finish(t.error ?? new Error("Storage transaction failed"));
        t.onabort = () => finish(t.error ?? new Error("Storage transaction aborted"));
      } catch (error) {
        finish(error);
      }
    })
  );
}

function lsRead() {
  try {
    const records = JSON.parse(localStorage.getItem(LS_KEY) ?? "[]");
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

function lsWrite(list) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list));
  } catch { /* storage unavailable */ }
}

/** Save or replace a registration { vehicle_id, claim_secret, plate, ... }. */
export async function saveVehicle(rec) {
  const record = { ...rec, saved_at: rec.saved_at ?? new Date().toISOString() };
  // Always mirror to localStorage too: some browsers purge one store but not the other.
  const list = lsRead().filter((v) => v.vehicle_id !== record.vehicle_id);
  lsWrite([...list, record]);
  try {
    await tx("readwrite", (s) => s.put(record));
  } catch { /* fallback copy already saved */ }
  return record;
}

export async function listVehicles() {
  let fromDb = [];
  try {
    fromDb = await tx("readonly", (s) => s.getAll());
  } catch { /* use fallback only */ }
  const byId = new Map(lsRead().map((v) => [v.vehicle_id, v]));
  for (const v of fromDb) byId.set(v.vehicle_id, v);
  return [...byId.values()].sort((a, b) => (a.saved_at < b.saved_at ? 1 : -1));
}

/** Synchronous mirror for first paint: never wait for IndexedDB or a server. */
export function readCachedVehicles() {
  return lsRead().sort((a, b) => (a.saved_at < b.saved_at ? 1 : -1));
}

export async function updateVehicle(id, patch) {
  const all = await listVehicles();
  const cur = all.find((v) => v.vehicle_id === id);
  if (cur) await saveVehicle({ ...cur, ...patch });
}

export async function removeVehicle(id) {
  lsWrite(lsRead().filter((v) => v.vehicle_id !== id));
  try {
    await tx("readwrite", (s) => s.delete(id));
  } catch { /* ignore */ }
}
