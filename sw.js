// Offline app shell: each release installs one complete, immutable cache.
const PREFIX = 'tekazu-';
const CACHE = 'tekazu-v0.4.0';
const RELEASE_LABEL = 'Tekazu v0.4.0';
const ASSETS = [
  './',
  './index.html',
  './js/cube-core.js?v=0.4.0',
  './js/hint-worker.js?v=0.4.0',
  './js/progress.js?v=0.4.0',
  './js/free-progress.js?v=0.4.0',
  './vendor/three.module.min.js?v=0.4.0',
  './manifest.webmanifest?v=0.4.0',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

const ASSET_URLS = new Set(ASSETS.map((asset) => new URL(asset, self.location).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const indexRequest = new Request('./index.html', { cache: 'reload' });
      const indexResponse = await fetch(indexRequest);
      if (!indexResponse.ok || !(await indexResponse.clone().text()).includes(RELEASE_LABEL)) {
        throw new Error(`Refusing to cache an index without ${RELEASE_LABEL}`);
      }
      const cache = await caches.open(CACHE);
      await cache.put('./', indexResponse.clone());
      await cache.put('./index.html', indexResponse);
      const otherAssets = ASSETS.filter((url) => url !== './' && url !== './index.html');
      await cache.addAll(otherAssets.map((url) => new Request(url, { cache: 'reload' })));
      await self.skipWaiting();
    })()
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
