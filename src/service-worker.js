self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const previous = (await caches.keys()).filter(key => key.startsWith('notes-app-') && key !== cacheName);
    const old = await Promise.all(previous.map(key => caches.open(key)));
    const missing = [];
    for (const path of appFiles) {
      // Only content-addressed Vite assets are immutable between releases.
      let hit;
      if (path.startsWith('/assets/')) {
        for (const source of old) {
          hit = await source.match(path);
          if (hit) break;
        }
      }
      if (hit) await cache.put(path, hit);
      else missing.push(new Request(path, { cache: 'reload', credentials: 'omit' }));
    }
    await cache.addAll(missing);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('notes-app-') && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

const staticPaths = new Set(appFiles);
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' ? url.pathname !== '/' : !staticPaths.has(url.pathname)) return;
  event.respondWith(caches.open(cacheName).then(cache => cache.match(url.pathname))
    .then(response => response ?? fetch(request)));
});
