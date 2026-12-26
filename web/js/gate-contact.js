// Tells the server that this gate's scanner is open and connected, so that the command center knows
// which gates it can rely on. No DOM and no network here, so the rules can be unit-tested.

/**
 * `send(gateId, closed)` reports to the server. `pending()` is the number of scans waiting to be
 * sent: until they are, the server does not know everything, so no contact is reported.
 * `waiting()` is the same number as last counted, for a page that is closing and cannot wait.
 */
export function createGateContact({ send, pending, waiting, everyMs = 30_000 }) {
  let gate = null;
  let timer = null;

  const quietly = async (gateId, closed) => {
    try {
      await send(gateId, closed);
    } catch { /* no connection: the missing report is the message */ }
  };

  /** Not with unsent scans: "closed" would mean that nothing is missing from this gate. */
  const reportClosed = (gateId) => {
    if (!(waiting() > 0)) quietly(gateId, true);
  };

  async function report() {
    const gateId = gate;
    if (await pending() > 0 || gate !== gateId) return;
    await quietly(gateId, false);
    // Closed or moved while the report was on its way: it may have arrived last and opened it again.
    if (gate !== gateId) reportClosed(gateId);
  }

  function close() {
    if (!gate) return;
    clearInterval(timer);
    const gateId = gate;
    gate = null;
    reportClosed(gateId);
  }

  return {
    /** The scanner is open at this gate. The server closes this phone's other gates. */
    open(gateId) {
      if (!gateId) return close();
      if (gateId === gate) return;
      clearInterval(timer);
      gate = gateId;
      timer = setInterval(report, everyMs);
      report();
    },
    close,
  };
}
