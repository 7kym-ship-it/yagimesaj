// YagiMesaj arka plan çalışanı: uygulama internetsiz de açılsın, kapalıyken bildirim göstersin.
// Önce ağdan dener (güncel sürüm gelsin), olmazsa kayıtlı kopyayı verir.
const ONBELLEK = 'yagimesaj-0.6.2'
const DOSYALAR = [
  './', 'index.html', 'app.js', 'bildirim.js', 'manifest.webmanifest',
  'lib/nostr.js', 'lib/qrcode.min.js', 'lib/jsqr.min.js',
  'ikon/ikon-192.png', 'ikon/ikon-512.png', 'ikon/apple-touch-icon.png', 'ikon/rozet-96.png',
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
      // 'no-cache': tarayıcının 10 dakikalık önbelleğini atla, sunucuya sor (değişmediyse hızlı 304 döner)
      const yanit = await Promise.race([fetch(istek.url, { cache: 'no-cache', credentials: 'same-origin' }), zaman])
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

// ───────────── Bildirimler ─────────────
// İçerik telefona şifreli gelir; tarayıcı çözer, biz sadece gösteririz.
const IOS = /iphone|ipad|ipod/i.test(self.navigator.userAgent) ||
  (/macintosh/i.test(self.navigator.userAgent) && self.navigator.maxTouchPoints > 1)

self.addEventListener('push', (e) => {
  let v = {}
  try { v = e.data ? e.data.json() : {} } catch {}
  const pk = typeof v.pk === 'string' && /^[0-9a-f]{64}$/.test(v.pk) ? v.pk : ''
  const ad = typeof v.ad === 'string' && v.ad.trim() ? v.ad.slice(0, 40) : 'YagiMesaj'
  const metin = typeof v.metin === 'string' && v.metin ? v.metin.slice(0, 200) : 'Yeni mesaj'
  e.waitUntil((async () => {
    // Uygulama zaten önündeyse ve o sohbet açıksa rahatsız etme (iPhone her bildirimi göstermemizi şart koşar)
    if (!IOS && pk) {
      const pencereler = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (pencereler.some((c) => c.visibilityState === 'visible' && c.focused)) return
    }
    const etiket = pk || 'yagimesaj'
    const eski = (await self.registration.getNotifications({ tag: etiket }))[0]
    const sayi = ((eski && eski.data && eski.data.sayi) || 0) + 1
    const arama = /^(📞|📹)/.test(metin)
    await self.registration.showNotification(arama ? ad : sayi > 1 ? `${ad} (${sayi} mesaj)` : ad, {
      body: metin,
      tag: arama ? 'arama-' + etiket : etiket,
      renotify: true,
      requireInteraction: arama,
      icon: 'ikon/ikon-192.png',
      badge: 'ikon/rozet-96.png',
      data: { pk, sayi },
    })
  })())
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const pk = (e.notification.data && e.notification.data.pk) || ''
  e.waitUntil((async () => {
    const pencereler = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of pencereler) {
      if (new URL(c.url).pathname.startsWith(new URL(self.registration.scope).pathname)) {
        await c.focus()
        if (pk) c.postMessage({ tip: 'sohbetAc', pk })
        return
      }
    }
    await self.clients.openWindow(new URL(pk ? `./#sohbet=${pk}` : './', self.registration.scope).href)
  })())
})
