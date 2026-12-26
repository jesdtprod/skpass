// Cloudflare Turnstile helper. Loads the script only after the onload callback exists.
import { TURNSTILE_SITE_KEY } from "./config.js";

export function mountCaptcha(selector, onState = () => {}) {
  let widgetId = null;
  let token = "";
  let state = "loading", script, timer;
  const setState = (next) => {
    state = next;
    onState(next);
  };
  globalThis.onTurnstileLoad = () => {
    clearTimeout(timer);
    if (widgetId !== null) return;
    setState("ready");
    const container = document.querySelector(selector);
    const size = container.getBoundingClientRect().width < 300 ? "compact" : "flexible";
    container.dataset.size = size;
    widgetId = turnstile.render(selector, {
      sitekey: TURNSTILE_SITE_KEY,
      size,
      theme: "dark",
      callback: (t) => {
        token = t;
        setState("verified");
      },
      "expired-callback": () => {
        token = "";
        setState("expired");
      },
      "error-callback": () => {
        token = "";
        setState("error");
      },
      "timeout-callback": () => {
        token = "";
        setState("expired");
      },
    });
  };
  function load() {
    setState("loading");
    script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit";
    script.async = true;
    script.onerror = () => {
      clearTimeout(timer);
      setState("error");
    };
    const start = () => {
      timer = setTimeout(() => {
        script.remove();
        setState("error");
      }, 15000);
      document.head.append(script);
    };
    // Third-party verification must not keep the page's own load event waiting.
    if (document.readyState === "complete") start();
    else globalThis.addEventListener("load", start, { once: true });
  }
  const reset = () => {
    token = "";
    setState("ready");
    if (widgetId !== null && globalThis.turnstile) turnstile.reset(widgetId);
  };
  load();
  return {
    getToken: () => token,
    getState: () => state,
    reset,
    retry() {
      clearTimeout(timer);
      if (widgetId !== null && globalThis.turnstile) return reset();
      if (globalThis.turnstile) return globalThis.onTurnstileLoad();
      script?.remove();
      load();
    },
  };
}
