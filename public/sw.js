// ============================================================
//  OPAL PRESS — SERVICE WORKER
//  Enables 100% offline use after first visit.
// ============================================================
//
//  ⚠️  CRITICAL — READ BEFORE EVERY DEPLOYMENT:
//  You MUST increment CACHE_NAME every time you publish an
//  update. If you forget, users will be stuck on old cached
//  files and will NOT see your changes.
//
//  Version history (update this log every time):
//  opal-press-v1  — Initial PWA release
//  opal-press-v2  — (your next update goes here)
//
// ============================================================
const CACHE_NAME = 'opal-press-v1';

// Files to cache on install.
// For Vite/CRA builds, JS/CSS filenames are hashed —
// the shell (index.html) is enough; the browser fetches
// hashed assets and they get cached automatically on first use
// via the fetch handler below.
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
];

// ── INSTALL: cache essential shell files ──────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()) // activate immediately
  );
});

// ── ACTIVATE: delete ALL old caches ──────────────────────
// This is what busts the cache when you increment CACHE_NAME.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => {
            console.log('[SW] Deleting old cache:', key);
            return caches.delete(key);
          })
      ))
      .then(() => self.clients.claim()) // take control immediately
  );
});

// ── FETCH: Cache-First strategy ───────────────────────────
// Returns cached response if available; otherwise fetches
// from network and caches the result for next time.
// Only caches same-origin requests — never caches third-party
// requests (there are none in this app, but safe by default).
self.addEventListener('fetch', event => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  // Only cache same-origin requests
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;

  event.respondWith(
    caches.match(event.request)
      .then(cached => {
        if (cached) return cached; // cache hit — return instantly

        // Cache miss — fetch from network, clone & store
        return fetch(event.request)
          .then(response => {
            // Only cache valid, non-opaque responses
            if (!response || response.status !== 200 || response.type !== 'basic') {
              return response;
            }
            const toCache = response.clone();
            caches.open(CACHE_NAME)
              .then(cache => cache.put(event.request, toCache));
            return response;
          })
          .catch(() => {
            // Network failed + no cache — return offline fallback
            // (the shell index.html is already cached from install)
            return caches.match('./index.html');
          });
      })
  );
});