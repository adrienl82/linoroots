// Service worker Linoroots : l'application fonctionne hors ligne une fois ouverte.
// Les données (IndexedDB) ne passent pas par ici ; seuls les fichiers de l'application sont mis en cache.
const CACHE = 'linoroots-v2'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './favicon.svg', './manifest.webmanifest'])))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  // uniquement les fichiers de l'application (pas le relais de recherche, ni les autres sites)
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/ext/')) return
  // test de présence du serveur : toujours le réseau, jamais le cache
  if (url.searchParams.has('__ping')) return

  // pages : réseau d'abord (nouvelle version), sinon la copie en cache
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('./index.html', copy))
          return res
        })
        .catch(() => caches.match('./index.html')),
    )
    return
  }

  // fichiers versionnés (assets/…) : le cache suffit
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit ?? fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })),
    )
    return
  }

  // le reste : cache immédiat, mis à jour en arrière-plan
  event.respondWith(
    caches.match(req).then((hit) => {
      const update = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      }).catch(() => hit)
      return hit ?? update
    }),
  )
})
