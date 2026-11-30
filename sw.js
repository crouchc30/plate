/* Offline cache. Bump CACHE whenever you edit a file, or the phone will keep
   serving the old version. */
const CACHE = 'plate-v6';
const ASSETS = ['./','./index.html','./styles.css','./foods.js','./menu.js',
                './app.js','./menu.json','./manifest.json','./icons/icon-180.png',
                './icons/icon-192.png','./icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* Network first so edits show up, cache as the offline fallback. */
self.addEventListener('fetch', e => {
  if(e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then(r => { const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
