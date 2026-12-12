import ece from 'http_ece'
import crypto from 'node:crypto'
import { pushSifrele, vapidOlustur, vapidYetki, b64u, b64uCoz } from '../yagimesaj/bildirim.js'
let hata = 0; const k = (ad, c, ek='') => { console.log((c ? 'GEÇTİ ' : 'KALDI ') + ad, ek); if (!c) hata++ }
// sahte "telefon" aboneliği
const ua = crypto.createECDH('prime256v1'); ua.generateKeys()
const auth = crypto.randomBytes(16)
for (const metin of ['{"ad":"Elif","metin":"selam 👋 nasılsın"}', 'x'.repeat(3000), '']) {
  const zarf = await pushSifrele(b64u(ua.getPublicKey()), b64u(auth), metin)
  const acik = ece.decrypt(Buffer.from(zarf), { version: 'aes128gcm', privateKey: ua, authSecret: auth })
  k(`şifre çözülüyor (${metin.length} karakter)`, acik.toString() === metin, `zarf ${zarf.length} bayt`)
}
const z1 = await pushSifrele(b64u(ua.getPublicKey()), b64u(auth), 'aynı'), z2 = await pushSifrele(b64u(ua.getPublicKey()), b64u(auth), 'aynı')
k('aynı metin her seferinde farklı zarf', b64u(z1) !== b64u(z2))
const baska = crypto.createECDH('prime256v1'); baska.generateKeys()
let acilmadi = false; try { ece.decrypt(Buffer.from(z1), { version: 'aes128gcm', privateKey: baska, authSecret: auth }) } catch { acilmadi = true }
k('başka telefon açamıyor', acilmadi)
// VAPID
const v = await vapidOlustur()
const y = await vapidYetki('https://web.push.apple.com/QXabc', v)
const [, t, kk] = y.match(/^vapid t=([\w.-]+), k=([\w-]+)$/)
const [h, g, imza] = t.split('.')
const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: v.x, y: v.y }, format: 'jwk' })
k('VAPID imzası doğrulanıyor', crypto.verify('sha256', Buffer.from(`${h}.${g}`), { key: pub, dsaEncoding: 'ieee-p1363' }, b64uCoz(imza)))
const govde = JSON.parse(Buffer.from(b64uCoz(g)).toString())
k('aud = push sunucusu kökeni', govde.aud === 'https://web.push.apple.com')
k('exp 24 saatten kısa', govde.exp - Date.now()/1000 < 86400 && govde.exp > Date.now()/1000)
k('k = 65 baytlık açık anahtar', b64uCoz(kk).length === 65 && kk === v.acik)
console.log(hata ? `SONUÇ: ${hata} KALDI` : 'SONUÇ: HEPSİ GEÇTİ')
