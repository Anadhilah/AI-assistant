self.addEventListener('push', event => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { body: event.data?.text() ?? '' }
  }

  const title = payload.title || 'IAC Report Assistant'
  const options = {
    body: payload.body || 'You have an event update.',
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    data: { url: payload.url || '/events' },
    tag: payload.tag || undefined,
    renotify: false,
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/events', self.location.origin)
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
    for (const client of windowClients) {
      if (new URL(client.url).origin !== target.origin) continue
      if ('navigate' in client) void client.navigate(target.href)
      return client.focus()
    }
    return self.clients.openWindow(target.href)
  }))
})
