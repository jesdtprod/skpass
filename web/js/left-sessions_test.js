import { assertEquals } from "jsr:@std/assert@1";
import { leaveSession, leftSessions } from "./left-sessions.js";
import { memoryStorage } from "./memory-storage_test.js";

const session = (id) => JSON.stringify({ access_token: "a", refresh_token: "r", user: { id } });

Deno.test("signing out moves the session away from where the app looks for it", () => {
  const s = memoryStorage({
    "skpass.auth": session("u1"),
    "skpass.auth-user": "x",
    "skpass.auth-code-verifier": "y",
    "skpass.gate": "G1",
  });
  leaveSession(s, 5);
  const [left, ...more] = leftSessions(s);
  assertEquals([left.userId, more.length], ["u1", 0]);
  assertEquals(s.getItem(left.key), session("u1"));
  assertEquals(s.keys().sort(), ["skpass.gate", left.key].sort());
});

Deno.test("two guards who sign out one after the other are both kept, oldest first", () => {
  const s = memoryStorage({ "skpass.auth": session("u2") });
  leaveSession(s, 1000);
  s.setItem("skpass.auth", session("u1"));
  leaveSession(s, 999_999);
  s.setItem("skpass.auth", session("u2"));
  leaveSession(s, 999_999); // the same moment must not replace the one before
  assertEquals(leftSessions(s).map((l) => l.userId), ["u2", "u1", "u2"]);
});

Deno.test("nothing usable is not kept, and is still gone from the app", () => {
  for (const value of [undefined, "{broken", "null", JSON.stringify({ user: {} }), session("")]) {
    const s = memoryStorage(value === undefined ? {} : { "skpass.auth": value });
    leaveSession(s);
    assertEquals([s.keys(), leftSessions(s)], [[], []]);
  }
});

Deno.test("full or missing storage still ends the session and never throws", () => {
  const s = memoryStorage({ "skpass.auth": session("u1") }, { full: true });
  leaveSession(s);
  assertEquals(s.keys(), []);
  leaveSession(null);
  assertEquals(leftSessions(null), []);
});
