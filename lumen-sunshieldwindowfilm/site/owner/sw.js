// Runs on Blake's phone for the store desk: shows the alert when an order comes in, and opens the desk when he taps it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let m = {}; try { m = e.data.json(); } catch { /* an alert with nothing readable in it still has to show */ }
  e.waitUntil(self.registration.showNotification(m.title || 'New order', { body: m.body || 'Open the store desk to see it.', tag: m.tag || 'order', icon: '/assets/apple-touch-icon.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
    const desk = all.find((c) => new URL(c.url).pathname.startsWith('/owner'));
    if (desk) { desk.postMessage('orders'); return desk.focus(); }      // the page is open already: it goes to its orders and gets the new one
    return self.clients.openWindow('/owner/');
  }));
});
