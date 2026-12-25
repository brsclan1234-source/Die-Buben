/* Service Worker: Offline-Start der Oberfläche und Push-Benachrichtigungen.
   Strategie "Netz zuerst": Updates kommen sofort an, ohne Netz hilft der Cache. */
const CACHE = 'app-v1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'calendar.js', 'admin.js', 'config.js',
  'vendor/supabase.js', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'manifest').map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Daten von Supabase werden nie zwischengespeichert
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/manifest.json') && !url.search) {
    e.respondWith(caches.open('manifest').then(c => c.match(url.href)).then(r => r || fetch(e.request)));
    return;
  }
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : { title: 'Neuigkeit', body: '' };
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, icon: 'icons/icon-192.png', data: { url: d.url || '#news' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = new URL('./' + e.notification.data.url, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async list => {
    if (!list.length) return self.clients.openWindow(target);
    const win = list[0];
    await win.focus();
    return win.navigate(target).catch(() => self.clients.openWindow(target));
  }));
});
