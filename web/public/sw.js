/* Mizu service worker: offline app shell + Web Push reminders. */
const CACHE = 'mizu-v9'; // v9: the Roof hat icon (?v=4). v8: the manifest moved to /kakihome.webmanifest, all dark. v7: drop the manifest cached since 2.0.0 (blue theme_color), now served network first. v6: the offline screen (/offline.html). v5: KakiHome 2.0.0 (new index.html with the splash). v4: drop Vite dev-server modules (/src, /@vite …) that older workers cached on localhost
const OFFLINE = '/offline.html';
const SHELL = ['/', OFFLINE, '/kakihome.webmanifest', '/icons/icon-192.png?v=4', '/icons/apple-touch-icon.png?v=4'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Vite dev-server files (source modules, its client, pre-bundled deps, the device frame) change on every edit and
  // never exist in a build. Leave them to the network, or a worker left over from a build on the same localhost port
  // serves stale modules and the app can't even start to unregister it (reminders.ts does that in dev).
  if (/^\/(src|@vite|@id|@fs|@react-refresh|node_modules|dev)\//.test(url.pathname) || url.pathname === '/@react-refresh') return;
  if (url.pathname === '/version.json') return; // the update check must always see the live server's build
  if (url.searchParams.has('import') || url.searchParams.has('t')) return; // Vite-rewritten files, e.g. /package.json?import

  // The manifest: network first. iOS reads it when the app is added to the Home Screen and keeps its theme_color as
  // the status bar colour, so a cached copy froze an old colour into every new install. Cached only for offline use.
  if (url.pathname.endsWith('.webmanifest')) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || Response.error()),
    );
    return;
  }

  // Pages: network first so updates show up. When the server can't be reached (no network, or a proxy answering
  // 5xx because KakiHome is down), fall back to the cached app, and failing that to the offline screen.
  if (req.mode === 'navigate') {
    const isOffline = url.pathname === OFFLINE;
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.status >= 500) throw new Error(`server ${res.status}`);
          // Only a good copy of the app goes in the cache: never the offline screen or an error page.
          if (res.ok && !isOffline) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(async () => (!isOffline && (await caches.match('/'))) || (await caches.match(OFFLINE)) || Response.error()),
    );
    return;
  }

  // Static assets (hashed by Vite): cache first.
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          // Never keep an HTML fallback page under an asset's URL (e.g. an icon the server couldn't read).
          if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { body: e.data && e.data.text() };
  }
  const title = data.title || 'Mizu is thirsty 💧';
  e.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'Time for a sip!',
      icon: '/icons/icon-192.png?v=4',
      badge: '/icons/icon-192.png?v=4',
      tag: data.tag || 'mizu-reminder',
      renotify: true,
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('focus' in w) return w.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
