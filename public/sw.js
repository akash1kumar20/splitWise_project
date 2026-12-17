// Service Worker for SplitExpense PWA
// Strategy:
//   - Static assets (JS/CSS/fonts): cache-first (fast loads)
//   - HTML: network-first (always get latest version)
//   - Firebase API calls: network-only (never cache live data)

const CACHE_NAME = "splitexpense-v2";
const STATIC_ASSETS = ["/", "/index.html"];

// ── Install: cache core assets ────────────────────────────────────────────
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// ── Activate: clear old caches ────────────────────────────────────────────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// ── Fetch: route requests by type ─────────────────────────────────────────
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only GET requests can be cached. Without this, POSTs (e.g. the
  // sendNotification function call) hit cache.put() below and throw.
  if (request.method !== "GET") return;

  // Never cache Firebase or Anthropic API calls
  if (
    url.hostname.includes("firebaseio.com") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("anthropic.com") ||
    url.hostname.includes("securetoken.google")
  ) {
    return; // let browser handle it normally
  }

  // HTML: network-first so new deploys are always picked up
  if (request.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone));
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Static assets (JS/CSS/images): cache-first
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone));
        }
        return res;
      });
    })
  );
});

// ── Push: show a notification (server sends data-only FCM messages) ───────
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const d = payload.data || payload.notification || {};
  const title = d.title || "SplitExpense 💸";
  const body = d.body || "";
  const url = d.url || "/home";

  event.waitUntil(
    (async () => {
      // If the app is open and visible, the 5s poll already updates the UI —
      // skip the system notification so users aren't double-notified.
      const wins = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (wins.some((c) => c.visibilityState === "visible")) return;

      await self.registration.showNotification(title, {
        body,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url },
      });
    })()
  );
});

// ── Notification click: focus the app, or open it ─────────────────────────
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url =
    (event.notification.data && event.notification.data.url) || "/home";

  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const c of wins) {
        if ("focus" in c) return c.focus();
      }
      return self.clients.openWindow(url);
    })()
  );
});
