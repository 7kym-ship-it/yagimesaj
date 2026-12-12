// YagiMesaj bildirim şifrelemesi (Web Push standardı, tarayıcının kendi kripto aracıyla)
//  • VAPID (RFC 8292): bildirimi "bu aboneliğe izinli biri gönderiyor" diye imzalar.
//  • aes128gcm (RFC 8291 + 8188): bildirimin içini sadece alıcı telefon açabilsin diye şifreler.
// Apple/Google/aracı sadece kilitli zarfı görür.

const ab = globalThis.crypto.subtle
const yazi = new TextEncoder()

export function b64u(bayt) {
  const u = bayt instanceof Uint8Array ? bayt : new Uint8Array(bayt)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function b64uCoz(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/')
  const ham = atob(s + '==='.slice((s.length + 3) % 4))
  const u = new Uint8Array(ham.length)
  for (let i = 0; i < ham.length; i++) u[i] = ham.charCodeAt(i)
  return u
}
const birlestir = (...p) => {
  const u = new Uint8Array(p.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of p) { u.set(x, i); i += x.length }
  return u
}

// Kendi VAPID anahtar çiftimiz. Açık yarısı aboneliğe, tamamı (şifreli kanaldan) arkadaşlara verilir.
export async function vapidOlustur() {
  const k = await ab.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await ab.exportKey('jwk', k.privateKey)
  const acik = new Uint8Array(await ab.exportKey('raw', k.publicKey))
  return { d: jwk.d, x: jwk.x, y: jwk.y, acik: b64u(acik) }
}

export function vapidAcik(v) {
  return birlestir(new Uint8Array([4]), b64uCoz(v.x), b64uCoz(v.y))
}

export async function vapidYetki(adres, v, sure = 12 * 3600) {
  const anahtar = await ab.importKey('jwk', { kty: 'EC', crv: 'P-256', d: v.d, x: v.x, y: v.y, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const bas = b64u(yazi.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const govde = b64u(yazi.encode(JSON.stringify({
    aud: new URL(adres).origin,
    exp: Math.floor(Date.now() / 1000) + sure,
    sub: 'https://7kym-ship-it.github.io/yagimesaj/',
  })))
  const imza = await ab.sign({ name: 'ECDSA', hash: 'SHA-256' }, anahtar, yazi.encode(`${bas}.${govde}`))
  return `vapid t=${bas}.${govde}.${b64u(imza)}, k=${b64u(vapidAcik(v))}`
}

async function hkdf(tuz, ham, bilgi, uzunluk) {
  const k = await ab.importKey('raw', ham, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await ab.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: tuz, info: bilgi }, k, uzunluk * 8))
}

// metin → alıcının p256dh/auth anahtarlarıyla aes128gcm zarfı (Uint8Array)
export async function pushSifrele(p256dh, auth, metin) {
  const uaAcik = b64uCoz(p256dh)
  const yetkiSirri = b64uCoz(auth)
  if (uaAcik.length !== 65 || yetkiSirri.length < 16) throw new Error('bozuk abonelik anahtarı')

  const gecici = await ab.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const asAcik = new Uint8Array(await ab.exportKey('raw', gecici.publicKey))
  const uaAnahtar = await ab.importKey('raw', uaAcik, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ortak = new Uint8Array(await ab.deriveBits({ name: 'ECDH', public: uaAnahtar }, gecici.privateKey, 256))

  const ikm = await hkdf(yetkiSirri, ortak, birlestir(yazi.encode('WebPush: info\0'), uaAcik, asAcik), 32)
  const tuz = globalThis.crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(tuz, ikm, yazi.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(tuz, ikm, yazi.encode('Content-Encoding: nonce\0'), 12)

  const duz = birlestir(yazi.encode(metin), new Uint8Array([2]))   // 2 = son kayıt
  const aes = await ab.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const sifreli = new Uint8Array(await ab.encrypt({ name: 'AES-GCM', iv: nonce }, aes, duz))

  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096)
  return birlestir(tuz, rs, new Uint8Array([65]), asAcik, sifreli)
}
