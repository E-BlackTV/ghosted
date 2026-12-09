const CACHE = 'ghosted-offline-v2'

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/offline.html', '/offline.css', '/icons/icon-192.png'])))
  self.skipWaiting()
})

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith('ghosted-offline-') && key !== CACHE).map(key => caches.delete(key)),
    )),
  ]))
})

self.addEventListener('fetch', event => {
  if (event.request.mode === 'navigate' && new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')))
  }
  if (['/offline.css', '/icons/icon-192.png'].some(path => event.request.url === new URL(path, self.location.origin).href)) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)))
  }
})

self.addEventListener('push', event => {
  let payload = {}
  try { payload = event.data?.json() ?? {} } catch { /* Use the default title. */ }
  event.waitUntil(Promise.allSettled([
    self.registration.showNotification(payload.title || 'Ghosted', {
      body: payload.body || 'Du hast neue Ghosting-Punkte.',
      tag: payload.tag,
      icon: '/icons/icon-192.png',
    }),
    self.navigator.setAppBadge?.(1),
  ]))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const page = pages.find(client => new URL(client.url).origin === self.location.origin)
    if (page) {
      await page.focus()
      await page.navigate('/#verlauf')
    } else {
      await self.clients.openWindow('/#verlauf')
    }
  })())
})
