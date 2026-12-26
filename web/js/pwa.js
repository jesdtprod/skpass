import "./error-report.js";
import { install } from "./install.js";
// Registers the service worker and exposes the "Add to Home Screen" prompt.
let deferredPrompt = null;

if ("serviceWorker" in navigator) {
  globalThis.addEventListener("load", () => {
    // Resolve relative to this module so it works from any page depth (/sw.js, root scope).
    navigator.serviceWorker.register(new URL("../sw.js", import.meta.url)).catch((err) => {
      console.warn("Service worker registration failed", err);
    });
  });
}

globalThis.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  document.querySelectorAll("[data-install]").forEach((el) => el.hidden = false);
});

document.addEventListener("click", async (e) => {
  if (!e.target.closest("[data-install]")) return;
  const prompt = deferredPrompt;
  deferredPrompt = null; // a browser prompt can be used only once
  await install(prompt, () =>
    alert(
      "To install SKPass on your device: Tap the Share / Menu icon in your browser, then select 'Add to Home Screen'.",
    ));
  if (prompt) document.querySelectorAll("[data-install]").forEach((el) => el.hidden = true);
});
