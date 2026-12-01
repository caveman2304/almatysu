// Service worker: оболочка приложения открывается без сети, данные никогда не кэшируются.
const CACHE = 'almatysu-shell-v3'
// shortcut: список файлов оболочки ведётся вручную; новый файл в web/js нужно добавить сюда.
const SHELL = ["/", "/css/app.css", "/favicon.svg", "/js/api.js", "/js/charts.js", "/js/geomap.js", "/js/main.js", "/js/scene.js", "/js/ui.js", "/js/underground.js", "/js/views/admin.js", "/js/views/alarms.js", "/js/views/balance.js", "/js/views/billing.js", "/js/views/building.js", "/js/views/complex.js", "/js/views/home.js", "/js/views/login.js", "/js/views/meters.js", "/js/views/module.js", "/js/views/settings.js", "/js/views/stats.js", "/js/views/underground.js"]

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  // /api не трогаем: данные и сессия всегда с сервера, чтобы изменения админа были видны сразу.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  // Сначала сеть, чтобы после обновления сайта не оставался старый код; кэш только на случай отсутствия связи.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()))
        return res
      })
      .catch(() => caches.match(e.request).then((hit) => hit ?? (e.request.mode === 'navigate' ? caches.match('/') : Response.error()))),
  )
})
