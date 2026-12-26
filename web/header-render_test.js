import { assert, assertEquals } from "jsr:@std/assert@1";
import { renderHeader } from "../scripts/prerender-header.mjs";

const read = (path) => Deno.readTextFileSync(new URL(path, import.meta.url));

Deno.test("deployment renders the header before publishing the site", () => {
  const workflow = read("../.github/workflows/pages.yml");
  const build = workflow.indexOf("node scripts/prerender-header.mjs");
  assert(build >= 0);
  assert(build < workflow.indexOf("actions/upload-pages-artifact"));
});

Deno.test("published header includes its markup and styles without JavaScript or CSS downloads", () => {
  for (const base of ["./", "../", "../../"]) {
    const html = renderHeader(
      read("js/header.js"),
      read("css/header.css"),
      read("css/radii.css"),
      base,
    );
    assert(html.startsWith('<template shadowrootmode="open"><style>'));
    assert(html.includes("Province of Sultan Kudarat"));
    for (const route of ["register/", "my-qr/", "find/", "login/"]) {
      assert(html.includes(`href="${base}${route}"`));
    }
    assert(html.includes('<details class="site-menu">'));
    assert(html.includes('aria-label="Navigation menu"'));
    assert(html.includes(`class="brand" href="${base}"`));
    assert(html.includes('commandfor="support-modal" command="show-modal"'));
    assert(html.includes('commandfor="support-modal" command="close"'));
    assert(html.includes('id="support-modal"'));
    assert(html.includes(`src="${base}icons/logo.webp"`));
    assert(html.includes("--radius-compact:"));
    assert(!html.includes("@import"));
    assert(!html.includes("${"));
    assert(!html.includes("header{display:none}"));
  }
});

Deno.test("prerendered header keeps support controls working without rebuilding or duplicate handlers", () => {
  let Header;
  const controls = new Map();
  let opened = 0, closed = 0, listeners = 0;
  for (const selector of [".support", ".modal-close-btn", ".btn-dismiss", ".support-modal"]) {
    controls.set(selector, {
      addEventListener: (type, fn) => {
        listeners++;
        controls.get(selector)[type] = fn;
      },
      showModal: () => opened++,
      close: () => closed++,
    });
  }
  const source = read("js/header.js").replaceAll(
    "import.meta.url",
    '"https://app.test/js/header.js"',
  );
  new Function("HTMLElement", "document", "customElements", "location", source)(
    class {},
    { addEventListener() {} },
    { define: (_, component) => Header = component },
    { href: "https://app.test/" },
  );
  const header = new Header();
  header.shadowRoot = { querySelector: (selector) => controls.get(selector) };
  header.connectedCallback();
  header.connectedCallback();
  assertEquals(listeners, 4);
  controls.get(".support").click({ preventDefault() {} });
  controls.get(".modal-close-btn").click();
  assertEquals(opened, 1);
  assertEquals(closed, 1);
});

Deno.test("navigation closes on Escape, outside taps and route selection", () => {
  let Header, focused = false;
  const handlers = {}, documentHandlers = {}, documentCapture = {};
  const menu = { open: true, querySelector: () => ({ focus: () => focused = true }) };
  const root = {
    querySelector: (selector) => selector === ".site-menu" ? menu : null,
    querySelectorAll: () => [],
    addEventListener: (name, handler) => handlers[name] = handler,
  };
  const source = read("js/header.js").replaceAll(
    "import.meta.url",
    '"https://app.test/js/header.js"',
  );
  new Function("HTMLElement", "document", "customElements", "location", source)(
    class {},
    {
      addEventListener: (name, handler, capture) => {
        documentHandlers[name] = handler;
        documentCapture[name] = capture;
      },
    },
    { define: (_, component) => Header = component },
    { href: "https://app.test/" },
  );
  const header = new Header();
  header.shadowRoot = root;
  header.connectedCallback();
  assertEquals(documentCapture.click, true);
  handlers.keydown({ key: "Escape" });
  assertEquals(menu.open, false);
  assert(focused);
  menu.open = true;
  documentHandlers.click({ composedPath: () => [menu, header] });
  assertEquals(menu.open, true);
  documentHandlers.click({ composedPath: () => [header] });
  assertEquals(menu.open, false);
  menu.open = true;
  documentHandlers.click({ composedPath: () => [] });
  assertEquals(menu.open, false);
  menu.open = true;
  handlers.click({ target: { closest: () => ({}) } });
  assertEquals(menu.open, false);
});
