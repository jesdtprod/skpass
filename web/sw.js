// Service worker: keeps the whole app on the phone, so changing pages does not wait for the network.
// Supabase / Turnstile (cross-origin) requests are never cached.
// Every deploy gets a new name (.github/workflows/pages.yml puts the commit id here), so phones
// replace all the saved files together instead of mixing an old file with a new one.
const CACHE = "skpass-shell-v31";
// A name the deploy did not replace (a copy served straight from the repository) never changes,
// so that copy also has to fetch newer files as it goes.
const UNSTAMPED = /-v\d+$/.test(CACHE);
// Editing on your own computer: always take the fresh file.
const DEV = self.location.hostname === "localhost" || self.location.hostname === "127.0.0.1";
const SHELL = [
  "./",
  "./index.html",
  "./css/base.css",
  "./css/portal.css",
  "./css/mobile-intro.css",
  "./css/captcha.css",
  "./js/config.js",
  "./js/pwa.js",
  "./js/footer.js",
  "./js/form-controls.js",
  "./js/calendar.js",
  "./css/form-controls.css",
  "./js/header.js",
  "./css/header.css",
  "./css/fonts.css",
  "./css/tw/home.css",
  "./css/tw/my-qr.css",
  "./css/tw/register.css",
  "./css/tw/find.css",
  "./css/background.css",
  "./css/footer.css",
  "./css/radii.css",
  "./css/theme.css",
  "./css/qr-modal.css",
  "./js/qr-modal.js",
  "./css/control-shapes.css",
  "./js/background.js",
  "./manifest.webmanifest",
  "./icons/logo.png",
  "./icons/apple-touch-icon.png",
  "./icons/logo.webp",
  "./fonts/plus-jakarta-sans-var.woff2",
  "./fonts/space-grotesk-var.woff2",
  "./fonts/jetbrains-mono-var.woff2",
  "./icons/icon-192.png",
  "./icons/favicon-32.png",
  // Guard scanner: must open and keep working with no connection.
  "./scan/",
  "./scan/index.html",
  "./css/scan.css",
  "./css/scanner-workspace.css",
  "./js/scan.js",
  "./js/gate-dropdown.js",
  "./js/scan-ui.js",
  "./js/offline-queue.js",
  "./js/left-sessions.js",
  "./js/left-sync.js",
  "./js/send-saved.js",
  "./js/sync-screen.js",
  "./css/sync-screen.css",
  "./js/alert-sound.js",
  "./js/gate-contact.js",
  "./js/pass-list.js",
  "./js/pass-sync.js",
  "./js/scan-request.js",
  "./js/error-report.js",
  "./js/install.js",
  "./css/modal-system.css",
  "./css/viewport-fit.css",
  "./js/auth.js",
  "./js/vendor/supabase.js",
  "./js/vendor/jsQR.js",
  // Every other page and its files.
  "./css/shell.css",
  "./admin/",
  "./css/admin-home.css",
  "./css/admin.css",
  "./css/alerts.css",
  "./css/approvals.css",
  "./css/dashboard.css",
  "./css/find-colors.css",
  "./css/find.css",
  "./css/login-surfaces.css",
  "./css/login.css",
  "./css/my-qr.css",
  "./css/owner-alerts.css",
  "./css/pass-refinements.css",
  "./css/password-toggle.css",
  "./css/register.css",
  "./css/tw/admin.css",
  "./css/tw/login.css",
  "./find/",
  "./js/admin/alerts.js",
  "./js/admin/app.js",
  "./js/admin/charts.js",
  "./js/admin/dashboard-calc.js",
  "./js/admin/dashboard.js",
  "./js/admin/dashboard-lists.js",
  "./js/admin/dialog.js",
  "./js/admin/date-range.js",
  "./js/admin/pass-access.js",
  "./js/admin/access-levels.js",
  "./js/access.js",
  "./js/admin/gates.js",
  "./js/admin/health.js",
  "./js/admin/incidents.js",
  "./js/admin/inside.js",
  "./js/admin/logs.js",
  "./js/admin/notify-owner.js",
  "./js/admin/pending.js",
  "./js/admin/settings.js",
  "./js/admin/sidebar.js",
  "./js/admin/skeleton.js",
  "./js/admin/table-pagination.js",
  "./js/admin/staff.js",
  "./js/admin/statusbar.js",
  "./js/admin/util.js",
  "./js/admin/vehicle-detail.js",
  "./js/admin/vehicle-status.js",
  "./js/admin/vehicles.js",
  "./js/api.js",
  "./js/captcha.js",
  "./js/dropdown.js",
  "./js/find.js",
  "./js/image.js",
  "./js/login.js",
  "./js/my-qr.js",
  "./js/notify.js",
  "./js/owner-alerts.js",
  "./js/password-toggle.js",
  "./js/qr-modal-fit.js",
  "./js/qr.js",
  "./js/register.js",
  "./js/registration-validation.js",
  "./js/reset.js",
  "./js/store.js",
  "./js/vendor/qrcode.js",
  "./login/",
  "./my-qr/",
  "./register/",
  "./reset/",
];

// How long a download may stay silent before it counts as lost. A slow one that keeps arriving
// is never cut off.
const SILENCE_MS = 10000;

