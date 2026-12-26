// Shared site header; edit branding, links, and support behavior here.
class SKPassHeader extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) {
      this.bind(this.shadowRoot);
      return;
    }
    const root = this.attachShadow({ mode: "open" });
    const base = new URL("../", import.meta.url);
    // Font faces must load in the document, including pages without theme.css.
    if (!document.getElementById("skpass-shared-fonts")) {
      const fonts = document.createElement("link");
      fonts.id = "skpass-shared-fonts";
      fonts.rel = "stylesheet";
      fonts.href = new URL("css/fonts.css", base).href;
      document.head.append(fonts);
    }
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = new URL("css/header.css?v=menu-3", base).href;
    // Nothing is shown unstyled: the stylesheet below turns this back on when it arrives.
    const guard = document.createElement("style");
    guard.textContent = "header{display:none}";
    root.append(guard);
    root.append(css);
    const modalStyles = document.createElement("link");
    modalStyles.rel = "stylesheet";
    modalStyles.href = new URL("../css/modal-system.css", import.meta.url).href;
    root.append(modalStyles);
    const template = document.createElement("template");
    template.innerHTML = `<header><div class="inner">
      <a class="brand" href="${base.href}" aria-label="SKPass home">
        <img src="${new URL("icons/logo.webp", base).href}" width="40" height="40" alt="SKPass" />
        <span><strong>Province of Sultan Kudarat</strong><small>Digital Access &amp; Security Division</small></span>
      </a>
      <nav aria-label="Header actions">
        <details class="site-menu">
          <summary aria-label="Navigation menu" title="Navigation menu"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></summary>
          <div class="menu-panel">
            <span class="menu-heading">SKPass navigation</span>
            <nav aria-label="Site navigation">
              <a class="menu-item" href="${base.href}">Home</a>
              <a class="menu-item" href="${new URL("register/", base).href}">Register My Vehicle</a>
              <a class="menu-item" href="${new URL("my-qr/", base).href}">My QR</a>
              <a class="menu-item" href="${new URL("find/", base).href}">Find My QR</a>
              <button class="support menu-item" type="button" commandfor="support-modal" command="show-modal" aria-controls="support-modal" aria-haspopup="dialog">Support Desk</button>
              <a class="menu-item staff-portal" href="${
      new URL("login/", base).href
    }">Official Staff Portal</a>
            </nav>
          </div>
        </details>
        <slot name="header-actions"></slot>
      </nav>
    </div></header>
    <dialog class="support-modal" id="support-modal" aria-labelledby="support-dialog-title">
      <div class="modal-card">
        <div class="modal-glow-bar" aria-hidden="true"></div>
        <div class="modal-header">
          <div class="modal-header-info">
            <div class="modal-badge-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                <path d="m9 12 2 2 4-4"/>
              </svg>
            </div>
            <div>
              <h2 id="support-dialog-title" class="modal-title">Provincial Security Operations Center</h2>
              <p class="modal-subtitle">Gate Marshal Support &amp; Perimeter Clearance Desk</p>
            </div>
          </div>
          <button type="button" class="modal-close-btn" commandfor="support-modal" command="close" aria-label="Close support dialog">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <div class="modal-status-strip">
          <span class="live-dot" aria-hidden="true"></span>
          <span class="status-msg">24/7 Gate Patrol Dispatch Active</span>
          <span class="status-pill">Normal Operations</span>
        </div>

        <div class="modal-body">
          <div class="contact-card">
            <div class="card-icon phone" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
              </svg>
            </div>
            <div class="card-details">
              <span class="card-label">Gate Marshal Support Hotline</span>
              <a class="card-link mono" href="tel:0289200000">(02) 8920-0000 <span class="ext">loc. 4421</span></a>
            </div>
          </div>

          <div class="contact-card">
            <div class="card-icon email" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect width="20" height="16" x="2" y="4" rx="2"/>
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>
              </svg>
            </div>
            <div class="card-details">
              <span class="card-label">Official Clearance &amp; Verification</span>
              <a class="card-link mono" href="mailto:security-clearance@skpass.gov">security-clearance@skpass.gov</a>
            </div>
          </div>

          <div class="contact-card">
            <div class="card-icon clock" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
            </div>
            <div class="card-details">
              <span class="card-label">Operating Hours</span>
              <span class="card-text">24/7 Gate Patrol Dispatch</span>
            </div>
          </div>

          <div class="modal-notice">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="16" x2="12" y2="12"/>
              <line x1="12" y1="8" x2="12.01" y2="8"/>
            </svg>
            <span>Present your active QR pass to the nearest gate marshal scanner for immediate checkpoint clearance.</span>
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" class="btn-dismiss" commandfor="support-modal" command="close">Close Support Desk</button>
        </div>
      </div>
    </dialog>`;
    root.append(template.content.cloneNode(true));

    this.bind(root);
  }

  disconnectedCallback() {
    document.removeEventListener("click", this.outsideMenu);
    this.bound = false;
  }

  bind(root) {
    if (this.bound) return;
    this.bound = true;

    const menu = root.querySelector(".site-menu");
    const closeMenu = () => {
      if (menu) menu.open = false;
    };
    root.addEventListener?.("keydown", (event) => {
      if (event.key === "Escape" && menu?.open) {
        closeMenu();
        menu.querySelector("summary").focus();
      }
    });
    root.addEventListener?.("click", (event) => {
      if (event.target.closest?.(".menu-item")) closeMenu();
    });
    this.outsideMenu = (event) => {
      if (!event.composedPath().includes(this)) closeMenu();
    };
    document.addEventListener("click", this.outsideMenu);
    const current = new URL(location.href);
    root.querySelectorAll?.(".menu-item[href]").forEach((link) => {
      if (new URL(link.href).pathname === current.pathname) {
        link.setAttribute("aria-current", "page");
      }
    });

    const modal = root.querySelector(".support-modal");
    const openBtn = root.querySelector(".support");
    const closeBtn = root.querySelector(".modal-close-btn");
    const dismissBtn = root.querySelector(".btn-dismiss");

    openBtn?.addEventListener("click", (event) => {
      event.preventDefault();
      if (typeof modal?.showModal === "function") {
        modal.showModal();
      }
    });

    closeBtn?.addEventListener("click", () => modal?.close());
    dismissBtn?.addEventListener("click", () => modal?.close());

    modal?.addEventListener("click", (event) => {
      const card = modal.querySelector(".modal-card");
      if (card && !card.contains(event.target)) {
        modal.close();
      }
    });
  }
}
// iPhone Safari shows the pressed state (:active) only when the page listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });
customElements.define("skpass-header", SKPassHeader);

// A tapped link answers at once: a bar runs along the top until the next page takes over.
let leavingBar;
addEventListener("click", (event) => {
  if (leavingBar || event.defaultPrevented || event.button) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = event.composedPath().find((el) => el.localName === "a" && el.href);
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
  const to = new URL(link.href);
  if (to.origin !== location.origin) return;
  if (to.hash && to.pathname + to.search === location.pathname + location.search) return;
  leavingBar = document.createElement("div");
  leavingBar.setAttribute("aria-hidden", "true");
  leavingBar.style.cssText =
    "position:fixed;inset:0 0 auto;height:3px;background:#a3e635;transform-origin:0 0;z-index:2147483647;pointer-events:none";
  document.body.append(leavingBar);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    leavingBar.animate([{ transform: "scaleX(.15)" }, { transform: "scaleX(.95)" }], {
      duration: 10000,
      easing: "cubic-bezier(.1,.7,.2,1)",
      fill: "forwards",
    });
  }
});
// The browser may keep this page for the back button; it must not come back with the bar on.
addEventListener("pagehide", () => {
  leavingBar?.remove();
  leavingBar = undefined;
});
