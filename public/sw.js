/* TrackFlow service worker
 *
 *  • Navigations: network-first; offline → /offline.html.
 *  • Static assets (/_next/static, icons): cache-first. Build files are only
 *    stored when the server marks them immutable: `next dev` reuses file names
 *    for changed code, and old copies would break the app.
 *  • API / auth / server actions: never cached.
 *  • Web Push: shows notifications and focuses / opens the app on tap.
 */

const CACHE = "trackflow-v3";
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/manifest.json", "/trackflow-icon-1024.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  const isBuildFile = url.pathname.startsWith("/_next/static/");
  if (isBuildFile || /\.(png|svg|ico|woff2?)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            const immutable = /immutable/.test(res.headers.get("Cache-Control") || "");
            if (res.ok && (!isBuildFile || immutable)) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(request, copy));
            }
            return res;
          })
      )
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "TrackFlow";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/trackflow-icon-1024.png",
      badge: "/trackflow-icon-1024.png",
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/dashboard" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          w.navigate(target);
          return w.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});

// Browser rotated the push subscription: tell the app on next open.
self.addEventListener("pushsubscriptionchange", () => {
  self.registration.showNotification("TrackFlow", {
    body: "Open TrackFlow to keep notifications working on this device.",
    icon: "/trackflow-icon-1024.png",
    data: { url: "/dashboard/settings" },
  });
});
