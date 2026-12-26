import { assert, assertEquals } from "jsr:@std/assert@1";

const root = new URL("./", import.meta.url);
const read = (path) => Deno.readTextFileSync(new URL(path, root));
const source = read("sw.js");

/** Run sw.js with a fake worker environment and return its event handlers. */
function loadWorker(
  {
    cached = {},
    network,
    saving = Promise.resolve(),
    host = "app.test",
    deployed = true,
    setTimer = setTimeout,
  },
) {
  const handlers = {};
  let ready = false;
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
        add: async (req) => {
          const res = await network(req);
          if (!res.ok) throw new TypeError("Download failed");
          stored.set(req.url, await res.text());
        },
        put: async (req, res) => {
          await saving;
          stored.set(req.url, await res.text());
        },
      }),
  };
  const self = {
    location: { origin: "https://app.test", hostname: host },
    registration: { scope: "https://app.test/" },
    skipWaiting: () => ready = true,
    addEventListener: (name, fn) => handlers[name] = fn,
  };
  // The deploy workflow swaps the version number for the commit id.
  const code = deployed ? source.replace(/skpass-shell-v\d+/, "skpass-shell-abcd1234") : source;
  new Function("self", "caches", "fetch", "setTimeout", "clearTimeout", code)(
    self,
    caches,
    network,
    setTimer,
    clearTimeout,
  );
  return { handlers, stored, isReady: () => ready };
}

Deno.test("offline installation limits concurrent downloads and still saves the scanner", async () => {
  let active = 0, peak = 0;
  const worker = loadWorker({
    network: async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      return new Response("saved");
    },
  });
  let installing;
  worker.handlers.install({ waitUntil: (p) => installing = p });
  await installing;
  assertEquals(peak, 4);
  assert(worker.isReady());
  for (const path of ["", "css/header.css", "scan/", "js/vendor/jsQR.js", "js/offline-queue.js"]) {
    assertEquals(worker.stored.get(`https://app.test/${path}`), "saved", path);
  }
});

Deno.test("missing offline assets do not stop the remaining downloads", async () => {
  const worker = loadWorker({
    network: (req) =>
      Promise.resolve(new Response("saved", { status: req.url.endsWith("logo.png") ? 404 : 200 })),
  });
  let installing;
  worker.handlers.install({ waitUntil: (p) => installing = p });
  await installing;
  assert(worker.isReady());
  assert(!worker.stored.has("https://app.test/icons/logo.png"));
  assertEquals(worker.stored.get("https://app.test/reset/"), "saved");
});

Deno.test("stalled offline downloads time out without holding installation open", async () => {
  let aborted = false;
  const worker = loadWorker({
    setTimer: (fn) => setTimeout(fn, 5),
    network: (req) => {
      if (!req.url.endsWith("logo.png")) return Promise.resolve(new Response("saved"));
      return new Promise((_, reject) => {
        req.signal.addEventListener("abort", () => {
          aborted = true;
          reject(req.signal.reason);
        }, { once: true });
      });
    },
  });
  let installing;
  worker.handlers.install({ waitUntil: (p) => installing = p });
  await installing;
  assert(aborted);
  assert(worker.isReady());
  assertEquals(worker.stored.get("https://app.test/reset/"), "saved");
});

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

Deno.test("a saved page or file is shown at once, without using the network", async () => {
  for (const path of ["register/", "js/a.js", "css/a.css", "fonts/a.woff2"]) {
    let calls = 0;
    const worker = loadWorker({
      cached: { [`https://app.test/${path}`]: "saved" },
      network: () => (calls++, slow("new", 300)()),
    });
    const { body, done } = await get(worker, path);
    assertEquals(body, "saved");
    await done();
    assertEquals(calls, 0, path);
  }
});

Deno.test("a copy the deploy never renamed still picks up newer files", async () => {
  // Served straight from the repository, its cache name never changes.
  const worker = loadWorker({
    deployed: false,
    cached: { "https://app.test/js/a.js": "saved" },
    network: slow("new", 50),
  });
  const { body, done } = await get(worker, "js/a.js");
  assertEquals(body, "saved");
  await done();
  assertEquals(worker.stored.get("https://app.test/js/a.js"), "new");
});

Deno.test("a saved file answers for the same file with a ?v= or ?plate= address", async () => {
  const worker = loadWorker({
    cached: { "https://app.test/find/": "page", "https://app.test/css/a.css": "style" },
    network: () => Promise.reject(new TypeError("must not be needed")),
  });
  assertEquals((await get(worker, "find/?plate=ABC", "navigate")).body, "page");
  assertEquals((await get(worker, "css/a.css?v=2")).body, "style");
});

Deno.test("while editing on localhost the fresh file wins", async () => {
  let online = true;
  const worker = loadWorker({
    host: "localhost",
    cached: { "https://app.test/js/a.js": "old" },
    network: () =>
      online ? Promise.resolve(new Response("new")) : Promise.reject(new TypeError("offline")),
  });
  assertEquals((await get(worker, "js/a.js")).body, "new");
  online = false;
  assertEquals((await get(worker, "js/a.js")).body, "new"); // the copy just saved
});

Deno.test("every deploy saves the app under a new name", () => {
  // Saved files are served without asking the network, so a deploy must rename the cache.
  const workflow = read("../.github/workflows/pages.yml");
  const stamp = workflow.match(/sed -i "s\/(.+?)\/(.+?)\/" web\/sw\.js/);
  assert(stamp, "pages.yml no longer stamps web/sw.js");
  const [, find, replace] = stamp;
  const stamped = source.replace(
    new RegExp(find),
    replace.replace("${GITHUB_SHA::8}", "abcd1234"),
  );
  assert(stamped.includes('const CACHE = "skpass-shell-abcd1234";'), "the stamp did not apply");
});

Deno.test("the deployed web/ folder is always the version left live", () => {
  // GitHub may also publish the repository root on every push; this deploy has to run for
  // every push too, and finish after that one.
  const workflow = read("../.github/workflows/pages.yml");
  assert(!/^\s*paths:/m.test(workflow), "some pushes skip the deploy");
  assert(/sleep \d\d+/.test(workflow), "the deploy no longer waits for the branch build");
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

/** Every page, script, style and font the site has, as the address a browser asks for. */
function siteFiles(dir = "") {
  const found = [];
  for (const entry of Deno.readDirSync(new URL(dir || "./", root))) {
    const path = dir + entry.name;
    if (entry.isDirectory) found.push(...siteFiles(`${path}/`));
    else if (entry.name === "index.html") found.push(dir);
    else if (/\.(js|css|woff2)$/.test(path) && !/_test\.js$|^sw\.js$/.test(path)) found.push(path);
  }
  return found;
}

Deno.test("the whole app is saved, so changing pages does not wait for the network", () => {
  const list = source.split("const SHELL = [")[1].split("];")[0];
  const shell = new Set([...list.matchAll(/"\.\/([^"]*)"/g)].map((m) => m[1]));
  assertEquals(siteFiles().filter((f) => !shell.has(f)).sort(), []);
  for (const path of shell) {
    Deno.statSync(new URL(path === "" || path.endsWith("/") ? `${path}index.html` : path, root));
  }
});

Deno.test("scanner and home page load nothing from another site", () => {
  needs("scan/index.html");
  needs("index.html");
});

Deno.test("no page or stylesheet loads fonts from Google", () => {
  const files = [
    "css/base.css",
    ...["", "find/", "login/", "scan/", "reset/", "admin/"]
      .map((dir) => `${dir}index.html`),
  ];
  for (const file of files) assert(!read(file).includes("fonts.googleapis"), file);
});
