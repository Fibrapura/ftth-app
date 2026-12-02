const CACHE_NAME = "ftth-studio-v3";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./core.js",
  "./mapa-dxf.js",
  "./app.js",
  "./manifest.json",
  "./icon.svg"
];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(c => c.addAll(APP_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;

  const url = new URL(e.request.url);
  // Solo cacheamos archivos del propio repositorio (nunca APIs, Google Drive ni teselas de mapa)
  if (url.origin !== self.location.origin) return;

  e.respondWith((async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const resp = await fetch(e.request, { signal: ctrl.signal, cache: "no-cache" });
      clearTimeout(timer);
      if (resp && resp.status === 200) {
        const clone = resp.clone();
        caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
      }
      return resp;
    } catch (_) {
      clearTimeout(timer);
      const cached = await caches.match(e.request);
      if (cached) return cached;
      if (e.request.mode === "navigate") {
        const fallback = await caches.match("./index.html");
        if (fallback) return fallback;
      }
      return new Response("Sin conexión", { status: 503, statusText: "Offline" });
    }
  })());
});
