// Push alerts (owner, 2026-12-02): a new Ready (PM to check), a new warning on a job, or a job waiting for QA's line
// clearance reaches the phone / tablet even with the app closed or the screen off - sent by the server, shown here.
// Only alerts: no caching, the app always loads fresh from the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// iPhone / iPad (and Safari on a Mac) must show a notification for every push, or Apple stops sending them.
const MUST_SHOW = /iPhone|iPad|iPod/.test(self.navigator.userAgent)
  || (/Macintosh/.test(self.navigator.userAgent) && /Safari/.test(self.navigator.userAgent) && !/Chrome|Edg/.test(self.navigator.userAgent));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'Supreme Art', body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = wins.filter(w => w.visibilityState === 'visible');
    // The app open on the screen: it shows its own card + chime (and marks the alert seen).
    open.forEach(w => w.postMessage({ type: 'sa-push', alert: d }));
    if (open.length && !MUST_SHOW) return;
    await self.registration.showNotification(d.title || 'Supreme Art', {
      body: d.body || '', tag: d.tag || undefined, icon: '/icon-192.png', badge: '/icon-192.png',
      data: { tag: d.tag || '', url: '/?noti=' + encodeURIComponent(d.tag || '') },
    });
  })());
});

// A tap: back to the app (an open window if there is one) at that job.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification.data || {};
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      try { await w.focus(); w.postMessage({ type: 'sa-open', tag: data.tag || '' }); return; } catch (x) { /* next */ }
    }
    await self.clients.openWindow(data.url || '/');
  })());
});
