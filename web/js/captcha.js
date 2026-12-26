// Cloudflare Turnstile helper. Loads the script only after the onload callback exists.
import { TURNSTILE_SITE_KEY } from "./config.js";

export function mountCaptcha(selector, onState = () => {}) {
  let widgetId = null;
  let token = "";
  let state = "loading", script, timer, observer;
  const container = document.querySelector(selector);
  const setState = (next) => {
    state = next;
    onState(next);
  };
  function render() {
    const width = container.getBoundingClientRect().width;
    if (!width) return;
    const size = width < 300 ? "compact" : "flexible";
    if (widgetId !== null && container.dataset.size === size) return;
    if (widgetId !== null) turnstile.remove(widgetId);
    widgetId = null;
    token = "";
    container.dataset.size = size;
    setState("ready");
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
  }
  globalThis.onTurnstileLoad = () => {
    clearTimeout(timer);
    render();
    if (!observer && typeof ResizeObserver === "function") {
      observer = new ResizeObserver(render);
      observer.observe(container);
    }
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
