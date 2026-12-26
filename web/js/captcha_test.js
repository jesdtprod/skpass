import { assertEquals } from "jsr:@std/assert@1";

const source = Deno.readTextFileSync(new URL("./captcha.js", import.meta.url))
  .replace(/^import .*;\r?$/gm, "").replace(/^export /gm, "");
function widget(loaded = true, width = 240) {
  const container = { dataset: {}, getBoundingClientRect: () => ({ width }) };
  const scripts = [], states = [];
  const events = {};
  let callbacks, resets = 0, renders = 0, removed = 0;
  const sdk = {
    render: (_, options) => {
      callbacks = options;
      return renders++;
    },
    reset: () => resets++,
    remove: () => removed++,
  };
  const env = { turnstile: sdk, addEventListener: (name, fn) => events[name] = fn };
  const mount = new Function(
    "globalThis",
    "document",
    "turnstile",
    "ResizeObserver",
    "setTimeout",
    "clearTimeout",
    "TURNSTILE_SITE_KEY",
    source + ";return mountCaptcha;",
  )(
    env,
    {
      readyState: loaded ? "complete" : "loading",
      querySelector: () => container,
      createElement: () => ({ remove() {} }),
      head: { append: (script) => scripts.push(script) },
    },
    sdk,
    class {
      constructor(callback) {
        events.resize = callback;
      }
      observe() {}
    },
    () => 1,
    () => {},
    "test-site-key",
  );
  const api = mount("#captcha", (state) => states.push(state));
  return {
    api,
    env,
    scripts,
    states,
    events,
    container,
    callbacks: () => callbacks,
    resets: () => resets,
    renders: () => renders,
    removed: () => removed,
    resize: (nextWidth) => {
      width = nextWidth;
      events.resize();
    },
  };
}

Deno.test("verification starts after page load so it cannot hold page navigation open", () => {
  const test = widget(false);
  assertEquals(test.scripts.length, 0);
  test.events.load();
  assertEquals(test.scripts.length, 1);
  test.env.onTurnstileLoad();
  assertEquals(test.api.getState(), "ready");
});

Deno.test("verification announces loading, success, expiry and retry separately", () => {
  const test = widget();
  assertEquals(test.api.getState(), "loading");
  test.env.onTurnstileLoad();
  assertEquals(test.callbacks().size, "compact");
  assertEquals(test.callbacks().theme, "dark");
  assertEquals(test.api.getState(), "ready");
  test.callbacks().callback("verified-token");
  assertEquals(test.api.getState(), "verified");
  assertEquals(test.api.getToken(), "verified-token");
  test.callbacks()["expired-callback"]();
  assertEquals(test.api.getToken(), "");
  assertEquals(test.api.getState(), "expired");
  test.api.retry();
  assertEquals(test.resets(), 1);
  assertEquals(test.api.getState(), "ready");
});

Deno.test("verification exposes a script-load error and can retry", () => {
  const test = widget();
  test.scripts[0].onerror();
  assertEquals(test.api.getState(), "error");
  test.env.turnstile = undefined;
  test.api.retry();
  assertEquals(test.scripts.length, 2);
  assertEquals(test.api.getState(), "loading");
});

Deno.test("verification fits the actual form width and reserves the matching layout", () => {
  for (
    const [width, size] of [[240, "compact"], [299, "compact"], [300, "flexible"], [
      600,
      "flexible",
    ]]
  ) {
    const test = widget(true, width);
    test.env.onTurnstileLoad();
    assertEquals(test.callbacks().size, size);
    assertEquals(test.container.dataset.size, size);
  }
});

Deno.test("responsive preview changes rebuild the widget only across its size boundary", () => {
  const test = widget(true, 430);
  test.env.onTurnstileLoad();
  test.callbacks().callback("old-token");
  test.resize(254);
  assertEquals(test.callbacks().size, "compact");
  assertEquals(test.api.getToken(), "");
  assertEquals(test.removed(), 1);
  assertEquals(test.renders(), 2);
  test.resize(260);
  test.resize(0);
  assertEquals(test.renders(), 2);
  test.resize(430);
  assertEquals(test.callbacks().size, "flexible");
  assertEquals(test.removed(), 2);
  assertEquals(test.renders(), 3);
});
