const CACHE = 'fic-v17';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/i18n.js',
  './js/seed.js',
  './js/photos.js',
  './js/zip.js',
  './js/pdf/core.js',
  './js/pdf/model.js',
  './js/pdf/sections.js',
  './js/pdf/index.js',
  './js/pdf/browser.js',
  './js/pdf/ui.js',
  './vendor/xlsx.full.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];
/* Each asset is cached on its own: one missing file must never block the update
   and leave a client stuck on an old or broken build. */
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(ASSETS.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const net = fetch(req);
        const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4500));
        const r = await Promise.race([net, timeout]);
        if (r && r.ok) {
          const cp = r.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', cp)).catch(() => {});
          return r;
        }
        throw new Error('bad response');
      } catch (err) {
        const hit = (await caches.match('./index.html')) || (await caches.match('./'));
        return hit || new Response('<!doctype html><meta charset="utf-8"><p style="font:16px system-ui;padding:24px">التطبيق محتاج نت أول مرة عشان ينزل. افتحه والنت شغال.</p>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r && r.ok) {
        const cp = r.clone();
        caches.open(CACHE).then((c) => c.put(req, cp)).catch(() => {});
      }
      return r;
    } catch (err) {
      return new Response('', { status: 504 });
    }
  })());
});
