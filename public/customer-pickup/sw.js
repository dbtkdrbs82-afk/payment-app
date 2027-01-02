self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('push', e => {
  try {
    const d=e.data.json()
    if(typeof d.title!=='string'||typeof d.body!=='string'||!/^nxg-pickup-\d+$/.test(d.tag)||!/^\/customer-pickup\/status\.html#(?:[A-Z0-9]+|NXGEVTALLOC-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[a-f0-9]{64}$/.test(d.url)) return
    e.waitUntil(self.registration.showNotification(d.title,{body:d.body,tag:d.tag,renotify:d.url.startsWith('/customer-pickup/status.html#NXGEVTALLOC-'),data:{url:d.url},vibrate:[300,100,300]}))
  } catch { /* ignore malformed payload */ }
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url=e.notification.data?.url
  if(typeof url==='string'&&/^\/customer-pickup\/status\.html#(?:[A-Z0-9]+|NXGEVTALLOC-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[a-f0-9]{64}$/.test(url)) e.waitUntil(self.clients.openWindow(url))
})
