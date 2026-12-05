/* Cache only public app assets. API, uploads, tiles and mutations always use the network. */
const cacheName = 'foodshare-public-v1';
const publicFiles = ['/offline.html', '/offline.css', '/logo192.png', '/logo512.png', '/manifest.json'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(publicFiles)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    key.startsWith('foodshare-public-') && key !== cacheName).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') ||
      url.pathname.startsWith('/socket.io/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
    return;
  }
  if (!publicFiles.includes(url.pathname) && !/^\/static\/[A-Za-z0-9_.-]+\.(js|css)$/.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const stored = await cache.match(request);
    if (stored) return stored;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      if (keys.length > 64) {
        const removable = keys.find(key => !publicFiles.includes(new URL(key.url).pathname));
        if (removable) await cache.delete(removable);
      }
    }
    return response;
  })());
});
