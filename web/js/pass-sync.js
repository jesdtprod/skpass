// Keeps the pass list on the phone current while the scanner is open and connected.
// No DOM and no Supabase client here, so the rules can be unit-tested.

/**
 * `fetchList(since)` asks for everything (null) or for the changes after a version, and returns
 * `{ kind: "ok", data }`, `{ kind: "forbidden" }` (this account may not have the list) or
 * `{ kind: "failed" }`. `subscribe(onChange)` reports that something changed and returns a function
 * that ends it. `active()` is false when the timer should skip a check.
 */
export function createPassSync(
  { list, fetchList, subscribe, onUpdate = () => {}, everyMs = 60_000, active = () => true },
) {
  let running = null; // the request in progress
  let again = false; // something changed while it was in progress
  let needFull = false;
  let fullNext = false; // kept apart, so the request in progress cannot mark it as done
  let stopped = false;
  let timer = null;
  let unsubscribe = null;

  async function update() {
    const since = needFull ? null : list.version();
    let answer;
    try {
      answer = await fetchList(since);
    } catch {
      answer = { kind: "failed" };
    }
    if (stopped) return;
    if (answer.kind === "forbidden") {
      needFull = true;
      await list.clear();
    } else if (answer.kind === "ok") {
      const accepted = await list.apply(answer.data);
      if (since === null) needFull = !accepted;
      else if (!accepted) needFull = again = true; // the changes do not fit: get everything, once
    }
    onUpdate(); // also after a failure: the age of the list has changed
  }

  /** Any number of calls during one request lead to one more request. */
  function refresh({ full = false } = {}) {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      fullNext ||= full;
      return running;
    }
    needFull ||= full;
    running = (async () => {
      do {
        again = false;
        await update();
        needFull ||= fullNext;
        fullNext = false;
      } while (again && !stopped);
    })().finally(() => running = null);
    return running;
  }

  return {
    refresh,

    /** The first list is a complete one; after that only changes are asked for. */
    start() {
      if (stopped) return Promise.resolve(); // signed out before it could start
      unsubscribe = subscribe(() => refresh());
      timer = setInterval(() => active() && refresh(), everyMs);
      return refresh({ full: true });
    },

    stop() {
      stopped = true;
      clearInterval(timer);
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}
