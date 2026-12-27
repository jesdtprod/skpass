import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  describeFailure,
  describeResult,
  directionChoices,
  directionFor,
  isAuthError,
  isForbidden,
  isNetworkError,
  isToken,
  resultVehicleDetails,
} from "./scan-ui.js";

Deno.test("result vehicle details use readable labels without inventing missing values", () => {
  assertEquals(
    resultVehicleDetails({ vehicle_type: "motorcycle", color: "black", category: "employee" }),
    {
      type: "Motorcycle / Scooter",
      color: "Black",
      category: "Employee",
    },
  );
  assertEquals(
    resultVehicleDetails({ vehicle_type: "suv", color: "light blue", category: "visitor" }),
    {
      type: "SUV / Crossover",
      color: "Light Blue",
      category: "Visitor",
    },
  );
  assertEquals(resultVehicleDetails(null), {
    type: "Not provided",
    color: "Not provided",
    category: "",
  });
});

Deno.test("isToken accepts the 22-char token and rejects anything else", () => {
  assert(isToken("wpnZ3aUdNTMBQUHqES0NzQ"));
  assert(isToken("  wpnZ3aUdNTMBQUHqES0NzQ  "));
  assert(!isToken("https://evil.example/x"));
  assert(!isToken("short"));
  assert(!isToken("a".repeat(65)));
  assert(!isToken(null));
  assert(!isToken("SMP-1001 owner name"));
});

Deno.test("describeResult maps every server result", () => {
  assertEquals(describeResult({ result: "ok", direction: "IN" }).title, "IN");
  assertEquals(describeResult({ result: "ok", direction: "OUT" }).tone, "ok");
  assertEquals(describeResult({ result: "warning", direction: "IN" }).tone, "warn");
  assertEquals(describeResult({ result: "duplicate", direction: "IN" }).tone, "dup");
  assertEquals(describeResult({ result: "denied" }).tone, "deny");
  assertEquals(describeResult({ result: "something-new" }).tone, "deny"); // fail closed (red)
});

Deno.test("a two-way gate has no direction of its own, so the guard is asked", () => {
  assertEquals(["in", "out", "both"].map(directionFor), ["IN", "OUT", null]);
  assertEquals(directionFor(undefined), null); // a gate list saved by an older version
  assertEquals(describeResult({ result: "choose" }), {
    tone: "warn",
    title: "IN OR OUT?",
    hold: 0, // waits for the guard
    sound: "warn",
  });
  assertEquals(directionChoices().map((c) => [c.value, c.label]), [
    ["IN", "IN"],
    ["OUT", "OUT"],
    [null, "Cancel, do not record"],
  ]);
});

Deno.test("describeFailure is always a denied-style result", () => {
  for (const k of ["notQr", "offline", "forbidden", "session", "server", "unknown"]) {
    const f = describeFailure(k);
    assertEquals(f.result, "denied");
    assert(f.message.length > 0);
  }
});

Deno.test("error classification", () => {
  assert(isNetworkError({ message: "TypeError: Failed to fetch", code: "" }));
  assert(isNetworkError({ message: "Load failed" }));
  assert(!isNetworkError({ message: "permission denied", code: "42501" }));
  assert(!isNetworkError(null));
  assert(isForbidden({ code: "42501", message: "forbidden" }));
  assert(isAuthError({ code: "PGRST301", message: "x" }));
  assert(isAuthError({ message: "JWT expired" }));
  assert(!isAuthError({ code: "P0001", message: "invalid idempotency key" }));
});

import {
  decisionChoices,
  offlineDecided,
  offlineQuestion,
  offlineResult,
  readiness,
  syncBarState,
  updatedText,
} from "./scan-ui.js";

