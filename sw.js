// Service worker: makes the app work offline.
// App files: cache-first. Deck files: network-first (so new cards appear when online), but if the
// network is slow (e.g. weak phone signal) the saved copy is used after 1.5 s (new cards then show next time).
// Bump VERSION whenever index.html / app.js / style.css change.
const VERSION = 'v2';
const CACHE = 'flashcards-' + VERSION;
const APP_FILES = ['./', 'index.html', 'app.js', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const NETWORK_TIMEOUT_MS = 1500;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(APP_FILES);
    // Pre-cache every deck so the app works offline from the first visit.
    try {
      const files = await (await fetch('decks/manifest.json', { cache: 'no-cache' })).json();
      await c.addAll(['decks/manifest.json', ...files.map(f => 'decks/' + encodeURIComponent(f))]);
    } catch (err) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;

  // Opening the app (incl. from the iPhone home screen): always answer with the saved app page.
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = (await c.match(req, { ignoreSearch: true })) || (await c.match('index.html')) || (await c.match('./'));
      if (hit) return hit;
      try { return await fetch(req); } catch { return Response.error(); }
    })());
    return;
  }

  if (url.pathname.includes('/decks/')) {
    // Start the network request now; it refreshes the saved copy whenever it succeeds, even if slow.
    const network = fetch(req, { cache: 'no-cache' }).then(async (r) => {
      if (r.ok) await (await caches.open(CACHE)).put(req, r.clone());
      return r;
    });
    e.waitUntil(network.catch(() => {}));
    e.respondWith((async () => {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (!cached) { try { return await network; } catch { return Response.error(); } }
      const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS));
      try {
        const r = await Promise.race([network, timeout]);
        return r && r.ok ? r : cached;
      } catch { return cached; }
    })());
    return;
  }

  e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req)));
});
