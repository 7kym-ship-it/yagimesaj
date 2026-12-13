// Sesli / görüntülü arama testi (sahte kamera + mikrofonla, iki gerçek WebRTC bağlantısı)
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import { generateSecretKey } from 'nostr-tools/pure'
import * as nip59 from 'nostr-tools/nip59'
import { SimplePool } from 'nostr-tools/pool'

const URL_ = 'http://localhost:8080/?roleler=ws://localhost:7777,ws://localhost:7778&ice=yok&aramasure=12'
let hata = 0
const kontrol = (ad, kosul, detay = '') => { console.log((kosul ? '  OK   ' : '  HATA ') + ad + (detay ? '  -> ' + detay : '')); if (!kosul) hata++ }
const bekle = (ms) => new Promise((r) => setTimeout(r, ms))
async function sartBekle(fn, ms = 10000) { const s = Date.now(); while (Date.now() - s < ms) { if (await fn()) return true; await bekle(150) } return false }

const t = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })
const telefon = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'tr-TR', colorScheme: 'dark' }
const hatalar = []
async function cihaz(ad) {
  const c = await t.newContext({ ...telefon, permissions: ['microphone', 'camera'] })
  await c.addInitScript(() => { if (location.protocol.startsWith('http')) localStorage.setItem('kurGec', '1') })
  const p = await c.newPage(); p.on('pageerror', (e) => hatalar.push(`[${ad}] ${e.message}`))
  await p.goto(URL_); await p.fill('#k-ad', ad); await p.click('#k-basla'); await p.waitForSelector('#liste.acik')
  return { c, p }
}
const arkadasOl = async (x, y) => {
  const lx = await x.evaluate(() => window.__yagimesaj.paylasimLinki()), ly = await y.evaluate(() => window.__yagimesaj.paylasimLinki())
  await y.click('#l-ekle'); await y.click('.sekme[data-bolum="yapistir"]'); await y.fill('#yapistir-alan', lx); await y.click('#yapistir-ekle'); await y.waitForSelector('#sohbet.acik'); await y.click('#s-geri')
  await x.click('#l-ekle'); await x.click('.sekme[data-bolum="yapistir"]'); await x.fill('#yapistir-alan', ly); await x.click('#yapistir-ekle'); await x.waitForSelector('#sohbet.acik'); await x.click('#s-geri')
}
const { c: cA, p: A } = await cihaz('Ayşe'), { p: B } = await cihaz('Burak'), { p: C } = await cihaz('Can')
await arkadasOl(A, B); await arkadasOl(C, B)
const sohbetiAc = async (p, ad) => { if (await p.isVisible('#sohbet.acik')) await p.click('#s-geri'); await p.click(`#kisiler .kisi:has-text("${ad}")`); await p.waitForSelector('#sohbet.acik') }
const durum = (p) => p.evaluate(() => window.__yagimesaj.aramaDurumu())
const ekranAcik = (p) => p.isVisible('#arama.acik')
const sonKayit = (p) => p.evaluate(() => [...document.querySelectorAll('#mesajlar .arama-kayit')].map((x) => x.textContent).at(-1))

