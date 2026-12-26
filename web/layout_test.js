// The design must not break or jump while a page is loading.
import { assert, assertEquals } from "jsr:@std/assert@1";

const read = (path) => Deno.readTextFileSync(new URL(path, import.meta.url));

/** Each shared component builds its own shadow root, so it has to guard its own first paint. */
const COMPONENTS = [
  { tag: "skpass-header", script: "js/header.js", style: "css/header.css", box: "header" },
  { tag: "skpass-footer", script: "js/footer.js", style: "css/footer.css", box: "footer" },
];
const PAGES = ["", "register/", "my-qr/", "find/", "login/", "reset/", "admin/"]
  .map((dir) => `${dir}index.html`);

Deno.test("registration and My QR subtitles have matching word, letter and character counts", () => {
  const page = read("index.html");
  for (const label of ["Register a Vehicle", "My QR"]) {
    const afterTitle = page.split(`>${label}</div>`)[1];
    const subtext = afterTitle?.match(/<div\s+class="[^"]+">([^<]+)<\/div>/)?.[1];
    assert(subtext, `Missing subtitle for ${label}`);
    assertEquals({
      words: subtext.split(/\s+/).length,
      letters: subtext.replace(/[^a-z]/gi, "").length,
      characters: subtext.length,
    }, { words: 10, letters: 37, characters: 47 });
  }
});