Deno.test("the readiness line tells the guard whether the phone can check passes offline", () => {
  const good = {
    count: 1240,
    checkedAt: 1,
    usable: true,
    stale: false,
    clockOff: false,
    degraded: false,
  };
  const line = (extra) => readiness({ ...good, ...extra }, () => "1:40 PM");
  assertEquals(line({}), {
    tone: "ok",
    text: "Ready for offline · 1,240 passes · updated 1:40 PM",
  });
  assertEquals(line({ count: 1 }).text, "Ready for offline · 1 pass · updated 1:40 PM");
  assertEquals(line({ stale: true }), {
    tone: "warn",
    text: "Pass list is old · updated 1:40 PM. Connect to update it.",
  });
  assertEquals(line({ usable: false, stale: true }), {
    tone: "warn",
    text: "Not ready for offline. Connect once to download the pass list.",
  });
  assertEquals(line({ degraded: true }), {
    tone: "warn",
    text: "Pass list is kept only until this page closes.",
  });
  assertEquals(line({ clockOff: true, degraded: true }), {
    tone: "warn",
    text: "This phone's clock is wrong. Offline dates may be wrong.",
  });
});

const PASS = {
  id: "V1",
  plate: "TST 123",
  owner: "Sample Owner",
  category: "employee",
  type: "car",
  color: "white",
  status: "approved",
  from: null,
  to: "2026-12-31",
};
const at = () => "1:40 PM";
const checked = (state) => ({
  state,
  pass: ["unknown", "no_list"].includes(state) ? null : PASS,
  checkedAt: state === "no_list" ? null : 1,
});
const screen = (state, direction = "IN", maybeRecorded = false) => {
  const r = offlineResult(checked(state), "Main Gate", direction, at, maybeRecorded);
  return { ...r, ...describeResult(r) };
};

Deno.test("offline: a valid pass is green, with its details", () => {
  const r = screen("valid", "OUT");
  assertEquals([r.tone, r.title, r.message], [
    "ok",
    "OUT",
    "Saved on this phone. It will be sent when you reconnect.",
  ]);
  assertEquals(r.vehicle, {
    plate: "TST 123",
    owner_name: "Sample Owner",
    category: "employee",
    vehicle_type: "car",
    color: "white",
    valid_to: "2026-12-31",
  });
  assertEquals([r.gate.name, r.offline], ["Main Gate", true]);
});

Deno.test("offline: blocked, expired and early passes are red with the server's wording", () => {
  const wording = {
    blocked: "Vehicle is blocked",
    expired: "Pass has expired",
    not_yet_valid: "Pass is not valid yet",
  };
  for (const [state, message] of Object.entries(wording)) {
    const r = screen(state);
    assertEquals([r.tone, r.title, r.message, r.direction, r.vehicle.plate], [
      "deny",
      "DENIED",
      message,
      null,
      "TST 123",
    ]);
  }
});

Deno.test("offline: a QR that is not on the list, or no list, is amber and waits", () => {
  const unknown = screen("unknown");
  assertEquals([unknown.tone, unknown.title, unknown.message, unknown.hold, unknown.vehicle], [
    "warn",
    "NOT ON THE LIST",
    "List updated 1:40 PM. Check the ID and the vehicle.",
    0,
    null,
  ]);
  const none = screen("no_list");
  assertEquals([none.tone, none.title, none.message, none.hold], [
    "warn",
    "NOT CHECKED",
    "There is no usable pass list. Check the ID and the vehicle.",
    0,
  ]);
  assert(/may already be recorded/.test(screen("unknown", "IN", true).message));
});

Deno.test("offline: the IN / OUT question shows what is known about the pass", () => {
  const ask = (state, maybeRecorded) => {
    const r = offlineQuestion(checked(state), "Main Gate", at, maybeRecorded);
    return { ...r, ...describeResult(r) };
  };
  const valid = ask("valid", false);
  assertEquals([valid.title, valid.tone, valid.hold, valid.vehicle.plate, valid.message], [
    "IN OR OUT?",
    "warn",
    0,
    "TST 123",
    "The pass is valid. Is the vehicle going in or out?",
  ]);
  const unknown = ask("unknown", false);
  assertEquals([unknown.title, unknown.hold, unknown.message], [
    "NOT ON THE LIST",
    0,
    "List updated 1:40 PM. Check the ID and the vehicle. Is the vehicle going in or out?",
  ]);
  assert(/may already be recorded/.test(ask("valid", true).message));
  assert(!/may already be recorded/.test(valid.message));
});

