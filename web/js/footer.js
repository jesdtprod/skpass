// Shared copyright footer for every app page.
class SKPassFooter extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL("../css/footer.css?v=copyright-6", import.meta.url).href;
    // Nothing is shown unstyled: the stylesheet below turns this back on when it arrives.
    const guard = document.createElement("style");
    guard.textContent = "footer{display:none}";
    root.append(guard);
    root.append(stylesheet);
    const template = document.createElement("template");
    template.innerHTML =
      `<footer><div class="inner"><p class="legal"><span class="legal-mark" aria-hidden="true"></span><span class="legal-copy">Copyright &copy; <strong>STM SoftDev Team</strong></span><span class="legal-sep" aria-hidden="true">&middot;</span><span class="legal-rights">All rights reserved.</span></p></div></footer>`;
    root.append(template.content.cloneNode(true));
  }
}
customElements.define("skpass-footer", SKPassFooter);
