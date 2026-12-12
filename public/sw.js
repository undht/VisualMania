// VisualMania Service Worker — subpath-safe, network-first for HTML navigations, cache-first for hashed assets & local Pyodide runtime files.
const APP_CACHE = 'vm-app-v7';
const PYODIDE_CACHE = 'vm-pyodide-v0.27.5';
const SCOPE_URL = self.registration.scope;
const ASSETS_PREFIX = new URL('./assets/', SCOPE_URL).href;
const PYODIDE_PREFIX = new URL('./pyodide/', SCOPE_URL).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then(async (cache) => {
        await cache.addAll(['./', './index.html', './favicon.svg']).catch(() => {});
        // Optional in OIE Inicial C++-only builds; precache independently so 404 never aborts core precache
        await cache.add('./py-sandbox.html').catch(() => {});
      })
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

  // HTML navigations (works at root / or any institutional subpath like /oie-inicial/)
  if (req.mode === 'navigate' || url === SCOPE_URL || parsed.pathname === '/' || parsed.pathname.endsWith('.html')) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        try {
          const resp = await fetch(req);
          if (resp.ok) cache.put(req, resp.clone());
          return resp;
        } catch {
          return (
            (await cache.match(req)) ||
            (parsed.pathname.endsWith('py-sandbox.html')
              ? Response.error()
              : await cache.match('./index.html'))
          );
        }
      })
    );
    return;
  }

  // Immutable Vite hashed assets: cache-first (subpath-safe via registration scope)
  if (url.startsWith(ASSETS_PREFIX)) {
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
