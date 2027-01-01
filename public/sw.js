// Service worker: de app zelf (de "schil") start uit het geheugen van het toestel, zonder op het netwerk te wachten.
// De server vult bij __BUILD__ een kenmerk van alle app-bestanden in. Verandert er iets, dan ziet de browser een nieuwe
// sw.js, haalt hij de hele schil in één keer op en stapt hij daarna pas over. Oude en nieuwe bestanden lopen nooit door elkaar.
// API-verkeer gaat hier altijd langs; de gegevens bij slecht bereik regelt apiSaved in lib.js.
const PREFIX = 'mijn-spullen-shell-';
const CACHE = PREFIX + '__BUILD__';
const SHELL = ['/', '/style.css', '/theme.js', '/app.js', '/lib.js', '/overlay.js', '/offline.js', '/nfc.js', '/qr.js', '/vendor/qrcode.js', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const page = e.request.mode === 'navigate' && !/\.\w+$/.test(url.pathname);
  e.respondWith(caches.open(CACHE).then((c) => c.match(page ? '/' : e.request)).catch(() => null).then((m) => m || fetch(e.request)));
});
