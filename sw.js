const CACHE_NAME = "ftth-studio-v4";
const CDN_CACHE = "ftth-studio-cdn-v4";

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

const CDN_WHITELIST = [
  "cdn.tailwindcss.com",
  "cdn.jsdelivr.net",
  "unpkg.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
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
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME && k !== CDN_CACHE).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);

  // 1) Archivos propios: Network-First con timeout de 3 s
  if (url.origin === self.location.origin) {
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
    return;
  }

  // 2) Librerías externas (lista blanca): Cache-First + actualización en segundo plano
  if (CDN_WHITELIST.includes(url.hostname)) {
    e.respondWith((async () => {
      const cached = await caches.match(e.request);
      const netPromise = fetch(e.request).then(resp => {
        if (resp && (resp.status === 200 || resp.type === "opaque")) {
          const clone = resp.clone();
          caches.open(CDN_CACHE).then(c => c.put(e.request, clone));
        }
        return resp;
      }).catch(() => null);
      return cached || (await netPromise) || new Response("", { status: 503 });
    })());
  }
  // Todo lo demás (Apps Script, teselas satélite/PNOA, Nominatim): Network-Only
});
