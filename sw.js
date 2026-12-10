// Офлайн-кэш оболочки приложения. Данные идут напрямую в Apps Script.
const C = 'defects-v20';
const FILES = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png',
  './plans/A-1.jpg', './plans/A-2.jpg', './plans/B.jpg', './plans/C.jpg'];  // планы вилл — для работы без сети
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // сначала сеть (чтобы обновления доходили), без сети — из кэша
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});

// Push-уведомления (Firebase Cloud Messaging шлёт data-сообщение: title, body, url)
self.addEventListener('push', e => {
  let p = {}; try { p = e.data ? e.data.json() : {}; } catch (x) {}
  const d = p.data || p;
  e.waitUntil(self.registration.showNotification(d.title || 'Дефекты объектов', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || undefined, data: { url: d.url || './' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => x.url.indexOf(self.registration.scope) === 0);
    if (w) { w.postMessage({ open: url }); return w.focus(); }
    return clients.openWindow(url);
  }));
});
