// Bildirim zinciri testi: B bildirimi açar → bilet şifreli kanaldan A'ya gider →
// A mesaj atınca aracıya B'nin telefonuna göre şifrelenmiş, B'nin VAPID'iyle imzalı zarf gider.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import crypto from 'node:crypto'
import ece from 'http_ece'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import * as nip59 from 'nostr-tools/nip59'
import { SimplePool } from 'nostr-tools/pool'

const ARACI = 'https://araci.test/'
const URL_ = `http://localhost:8080/?roleler=ws://localhost:7777&araci=${encodeURIComponent(ARACI)}`
let hata = 0
const kontrol = (ad, kosul, detay = '') => { console.log((kosul ? '  OK   ' : '  HATA ') + ad + (detay ? '  -> ' + detay : '')); if (!kosul) hata++ }
const bekle = (ms) => new Promise((r) => setTimeout(r, ms))
async function sartBekle(fn, ms = 10000) { const s = Date.now(); while (Date.now() - s < ms) { if (await fn()) return true; await bekle(150) } return false }
const b64u = (b) => Buffer.from(b).toString('base64url')

const t = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' })
const telefon = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'tr-TR' }
const hatalar = []

// Sahte bildirim aboneliği (gerçek tarayıcı Google'a bağlanamadığı için): anahtarları biz üretiyoruz ki zarfı açabilelim
function sahteAbonelik(ad) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys()
  const auth = crypto.randomBytes(16)
  return { ecdh, auth, endpoint: `https://fcm.googleapis.com/fcm/send/TEST-${ad}`, p256dh: b64u(ecdh.getPublicKey()), authB64: b64u(auth) }
}
async function baglam(abone) {
  const c = await t.newContext(telefon)
  await c.addInitScript(() => { if (location.protocol.startsWith('http')) localStorage.setItem('kurGec', '1') })
  await c.addInitScript(({ endpoint, p256dh, auth }) => {
    if (!location.protocol.startsWith('http')) return
    // Gerçek tarayıcıdaki gibi izin ve abonelik sayfa yenilenince de kalsın
    const yap = (ask) => ({ endpoint, options: { applicationServerKey: ask }, toJSON: () => ({ endpoint, keys: { p256dh, auth } }),
      unsubscribe: async () => { localStorage.removeItem('__abone'); return true } })
    PushManager.prototype.subscribe = async function (o) {
      const ask = new Uint8Array(o.applicationServerKey.buffer ?? o.applicationServerKey)
      localStorage.setItem('__abone', JSON.stringify([...ask]))
      localStorage.setItem('__abonelikSayisi', String(Number(localStorage.getItem('__abonelikSayisi') || 0) + 1))
      return yap(ask.buffer)
    }
    PushManager.prototype.getSubscription = async function () {
      const k = localStorage.getItem('__abone'); return k ? yap(new Uint8Array(JSON.parse(k)).buffer) : null
    }
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => localStorage.getItem('__izin') || 'default' })
    Notification.requestPermission = async () => { const v = window.__verilecekIzin || 'granted'; localStorage.setItem('__izin', v); return v }
  }, { endpoint: abone.endpoint, p256dh: abone.p256dh, auth: abone.authB64 })
  return c
}

const aracidaGelen = []
let araciCevabi = 201
async function araciyiTaklitEt(c) {
  await c.route(ARACI + '**', async (route) => {
    const r = route.request()
    const bas = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: bas })
    aracidaGelen.push(JSON.parse(r.postData()))
    return route.fulfill({ status: 200, headers: { ...bas, 'Content-Type': 'application/json' }, body: JSON.stringify({ durum: araciCevabi }) })
  })
}

const abA = sahteAbonelik('A'), abB = sahteAbonelik('B')
const cA = await baglam(abA), cB = await baglam(abB)
await araciyiTaklitEt(cA); await araciyiTaklitEt(cB)
await cB.grantPermissions(['notifications'], { origin: 'http://localhost:8080' })
const sayfa = async (c, ad) => { const p = await c.newPage(); p.on('pageerror', (e) => hatalar.push(`[${ad}] ${e.message}`)); await p.goto(URL_); return p }
const A = await sayfa(cA, 'A'), B = await sayfa(cB, 'B')
for (const [p, ad] of [[A, 'Ayşe'], [B, 'Burak']]) { await p.fill('#k-ad', ad); await p.click('#k-basla'); await p.waitForSelector('#liste.acik') }
const pkA = await A.evaluate(() => window.__yagimesaj.D.pk), pkB = await B.evaluate(() => window.__yagimesaj.D.pk)