Deno.test("the guard's decision: buttons follow the direction, and the answer is confirmed", () => {
  assertEquals(decisionChoices("IN"), [
    { value: "let_through", label: "LET IN" },
    { value: "turned_away", label: "TURN AWAY" },
  ]);
  assertEquals(decisionChoices("OUT")[0].label, "LET OUT");
  const done = (decision) => {
    const r = offlineDecided(decision, "IN", "Main Gate");
    return { ...r, ...describeResult(r) };
  };
  const letIn = done("let_through");
  assertEquals([letIn.title, letIn.tone], ["LET IN", "warn"]); // not green: nobody checked it
  assertEquals([done("turned_away").title, done("turned_away").tone], ["TURNED AWAY", "deny"]);
  assertEquals(letIn.message, "Saved on this phone. It will be sent when you reconnect.");
});

Deno.test("the time of the list shows the date when it is not from today", () => {
  const now = new Date(2026, 11, 26, 15, 0).getTime();
  assertEquals(updatedText(new Date(2026, 11, 26, 13, 40).getTime(), now), "1:40 PM");
  assertEquals(updatedText(new Date(2026, 11, 25, 13, 40).getTime(), now), "Dec 25, 1:40 PM");
});

Deno.test("abort/timeout counts as a network failure (so the scan is queued, not lost)", () => {
  assert(isNetworkError({ message: "AbortError: signal is aborted without reason", code: "" }));
  assert(isNetworkError({ message: "Request timed out", code: "" }));
  assert(!isNetworkError({ message: "timed out", code: "57014" })); // real DB error is not offline
});

Deno.test("report overlay is red when something was denied", () => {
  assertEquals(describeResult({ result: "report", code: "sync_denied" }).tone, "deny");
  assertEquals(describeResult({ result: "report", code: "sync_warn" }).tone, "warn");
  assertEquals(describeResult({ result: "report", code: "sync_denied" }).hold, 0); // stays until tapped
});

Deno.test("sync bar: nothing to say when online and empty", () => {
  assertEquals(syncBarState({ online: true }).visible, false);
});

Deno.test("sync bar: routine offline notices are covered by the network badge", () => {
  for (const pending of [0, 3]) {
    const s = syncBarState({ online: false, pending });
    assertEquals(s.visible, false);
    assertEquals(s.canSync, false);
  }
});

Deno.test("sync bar: important offline warnings remain visible", () => {
  for (
    const state of [
      { degraded: true },
      { failed: 2 },
      { pending: 1, nearExpiry: true },
      { others: 2 },
    ]
  ) assert(syncBarState({ online: false, ...state }).visible);
});

Deno.test("sync bar: online with a backlog offers Sync now; singular wording", () => {
  const s = syncBarState({ online: true, pending: 1 });
  assert(s.canSync && /1 scan waiting/.test(s.text));
});

Deno.test("sync bar: session expired and forbidden are explained and not retryable", () => {
  const a = syncBarState({ online: true, pending: 2, stopped: "auth" });
  assert(/Sign in again/.test(a.text) && !a.canSync && a.tone === "error");
  const f = syncBarState({ online: true, pending: 2, stopped: "forbidden" });
  assert(/cannot send/.test(f.text) && !f.canSync);
});

Deno.test("sync bar: failures, near-expiry, other users and in-memory storage are surfaced", () => {
  assert(syncBarState({ online: true, failed: 2 }).canRetry);
  assert(/age limit/.test(syncBarState({ online: true, pending: 1, nearExpiry: true }).text));
  assert(/another user/.test(syncBarState({ online: true, others: 2 }).text));
  const left = syncBarState({ online: true, leaving: 1 });
  assert(/1 scan from a guard who signed out .*automatically/.test(left.text) && left.visible);
  assertEquals(syncBarState({ online: false, leaving: 1 }).visible, false); // routine
  const d = syncBarState({ online: false, degraded: true });
  assert(/cannot save scans offline/.test(d.text) && d.tone === "error");
});

Deno.test("sync bar: confirmation after a sync, and syncing state", () => {
  assertEquals(syncBarState({ online: true, syncedJustNow: 4 }).text, "4 scans synced.");
  assert(/Syncing 5 scans/.test(syncBarState({ online: true, pending: 5, syncing: true }).text));
});
