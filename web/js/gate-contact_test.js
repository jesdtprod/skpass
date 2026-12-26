import { assertEquals } from "jsr:@std/assert@1";
import { createGateContact } from "./gate-contact.js";

const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function setup({ waiting = 0, everyMs = 1e6, answer = () => Promise.resolve() } = {}) {
  const sent = [];
  const box = { waiting };
  const contact = createGateContact({
    send: (gateId, closed) => {
      sent.push(closed ? `${gateId} closed` : gateId);
      return answer(gateId, closed);
    },
    pending: () => Promise.resolve(box.waiting),
    waiting: () => box.waiting,
    everyMs,
  });
  return { contact, sent, box };
}

Deno.test("reports at once and then regularly, until it closes", async () => {
  const s = setup({ everyMs: 10 });
  s.contact.open("G1");
  await pause(4);
  assertEquals(s.sent, ["G1"]);
  await pause(40);
  assertEquals(s.sent.length >= 3, true);
  s.contact.close();
  const n = s.sent.length;
  assertEquals(s.sent.at(-1), "G1 closed");
  await pause(30);
  assertEquals(s.sent.length, n);
});

Deno.test("no contact is reported while scans are waiting to be sent", async () => {
  const s = setup({ waiting: 2, everyMs: 10 });
  s.contact.open("G1");
  await pause(25);
  assertEquals(s.sent, []);
  s.box.waiting = 0;
  await pause(20);
  assertEquals(s.sent[0], "G1");
  s.contact.close();
});

Deno.test("another gate replaces the first; the same gate again changes nothing", async () => {
  const s = setup();
  s.contact.open("G1");
  s.contact.open("G1");
  await pause();
  s.contact.open("G2");
  await pause();
  assertEquals(s.sent, ["G1", "G2"]);
  s.contact.close();
  s.contact.close();
  assertEquals(s.sent, ["G1", "G2", "G2 closed"]);
});

Deno.test("closed while a report is on its way: closed is sent again after it", async () => {
  let arrive;
  const s = setup({
    answer: (_g, closed) => closed ? Promise.resolve() : new Promise((r) => arrive = r),
  });
  s.contact.open("G1");
  await pause();
  s.contact.close();
  assertEquals(s.sent, ["G1", "G1 closed"]);
  arrive();
  await pause();
  assertEquals(s.sent, ["G1", "G1 closed", "G1 closed"]);
});

Deno.test("opened again before that report arrived: it stays open", async () => {
  const arrive = [];
  const s = setup({
    answer: (_g, closed) => closed ? Promise.resolve() : new Promise((r) => arrive.push(r)),
  });
  s.contact.open("G1");
  await pause();
  s.contact.close();
  s.contact.open("G1");
  await pause();
  arrive.forEach((r) => r());
  await pause();
  assertEquals(s.sent, ["G1", "G1 closed", "G1"]);
  s.contact.close();
});

Deno.test("closing with unsent scans is not reported: the server must not trust this gate", async () => {
  const s = setup();
  s.contact.open("G1");
  await pause();
  s.box.waiting = 1;
  s.contact.close();
  await pause();
  assertEquals(s.sent, ["G1"]);
  s.box.waiting = 0; // back later, and the scans were sent
  s.contact.open("G1");
  await pause();
  s.contact.close();
  assertEquals(s.sent, ["G1", "G1", "G1 closed"]);
});

Deno.test("a scan saved while a report was on its way: closed is not sent after it", async () => {
  let arrive;
  const s = setup({ answer: () => new Promise((r) => arrive = r) });
  s.contact.open("G1");
  await pause();
  s.box.waiting = 1;
  s.contact.close();
  arrive();
  await pause();
  assertEquals(s.sent, ["G1"]);
});

Deno.test("a failed report is not an error, the next one follows", async () => {
  const s = setup({ everyMs: 10, answer: () => Promise.reject(new Error("offline")) });
  s.contact.open("G1");
  await pause(25);
  assertEquals(s.sent.length >= 2, true);
  s.contact.close();
  await pause();
});
