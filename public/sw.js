// App shell cache + web push. Business data is never cached: it always comes live from the database.
const CACHE = 'laundry-__VERSION__'
const FILES = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', /*FILES*/]
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())) })
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())) })
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request).catch(() => caches.match('/'))); return }
  if (u.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(n => { if (n.ok) { const c = n.clone(); caches.open(CACHE).then(x => x.put(e.request, c)) } return n })))
  else e.respondWith(fetch(e.request).catch(() => caches.match(e.request)))
})
self.addEventListener('push', e => { let d = {}; try { d = e.data.json() } catch { /* empty push */ } e.waitUntil(self.registration.showNotification(d.title || '', { body: d.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag, data: { url: d.url || '/' } })) })
self.addEventListener('notificationclick', e => { e.notification.close(); const url = e.notification.data?.url || '/'; e.waitUntil(self.clients.matchAll({ type: 'window' }).then(w => w.length ? w[0].focus().then(c => c.navigate(url)) : self.clients.openWindow(url))) })
