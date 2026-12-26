// Shared footer for every app page. Update content and policy links here.
// Styled to match the header (see header.js / header.css).
class SKPassFooter extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL("../css/footer.css?v=policy-modal-8", import.meta.url).href;
    // Nothing is shown unstyled: the stylesheet below turns this back on when it arrives.
    const guard = document.createElement("style");
    guard.textContent = "footer{display:none}";
    root.append(guard);
    root.append(stylesheet);
    const logo = new URL("../icons/logo.webp", import.meta.url).href;
    const modalStyles = document.createElement("link");
    modalStyles.rel = "stylesheet";
    modalStyles.href = new URL("../css/modal-system.css", import.meta.url).href;
    root.append(modalStyles);
    const template = document.createElement("template");
    template.innerHTML = `<footer>
  <div class="inner desktop-footer">
    <div class="brand">
      <img class="footer-logo" src="${logo}" width="40" height="40" alt="SKPass" />
      <span><strong>Vehicle Access Services</strong><small>Vehicle Registration and QR Pass Management.</small></span>
    </div>
    <div class="footer-links">
    <nav aria-label="Footer">
      <a href="#privacy" class="policy-link" data-policy="privacy">Privacy Policy</a><span class="divider" aria-hidden="true">|</span><a href="#terms" class="policy-link" data-policy="terms">Terms of Clearance</a><span class="divider" aria-hidden="true">|</span><a href="#accessibility" class="policy-link" data-policy="accessibility">Accessibility</a><span class="divider" aria-hidden="true">|</span><a href="#gate-protocols" class="policy-link" data-policy="protocols">Gate Protocols</a>
    </nav>
    <p class="legal">All rights reserved. Unauthorized access is punishable by law.</p>
    </div>
  </div>
  <p class="mobile-copyright">Copyright &copy; <strong>STM SoftDev Team</strong><span>All rights reserved.</span></p>
</footer>
<dialog class="policy-modal" id="policy-modal" aria-labelledby="policy-dialog-title">
  <div class="modal-card" tabindex="-1">
    <div class="modal-glow-bar" aria-hidden="true"></div>
    <div class="modal-header">
      <div class="modal-header-info">
        <div class="modal-badge-icon" id="policy-dialog-icon" aria-hidden="true"></div>
        <div class="modal-title-group">
          <span class="modal-eyebrow" id="policy-dialog-eyebrow">Policy &amp; Compliance</span>
          <h2 id="policy-dialog-title" class="modal-title">Policy &amp; Compliance</h2>
          <p class="modal-subtitle" id="policy-dialog-subtitle">Provincial Security Operations Center</p>
        </div>
      </div>
      <button type="button" class="modal-close-btn" aria-label="Close policy dialog">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12"/>
        </svg>
      </button>
    </div>
    <div class="policy-tabs" role="tablist" aria-label="Policy sections">
      <button type="button" class="policy-tab" data-policy-tab="privacy" role="tab" aria-selected="false">Privacy</button>
      <button type="button" class="policy-tab" data-policy-tab="terms" role="tab" aria-selected="false">Terms</button>
      <button type="button" class="policy-tab" data-policy-tab="accessibility" role="tab" aria-selected="false">Accessibility</button>
      <button type="button" class="policy-tab" data-policy-tab="protocols" role="tab" aria-selected="false">Protocols</button>
    </div>
    <div class="modal-body">
      <div class="policy-content-box">
        <p class="policy-body-text" id="policy-dialog-content"></p>
        <ul class="policy-highlights" id="policy-dialog-highlights" aria-label="Key highlights"></ul>
      </div>
      <div class="modal-notice">
        <span class="notice-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="16" x2="12" y2="12"/>
            <line x1="12" y1="8" x2="12.01" y2="8"/>
          </svg>
        </span>
        <span>Standard operational protocols apply to all vehicles, personnel, and visitors on provincial premises.</span>
      </div>
    </div>
    <div class="modal-actions">
      <span class="policy-stamp">SKPass · Provincial Government</span>
      <button type="button" class="btn-dismiss">Close</button>
    </div>
  </div>
</dialog>`;
    root.append(template.content.cloneNode(true));

    const policies = {
      privacy: {
        eyebrow: "Data Protection · RA 10173",
        tone: "privacy",
        title: "Data Privacy Policy",
        subtitle: "Republic Act No. 10173 (Data Privacy Act of 2012)",
        content:
          "All vehicle registration data, driver credentials, phone numbers, and checkpoint timestamps are encrypted and securely stored. Collected information is strictly used for perimeter access validation, authorized vehicle tracking, and security auditing by the Provincial Government. Data is never disclosed to unauthorized parties.",
        highlights: [
          "Encrypted storage",
          "Authorized auditing only",
          "No third-party disclosure",
        ],
        icon:
          `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><rect width="7" height="5" x="8.5" y="11" rx="1"/><path d="M10 11V9a2 2 0 1 1 4 0v2"/></svg>`,
      },
      terms: {
        eyebrow: "Security Regulations",
        tone: "terms",
        title: "Terms of Clearance",
        subtitle: "Perimeter Security & Access Regulations",
        content:
          "All issued gate passes are strictly non-transferable and remain the property of the Provincial Government. Gate passes are subject to physical security marshal inspection and scanner verification upon perimeter entry and departure. Any misuse or credential tampering constitutes automatic revocation and security investigation.",
        highlights: [
          "Non-transferable pass",
          "Marshal inspection",
          "Revocation on misuse",
        ],
        icon:
          `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m9 15 2 2 4-4"/></svg>`,
      },
      accessibility: {
        eyebrow: "Inclusive Design",
        tone: "accessibility",
        title: "Accessibility Standards",
        subtitle: "Universal Accessibility & High-Contrast Interface",
        content:
          "SKPass is engineered with high-contrast UI tokens, full screen reader landmarks, keyboard-friendly navigation, and mobile-optimized touch controls to ensure seamless accessibility across high-throughput checkpoint terminals, mobile handsets, and assistive devices.",
        highlights: [
          "High-contrast UI",
          "Screen reader landmarks",
          "Keyboard & touch ready",
        ],
        icon:
          `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="8" r="1"/><path d="M8 12h8"/><path d="m10 18 2-4 2 4"/></svg>`,
      },
      protocols: {
        eyebrow: "Checkpoint Operations",
        tone: "protocols",
        title: "Vehicle Gate Protocols",
        subtitle: "Checkpoint Clearance Guidelines",
        content:
          "Vehicles must reduce speed to 10 km/h or less when approaching checkpoint scanner lanes. Display your digital QR gate pass or physical permit toward the scanner camera or checkpoint marshal handheld. Wait for green signal confirmation and barrier lift before proceeding.",
        highlights: [
          "10 km/h max approach",
          "Display QR at lane",
          "Await green signal",
        ],
        icon:
          `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
      },
    };

    const modal = root.querySelector(".policy-modal");
    const card = modal?.querySelector(".modal-card");
    const iconEl = root.querySelector("#policy-dialog-icon");
    const eyebrowEl = root.querySelector("#policy-dialog-eyebrow");
    const titleEl = root.querySelector("#policy-dialog-title");
    const subtitleEl = root.querySelector("#policy-dialog-subtitle");
    const contentEl = root.querySelector("#policy-dialog-content");
    const highlightsEl = root.querySelector("#policy-dialog-highlights");
    const tabs = [...root.querySelectorAll(".policy-tab")];
    const closeBtn = root.querySelector(".modal-close-btn");
    const dismissBtn = root.querySelector(".btn-dismiss");

    const showPolicy = (key) => {
      const policy = policies[key];
      if (!policy || !modal) return;
      modal.dataset.tone = policy.tone;
      iconEl.innerHTML = policy.icon;
      eyebrowEl.textContent = policy.eyebrow;
      titleEl.textContent = policy.title;
      subtitleEl.textContent = policy.subtitle;
      contentEl.textContent = policy.content;
      highlightsEl.replaceChildren(
        ...policy.highlights.map((label) => {
          const item = document.createElement("li");
          item.textContent = label;
          return item;
        }),
      );
      for (const tab of tabs) {
        const active = tab.dataset.policyTab === key;
        tab.setAttribute("aria-selected", String(active));
      }
    };

    root.querySelectorAll(".policy-link").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const key = link.dataset.policy;
        if (!policies[key] || !modal) return;
        showPolicy(key);
        if (typeof modal.showModal === "function") {
          modal.showModal();
          card?.focus({ preventScroll: true });
        }
      });
    });

    for (const tab of tabs) {
      tab.addEventListener("click", () => showPolicy(tab.dataset.policyTab));
    }

    closeBtn?.addEventListener("click", () => modal?.close());
    dismissBtn?.addEventListener("click", () => modal?.close());

    modal?.addEventListener("click", (event) => {
      if (card && !card.contains(event.target)) {
        modal.close();
      }
    });
  }
}
customElements.define("skpass-footer", SKPassFooter);
