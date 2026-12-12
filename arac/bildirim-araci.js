// YagiMesaj bildirim aracısı (Cloudflare Worker)
// Görevi: telefondan gelen, zaten ŞİFRELİ olan bildirim zarfını Apple/Google/Mozilla'nın
// bildirim servisine iletmek. Tarayıcılar bu servislere doğrudan istek atamadığı için gerekli.
// Hiçbir şey saklamaz, mesaj içeriğini göremez (zarf alıcının telefonuna göre şifreli).

const IZINLI_KOKENLER = ['https://7kym-ship-it.github.io']
const IZINLI_SUNUCULAR = [
  /^fcm\.googleapis\.com$/,                 // Android / Chrome
  /^web\.push\.apple\.com$/,                // iPhone / Safari
  /\.push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /\.notify\.windows\.com$/,                // Edge
]
const AZAMI_GOVDE = 4096

function cevap(govde, durum, koken) {
  return new Response(durum === 204 ? null : JSON.stringify(govde), {
    status: durum,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': koken,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    },
  })
}

function b64coz(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/')
  const ham = atob(s + '==='.slice((s.length + 3) % 4))
  const u = new Uint8Array(ham.length)
  for (let i = 0; i < ham.length; i++) u[i] = ham.charCodeAt(i)
  return u
}

export default {
  async fetch(istek) {
    const gelen = istek.headers.get('Origin') || ''
    const koken = IZINLI_KOKENLER.includes(gelen) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(gelen) ? gelen : IZINLI_KOKENLER[0]

    if (istek.method === 'OPTIONS') return cevap(null, 204, koken)
    if (istek.method === 'GET') return cevap({ ad: 'yagimesaj-bildirim', calisiyor: true }, 200, koken)
    if (istek.method !== 'POST') return cevap({ hata: 'yontem' }, 405, koken)

    let v
    try { v = await istek.json() } catch { return cevap({ hata: 'json' }, 400, koken) }
    const { adres, yetki, govde } = v || {}
    const ttl = Math.max(0, Math.min(Number(v.ttl) || 86400, 2419200))
    const aciliyet = ['very-low', 'low', 'normal', 'high'].includes(v.aciliyet) ? v.aciliyet : 'high'

    let url
    try { url = new URL(adres) } catch { return cevap({ hata: 'adres' }, 400, koken) }
    if (url.protocol !== 'https:' || !IZINLI_SUNUCULAR.some((r) => r.test(url.hostname))) {
      return cevap({ hata: 'izinsiz sunucu' }, 400, koken)
    }
    if (typeof yetki !== 'string' || !/^vapid t=[\w.-]+, k=[\w-]+$/.test(yetki)) return cevap({ hata: 'yetki' }, 400, koken)
    if (typeof govde !== 'string') return cevap({ hata: 'govde' }, 400, koken)
    let bayt
    try { bayt = b64coz(govde) } catch { return cevap({ hata: 'govde' }, 400, koken) }
    if (bayt.length > AZAMI_GOVDE) return cevap({ hata: 'cok buyuk' }, 413, koken)

    try {
      const r = await fetch(url.toString(), {
        method: 'POST',
        headers: {
          'Authorization': yetki,
          'TTL': String(ttl),
          'Urgency': aciliyet,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
        },
        body: bayt,
      })
      return cevap({ durum: r.status }, 200, koken)
    } catch (h) {
      return cevap({ hata: 'iletilemedi' }, 502, koken)
    }
  },
}
