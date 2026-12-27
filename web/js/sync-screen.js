// The full-screen "Syncing data" notice of the scanner: what is being downloaded and sent, so the
// guard knows when the phone is ready. It must never hold up a gate: the guard can continue after a
// moment, and it closes by itself; the work goes on behind it.
// No DOM here: `render` gets `{ open, state, canSkip, steps }`, so the rules can be unit-tested.

export function createSyncScreen(
  render,
  { doneMs = 700, failMs = 1800, skipMs = 2500, maxMs = 12_000 } = {},
) {
  let view = null; // null while closed
  let timers = [];

  const close = () => {
    if (!view) return;
    timers.forEach(clearTimeout);
    timers = [];
    render({ ...view, open: false });
    view = null;
  };
  const show = (changes) => render(view = { ...view, ...changes });

  return {
    close,
    isOpen: () => !!view,

    /** `steps`: `{ id, text }` in the order shown. False when it is open already. */
    open(steps) {
      if (view) return false;
      show({
        open: true,
        state: "busy",
        canSkip: false,
        steps: steps.map((s) => ({ ...s, state: "busy" })),
      });
      timers.push(setTimeout(() => show({ canSkip: true }), skipMs), setTimeout(close, maxMs));
      return true;
    },

    /** A step has ended, well or not. After the last one the screen closes. */
    settle(id, { ok, text }) {
      if (!view) return;
      const steps = view.steps.map((s) =>
        s.id === id ? { ...s, text, state: ok ? "done" : "failed" } : s
      );
      if (steps.some((s) => s.state === "busy")) return show({ steps });
      const failed = steps.some((s) => s.state === "failed");
      show({ steps, state: failed ? "failed" : "done" });
      timers.push(setTimeout(close, failed ? failMs : doneMs));
    },
  };
}

const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** `checkedBefore`: when the list was last updated before this try. `status` is that of the list. */
export function passesLine(checkedBefore, { usable, checkedAt, count }) {
  if (!usable) return { ok: false, text: "Pass list not downloaded yet" };
  if (checkedAt === checkedBefore) {
    return { ok: false, text: "Pass list not updated. The saved one is used." };
  }
  const passes = `${count.toLocaleString("en-US")} ${count === 1 ? "pass" : "passes"}`;
  return { ok: true, text: `Pass list updated · ${passes}` };
}

export function scansLine(before, after) {
  if (after > 0) {
    return { ok: false, text: `${plural(after, "saved scan")} still waiting to be sent` };
  }
  return {
    ok: true,
    text: before > 0 ? `${plural(before, "saved scan")} sent` : "No saved scans to send",
  };
}
