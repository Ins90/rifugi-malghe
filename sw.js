'use strict';
// App and places work offline. Map tiles are left alone: the tile servers forbid bulk storage.
const CACHE = 'montagna-1';
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/';
const FILE = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'dati/posti.json', 'icone/icona-192.png', LEAFLET + 'leaflet.css', LEAFLET + 'leaflet.js'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('montagna-') && n !== CACHE).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const { request: r } = e;
  if (r.method !== 'GET') return;
  if (r.url.startsWith(LEAFLET)) {
    e.respondWith(caches.match(r).then(c => c || fetch(r)));
  } else if (r.url.startsWith(self.registration.scope)) {
    e.respondWith(fetch(r).then(async res => {
      if (res.ok) { const copia = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(r, copia))); }
      return res;
    }).catch(async () => (await caches.match(r)) || (r.mode === 'navigate' && await caches.match('./')) || Response.error()));
  }
});
