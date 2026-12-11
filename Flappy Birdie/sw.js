// The old Construct 2 build registered a caching service worker at this path.
// This replacement deletes that offline cache and unregisters itself, so anyone
// who played the old version gets the new game instead of a stale cached copy.
// The new game does not register a service worker; this file only cleans up.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const prefix = 'c2offline-' + self.registration.scope;
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(prefix)).map((k) => caches.delete(k)));
    await self.registration.unregister();
    const windows = await self.clients.matchAll({ type: 'window' });
    windows.forEach((client) => client.navigate(client.url));
  })());
});
