// ============================================================================
// FTTH STUDIO PRO v4.8 — SW.JS
// Stale-While-Revalidate instantáneo (offline en RITI/garajes)
// NUNCA cachea /exec ni teselas de mapas · Avisa de nuevas versiones limpias
// ============================================================================
const CACHE_NAME = "ftth-studio-v48";
const CDN_CACHE = "ftth-studio-cdn-v48";

const APP_ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=4.8",
  "./core.js?v=4.8",
  "./ruleta.js?v=4.8",
  "./mapa-dxf.js?v=4.8",
  "./app.js?v=4.8",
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
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const hadOld = keys.some(k => k !== CACHE_NAME && k !== CDN_CACHE);
    await Promise.all(
      keys.filter(k => k !== CACHE_NAME && k !== CDN_CACHE).map(k => caches.delete(k))
    );
    await self.clients.claim();
    if (hadOld) {
      const clients = await self.clients.matchAll({ type: "window" });
      clients.forEach(c => c.postMessage({ type: "FTTH_SW_UPDATED", version: "4.8" }));
    }
  })());
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);

  // Nunca interceptar /exec de Google Apps Script ni mapas/geocodificación
  if (
    url.hostname.includes("script.google.com") ||
    url.hostname.includes("googleusercontent.com") ||
    url.hostname.includes("mt1.google.com") ||
    url.hostname.includes("ign.es") ||
    url.hostname.includes("openstreetmap.org")
  ) {
    return;
  }

  // 1) Archivos propios: Stale-While-Revalidate (arranque instantáneo sin bloqueo offline)
  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(e.request);
      const esHtml = e.request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");

      const netPromise = fetch(e.request, { cache: "no-cache" }).then(async resp => {
        if (resp && resp.status === 200) {
          if (esHtml && cached) {
            try {
              const [oldTxt, newTxt] = await Promise.all([cached.clone().text(), resp.clone().text()]);
              if (oldTxt && newTxt && oldTxt !== newTxt) {
                const clients = await self.clients.matchAll({ type: "window" });
                clients.forEach(c => c.postMessage({ type: "FTTH_SW_UPDATED", version: "nueva" }));
              }
            } catch (_) {}
          }
          cache.put(e.request, resp.clone());
        }
        return resp;
      }).catch(() => null);

      if (cached) {
        e.waitUntil(netPromise);
        return cached;
      }

      const netResp = await netPromise;
      if (netResp) return netResp;

      if (esHtml) {
        const fallback = await cache.match("./index.html");
        if (fallback) return fallback;
      }
      return new Response("Sin conexión", { status: 503, statusText: "Offline" });
    })());
    return;
  }

  // 2) Librerías externas (lista blanca estricta): Cache-First + revalidación silenciosa
  if (CDN_WHITELIST.includes(url.hostname)) {
    e.respondWith((async () => {
      const cache = await caches.open(CDN_CACHE);
      const cached = await cache.match(e.request);
      const netPromise = fetch(e.request).then(resp => {
        if (resp && (resp.status === 200 || resp.type === "opaque")) {
          cache.put(e.request, resp.clone());
        }
        return resp;
      }).catch(() => null);

      if (cached) {
        e.waitUntil(netPromise);
        return cached;
      }
      return (await netPromise) || new Response("", { status: 503 });
    })());
  }
});