console.log('1) Bildirim ipucu ve izin')
kontrol('Listede "Bildirimleri aç" ipucu çıkıyor', await A.evaluate(() => document.getElementById('ipucu').classList.contains('acik') && document.getElementById('ipucu').dataset.tur === 'bildirim'))
await A.click('#ipucu-kapat')
await A.reload(); await A.waitForSelector('#liste.acik')
kontrol('Kapatınca bir daha çıkmıyor', !(await A.evaluate(() => document.getElementById('ipucu').classList.contains('acik'))))

// Arkadaşlık: B, A'yı ekler; A, B'yi ekler
const linkA = await A.evaluate(() => window.__yagimesaj.paylasimLinki()), linkB = await B.evaluate(() => window.__yagimesaj.paylasimLinki())
await B.click('#l-ekle'); await B.click('.sekme[data-bolum="yapistir"]'); await B.fill('#yapistir-alan', linkA); await B.click('#yapistir-ekle'); await B.waitForSelector('#sohbet.acik')
await A.click('#l-ekle'); await A.click('.sekme[data-bolum="yapistir"]'); await A.fill('#yapistir-alan', linkB); await A.click('#yapistir-ekle'); await A.waitForSelector('#sohbet.acik')

console.log('2) B bildirimi ayarlardan açıyor')
await B.click('#s-geri'); await B.click('#l-ayarlar')
kontrol('Ayarlarda durum "Kapalı" ve düğme var', (await B.textContent('#a-bildirim-durum')).startsWith('Kapalı') && await B.isVisible('#a-bildirim'))
await B.click('#a-bildirim')
kontrol('Abonelik açıldı', await sartBekle(() => B.evaluate(() => !!window.__yagimesaj.D.abone)))
const vapidB = await B.evaluate(() => window.__yagimesaj.D.vapid)
kontrol('Abonelik B\'nin kendi VAPID anahtarıyla', await B.evaluate(() => localStorage.getItem('__abonelikSayisi') === '1'))
kontrol('Bilet şifreli kanaldan A\'ya ulaştı', await sartBekle(() => A.evaluate((pk) => !!window.__yagimesaj.D.biletler[pk], pkB)))
const biletA = await A.evaluate((pk) => window.__yagimesaj.D.biletler[pk], pkB)
kontrol('Biletteki adres ve anahtarlar doğru', biletA.adres === abB.endpoint && biletA.p256dh === abB.p256dh && biletA.vapid.d === vapidB.d)
kontrol('Bilet sohbet listesinde mesaj gibi görünmüyor', !(await A.evaluate(() => document.querySelector('#mesajlar')?.textContent.includes('fcm'))))
kontrol('Ayarlarda durum "Açık"', await sartBekle(async () => (await B.textContent('#a-bildirim-durum')).startsWith('Açık')))
kontrol('A bildirimi açmadığı için A\'dan B\'ye bilet yok', !(await B.evaluate((pk) => window.__yagimesaj.D.biletler[pk], pkA)))

console.log('3) A mesaj atınca bildirim zarfı')
await yaz(A, 'Merhaba Burak 🔔 nasılsın?')
kontrol('Aracıya tek istek gitti', await sartBekle(() => aracidaGelen.length === 1), String(aracidaGelen.length))
const istek = aracidaGelen[0]
kontrol('Doğru telefona (B\'nin adresi)', istek.adres === abB.endpoint)
let yuk
try { yuk = JSON.parse(ece.decrypt(Buffer.from(istek.govde, 'base64url'), { version: 'aes128gcm', privateKey: abB.ecdh, authSecret: abB.auth }).toString()) } catch (h) { yuk = null }
kontrol('B\'nin telefon anahtarıyla açılıyor', !!yuk, JSON.stringify(yuk))
kontrol('İçerik: gönderen, ad, metin', yuk && yuk.pk === pkA && yuk.ad === 'Ayşe' && yuk.metin === 'Merhaba Burak 🔔 nasılsın?')
let acildi = false; try { ece.decrypt(Buffer.from(istek.govde, 'base64url'), { version: 'aes128gcm', privateKey: abA.ecdh, authSecret: abA.auth }) ; acildi = true } catch {}
kontrol('Başka telefonun anahtarıyla açılmıyor', !acildi)
const [, jwt, k] = istek.yetki.match(/^vapid t=([\w.-]+), k=([\w-]+)$/)
const [h, g, imza] = jwt.split('.')
const acik = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: vapidB.x, y: vapidB.y }, format: 'jwk' })
kontrol('B\'nin VAPID anahtarıyla imzalı', crypto.verify('sha256', Buffer.from(`${h}.${g}`), { key: acik, dsaEncoding: 'ieee-p1363' }, Buffer.from(imza, 'base64url')) && k === vapidB.acik)
kontrol('aud = fcm.googleapis.com', JSON.parse(Buffer.from(g, 'base64url')).aud === 'https://fcm.googleapis.com')