console.log('1) Sesli arama: çal, aç, konuş, kapat')
await sohbetiAc(A, 'Burak')
await A.click('#s-ara')
kontrol('A\'da arama ekranı açıldı', await sartBekle(() => ekranAcik(A), 4000))
kontrol('B\'de gelen arama ekranı (Aç / Reddet)', await sartBekle(async () => (await durum(B))?.durum === 'caliyor' && await B.isVisible('#ar-kabul'), 8000))
kontrol('B ekranında arayanın adı ve "Sesli arıyor…"', (await B.textContent('#ar-ad')) === 'Ayşe' && (await B.textContent('#ar-durum')).includes('Sesli arıyor'), await B.textContent('#ar-durum'))
kontrol('A\'da "Çalıyor…"', await sartBekle(async () => (await A.textContent('#ar-durum')) === 'Çalıyor…', 5000), await A.textContent('#ar-durum'))
kontrol('A\'da bekleme sesi (dıt… dıt…) çalıyor', (await durum(A))?.beklemeSesi === true)
await B.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/arama-gelen.png' })
await B.click('#ar-kabul')
kontrol('İki taraf da bağlandı (konuşuluyor)', await sartBekle(async () => (await durum(A))?.durum === 'konusuluyor' && (await durum(B))?.durum === 'konusuluyor', 15000), JSON.stringify([await durum(A), await durum(B)]))
await bekle(2500)
const sA = await A.evaluate(() => window.__yagimesaj.aramaIstatistik()), sB = await B.evaluate(() => window.__yagimesaj.aramaIstatistik())
kontrol('Bağlanınca bekleme sesi sustu', (await durum(A))?.beklemeSesi === false)
kontrol('Ses iki yönde akıyor', sA?.ses > 5000 && sB?.ses > 5000, JSON.stringify([sA, sB]))
kontrol('Süre sayacı işliyor', /^0:0[1-9]$/.test(await A.textContent('#ar-durum')), await A.textContent('#ar-durum'))
await A.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/arama-konusma.png' })
kontrol('Sesli aramada kamera düğmesi yok', !(await A.isVisible('#ar-kamera')))
await A.click('#ar-sessiz')
kontrol('Sessiz düğmesi mikrofonu kapatıyor', (await A.evaluate(() => window.__yagimesaj.aramaIstatistik()))?.sesIziAcik === false)
await A.click('#ar-sessiz')
await A.click('#ar-kapat')
kontrol('A kapatınca iki ekran da kapandı', await sartBekle(async () => !(await ekranAcik(A)) && !(await ekranAcik(B)), 6000))
await sohbetiAc(B, 'Ayşe')
kontrol('Geçmişte "Sesli arama · 0:0X" (A)', /📞 Sesli arama · 0:0\d/.test(await sonKayit(A)), await sonKayit(A))
kontrol('Geçmişte "Sesli arama · 0:0X" (B)', await sartBekle(async () => /📞 Sesli arama · 0:0\d/.test(await sonKayit(B)), 3000), await sonKayit(B))
kontrol('Mikrofon serbest bırakıldı', await A.evaluate(() => !window.__yagimesaj.aramaDurumu()))

console.log('2) Reddetme')
await A.click('#s-ara')
await sartBekle(async () => (await durum(B))?.durum === 'caliyor', 8000)
await B.click('#ar-red')
kontrol('A\'da "Reddedildi" ve ekran kapandı', await sartBekle(async () => !(await ekranAcik(A)) && (await A.textContent('#tost')).includes('Reddedildi'), 6000), await A.textContent('#tost'))
kontrol('B geçmişi "reddedildi"', (await sonKayit(B)).includes('reddedildi'), await sonKayit(B))

console.log('3) Arayan vazgeçerse')
await A.click('#s-ara')
await sartBekle(async () => (await durum(B))?.durum === 'caliyor', 8000)
await A.click('#ar-kapat')
kontrol('B\'nin çalması durdu', await sartBekle(async () => !(await ekranAcik(B)), 6000))
kontrol('B geçmişi "Cevapsız"', await sartBekle(async () => (await sonKayit(B))?.includes('Cevapsız'), 3000), await sonKayit(B))
kontrol('Cevapsız arama kırmızı', await B.evaluate(() => [...document.querySelectorAll('#mesajlar .arama-kayit')].at(-1).classList.contains('cevapsiz')))

console.log('4) Cevap yok (12 sn)')
await A.click('#s-ara')
kontrol('Süre dolunca A\'da "Cevap yok"', await sartBekle(async () => !(await ekranAcik(A)) && (await A.textContent('#tost')).includes('Cevap yok'), 20000), await A.textContent('#tost'))
kontrol('B\'de de çalma durdu', await sartBekle(async () => !(await ekranAcik(B)), 4000))

