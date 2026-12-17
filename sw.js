// лічильник непрочитаних: +1 на кожен пуш, обнуляється, коли застосунок відкрито (див. app.js)
async function bump() { const c = await caches.open('badge'), r = await c.match('/__badge'), n = (r ? parseInt(await r.text(), 10) : 0) || 0; await c.put('/__badge', new Response(String(n + 1))); return n + 1; }
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'Світло Комфорт', { body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag || undefined, data: { url: d.url || '/' } });
    try { const n = await bump(); if (self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(n); } catch (_) {}
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  if (e.action === 'refuel') { // кнопка «Заправлено» у пуші: відмічаємо без відкриття застосунку
    e.waitUntil((async () => { let ok = false; try { const r = await fetch('/api/refuel', { method: 'POST', credentials: 'same-origin' }); ok = r.ok; } catch (_) {}
      if (ok) await self.registration.showNotification('✅ Генератор заправлено', { body: 'Відлік до наступної заправки почато.', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'fuel-done', data: { url: '/' } });
      else { const l = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); if (l.length && 'focus' in l[0]) return l[0].focus(); return self.clients.openWindow('/'); } })());
    return;
  }
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { for (const c of l) if ('focus' in c) return c.focus(); return self.clients.openWindow((e.notification.data && e.notification.data.url) || '/'); }));
});
