// Offline app shell: each release installs one complete, immutable cache.
const PREFIX = 'tekazu-';
const CACHE = 'tekazu-v0.2.1';
const ASSETS = [
  './',
  './index.html',
  './js/cube-core.js?v=0.2.1',
  './js/hint-worker.js?v=0.2.1',
  './vendor/three.module.min.js?v=0.2.1',
  './manifest.webmanifest?v=0.2.1',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

const ASSET_URLS = new Set(ASSETS.map((asset) => new URL(asset, self.location).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: "reload" })))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const navigation = request.mode === 'navigate';
  if (!ASSET_URLS.has(request.url) && !navigation) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = navigation
      ? await cache.match('./index.html')
      : await cache.match(request);
    if (cached) return cached;
    try {
      return await fetch(request);
    } catch {
      if (navigation) {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      return Response.error();
    }
  })());
});