console.log('5) Meşgul')
await A.click('#s-ara')
await sartBekle(async () => (await durum(B))?.durum === 'caliyor', 8000)
await B.click('#ar-kabul')
await sartBekle(async () => (await durum(A))?.durum === 'konusuluyor', 15000)
await sohbetiAc(C, 'Burak'); await C.click('#s-ara')
kontrol('C\'ye "Meşgul"', await sartBekle(async () => !(await ekranAcik(C)) && (await C.textContent('#tost')).includes('Meşgul'), 8000), await C.textContent('#tost'))
kontrol('A–B görüşmesi bozulmadı', (await durum(A))?.durum === 'konusuluyor' && (await durum(B))?.durum === 'konusuluyor')
await B.click('#ar-kapat')
await sartBekle(async () => !(await ekranAcik(A)), 6000)

console.log('6) Görüntülü arama')
await A.click('#s-goruntulu')
kontrol('B\'de "Görüntülü arıyor…"', await sartBekle(async () => (await B.textContent('#ar-durum')).includes('Görüntülü'), 8000))
await B.click('#ar-kabul')
await sartBekle(async () => (await durum(A))?.durum === 'konusuluyor' && (await durum(B))?.durum === 'konusuluyor', 15000)
kontrol('Karşı görüntü iki tarafta da oynuyor', await sartBekle(async () => (await A.evaluate(() => document.getElementById('ar-uzak').videoWidth)) > 0 && (await B.evaluate(() => document.getElementById('ar-uzak').videoWidth)) > 0, 8000))
kontrol('Kendi görüntüsü köşede', (await A.evaluate(() => document.getElementById('ar-yerel').videoWidth)) > 0 && await A.isVisible('#ar-yerel'))
await bekle(1500)
kontrol('Görüntü verisi akıyor', (await B.evaluate(() => window.__yagimesaj.aramaIstatistik()))?.goruntu > 20000)
await A.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/arama-goruntulu.png' })
await A.click('#ar-kamera')
kontrol('Görüntülü aramada kamera düğmesi var', await A.isVisible('#ar-kamera'))
kontrol('Kamera kapatılabiliyor', await A.evaluate(() => document.getElementById('ar-kamera').classList.contains('kapali')))
await B.click('#ar-kapat')
await sartBekle(async () => !(await ekranAcik(A)), 6000)
kontrol('Geçmişte "Görüntülü arama"', (await sonKayit(A)).includes('📹 Görüntülü arama ·'), await sonKayit(A))

console.log('7) Güvenlik: tanımadığı kişi ve eski teklif')
const pkB = await B.evaluate(() => window.__yagimesaj.D.pk)
const havuz = new SimplePool()
const teklif = async (sk, zaman) => { const r = nip59.createRumor({ kind: 7110, created_at: zaman, tags: [['p', pkB]], content: JSON.stringify({ cid: 'a'.repeat(24), video: false, sdp: 'v=0' }) }, sk); await Promise.any(havuz.publish(['ws://localhost:7777'], nip59.createWrap(nip59.createSeal(r, sk, pkB), pkB))) }
await teklif(generateSecretKey(), Math.floor(Date.now() / 1000))
const skA = Uint8Array.from(await A.evaluate(() => [...window.__yagimesaj.D.sk]))
await teklif(skA, Math.floor(Date.now() / 1000) - 300)
await bekle(2000)
kontrol('Tanımadığı kişi ve 5 dk önceki teklif çalmıyor', !(await ekranAcik(B)))
havuz.close(['ws://localhost:7777'])

console.log('8) Uygulama kapalıyken gelen arama: açınca çalıyor')
await B.goto('about:blank')
await A.click('#s-ara')
await bekle(1500)
await B.goto(URL_)
kontrol('B açılınca arama çalıyor', await sartBekle(async () => (await durum(B).catch(() => null))?.durum === 'caliyor', 10000))
await B.click('#ar-kabul')
kontrol('Bağlandı', await sartBekle(async () => (await durum(A))?.durum === 'konusuluyor', 15000))
await A.click('#ar-kapat')

console.log(hatalar.length ? 'SAYFA HATALARI:\n' + hatalar.join('\n') : 'SAYFA HATALARI: yok')
if (hatalar.length) hata++
console.log(hata ? `SONUÇ: ${hata} HATA` : 'SONUÇ: HEPSİ GEÇTİ')
await t.close()
