/* Wall4U Service Worker — scope-relative: works on localhost AND GitHub Pages (/Wall4U/).
   HTML/JS/CSS/JSON are network-first (always fresh after an update, cache as offline fallback);
   images are stale-while-revalidate. Bump CACHE_NAME whenever the caching strategy changes. */
const CACHE_NAME = 'wall4u-v4';
const SCOPE = self.registration.scope;
const STATIC_ASSETS = [
  SCOPE,
  SCOPE + 'index.html',
  SCOPE + 'preview.html',
  SCOPE + 'app.js',
  SCOPE + 'styles.css',
];

// Install: pre-cache the app shell. One bad URL must not kill the whole install.
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(STATIC_ASSETS.map(u => cache.add(u))))
  );
  self.skipWaiting();
});

// Activate: drop old caches, take control immediately.
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const isImage = e.request.destination === 'image' || /\.(webp|jpg|jpeg|png|avif|gif|svg)$/i.test(url.pathname);
  e.respondWith(isImage ? staleWhileRevalidate(e.request) : networkFirst(e.request));
});

async function networkFirst(request) {
  try {
    const fresh = await fetch(request);
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, fresh.clone());
    return fresh;
  } catch (err) {
    const cached = await caches.match(request);
    return cached || new Response('Offline', { status: 503 });
  }
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request);
  const fetchPromise = fetch(request).then(fresh => {
    const cache = caches.open(CACHE_NAME);
    if (fresh && fresh.ok) cache.then(c => c.put(request, fresh.clone()));
    return fresh;
  }).catch(() => cached);
  return cached || fetchPromise;
}
