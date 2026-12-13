// Each deployment owns only its own caches, including on shared school origins.
const SCOPE_URL = self.registration.scope;
const CACHE_PREFIX = 'vm:' + encodeURIComponent(SCOPE_URL) + ':';
const APP_CACHE = CACHE_PREFIX + 'app-v8';
const PYODIDE_CACHE = CACHE_PREFIX + 'pyodide-v0.27.5';
const ASSETS_PREFIX = new URL('./assets/', SCOPE_URL).href;
const PYODIDE_PREFIX = new URL('./pyodide/', SCOPE_URL).href;
const SHELL = ['./', './index.html', './py-sandbox.html', './favicon.svg', './manifest.webmanifest'];

async function fetchLocal(req, cache, html) {
  const response = await fetch(req);
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (cache && response.status === 200 && response.type === 'basic' &&
      !response.redirected && response.url === req.url && type &&
      (html ? type === 'text/html' : type !== 'text/html') &&
      !/\b(no-store|private)\b/i.test(response.headers.get('Cache-Control') || '')) {
    // A storage failure must never replace a usable network response.
    try { await cache.put(req, response.clone()); } catch { /* quota or Vary */ }
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    // OIE omits the sandbox. Each shell resource is independent.
    await Promise.allSettled(SHELL.map(path =>
      fetchLocal(new Request(new URL(path, SCOPE_URL)), cache, path === './' || path.endsWith('.html'))
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) &&
      key !== APP_CACHE && key !== PYODIDE_CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE_URL) ||
      req.headers.has('Range') || req.headers.has('Authorization')) return;
  const url = new URL(req.url);
  const py = req.url.startsWith(PYODIDE_PREFIX);
  const asset = py || req.url.startsWith(ASSETS_PREFIX);
  const path = './' + url.pathname.slice(new URL(SCOPE_URL).pathname.length);
  if (!asset && !SHELL.includes(path)) return;
  const html = path === './' || path.endsWith('.html');
  event.respondWith((async () => {
    const cache = await caches.open(py ? PYODIDE_CACHE : APP_CACHE).catch(() => null);
    if (!cache) return fetch(req);
    if (asset) {
      const hit = await cache.match(req).catch(() => undefined);
      if (hit) return hit;
    }
    try {
      return await fetchLocal(req, url.search ? null : cache, html);
    } catch {
      return (await cache.match(req, { ignoreSearch: !asset })) ||
        (path === './' && await cache.match('./index.html')) || Response.error();
    }
  })());
});
