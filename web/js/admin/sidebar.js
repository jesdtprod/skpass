import { h } from "./util.js";

/** The same navigation is used by the desktop rail and mobile drawer. */
export function mountSidebar(routes) {
  const nav = document.getElementById("nav");
  const aside = document.getElementById("admin-navigation");
  const menu = document.getElementById("menu");
  const close = document.getElementById("sidebar-close");
  const backdrop = document.getElementById("sidebar-backdrop");
  const mobile = matchMedia("(max-width: 820px)");
  const background = [...document.querySelectorAll(
    "body > skpass-header, body > skpass-footer, .admin-mobile-toolbar, #content, .admin-statusbar",
  )];
  let opened = false;
  const operations = new Set(["pending", "vehicles", "inside", "logs"]);
  const groups = [
    ["Overview", routes.filter((route) => route.id === "dashboard")],
    ["Operations", routes.filter((route) => operations.has(route.id))],
    [
      "Administration",
      routes.filter((route) => route.id !== "dashboard" && !operations.has(route.id)),
    ],
  ];
  for (const [index, [title, groupRoutes]] of groups.entries()) {
    const headingId = `nav-group-${index}`;
    nav.append(
      h(
        "section",
        { class: "nav-group", "aria-labelledby": headingId },
        h("h2", { id: headingId, class: "nav-group-title" }, title),
        h(
          "div",
          { class: "nav-group-links" },
          groupRoutes.map((route) => {
            const id = route.id;
            return h(
              "a",
              { href: `#/${id}`, "data-route": id, class: "nav-item" },
              h("span", { class: "ic", "aria-hidden": "true" }, route.icon),
              h("span", {}, route.label),
              route.badge
                ? h("span", {
                  class: "pill",
                  id: "pending-pill",
                  hidden: true,
                  "aria-hidden": "true",
                }, "0")
                : null,
            );
          }),
        ),
      ),
    );
  }

  function setOpen(value, returnFocus = true) {
    const wasOpen = opened;
    opened = mobile.matches && value;
    document.body.classList.toggle("nav-open", opened);
    menu.setAttribute("aria-expanded", String(opened));
    backdrop.hidden = !opened;
    aside.inert = mobile.matches && !opened;
    if (mobile.matches && !opened) aside.setAttribute("aria-hidden", "true");
    else aside.removeAttribute("aria-hidden");
    if (opened) {
      aside.setAttribute("role", "dialog");
      aside.setAttribute("aria-modal", "true");
    } else {
      aside.removeAttribute("role");
      aside.removeAttribute("aria-modal");
    }
    for (const element of background) element.inert = opened;
    if (opened) {
      requestAnimationFrame(() => {
        if (opened) (nav.querySelector('[aria-current="page"]') ?? close).focus();
      });
    } else if (wasOpen && mobile.matches && returnFocus) menu.focus();
  }
  menu.addEventListener("click", () => setOpen(!opened));
  close.addEventListener("click", () => setOpen(false));
  backdrop.addEventListener("click", () => setOpen(false));
  document.addEventListener("click", (event) => {
    if (opened && !event.composedPath().includes(aside) && !event.composedPath().includes(menu)) {
      setOpen(false);
    }
  }, true);
  document.addEventListener("keydown", (event) => {
    if (!opened) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Tab") {
      const targets = [...aside.querySelectorAll('a[href],button:not([disabled]),[tabindex="0"]')]
        .filter((element) => element.getClientRects().length > 0);
      const first = targets[0], last = targets.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  mobile.addEventListener("change", () => {
    const focusWasInside = aside.contains(document.activeElement);
    setOpen(false, false);
    if (mobile.matches && focusWasInside) menu.focus();
  });
  function updateNetwork() {
    const online = navigator.onLine;
    document.getElementById("sidebar-network").textContent = online
      ? "Network: Online"
      : "Network: Offline";
    document.getElementById("sidebar-network-dot").classList.toggle("is-offline", !online);
  }
  addEventListener("online", updateNetwork);
  addEventListener("offline", updateNetwork);
  updateNetwork();
  setOpen(false, false);
  return {
    setCurrent(id) {
      setOpen(false, false);
      for (const link of nav.querySelectorAll(".nav-item")) {
        const active = link.dataset.route === id;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      }
    },
    setPending(count) {
      const pill = document.getElementById("pending-pill");
      const link = nav.querySelector('[data-route="pending"]');
      pill.textContent = String(count);
      pill.hidden = !count;
      link.setAttribute(
        "aria-label",
        count ? `Approvals, ${count} pending registration${count === 1 ? "" : "s"}` : "Approvals",
      );
    },
  };
}
