// Service worker: keeps a copy of the app so it opens without a connection.
// Network first, so a deploy shows up on the next online visit; the cache only answers when the network fails.
// ponytail: on a very slow connection this waits for the network to give up; add a timeout race if that hurts.
const CACHE = 'rifanolo-v1';
const ASSETS = [
  './',
  'styles.css',
  'theme.js',
  'app.js',
  'raffle.js',
  'images.js',
  'vendor/xlsx.mini.min.js',
  'icon.svg',
  'icon-192.png',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => (await caches.match(request)) ?? (await caches.match('./')) ?? Response.error()),
  );
});
