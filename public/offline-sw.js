// Bump together with the reader. Never cache navigation or API responses.
const version = "nhq-reader-12";
const assets = ["/field-guide.html", "/field-guide.js", "/guide-reader.js", "/offline.html", "/reader-theme.js", "/reader.js", "/vault.js"];
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      for (const asset of assets) {
        const response = await fetch(asset, { cache: "reload", redirect: "error" });
        if (
          !response.ok ||
          !response.headers.get("content-type")?.includes(asset.endsWith("js") ? "javascript" : "html")
        )
          throw Error(asset);
        await cache.put(asset, response);
      }
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("nhq-reader-") && key !== version) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const cached = (path) => caches.match(path, { cacheName: version });
  if (assets.includes(url.pathname)) {
    event.respondWith(cached(url.pathname).then((hit) => hit || fetch(request)));
  } else if (
    request.mode === "navigate" &&
    /^\/(?:trips(?:\/.*)?|profile|ideas|expenses|chat)?$/.test(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        const fallback = await cached("/offline.html");
        if (!fallback) return fetch(request);
        const network = fetch(request).then(
          (res) => (res.status >= 500 ? fallback : res),
          () => fallback,
        );
        return Promise.race([network, new Promise((resolve) => setTimeout(() => resolve(fallback), 6500))]);
      })(),
    );
  }
});

// Always show a visible, generic alert. Never trust payload text or a target URL.
self.addEventListener("push", (event) => {
  let tag;
  try {
    const value = event.data.json().tag;
    if (typeof value === "string" && /^[a-f0-9]{32}$/.test(value)) tag = value;
  } catch { /* malformed data still receives a private alert */ }
  event.waitUntil(self.registration.showNotification("Nippon HQ", {
    body: "A departure is coming up. Open Journey to check your plans.",
    tag,
    icon: "/icons/icon-192.png",
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/"));
});
