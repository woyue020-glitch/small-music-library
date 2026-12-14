'use strict';
// App-shell cache only. Platform players and /api/ always go to the network;
// no audio, cookies or share payloads are cached.
const CACHE = 'inori-music-v7';
const SHELL = ['/', '/index.html', '/app.js?v=7', '/parser.js?v=7',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || u.pathname.startsWith('/api/')) return;
  // Network-first so updates land immediately; cache is the offline fallback.
  // ignoreSearch lets share-target URLs (/?title=…&text=…&url=…) open offline too.
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok && !u.search) {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })
      .then(hit => hit || caches.match('/index.html')))
  );
});
