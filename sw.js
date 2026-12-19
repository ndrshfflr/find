// Service worker: caches the app shell so the app opens instantly and works
// offline. arter.dk, routing and map tiles are not intercepted: data is always
// fetched fresh, and the app keeps the last finds in localStorage itself.

const CACHE = 'fund-shell-v1';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/alerts.js',
  'js/app.js',
  'js/arterApi.js',
  'js/details.js',
  'js/favourites.js',
  'js/filters.js',
  'js/format.js',
  'js/geo.js',
  'js/lastVisit.js',
  'js/list.js',
  'js/pushTest.js',
  'js/map.js',
  'js/route.js',
  'js/saved.js',
  'js/sheet.js',
  'js/storage.js',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'vendor/leaflet/images/layers.png',
  'vendor/leaflet/images/layers-2x.png',
  'vendor/markercluster/leaflet.markercluster.js',
  'vendor/markercluster/MarkerCluster.css',
  'icons/icon-192.png',
  'icons/logo.png',
  'icons/skolli-touch-icon-180.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Push notifications. The server sends JSON { title, body, url, tag }; the
// same tag never shows twice. iOS requires a visible notification per push.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() ?? '' };
  }
  event.waitUntil(self.registration.showNotification(data.title || 'Skolli', {
    body: data.body || '',
    icon: 'icons/icon-192.png',
    tag: data.tag || undefined,
    data: { url: data.url || './' },
  }));
});

// A tap opens the notification's link (e.g. ?find=<id>) in Skolli: the open
// window if there is one, else a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const [win] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (win) {
      await win.focus();
      if (win.url !== url) await win.navigate(url).catch(() => self.clients.openWindow(url));
      return;
    }
    await self.clients.openWindow(url);
  })());
});

// Stale-while-revalidate for our own files: answer from the cache at once and
// refresh the cache in the background, so a new deploy shows up on next launch.
// The page itself is network-first, and icons (except the top-bar logo) and
// the manifest are never answered from the cache: iOS reads them when adding
// the app to the home screen, and a stale copy there would give the phone the
// old icon.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if ((url.pathname.includes('/icons/') && !url.pathname.endsWith('/logo.png')) || url.pathname.endsWith('.webmanifest')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch('index.html')
        .then(async (res) => {
          if (res.ok) await caches.open(CACHE).then((c) => c.put('index.html', res.clone()));
          return res;
        })
        .catch(async () => (await caches.match('index.html')) ?? new Response('Offline', { status: 503, statusText: 'Offline' })),
    );
    return;
  }

  const key = url.pathname.replace(/^\//, '') || 'index.html';
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(key, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(key, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      return (await network) ?? new Response('Offline', { status: 503, statusText: 'Offline' });
    }),
  );
});
