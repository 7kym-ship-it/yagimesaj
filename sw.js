// YagiMesaj arka plan çalışanı: uygulama internetsiz de açılsın.
// Önce ağdan dener (güncel sürüm gelsin), olmazsa kayıtlı kopyayı verir.
const ONBELLEK = 'yagimesaj-0.1.1'
const DOSYALAR = [
  './', 'index.html', 'app.js', 'manifest.webmanifest',
  'lib/nostr.js', 'lib/qrcode.min.js', 'lib/jsqr.min.js',
  'ikon/ikon-192.png', 'ikon/ikon-512.png', 'ikon/apple-touch-icon.png',
]

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(ONBELLEK).then((c) => c.addAll(DOSYALAR)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((adlar) => Promise.all(adlar.filter((a) => a !== ONBELLEK).map((a) => caches.delete(a))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const istek = e.request
  if (istek.method !== 'GET' || new URL(istek.url).origin !== location.origin) return
  e.respondWith((async () => {
    const zaman = new Promise((r) => setTimeout(() => r(null), 3500))
    try {
      const yanit = await Promise.race([fetch(istek), zaman])
      if (yanit && yanit.ok) {
        const kopya = yanit.clone()
        caches.open(ONBELLEK).then((c) => c.put(istek, kopya))
        return yanit
      }
    } catch {}
    const kayitli = await caches.match(istek, { ignoreSearch: true })
    if (kayitli) return kayitli
    if (istek.mode === 'navigate') return caches.match('index.html')
    return Response.error()
  })())
})
