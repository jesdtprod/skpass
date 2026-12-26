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
    css.href = new URL("css/header.css?v=menu-5", base).href;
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
        <span><strong>SK PASS SYSTEM</strong><small>Province of Sultan Kudarat</small></span>
      </a>
      <nav aria-label="Header actions">
        <details class="site-menu">
          <summary aria-label="Navigation menu" title="Navigation menu">
            <svg class="menu-trigger-icon icon-open" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
            <svg class="menu-trigger-icon icon-close" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </summary>
          <div class="menu-panel">
            <div class="menu-header">
              <span class="menu-heading">SKPass Navigation</span>
              <span class="menu-badge"><span class="menu-dot" aria-hidden="true"></span>Portal</span>
            </div>
            <nav class="menu-list" aria-label="Site navigation">
              <a class="menu-item" href="${base.href}">
                <span class="menu-icon" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/></svg>
                </span>
                <span class="menu-copy">
                  <span class="menu-title">Home</span>
                  <span class="menu-desc">Portal overview &amp; access status</span>
                </span>
                <svg class="menu-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
              </a>
              <a class="menu-item" href="${new URL("register/", base).href}">
                <span class="menu-icon" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2.3-4.6A2 2 0 0 0 13.9 4H8.1a2 2 0 0 0-1.8 1.4L4 10l-1.5 1.1C1.7 11.3 1 12.1 1 13v3c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>
                </span>
                <span class="menu-copy">
                  <span class="menu-title">Register My Vehicle</span>
                  <span class="menu-desc">Apply for a new QR gate pass</span>
                </span>
                <svg class="menu-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
              </a>
              <a class="menu-item" href="${new URL("my-qr/", base).href}">
                <span class="menu-icon" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="6" height="6" x="3" y="3" rx="1"/><rect width="6" height="6" x="15" y="3" rx="1"/><rect width="6" height="6" x="3" y="15" rx="1"/><path d="M15 15h2v2h-2zm4 0h2v2h-2zm-4 4h2v2h-2zm4 0h2v2h-2zM12 7v2m0 4v2m-5-3h2"/></svg>
                </span>
                <span class="menu-copy">
                  <span class="menu-title">My QR</span>
                  <span class="menu-desc">View &amp; present your active pass</span>
                </span>
                <svg class="menu-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
              </a>
              <a class="menu-item" href="${new URL("find/", base).href}">
                <span class="menu-icon" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                </span>
                <span class="menu-copy">
                  <span class="menu-title">Find My QR</span>
                  <span class="menu-desc">Recover pass by plate or email</span>
                </span>
                <svg class="menu-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
              </a>
              <div class="menu-divider" role="separator"></div>
              <button class="support menu-item" type="button" commandfor="support-modal" command="show-modal" aria-controls="support-modal" aria-haspopup="dialog">
                <span class="menu-icon icon-support" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5"/><path d="M12 16.5h.01"/></svg>
                </span>
                <span class="menu-copy">
                  <span class="menu-title">Support Desk</span>
                  <span class="menu-desc">Gate Marshal &amp; clearance help</span>
                </span>
                <span class="menu-pill">24/7</span>
              </button>
              <div class="menu-divider staff-portal-divider" role="separator"></div>
              <a class="menu-item staff-portal" href="${new URL("login/", base).href}">
                <span class="menu-icon icon-staff" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
                </span>
                <span class="menu-copy">
                  <span class="menu-title">Official Staff Portal</span>
                  <span class="menu-desc">Authorized admin &amp; gate marshals</span>
                </span>
                <svg class="menu-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
              </a>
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
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                <path d="m9 12 2 2 4-4"/>
              </svg>
            </div>
            <div class="modal-title-group">
              <span class="modal-eyebrow">SKPass Security Desk</span>
              <h2 id="support-dialog-title" class="modal-title">Provincial Security Operations Center</h2>
              <p class="modal-subtitle">Gate Marshal Support &amp; Perimeter Clearance Desk</p>
            </div>
          </div>
          <button type="button" class="modal-close-btn" commandfor="support-modal" command="close" aria-label="Close support dialog">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>

        <div class="modal-status-strip">
          <span class="status-left">
            <span class="live-dot" aria-hidden="true"></span>
            <span class="status-msg">24/7 Gate Patrol Dispatch Active</span>
          </span>
          <span class="status-pill">Normal Operations</span>
        </div>

        <div class="modal-body">
          <a class="contact-card is-action" href="tel:0289200000">
            <span class="card-icon phone" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
              </svg>
            </span>
            <span class="card-details">
              <span class="card-label">Gate Marshal Support Hotline</span>
              <span class="card-link mono">(02) 8920-0000 <span class="ext">loc. 4421</span></span>
            </span>
            <svg class="card-arrow" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
          </a>

          <a class="contact-card is-action" href="mailto:security-clearance@skpass.gov">
            <span class="card-icon email" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect width="20" height="16" x="2" y="4" rx="2"/>
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>
              </svg>
            </span>
            <span class="card-details">
              <span class="card-label">Official Clearance &amp; Verification</span>
              <span class="card-link mono">security-clearance@skpass.gov</span>
            </span>
            <svg class="card-arrow" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
          </a>

          <div class="contact-card">
            <span class="card-icon clock" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
            </span>
            <span class="card-details">
              <span class="card-label">Operating Hours</span>
              <span class="card-text">24/7 Gate Patrol Dispatch</span>
            </span>
            <span class="card-tag">24/7</span>
          </div>

          <div class="modal-notice">
            <span class="notice-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="16" x2="12" y2="12"/>
                <line x1="12" y1="8" x2="12.01" y2="8"/>
              </svg>
            </span>
            <span>Present your active QR pass to the nearest gate marshal scanner for immediate checkpoint clearance.</span>
          </div>
        </div>

        <div class="modal-actions">
          <a class="btn-call-now" href="tel:0289200000">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
            </svg>
            <span>Call Hotline</span>
          </a>
          <button type="button" class="btn-dismiss" commandfor="support-modal" command="close">Close Support Desk</button>
        </div>
      </div>
    </dialog>`;
    root.append(template.content.cloneNode(true));

    this.bind(root);
  }

  disconnectedCallback() {
    document.removeEventListener("click", this.outsideMenu, true);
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
      if (!event.composedPath().includes(menu)) closeMenu();
    };
    document.addEventListener("click", this.outsideMenu, true);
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
