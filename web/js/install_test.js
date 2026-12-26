import { assertEquals } from "jsr:@std/assert@1";
import { install } from "./install.js";

Deno.test("with a browser prompt the instructions are not shown", async () => {
  let prompted = 0;
  let helped = 0;
  const prompt = { prompt: () => prompted++, userChoice: Promise.resolve() };
  await install(prompt, () => helped++);
  assertEquals([prompted, helped], [1, 0]);
});

Deno.test("without a browser prompt the instructions are shown", async () => {
  let helped = 0;
  await install(null, () => helped++);
  assertEquals(helped, 1);
});
