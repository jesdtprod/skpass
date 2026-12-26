import { assert, assertEquals } from "jsr:@std/assert@1";

const root = new URL("./", import.meta.url);
const read = (path) => Deno.readTextFileSync(new URL(path, root));
const source = read("sw.js");

/** Run sw.js with a fake worker environment and return its event handlers. */
function loadWorker({ cached = {}, network, saving = Promise.resolve() }) {
  const handlers = {};
  const stored = new Map(Object.entries(cached));
  const caches = {
    match: (req, opts) => {
      const url = req.url ?? String(req);
      const bare = (u) => u.split("?")[0];
      for (const [key, body] of stored) {
        if (opts?.ignoreSearch ? bare(key) === bare(url) : key === url) {
          return Promise.resolve(new Response(body));
        }
      }
      return Promise.resolve(undefined);
    },
    open: () =>
      Promise.resolve({
        put: async (req, res) => {
          await saving;
          stored.set(req.url, await res.text());
        },
      }),
  };
  const self = {
    location: { origin: "https://app.test" },
    registration: { scope: "https://app.test/" },
    addEventListener: (name, fn) => handlers[name] = fn,
  };
  new Function("self", "caches", "fetch", source)(self, caches, network);
  return { handlers, stored };
}

/** Send one GET through the worker: the response body, plus the background work it kept alive. */
async function get(worker, path, mode = "no-cors") {
  const background = [];
  let answer;
  worker.handlers.fetch({
    request: { method: "GET", url: `https://app.test/${path}`, mode },
    respondWith: (p) => answer = p,
    waitUntil: (p) => background.push(p),
  });
  return { body: await (await answer).text(), done: () => Promise.all(background) };
}

const slow = (body, ms) => () =>
  new Promise((resolve) => setTimeout(() => resolve(new Response(body)), ms));

Deno.test("on a good connection the page gets the fresh file", async () => {
  const worker = loadWorker({
    cached: { "https://app.test/js/a.js": "old" },
    network: () => Promise.resolve(new Response("new")),
  });
  assertEquals((await get(worker, "js/a.js")).body, "new");
});

Deno.test("saving a copy never holds the page back", async () => {
  let finish;
  const worker = loadWorker({
    saving: new Promise((resolve) => finish = resolve), // a slow phone storage
    network: () => Promise.resolve(new Response("new")),
  });
  const { body, done } = await get(worker, "js/a.js");
  assertEquals(body, "new");
  finish();
  await done();
  assertEquals(worker.stored.get("https://app.test/js/a.js"), "new");
});

Deno.test("on a weak connection the saved file is used and then updated", async () => {
  const worker = loadWorker({
    cached: { "https://app.test/js/a.js": "old" },
    network: slow("new", 4000),
  });
  const started = performance.now();
  const { body, done } = await get(worker, "js/a.js");
  assertEquals(body, "old");
  assert(performance.now() - started < 3500, "waited for the slow network");
  await done();
  assertEquals(worker.stored.get("https://app.test/js/a.js"), "new");
});

Deno.test("fonts, icons and libraries come from the phone without waiting", async () => {
  for (const path of ["fonts/a.woff2", "icons/a.png", "js/vendor/lib.js"]) {
    const worker = loadWorker({
      cached: { [`https://app.test/${path}`]: "saved" },
      network: slow("new", 300),
    });
    const started = performance.now();
    const { body, done } = await get(worker, path);
    assertEquals(body, "saved");
    assert(performance.now() - started < 100, `${path} waited for the network`);
    await done();
  }
});

Deno.test("offline, an unknown page falls back to the home page", async () => {
  const worker = loadWorker({
    cached: { "./index.html": "home" },
    network: () => Promise.reject(new TypeError("offline")),
  });
  assertEquals((await get(worker, "nowhere/", "navigate")).body, "home");
});

/** Every local file a page needs, following script, style, import and @import references. */
function needs(entry) {
  const seen = new Set();
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(html|js|css)$/.test(file) || file.includes("/vendor/")) continue;
    const text = read(file);
    const patterns = file.endsWith(".html")
      ? [/<(?:script|img)[^>]*?src="([^"]+)"/g, /<link[^>]*?rel="stylesheet"[^>]*?href="([^"]+)"/g]
      : file.endsWith(".js")
      ? [/^\s*(?:import|\}\s*from)[^"\n]*"(\.[^"]+)"/gm]
      : [/@import url\("([^"]+)"\)/g];
    for (const re of patterns) {
      for (const [, ref] of text.matchAll(re)) {
        assert(!ref.startsWith("http"), `${file} loads ${ref} from another site`);
        const url = new URL(ref.split("?")[0], new URL(file, root));
        todo.push(url.href.slice(root.href.length));
      }
    }
  }
  return seen;
}

Deno.test("everything the scanner and home page need is saved for offline use", () => {
  const list = source.split("const SHELL = [")[1].split("];")[0];
  const shell = new Set([...list.matchAll(/"\.\/([^"]*)"/g)].map((m) => m[1]));
  const wanted = [...needs("scan/index.html"), ...needs("index.html")];
  assertEquals([...new Set(wanted.filter((f) => !shell.has(f)))].sort(), []);
});

Deno.test("no page or stylesheet loads fonts from Google", () => {
  const files = [
    "css/base.css",
    ...["", "find/", "login/", "scan/", "reset/", "admin/"]
      .map((dir) => `${dir}index.html`),
  ];
  for (const file of files) assert(!read(file).includes("fonts.googleapis"), file);
});
