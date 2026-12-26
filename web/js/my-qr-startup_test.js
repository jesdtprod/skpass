import { assertEquals } from "jsr:@std/assert@1";

Deno.test("My QR paints its mirror before storage and does not await status refreshes", async () => {
  const source = Deno.readTextFileSync(new URL("./my-qr.js", import.meta.url));
  const start = source.indexOf("function showSaved(");
  const code = source.slice(
    start,
    source.indexOf('document.addEventListener("visibilitychange"', start),
  );
  const record = { vehicle_id: "saved", status: "pending" };
  const list = {
    children: [],
    replaceChildren() {
      this.children = [];
    },
    append(value) {
      this.children.push(value);
    },
  };
  const empty = {}, skeleton = {};
  let finishStorage, refreshing = 0;
  const storage = new Promise((resolve) => finishStorage = resolve);
  const render = new Function(
    "readCachedVehicles",
    "listVehicles",
    "list",
    "empty",
    "skeleton",
    "focusId",
    "card",
    "refresh",
    code + ";return render;",
  )(
    () => [record],
    () => storage,
    list,
    empty,
    skeleton,
    null,
    (value) => value,
    () => {
      refreshing++;
      return new Promise(() => {});
    },
  );
  const painting = render();
  assertEquals(list.children, [record]);
  assertEquals(skeleton.hidden, true);
  assertEquals(refreshing, 0);
  finishStorage([record]);
  await painting;
  assertEquals(refreshing, 1);
});

Deno.test("notification permission is requested only by its own button, never a navigation tap", async () => {
  const source = Deno.readTextFileSync(new URL("./owner-alerts.js", import.meta.url));
  const start = source.indexOf("export async function refreshNotifyCard");
  const code = source.slice(start, source.indexOf("async function syncPending", start)).replace(
    "export ",
    "",
  );
  const card = {
    children: [],
    replaceChildren() {
      this.children = [];
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
  };
  let subscriptions = 0;
  const refresh = new Function(
    "card",
    "getRecs",
    "pushSupport",
    "permission",
    "readSet",
    "el",
    "syncPending",
    "syncingPush",
    code + ";return refreshNotifyCard;",
  )(
    card,
    () => Promise.resolve([{ vehicle_id: "saved", claim_secret: "proof", status: "pending" }]),
    () => ({ supported: true }),
    () => "default",
    () => new Set(),
    (tag, props, ...children) => ({ tag, props, children }),
    () => Promise.resolve(subscriptions++),
    false,
  );
  await refresh();
  assertEquals(subscriptions, 0);
  assertEquals(card.hidden, false);
  const button = card.children.find((child) => child.tag === "button");
  await button.props.onclick({ currentTarget: {} });
  assertEquals(subscriptions, 1);
});
