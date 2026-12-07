// VisualMania Service Worker — caches app shell (stale-while-revalidate) and immutable Pyodide wheels (cache-first).
const APP_CACHE = 'vm-app-v2';
const PYODIDE_CACHE = 'vm-pyodide-v0.27.5';
const PYODIDE_PREFIX = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(['./', './index.html', './favicon.svg']))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== APP_CACHE && k !== PYODIDE_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = req.url;

  // Immutable Pyodide CDN artifacts: cache-first for fast repeat / offline Python tracing
  if (url.startsWith(PYODIDE_PREFIX)) {
    event.respondWith(
      caches.open(PYODIDE_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const resp = await fetch(req);
        if (resp.ok) cache.put(req, resp.clone());
        return resp;
      })
    );
    return;
  }

  // Same-origin app shell & hashed assets: stale-while-revalidate
  if (new URL(url).origin === self.location.origin) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((resp) => {
            if (resp.ok) cache.put(req, resp.clone());
            return resp;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});