Deno.test("homepage starts shared component resources before their scripts execute", () => {
  const head = read("index.html").split("</head>")[0];
  for (const { script, style } of COMPONENTS.slice(0, 2)) {
    assert(head.includes(`rel="modulepreload" href="${script}"`), script);
    // The deployed header carries its CSS inline; only the footer needs an external preload.
    if (style === "css/header.css") continue;
    const reference = read(script).match(new RegExp(`"((?:\\.\\./)?${style}[^" ]*)"`));
    assert(reference, `Missing stylesheet reference in ${script}`);
    const href = reference[1].replace(/^\.\.\//, "");
    assert(head.includes(`rel="preload" href="${href}" as="style"`), href);
  }
});

Deno.test("font stylesheet URLs are shared with the theme and header", () => {
  for (const page of PAGES) {
    const source = read(page);
    assert(!source.includes("fonts.css?"), `${page} downloads a separate font stylesheet`);
    if (source.includes('href="css/fonts.css"') || source.includes('href="../css/fonts.css"')) {
      assert(source.includes('id="skpass-shared-fonts"'), `${page}: header adds duplicate fonts`);
    }
  }
});

Deno.test("header and footer stay hidden until their style arrives", () => {
  for (const { script, style, box } of COMPONENTS) {
    const source = read(script);
    const guard = source.indexOf(`"${box}{display:none}"`);
    assert(guard >= 0, `${script} shows unstyled content while ${style} loads`);
    // Both rules are equally strong, so the later one wins: the stylesheet must come after.
    const added = source.indexOf("root.append(guard)");
    assert(added > guard, `${script} never adds the guard`);
    assert(
      added < source.search(/root\.append\((css|stylesheet)\)/),
      `${script}: guard comes last`,
    );
    const rule = read(style).match(new RegExp(`(?:^|\\n)${box} \\{([^}]*)\\}`));
    assert(rule?.[1].includes("display:"), `${style} must show ${box} again`);
  }
});

Deno.test("pages keep room for the header and footer before they exist", () => {
  const shell = read("css/shell.css");
  for (const { tag } of COMPONENTS) {
    assert(
      new RegExp(`${tag}[^{]*\\{[^}]*min-height`).test(shell),
      `css/shell.css does not hold room for ${tag}`,
    );
  }
  for (const page of PAGES) {
    const head = read(page).split("</head>")[0];
    assert(head.includes("css/shell.css"), `${page} does not load css/shell.css`);
  }
});

Deno.test("no stylesheet is added after a page is already on screen", () => {
  // A style that arrives late redraws the page in front of the user.
  const late = ["admin/alerts.js", "admin/dashboard.js", "admin/pending.js", "owner-alerts.js"];
  for (const file of late) assert(!read(`js/${file}`).includes('"stylesheet"'), `js/${file}`);
  const admin = read("admin/index.html").split("</head>")[0];
  for (const css of ["alerts.css", "dashboard.css", "approvals.css"]) {
    assert(admin.includes(css), `admin/index.html does not load ${css}`);
  }
  assert(read("my-qr/index.html").split("</head>")[0].includes("owner-alerts.css"));
});

Deno.test("text in the registration fields does not move when the icons are drawn", () => {
  const script = read("js/form-controls.js");
  const fields = script.split("const fields = {")[1].split("};")[0];
  const ids = [...fields.matchAll(/^\s*"?([\w-]+)"?:/gm)].map((m) => m[1]);
  const page = read("register/index.html");
  // The phone field keeps its icon inside the "+63" box, so its text has nowhere to move to.
  const inputs = ids.filter((id) => id !== "phone" && new RegExp(`id="${id}"`).test(page))
    .filter((id) => new RegExp(`<input[^>]*\\sid="${id}"`).test(page));
  assert(inputs.length > 5, "no fields found: the test is reading the wrong thing");
  const room = read("css/form-controls.css").match(
    /#reg-form :is\(([^)]*)\) \{\s*padding-left: 44px/,
  );
  assert(room, "css/form-controls.css does not hold room for the icons");
  for (const id of inputs) assert(room[1].split(/,\s*/).includes(`#${id}`), `no room for #${id}`);
  // An icon written in the page and then moved by the script is seen jumping across the field.
  assert(!script.includes(".remove()"), "the script still removes an icon the page first shows");
});

Deno.test("on a phone the header links give a finger-sized target and answer a press", () => {
  for (const file of ["css/header.css"]) {
    const css = read(file);
    assert(/@media \(pointer: coarse\)[\s\S]*::after/.test(css), `${file}: target not enlarged`);
    assert(/a:active \{/.test(css), `${file}: nothing shows that the tap was taken`);
  }
  // iPhone Safari only shows the pressed state when the page listens for touches.
  assert(read("js/header.js").includes('addEventListener("touchstart"'));
});

Deno.test("small text links are easy to tap", () => {
  const css = read("css/portal.css");
  assert(/@media \(pointer: coarse\)[\s\S]*\.tap-target::after/.test(css));
  const links = [
    ["my-qr/index.html", "Find my QR"],
    ["login/index.html", "Forgot password?"],
  ];
  for (const [page, text] of links) {
    const tags = read(page).split("<a").slice(1).map((part) => part.split("</a>")[0]);
    const tag = tags.find((part) => part.includes(text));
    assert(tag?.split(">")[0].includes("tap-target"), `${page}: "${text}" is a tiny target`);
  }
});

Deno.test("large libraries never hold back the header and links of a page", () => {
  for (const page of ["login/", "reset/", "admin/", "scan/"]) {
    const html = Deno.readTextFileSync(new URL(`${page}index.html`, import.meta.url));
    const libraries = [...html.matchAll(/<script[^>]*src="[^"]*vendor[^"]*"[^>]*>/g)];
    if (!libraries.length) throw new Error(`${page} loads no library`);
    for (const [tag] of libraries) if (!tag.includes(" defer ")) throw new Error(`${page}: ${tag}`);
  }
});

Deno.test("a tapped link answers at once with a bar until the next page appears", () => {
  const listeners = {};
  const added = [];
  const source = Deno.readTextFileSync(new URL("js/header.js", import.meta.url))
    .replaceAll("import.meta.url", '"https://app.test/js/header.js"');
  const doc = {
    addEventListener() {},
    createElement: () => ({
      style: {},
      animate() {},
      setAttribute() {},
      remove() {
        added.splice(added.indexOf(this), 1);
      },
    }),
    body: { append: (el) => added.push(el) },
  };
  new Function(
    "HTMLElement",
    "document",
    "customElements",
    "location",
    "addEventListener",
    "matchMedia",
    source,
  )(
    class {},
    doc,
    { define() {} },
    new URL("https://app.test/register/"),
    (type, fn) => listeners[type] = fn,
    () => ({ matches: false }),
  );
  const tap = (href, extra = {}, link = {}) =>
    listeners.click({
      button: 0,
      composedPath: () => [
        { localName: "span" },
        { localName: "a", href, target: "", hasAttribute: () => false, ...link },
      ],
      ...extra,
    });
  const count = (n, why) => {
    if (added.length !== n) throw new Error(`${why}: ${added.length} bars`);
  };
  tap("https://app.test/register/#form");
  tap("https://other.test/");
  tap("tel:0281234567");
  tap("https://app.test/login/", { defaultPrevented: true });
  tap("https://app.test/login/", { ctrlKey: true });
  tap("https://app.test/login/", {}, { target: "_blank" });
  count(0, "these taps do not leave the page");
  tap("https://app.test/login/");
  tap("https://app.test/login/");
  count(1, "leaving the page");
  listeners.pagehide();
  count(0, "coming back with the back button");
});

Deno.test("a form sent before its script is ready never puts its fields in the address", () => {
  for (
    const [page, id] of [["login/", "login-form"], ["find/", "find-form"], [
      "register/",
      "reg-form",
    ]]
  ) {
    const html = Deno.readTextFileSync(new URL(`${page}index.html`, import.meta.url));
    const tag = html.match(new RegExp(`<form[^>]*id="${id}"[^>]*>`))?.[0] ?? "";
    if (!tag.includes('onsubmit="return false"')) throw new Error(`${page}: ${tag}`);
  }
});

// iPhone Safari redraws blurs, masks and full-screen canvases slowly enough to delay taps.
Deno.test("touch phones get a light background instead of blurs and a full-screen canvas", () => {
  const touch = "@media (hover: none) and (pointer: coarse)";
  const page = read("css/portal.css").split(touch)[1];
  assert(page, "css/portal.css has no rules for touch phones");
  assert(/\.portal-pattern[^{]*\{\s*display: none/.test(page), "the canvas is still drawn");
  assert(/background-attachment: scroll !important/.test(page));
  assert(/filter: none !important/.test(page), "the glow is still blurred");
  assert(/\[class\*="backdrop-blur"\][^{]*\{[^}]*backdrop-filter: none !important/.test(page));
  assert(read("js/background.js").includes("(hover: none) and (pointer: coarse)"));
  for (
    const file of ["modal-system", "header", "footer", "qr-modal", "admin", "scanner-workspace"]
  ) {
    const css = read(`css/${file}.css`);
    if (!css.includes("backdrop-filter: blur")) continue;
    const light = css.split(touch).slice(1).join("");
    assert(/backdrop-filter: none/.test(light), `css/${file}.css still blurs the page behind`);
  }
});