/** Save one file. False only when the connection failed, not when the server has no such file. */
async function saveFile(cache, url) {
  const controller = new AbortController();
  let timeout;
  const heard = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => controller.abort(), SILENCE_MS);
  };
  heard();
  try {
    // "reload" skips the browser's own HTTP cache, so a new version never saves old files.
    const res = await fetch(new Request(url, { cache: "reload", signal: controller.signal }));
    if (!res.ok) return true;
    const parts = [];
    const reader = res.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      heard();
      parts.push(part.value);
    }
    const type = res.headers.get("content-type") ?? "";
    await cache.put(
      new Request(url),
      new Response(new Blob(parts, { type }), { headers: { "content-type": type } }),
    );
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function precache(cache) {
  const pending = [...new Set(SHELL)].map((path) => new URL(path, self.registration.scope).href);
  const failed = [];
  // Leave bandwidth available for navigation instead of starting the whole app at once.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (pending.length) {
      const url = pending.shift();
      // Already here when an earlier try was cut short.
      if (await cache.match(url)) continue;
      if (await saveFile(cache, url) || await saveFile(cache, url)) continue;
      failed.push(url);
      if (self.registration.active) pending.length = 0; // this update cannot finish now
    }
  }));
  // An incomplete version must not replace a complete one: the phone keeps using the version it
  // has, and the browser tries again at the next page. A first visit has nothing to lose.
  if (failed.length && self.registration.active) {
    throw new Error(`Update not finished, ${failed.length} files missing`);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(precache).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

let activeCache;
const currentCache = () => activeCache ??= caches.open(CACHE);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // The exact address first, then the same file without its ?v= or ?plate= part.
  const readSaved = async () => {
    try {
      const cache = await currentCache();
      return (await cache.match(req)) ?? await cache.match(req, { ignoreSearch: true });
    } catch {
      activeCache = undefined;
      return undefined;
    }
  };
  const offline = async () => {
    try {
      return (await readSaved()) ??
        (req.mode === "navigate" ? await (await currentCache()).match("./index.html") : null) ??
        Response.error();
    } catch {
      return Response.error();
    }
  };
  const download = () => {
    const network = DEV ? fetch(req, { cache: "no-store" }) : fetch(req);
    // Keep a copy for next time, without making the page wait for the write.
    event.waitUntil(
      network.then((res) => {
        if (!res.ok) return;
        const copy = res.clone();
        return currentCache().then((c) => c.put(req, copy));
      }).catch(() => {}),
    );
    return network.catch(offline);
  };

  // Slow phone storage must not hold the page back, and neither may a dead connection: after a
  // moment the network is tried too, and whichever answers first is shown.
  const fastest = () =>
    new Promise((resolve) => {
      let network;
      const timeout = setTimeout(() => {
        network = download();
        network.then(resolve);
      }, 150);
      readSaved().then((hit) => {
        clearTimeout(timeout);
        if (!hit) return resolve(network ?? download());
        if (UNSTAMPED && !network) download();
        resolve(hit);
      });
    });

  event.respondWith(DEV ? download() : fastest());
});

// ---------------------------------------------------------------- Web Push
// A push arrives even when no SKPass page is open. We always show a notification (browsers
// require it), keep it on screen until acted on, and ask any open page to play the alert sound,
// because a service worker cannot play audio itself.
const PUSH_ICON = "./icons/icon-192.png";

/** Only same-scope URLs are ever opened, whatever the payload says. */
function scopedUrl(raw) {
  const scope = self.registration.scope;
  try {
    const u = new URL(String(raw || "./"), scope);
    return u.href.startsWith(scope) ? u.href : scope;
  } catch {
    return scope;
  }
}

self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : "" };
  }
  const title = String(d.title || "SKPass").slice(0, 80);
  const body = String(d.body || "").slice(0, 200);
  const options = {
    body,
    icon: PUSH_ICON,
    badge: PUSH_ICON,
    tag: String(d.tag || "skpass").slice(0, 60),
    renotify: true, // alert again even when replacing a notification with the same tag
    requireInteraction: true, // stay until the person taps or dismisses it
    vibrate: [500, 200, 500, 200, 500], // three long buzzes (Android)
    timestamp: Date.now(),
    data: {
      url: scopedUrl(d.url),
      kind: d.kind || null,
      status: d.status || null,
      vehicle_id: d.vehicle_id || null,
    },
  };
  event.waitUntil((async () => {
    await self.registration.showNotification(title, options);
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of pages) {
      c.postMessage({
        type: "skpass-push",
        kind: d.kind || null,
        status: d.status || null,
        vehicle_id: d.vehicle_id || null,
        title,
        body,
      });
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || self.registration.scope;
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const path = new URL(target).pathname;
    // Reuse a tab that is already on that page; never navigate away from some other page
    // (the person might be in the middle of a form).
    const same = pages.find((c) => new URL(c.url).pathname === path);
    if (same) {
      await same.focus();
      if (same.url !== target && "navigate" in same) await same.navigate(target).catch(() => {});
      return;
    }
    await self.clients.openWindow(target);
  })());
});

// The browser may rotate a subscription; open pages re-register themselves.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true }).then((pages) =>
      pages.forEach((c) => c.postMessage({ type: "skpass-resubscribe" }))
    ),
  );
});