await yaz(A, 'ç'.repeat(300))
await sartBekle(() => aracidaGelen.length === 2)
const uzun = JSON.parse(ece.decrypt(Buffer.from(aracidaGelen[1].govde, 'base64url'), { version: 'aes128gcm', privateKey: abB.ecdh, authSecret: abB.auth }).toString())
kontrol('Uzun mesaj bildirimde 140 karaktere kısalıyor', [...uzun.metin].length === 141 && uzun.metin.endsWith('…'))

console.log('4) Ters yön ve kapanmış abonelik')
await B.click('#a-geri'); await B.click('#kisiler .kisi')
await yaz(B, 'İyiyim sen?')
await bekle(2500)
kontrol('A bildirimi açmadığı için B mesaj atınca aracıya istek gitmedi', aracidaGelen.length === 2, String(aracidaGelen.length))
araciCevabi = 410
await yaz(A, 'Bu bildirim geri çevrilecek')
await sartBekle(() => aracidaGelen.length === 3)
kontrol('410 (abonelik silinmiş) gelince bilet siliniyor', await sartBekle(() => A.evaluate((pk) => !window.__yagimesaj.D.biletler[pk], pkB)))
araciCevabi = 201
await yaz(A, 'Artık bildirim gitmemeli'); await bekle(2000)
kontrol('Sonrasında aracıya istek gitmiyor', aracidaGelen.length === 3)

console.log('5) Sahte biletler reddediliyor')
const pool = new SimplePool()
const sahteSk = generateSecretKey()
const gecerliVapid = { d: vapidB.d, x: vapidB.x, y: vapidB.y }
const kotuler = [
  { ad: 'yabancı sunucu', icerik: { v: 1, adres: 'https://kotu.example.com/push', p256dh: abB.p256dh, auth: abB.authB64, vapid: gecerliVapid } },
  { ad: 'http adres', icerik: { v: 1, adres: 'http://fcm.googleapis.com/fcm/send/x', p256dh: abB.p256dh, auth: abB.authB64, vapid: gecerliVapid } },
  { ad: 'bozuk anahtar', icerik: { v: 1, adres: abB.endpoint, p256dh: 'kisa', auth: abB.authB64, vapid: gecerliVapid } },
  { ad: 'JSON değil', icerik: 'merhaba' },
]
for (const kt of kotuler) {
  const r = nip59.createRumor({ kind: 7101, content: typeof kt.icerik === 'string' ? kt.icerik : JSON.stringify(kt.icerik), created_at: Math.floor(Date.now() / 1000), tags: [['p', pkA]] }, sahteSk)
  await Promise.any(pool.publish(['ws://localhost:7777'], nip59.createWrap(nip59.createSeal(r, sahteSk, pkA), pkA)))
}
await bekle(2500)
const sahtePk = getPublicKey(sahteSk)
kontrol('Hiçbir sahte bilet kaydedilmedi', !(await A.evaluate((pk) => window.__yagimesaj.D.biletler[pk], sahtePk)))
kontrol('Sahte biletler listede kişi oluşturmadı', !(await A.evaluate((pk) => window.__yagimesaj.D.kisiler.has(pk), sahtePk)))
pool.close(['ws://localhost:7777'])

