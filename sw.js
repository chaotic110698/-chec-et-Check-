// Service worker: precaches the whole site (precache.json) so it works offline; updates when the version changes.
const PREFIX = 'chess-site-';
const BUILD = '91a880c8e2078a8fac587e840564b824fa8bca36';  // stamped by tools/build-precache.js so that every release changes this file (and therefore updates the service worker)
let versionPromise = null;
const manifest = () => fetch(new URL('precache.json', self.registration.scope), { cache: 'no-store' }).then((r) => r.json());

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const { version, files } = await manifest();
    const cache = await caches.open(PREFIX + version);
    await cache.addAll(files.map((f) => new Request(new URL(f, self.registration.scope), { cache: 'reload' })));
    await cache.put(new URL('./', self.registration.scope), await cache.match(new URL('index.html', self.registration.scope)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const { version } = await manifest().catch(() => ({ version: null }));
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== PREFIX + version) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/precache.json') || url.pathname.endsWith('/sw.js')) return;
  event.respondWith((async () => {
    const keys = (await caches.keys()).filter((k) => k.startsWith(PREFIX));
    for (const k of keys) {
      const hit = await (await caches.open(k)).match(req, { ignoreSearch: true });
      if (hit) return hit;
    }
    try {
      const res = await fetch(req);
      if (res.ok && keys.length) (await caches.open(keys[keys.length - 1])).put(req, res.clone());
      return res;
    } catch (e) {
      if (req.mode === 'navigate') {
        for (const k of keys) { const hit = await (await caches.open(k)).match(new URL('index.html', self.registration.scope)); if (hit) return hit; }
      }
      throw e;
    }
  })());
});
