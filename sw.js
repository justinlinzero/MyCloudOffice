const CACHE_NAME = 'mycloudoffice-v2.16.2';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=2.16.2',
  './manifest.json',
  './icon.svg',
  './js/storage.js?v=2.16.2',
  './js/ai.js?v=2.16.2',
  './js/folderSync.js?v=2.16.2',
  './js/lineSync.js?v=2.16.2',
  './js/app.js?v=2.16.2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          ASSETS.map((asset) =>
            cache.add(new Request(asset, { cache: 'reload' })).catch(() => null)
          )
        )
      )
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  const netReq = new Request(req.url, { cache: 'no-cache' });
  const cacheKey = req.mode === 'navigate' ? './index.html' : req;

  event.respondWith(
    fetch(netReq)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone)).catch(() => null);
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) =>
          cached || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)
        )
      )
  );
});
