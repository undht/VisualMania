// VisualMania Service Worker — network-first for HTML navigations, cache-first for hashed assets & local Pyodide runtime files.
const APP_CACHE = 'vm-app-v6';
const PYODIDE_CACHE = 'vm-pyodide-v0.27.5';
const PYODIDE_PREFIX = new URL('./pyodide/', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(['./', './index.html', './py-sandbox.html', './favicon.svg']))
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

  // Immutable local Pyodide assets: cache-first for fast repeat / offline Python tracing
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

  const parsed = new URL(url);
  if (parsed.origin !== self.location.origin) return;

  // HTML navigations: network-first so new deployments never reference stale hashed chunks
  if (req.mode === 'navigate' || parsed.pathname === '/' || parsed.pathname.endsWith('.html')) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        try {
          const resp = await fetch(req);
          if (resp.ok) cache.put(req, resp.clone());
          return resp;
        } catch {
          return (await cache.match(req)) || (parsed.pathname.endsWith('py-sandbox.html') ? Response.error() : await cache.match('./index.html'));
        }
      })
    );
    return;
  }

  // Immutable Vite hashed assets: cache-first
  if (parsed.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const resp = await fetch(req);
        if (resp.ok) cache.put(req, resp.clone());
        return resp;
      })
    );
    return;
  }

  // Other same-origin static files: stale-while-revalidate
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
});
