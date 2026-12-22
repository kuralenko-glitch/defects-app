// Оболочка приложения открывается из памяти телефона сразу, без ожидания сети; обновление приходит фоном.
// Данные: неотправленные изменения лежат в IndexedDB (очередь q); когда появляется связь, Android досылает их и при закрытом приложении.
const C = 'defects-v27', CP = 'defects-plans-1'; // C менять при каждом выпуске; CP — только если изменились картинки планов
const API_URL = "https://script.google.com/macros/s/AKfycbz6fPa43GKA3p-rnbar5WzQa2ulKbfS0eB6Hfbe7Mn9S_VAXk_jkUQMqmex7GgTqhEV/exec";
const SHELL = ['./index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const PLANS = ['./plans/A-1.jpg', './plans/A-2.jpg', './plans/B.jpg', './plans/C.jpg'];  // планы вилл — для работы без сети
// обязательна только оболочка (мимо HTTP-кэша, чтобы не сохранить старую); планы догружаются отдельно и установку не срывают
self.addEventListener('install', e => e.waitUntil(
  caches.open(C).then(c => c.addAll(SHELL.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const cp = await caches.open(CP);
  for (const f of PLANS) if (!(await cp.match(f))) { const old = await caches.match(f); if (old) await cp.put(f, old); }
  for (const k of await caches.keys()) if (k !== C && k !== CP) await caches.delete(k);
  await self.clients.claim();
})()));
async function plans_() {
  const cp = await caches.open(CP);
  for (const f of PLANS) if (!(await cp.match(f))) await cp.add(f).catch(() => {});
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    const page = new URL('./index.html', self.registration.scope).href, root = new URL('./', self.registration.scope).href;
    if (u.origin + u.pathname !== page && u.origin + u.pathname !== root) return;
    e.respondWith(caches.match(page).then(r => r || fetch(e.request)));
    // на случай, если при установке сохранилась не самая свежая страница
    const stop = new AbortController(); setTimeout(() => stop.abort(), 10000);
    e.waitUntil(fetch(page, { cache: 'no-cache', signal: stop.signal }).then(r => r.ok && !r.redirected ? caches.open(C).then(c => c.put(page, r)) : 0).catch(() => {}));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
self.addEventListener('message', e => { if (e.data === 'plans') e.waitUntil(plans_()); if (e.data === 'retry' && cur_) cur_.abort(); }); // retry: сеть сменилась, зависшую отправку обрываем

// Досылка очереди без открытого приложения (Background Sync, есть в Chrome на Android)
const openDb_ = () => new Promise((ok, no) => { const r = indexedDB.open('defects', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('q', { keyPath: 'k' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ask_ = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let cur_ = null;
async function send_() {
  const db = await openDb_();
  try {
    for (;;) {
      const x = db.transaction(['kv', 'q']), [auth, all] = await Promise.all([ask_(x.objectStore('kv').get('auth')), ask_(x.objectStore('q').getAll())]);
      if (!auth || !all.length) return;
      let n = 0, sz = 0; while (n < all.length && n < 5) { sz += JSON.stringify(all[n]).length; if (n && sz > 1500000) break; n++; }
      const ops = all.slice(0, n), ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 45000 + sz / 10); cur_ = ctl;
      let j;
      try { j = await (await fetch(API_URL, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'ops', auth, ops }) })).json(); }
      finally { clearTimeout(tm); cur_ = null; }
      if (!j.ok) throw new Error(j.error || 'error');
      const sent = ops.map(o => o.k);
      await new Promise((ok, no) => { const w = db.transaction(['kv', 'q'], 'readwrite');
        w.objectStore('kv').put({ villas: j.data.villas, defects: j.data.defects, acc: j.data.acc, design: j.data.design || [], replies: j.data.replies || [] }, 'base'); sent.forEach(k => w.objectStore('q').delete(k));
        w.oncomplete = ok; w.onerror = w.onabort = () => no(w.error); });
      (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).forEach(c => c.postMessage({ sent, data: j.data }));
    }
  } finally { db.close(); }
}
self.addEventListener('sync', e => { if (e.tag === 'send') e.waitUntil(self.navigator.locks ? self.navigator.locks.request('defects-send', send_) : send_()); });

// Push-уведомления (Firebase Cloud Messaging шлёт data-сообщение: title, body, url)
self.addEventListener('push', e => {
  let p = {}; try { p = e.data ? e.data.json() : {}; } catch (x) {}
  const d = p.data || p;
  e.waitUntil(self.registration.showNotification(d.title || 'Redwood Site', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || './' }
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
