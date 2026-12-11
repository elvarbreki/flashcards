// Service worker: makes the app work offline.
// App files: cache-first. Deck files: network-first (so new cards appear when online), cache fallback offline.
// Bump VERSION whenever index.html / app.js / style.css change.
const VERSION = 'v1';
const CACHE = 'flashcards-' + VERSION;
const APP_FILES = ['./', 'index.html', 'app.js', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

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
    self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/decks/')) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const r = await fetch(e.request, { cache: 'no-cache' });
        if (r.ok) c.put(e.request, r.clone());
        return r;
      } catch { return (await c.match(e.request, { ignoreSearch: true })) || Response.error(); }
    })());
  } else {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
  }
});
