/** localStorage for tests. `full` refuses to save anything new. */
export function memoryStorage(start = {}, { full = false } = {}) {
  const map = new Map(Object.entries(start));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (full) throw new Error("QuotaExceededError");
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  };
}
