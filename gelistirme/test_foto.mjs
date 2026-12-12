// Fotoğraf gönderme/alma testi (iki telefon + kurtarma anahtarıyla üçüncü cihaz)
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import crypto from 'node:crypto'
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools/pure'
import * as nip59 from 'nostr-tools/nip59'
import * as nip44 from 'nostr-tools/nip44'
import { SimplePool } from 'nostr-tools/pool'

const ROLELER = 'ws://localhost:7777,ws://localhost:7778'
const URL_ = `http://localhost:8080/?roleler=${ROLELER}`
const KLASOR = '/home/claude/yagimesaj_dev/deneme_foto'
const GORUNTU = '/home/claude/yagimesaj_dev/goruntu'
let hata = 0
const kontrol = (ad, kosul, detay = '') => { console.log((kosul ? '  OK   ' : '  HATA ') + ad + (detay ? '  -> ' + detay : '')); if (!kosul) hata++ }
const bekle = (ms) => new Promise((r) => setTimeout(r, ms))
async function sartBekle(fn, ms = 20000) { const s = Date.now(); while (Date.now() - s < ms) { if (await fn()) return true; await bekle(200) } return false }

const t = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' })
const telefon = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'tr-TR', colorScheme: 'dark' }
const hatalar = []
async function cihaz(ad) {
  const c = await t.newContext(telefon)
  await c.addInitScript(() => { if (location.protocol.startsWith('http')) localStorage.setItem('kurGec', '1') })
  const p = await c.newPage()
  p.on('pageerror', (e) => hatalar.push(`[${ad}] ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error') hatalar.push(`[${ad}] konsol: ${m.text()}`) })
  await p.goto(URL_)
  return { c, p }
}
const { c: cA, p: A } = await cihaz('A'), { c: cB, p: B } = await cihaz('B')
for (const [p, ad] of [[A, 'Ayşe'], [B, 'Burak']]) { await p.fill('#k-ad', ad); await p.click('#k-basla'); await p.waitForSelector('#liste.acik') }
const linkA = await A.evaluate(() => window.__yagimesaj.paylasimLinki()), linkB = await B.evaluate(() => window.__yagimesaj.paylasimLinki())
await B.click('#l-ekle'); await B.click('.sekme[data-bolum="yapistir"]'); await B.fill('#yapistir-alan', linkA); await B.click('#yapistir-ekle'); await B.waitForSelector('#sohbet.acik')
await A.click('#l-ekle'); await A.click('.sekme[data-bolum="yapistir"]'); await A.fill('#yapistir-alan', linkB); await A.click('#yapistir-ekle'); await A.waitForSelector('#sohbet.acik')
const pkA = await A.evaluate(() => window.__yagimesaj.D.pk), pkB = await B.evaluate(() => window.__yagimesaj.D.pk)

const fotolar = (p) => p.evaluate(async () => {
  const D = window.__yagimesaj.D, db = window.__yagimesaj.db
  const ms = (await db.all('mesajlar')).filter((m) => m.tur === 'foto').sort((a, b) => a.ms - b.ms)
  const sonuc = []
  for (const m of ms) {
    const blob = await db.get('gorseller', m.id)
    let sha = null
    if (blob) sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('')
    sonuc.push({ id: m.id, benden: m.benden, durum: m.durum, w: m.foto.w, h: m.foto.h, boyut: m.foto.boyut, n: m.foto.parcalar.length, gelen: m.foto.gelen, hazir: m.foto.hazir, sha, blobBoyut: blob?.size, zarfVar: !!m.zarflar })
  }
  return sonuc
})
const ekrandakiResimler = (p) => p.evaluate(() => [...document.querySelectorAll('#mesajlar .foto-kap img')].map((i) => ({ yuklu: i.complete && i.naturalWidth > 0, w: i.naturalWidth, h: i.naturalHeight })))
const parcaSayisi = (p) => p.evaluate(async () => (await window.__yagimesaj.db.anahtarlar('parcalar')).length)

console.log('1) Büyük telefon fotoğrafı (6.5MB, 4032x3024)')
await A.setInputFiles('#s-dosya', `${KLASOR}/buyuk.jpg`)
kontrol('Gönderende hemen görünüyor', await sartBekle(async () => (await ekrandakiResimler(A)).some((r) => r.yuklu), 15000))
kontrol('Gönderende "iletildi"', await sartBekle(async () => (await fotolar(A))[0]?.durum === 'iletildi', 40000), JSON.stringify((await fotolar(A))[0]))
const fA = (await fotolar(A))[0]
kontrol('Küçültüldü: en uzun kenar 1600 ve altı, oran korundu', Math.max(fA.w, fA.h) <= 1600 && Math.abs(fA.w / fA.h - 4032 / 3024) < 0.01, `${fA.w}x${fA.h}`)
kontrol('Boyut hedefte (≤ 320KB)', fA.boyut <= 320 * 1024, `${Math.round(fA.boyut / 1024)}KB, ${fA.n} parça`)
kontrol('Birden çok parçaya bölündü', fA.n >= 2, String(fA.n))
kontrol('Gönderilen zarflar iletildikten sonra silindi', !fA.zarfVar)
kontrol('Alıcıya ulaştı ve birleşti', await sartBekle(async () => (await fotolar(B))[0]?.hazir === true, 30000), JSON.stringify((await fotolar(B))[0]))
const fB = (await fotolar(B))[0]
kontrol('Alıcıdaki fotoğraf birebir aynı (SHA-256)', fB.sha === fA.sha && fB.blobBoyut === fA.blobBoyut)
kontrol('Alıcıda ekranda görünüyor', await sartBekle(async () => (await ekrandakiResimler(B)).some((r) => r.yuklu && r.w === fA.w), 8000))
kontrol('Alıcıda parçalar temizlendi', await sartBekle(async () => (await parcaSayisi(B)) === 0, 5000), String(await parcaSayisi(B)))
kontrol('Gönderende kendi kopyası parçaları birikmedi', await sartBekle(async () => (await parcaSayisi(A)) === 0, 5000), String(await parcaSayisi(A)))
await B.click('#s-geri')
kontrol('Listede önizleme "📷 Fotoğraf"', (await B.textContent('#kisiler .kisi')).includes('📷 Fotoğraf'))
await B.click('#kisiler .kisi')

console.log('2) Yan çevrilmiş (EXIF) ve saydam fotoğraf, aynı anda iki tane')
await A.setInputFiles('#s-dosya', [`${KLASOR}/yonlu.jpg`, `${KLASOR}/saydam.png`])
kontrol('İkisi de alıcıya ulaştı', await sartBekle(async () => (await fotolar(B)).filter((f) => f.hazir).length === 3, 30000))
const [, yon, saydam] = await fotolar(B)
kontrol('Yön düzeltildi (dik: 300x600)', yon.w === 300 && yon.h === 600, `${yon.w}x${yon.h}`)
const ustRenk = await B.evaluate(async (id) => {
  const blob = await window.__yagimesaj.db.get('gorseller', id); const bm = await createImageBitmap(blob)
  const c = new OffscreenCanvas(bm.width, bm.height); const x = c.getContext('2d'); x.drawImage(bm, 0, 0)
  const ust = x.getImageData(150, 100, 1, 1).data, alt = x.getImageData(150, 500, 1, 1).data
  return { ust: [...ust].slice(0, 3), alt: [...alt].slice(0, 3) }
}, yon.id)
kontrol('Döndürülmüş içerik doğru (üst kırmızı, alt mavi)', ustRenk.ust[0] > 200 && ustRenk.ust[2] < 60 && ustRenk.alt[2] > 200 && ustRenk.alt[0] < 60, JSON.stringify(ustRenk))
const kose = await B.evaluate(async (id) => {
  const bm = await createImageBitmap(await window.__yagimesaj.db.get('gorseller', id))
  const c = new OffscreenCanvas(bm.width, bm.height); const x = c.getContext('2d'); x.drawImage(bm, 0, 0)
  return [...x.getImageData(2, 2, 1, 1).data].slice(0, 3)
}, saydam.id)
kontrol('Saydam PNG beyaz zeminle (siyah değil)', kose.every((v) => v > 240), JSON.stringify(kose))
kontrol('Mesaj sırası korunuyor (yönlü → saydam)', (await fotolar(B)).map((f) => f.w).join(',') === `${fA.w},300,500`)

console.log('3) Resim olmayan dosya')
await A.setInputFiles('#s-dosya', `${KLASOR}/metin.txt`)
kontrol('Uyarı veriyor, mesaj oluşmuyor', await sartBekle(async () => (await A.textContent('#tost')).includes('fotoğraf'), 4000) && (await fotolar(A)).length === 3, await A.textContent('#tost'))

console.log('4) Tam ekran görüntüleme')
await B.click('#mesajlar .foto-kap img >> nth=0')
kontrol('Tam ekran açıldı', await B.isVisible('#gorus.acik') && await B.evaluate(() => document.getElementById('g-resim').naturalWidth > 0))
await B.screenshot({ path: `${GORUNTU}/foto-tam-ekran.png` })
await B.click('#g-kapat')
kontrol('Kapandı', !(await B.isVisible('#gorus.acik')))

console.log('5) İnternetsizken gönderip sonra gönderme')
await cA.setOffline(true)
await A.evaluate(() => window.dispatchEvent(new Event('offline')))
await A.setInputFiles('#s-dosya', `${KLASOR}/yonlu.jpg`)
kontrol('"İnternet bekleniyor" durumunda bekliyor', await sartBekle(async () => (await fotolar(A))[3]?.durum === 'bekliyor', 8000), JSON.stringify((await fotolar(A))[3]))
await A.screenshot({ path: `${GORUNTU}/foto-gonderen.png` })
await cA.setOffline(false)
await A.evaluate(() => window.dispatchEvent(new Event('online')))
kontrol('İnternet gelince gidiyor', await sartBekle(async () => (await fotolar(A))[3]?.durum === 'iletildi', 30000))
kontrol('Alıcıya ulaştı', await sartBekle(async () => (await fotolar(B)).filter((f) => f.hazir).length === 4, 30000))

console.log('6) Sahte/bozuk parçalar')
// Üçüncü kişi X, B'ye geçerli içindekiler + bir parçası bozuk fotoğraf yollar
const skX = generateSecretKey(), pkX = getPublicKey(skX)
const havuz = new SimplePool()
const veri = crypto.randomBytes(50000).toString('base64')   // 2 parça (40700 + 25968 karakter)
const P = 40700, parcalar = [veri.slice(0, P), veri.slice(P)]
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const f = crypto.randomBytes(16).toString('hex')
const bayt = Buffer.from(veri, 'base64')
const icindekiler = { v: 1, f, tip: 'image/jpeg', w: 100, h: 100, boyut: bayt.length, sha: sha(bayt), parcalar: parcalar.map(sha) }
const rumor = nip59.createRumor({ kind: 7102, content: JSON.stringify(icindekiler), created_at: Math.floor(Date.now() / 1000), tags: [['p', pkB], ['ad', 'Xavier']] }, skX)
const parcaZarfi = (i, v) => { const sk = generateSecretKey(); return finalizeEvent({ kind: 1059, created_at: Math.floor(Date.now() / 1000) - 100, tags: [['p', pkB]], content: nip44.encrypt(JSON.stringify({ t: 'yp1', f, i, v }), nip44.getConversationKey(sk, pkB)) }, sk) }
const yolla = (e) => Promise.any(havuz.publish(['ws://localhost:7777'], e))
await yolla(nip59.createWrap(nip59.createSeal(rumor, skX, pkB), pkB))
await yolla(parcaZarfi(0, parcalar[0]))
await yolla(parcaZarfi(1, 'A' + parcalar[1].slice(1)))     // bozuk kopya önce
await bekle(2500)
const xMesaj = async () => (await B.evaluate(async () => (await window.__yagimesaj.db.all('mesajlar')).filter((m) => m.tur === 'foto' && !m.benden && m.foto.w === 100).map((m) => ({ hazir: m.foto.hazir, gelen: m.foto.gelen }))))[0]
kontrol('Bozuk parçayla birleşmiyor (1/2)', (await xMesaj())?.hazir === false && (await xMesaj())?.gelen === 1, JSON.stringify(await xMesaj()))
await yolla(parcaZarfi(1, parcalar[1]))                        // doğrusu sonra gelir
kontrol('Doğru kopya sonradan gelince birleşiyor', await sartBekle(async () => (await xMesaj())?.hazir === true, 8000), JSON.stringify(await xMesaj()))
// Hiç içindekiler gelmeyen rastgele parçalar: 4 gün sonra temizlenir
const yetim = crypto.randomBytes(16).toString('hex')
await yolla((() => { const sk = generateSecretKey(); return finalizeEvent({ kind: 1059, created_at: Math.floor(Date.now() / 1000), tags: [['p', pkB]], content: nip44.encrypt(JSON.stringify({ t: 'yp1', f: yetim, i: 0, v: 'QUJD' }), nip44.getConversationKey(sk, pkB)) }, sk) })())
await bekle(1500)
kontrol('Yetim parça saklandı', (await parcaSayisi(B)) === 1)
await B.evaluate(async () => { const db = window.__yagimesaj.db; for (const a of await db.anahtarlar('parcalar')) { const p = await db.get('parcalar', a); p.t -= 5 * 86400; await db.put('parcalar', p, a) } await window.__yagimesaj.eskiParcalariSil() })
kontrol('4 günden eski yetim parça silindi', (await parcaSayisi(B)) === 0)
// Kurallara uymayan içindekiler: dev boyut, svg tipi
for (const [ad, ic] of [['svg tipi', { ...icindekiler, f: crypto.randomBytes(16).toString('hex'), tip: 'image/svg+xml' }], ['çok büyük', { ...icindekiler, f: crypto.randomBytes(16).toString('hex'), boyut: 5e6 }], ['çok parça', { ...icindekiler, f: crypto.randomBytes(16).toString('hex'), parcalar: Array(40).fill(sha('x')) }]]) {
  const r2 = nip59.createRumor({ kind: 7102, content: JSON.stringify(ic), created_at: Math.floor(Date.now() / 1000), tags: [['p', pkB]] }, skX)
  await yolla(nip59.createWrap(nip59.createSeal(r2, skX, pkB), pkB))
}
await bekle(2000)
kontrol('Kurallara uymayan içindekiler reddedildi', (await B.evaluate(async () => (await window.__yagimesaj.db.all('mesajlar')).filter((m) => m.tur === 'foto').length)) === 5)
havuz.close(['ws://localhost:7777'])

console.log('7) Kurtarma anahtarıyla yeni cihaz')
const nsecA = await A.evaluate(() => window.__yagimesaj.D.sk).then(() => A.evaluate(async () => { const m = await import('./lib/nostr.js'); return m.nip19.nsecEncode(window.__yagimesaj.D.sk) }))
const { p: C } = await cihaz('C')
await C.click('#k-kurtar-ac'); await C.fill('#k-anahtar', nsecA); await C.fill('#k-ad2', 'Ayşe'); await C.click('#k-geri-yukle'); await C.waitForSelector('#liste.acik')
kontrol('Kendi gönderdiği 4 fotoğraf geri geldi ve birleşti', await sartBekle(async () => (await fotolar(C)).filter((x) => x.hazir && x.benden).length === 4, 40000), JSON.stringify((await fotolar(C)).map((x) => [x.benden, x.hazir, x.gelen, x.n])))
const shaC = (await fotolar(C)).map((x) => x.sha).sort().join(), shaA = (await fotolar(A)).map((x) => x.sha).sort().join()
kontrol('Geri gelenler birebir aynı', shaC === shaA)

console.log('8) Eski sürüm veritabanından yükseltme')
const { c: cD, p: Dp } = await cihaz('D')
await Dp.evaluate(async () => {   // 0.2 sürümündeki gibi v1 veritabanı kur
  indexedDB.deleteDatabase('yagimesaj')
})
const cE = await t.newContext(telefon)
await cE.addInitScript(() => { if (location.protocol.startsWith('http')) localStorage.setItem('kurGec', '1') })
const E = await cE.newPage(); E.on('pageerror', (e) => hatalar.push(`[E] ${e.message}`))
await E.goto('http://localhost:8080/sw.js')
await E.evaluate(() => new Promise((ok, red) => {
  const r = indexedDB.open('yagimesaj', 1)
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('ayar'); d.createObjectStore('kisiler', { keyPath: 'pk' }); d.createObjectStore('mesajlar', { keyPath: 'id' }).createIndex('kisi_t', ['kisi', 't']); d.createObjectStore('zarflar') }
  r.onsuccess = () => {
    const tx = r.result.transaction(['ayar', 'kisiler', 'mesajlar'], 'readwrite')
    tx.objectStore('ayar').put('1'.repeat(64).replace(/^1/, 'a'), 'sk'); tx.objectStore('ayar').put('Eski', 'ad')
    tx.objectStore('kisiler').put({ pk: 'b'.repeat(64), ad: 'Eski Dost', son_t: 1, son_metin: 'merhaba', okunmamis: 0 })
    tx.objectStore('mesajlar').put({ id: 'x1', kisi: 'b'.repeat(64), benden: false, metin: 'eski mesaj', t: 1765000000, durum: 'alindi' })
    tx.oncomplete = () => { r.result.close(); ok() }
  }
  r.onerror = () => red(r.error)
}))
await E.goto(URL_); await E.waitForSelector('#liste.acik')
kontrol('Eski veriler yerinde (kişi listede)', (await E.textContent('#kisiler')).includes('Eski Dost'))
kontrol('Yeni tablolar oluştu', await E.evaluate(async () => { await window.__yagimesaj.db.anahtarlar('parcalar'); await window.__yagimesaj.db.get('gorseller', 'yok'); return true }).catch(() => false))
await E.click('#kisiler .kisi')
kontrol('Eski mesaj görünüyor', await sartBekle(async () => (await E.textContent('#mesajlar')).includes('eski mesaj'), 5000))

await A.screenshot({ path: `${GORUNTU}/foto-gonderen-son.png` })
await B.screenshot({ path: `${GORUNTU}/foto-alici.png` })
const temiz = hatalar.filter((h) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|ws:\/\/localhost/.test(h))
console.log(temiz.length ? 'SAYFA HATALARI:\n' + temiz.join('\n') : 'SAYFA HATALARI: yok')
if (temiz.length) hata++
console.log(hata ? `SONUÇ: ${hata} HATA` : 'SONUÇ: HEPSİ GEÇTİ')
await t.close()