console.log('6) Arka plandaki bildirim gösterimi (servis çalışanı)')
const cdp = await cB.newCDPSession(B)
await cdp.send('ServiceWorker.enable')
let kayitNo = null
cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { for (const r of e.registrations) if (r.scopeURL.startsWith('http://localhost:8080/')) kayitNo = r.registrationId })
await sartBekle(() => kayitNo !== null, 5000)
kontrol('Servis çalışanı kayıtlı', kayitNo !== null)
const goster = async (veri) => { await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:8080', registrationId: kayitNo, data: JSON.stringify(veri) }); await bekle(700) }
const okuyucu = await cB.newPage(); await okuyucu.goto('http://localhost:8080/sw.js')   // aynı kökenden bildirimleri okumak için (uygulama penceresi değil)
const bildirimler = () => okuyucu.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/')).getNotifications()).map((n) => ({ baslik: n.title, metin: n.body, etiket: n.tag })))
await B.bringToFront()
await goster({ pk: pkA, ad: 'Ayşe', metin: 'Uygulama açıkken' })
kontrol('Uygulama önde açıkken bildirim çıkmıyor (Android/masaüstü)', (await bildirimler()).length === 0)
// Uygulamayı "kapat": B sayfasını boş sayfaya götür
await B.goto('about:blank')
await goster({ pk: pkA, ad: 'Ayşe', metin: 'Gece mesajı' })
let liste = await bildirimler()
kontrol('Uygulama kapalıyken bildirim çıkıyor (başlık = gönderen)', liste.length === 1 && liste[0].baslik === 'Ayşe' && liste[0].metin === 'Gece mesajı', JSON.stringify(liste))
await goster({ pk: pkA, ad: 'Ayşe', metin: 'Bir tane daha' })
liste = await bildirimler()
kontrol('Aynı kişiden ikincisi birleşiyor', liste.length === 1 && liste[0].baslik === 'Ayşe (2 mesaj)' && liste[0].metin === 'Bir tane daha', JSON.stringify(liste))
await goster({ pk: 'kotu', ad: '<b>x</b>'.repeat(30), metin: 123 })
liste = await bildirimler()
const garip = liste.find((n) => n.etiket === 'yagimesaj')
kontrol('Bozuk içerik güvenli varsayılanla gösteriliyor', garip && garip.baslik.length <= 40 && garip.metin === 'Yeni mesaj', JSON.stringify(garip))
// Bildirime dokununca açılan adres: #sohbet=<pk> o sohbeti açmalı
await B.goto(URL_ + '#sohbet=' + pkA); await B.waitForSelector('#sohbet.acik')
kontrol('#sohbet= adresi doğrudan o sohbeti açıyor', (await B.textContent('#s-ad')) === 'Ayşe')
await bekle(600)
liste = await bildirimler()
kontrol('Sohbet açılınca o kişinin bildirimleri temizleniyor', !liste.some((n) => n.etiket === pkA) && liste.length === 1, JSON.stringify(liste))

kontrol('Yeniden açılışta abonelik tekrar açılmıyor (aynısı kullanılıyor)', await B.evaluate(() => localStorage.getItem('__abonelikSayisi') === '1'))
console.log('7) Kendime deneme bildirimi')
const once = aracidaGelen.length
await B.click('#s-geri'); await B.click('#l-ayarlar'); await B.click('#a-bildirim-dene')
await sartBekle(() => aracidaGelen.length === once + 1)
const dene = JSON.parse(ece.decrypt(Buffer.from(aracidaGelen[once].govde, 'base64url'), { version: 'aes128gcm', privateKey: abB.ecdh, authSecret: abB.auth }).toString())
kontrol('Deneme bildirimi kendi telefonuna şifreli gidiyor', aracidaGelen[once].adres === abB.endpoint && dene.metin.includes('çalışıyor'))

console.log('8) İzin verilmezse')
const abC = sahteAbonelik('C'); const cC = await baglam(abC)
await cC.addInitScript(() => { window.__verilecekIzin = 'denied' })
const C = await sayfa(cC, 'C'); await C.fill('#k-ad', 'Can'); await C.click('#k-basla'); await C.waitForSelector('#liste.acik')
await C.click('#ipucu-metin'); await bekle(500)
kontrol('Reddedince abonelik açılmıyor ve çökmüyor', !(await C.evaluate(() => window.__yagimesaj.D.abone)))
await C.click('#l-ayarlar')
kontrol('Ayarlarda "izin kapalı" açıklaması', (await C.textContent('#a-bildirim-durum')).includes('izni kapalı'))

console.log(hatalar.length ? 'SAYFA HATALARI:\n' + hatalar.join('\n') : 'SAYFA HATALARI: yok')
if (hatalar.length) hata++
console.log(hata ? `SONUÇ: ${hata} HATA` : 'SONUÇ: HEPSİ GEÇTİ')
await t.close()

async function yaz(p, metin) { await p.fill('#s-metin', metin); await p.click('#s-gonder') }
