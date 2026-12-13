// Mesaj silme testi: benden sil, herkesten sil, fotoğraf silme, geri yüklemede silinenlerin geri gelmemesi, yetkisiz silme
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import { generateSecretKey } from 'nostr-tools/pure'
import * as nip59 from 'nostr-tools/nip59'
import { SimplePool } from 'nostr-tools/pool'

const URL_ = 'http://localhost:8080/?roleler=ws://localhost:7777,ws://localhost:7778'
let hata = 0
const kontrol = (ad, kosul, detay = '') => { console.log((kosul ? '  OK   ' : '  HATA ') + ad + (detay ? '  -> ' + detay : '')); if (!kosul) hata++ }
const bekle = (ms) => new Promise((r) => setTimeout(r, ms))
async function sartBekle(fn, ms = 10000) { const s = Date.now(); while (Date.now() - s < ms) { if (await fn()) return true; await bekle(150) } return false }

const t = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' })
const telefon = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'tr-TR', colorScheme: 'dark' }
const hatalar = []
async function cihaz(ad) {
  const c = await t.newContext(telefon)
  await c.addInitScript(() => { if (location.protocol.startsWith('http')) localStorage.setItem('kurGec', '1') })
  await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:8080' })
  const p = await c.newPage(); p.on('pageerror', (e) => hatalar.push(`[${ad}] ${e.message}`))
  await p.goto(URL_); return { c, p }
}
const { p: A } = await cihaz('A'), { c: cB, p: B } = await cihaz('B')
for (const [p, ad] of [[A, 'Ayşe'], [B, 'Burak']]) { await p.fill('#k-ad', ad); await p.click('#k-basla'); await p.waitForSelector('#liste.acik') }
const linkA = await A.evaluate(() => window.__yagimesaj.paylasimLinki()), linkB = await B.evaluate(() => window.__yagimesaj.paylasimLinki())
await B.click('#l-ekle'); await B.click('.sekme[data-bolum="yapistir"]'); await B.fill('#yapistir-alan', linkA); await B.click('#yapistir-ekle'); await B.waitForSelector('#sohbet.acik')
await A.click('#l-ekle'); await A.click('.sekme[data-bolum="yapistir"]'); await A.fill('#yapistir-alan', linkB); await A.click('#yapistir-ekle'); await A.waitForSelector('#sohbet.acik')
const pkA = await A.evaluate(() => window.__yagimesaj.D.pk)

const yaz = async (p, metin) => { await p.fill('#s-metin', metin); await p.click('#s-gonder') }
const balonlar = (p) => p.$$eval('#mesajlar .balon-satir', (l) => l.map((x) => x.querySelector('.balon > span, .balon > .foto-kap') ? (x.querySelector('.balon > span.silindi') ? '[silindi]' : x.querySelector('.foto-kap') ? '[foto]' : x.querySelector('.balon > span').textContent) : '?'))
const balonaBasiliTut = async (p, metin) => {
  const b = p.locator('#mesajlar .balon', { hasText: metin }).last()
  await b.dispatchEvent('contextmenu')
  await p.waitForSelector('#menu.acik')
}
const menuSec = async (p, metin) => { await p.click(`#menu .menu-oge:text-is("${metin}")`) }
const onayla = async (p) => { await p.waitForSelector('#diyalog.acik'); await p.click('#d-evet') }

for (const m of ['bir', 'iki', 'üç', 'gizli şey', 'son mesaj']) await yaz(A, m)
await sartBekle(async () => (await balonlar(B)).length === 5, 10000)

console.log('1) Menü')
await balonaBasiliTut(A, 'iki')
const secenekler = await A.$$eval('#menu .menu-oge', (l) => l.map((x) => x.textContent))
kontrol('Kendi mesajımda: Kopyala, Benden sil, Herkesten sil, Vazgeç', JSON.stringify(secenekler) === JSON.stringify(['Kopyala', 'Benden sil', 'Herkesten sil', 'Vazgeç']), JSON.stringify(secenekler))
await A.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/silme-menu.png' })
await menuSec(A, 'Kopyala')
kontrol('Kopyala çalışıyor', (await A.evaluate(() => navigator.clipboard.readText())) === 'iki')
await balonaBasiliTut(B, 'iki')
const secB = await B.$$eval('#menu .menu-oge', (l) => l.map((x) => x.textContent))
kontrol('Arkadaşın mesajında "Herkesten sil" yok', !secB.includes('Herkesten sil'), JSON.stringify(secB))
await menuSec(B, 'Vazgeç')
kontrol('Vazgeç menüyü kapatıyor', !(await B.isVisible('#menu.acik')))

console.log('2) Benden sil')
await balonaBasiliTut(B, 'bir'); await menuSec(B, 'Benden sil')
kontrol('Onay soruyor', await B.isVisible('#diyalog.acik'))
await B.click('#d-hayir')
kontrol('Vazgeçince silinmiyor', (await balonlar(B)).includes('bir'))
await balonaBasiliTut(B, 'bir'); await menuSec(B, 'Benden sil'); await onayla(B)
kontrol('B\'de "bir" tamamen kalktı', await sartBekle(async () => !(await balonlar(B)).includes('bir'), 3000), JSON.stringify(await balonlar(B)))
await bekle(1500)
kontrol('A\'da "bir" duruyor', (await balonlar(A)).includes('bir'))

console.log('3) Herkesten sil')
await balonaBasiliTut(A, 'gizli şey'); await menuSec(A, 'Herkesten sil'); await onayla(A)
kontrol('A\'da yerine "silindi" yazıyor', await sartBekle(async () => (await balonlar(A)).filter((x) => x === '[silindi]').length === 1, 3000), JSON.stringify(await balonlar(A)))
kontrol('B\'de de "silindi" oldu', await sartBekle(async () => !(await balonlar(B)).includes('gizli şey') && (await balonlar(B)).includes('[silindi]'), 8000), JSON.stringify(await balonlar(B)))
kontrol('B\'nin veritabanında metin kalmadı', await B.evaluate(async () => !(await window.__yagimesaj.db.all('mesajlar')).some((m) => m.metin === 'gizli şey')))
await B.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/silme-alici.png' })
await balonaBasiliTut(A, 'son mesaj'); await menuSec(A, 'Herkesten sil'); await onayla(A)
await sartBekle(async () => (await balonlar(B)).filter((x) => x === '[silindi]').length === 2, 8000)
await B.click('#s-geri')
kontrol('Listede son mesaj önizlemesi "silindi"', (await B.textContent('#kisiler')).includes('Bu mesaj silindi'), await B.textContent('#kisiler .onizle'))
await B.click('#kisiler .kisi')

console.log('4) Fotoğraf silme')
await A.setInputFiles('#s-dosya', '/home/claude/yagimesaj_dev/deneme_foto/yonlu.jpg')
await sartBekle(async () => (await B.evaluate(async () => (await window.__yagimesaj.db.all('mesajlar')).some((m) => m.foto?.hazir))), 15000)
await balonaBasiliTut(A, ''); // son balon fotoğraf
const fotoMenu = await A.$$eval('#menu .menu-oge', (l) => l.map((x) => x.textContent))
kontrol('Fotoğrafta "Kaydet / Paylaş" var, "Kopyala" yok', fotoMenu.includes('Kaydet / Paylaş') && !fotoMenu.includes('Kopyala'), JSON.stringify(fotoMenu))
await menuSec(A, 'Herkesten sil'); await onayla(A)
kontrol('B\'de fotoğraf silindi ve görsel kaldırıldı', await sartBekle(async () => B.evaluate(async () => {
  const db = window.__yagimesaj.db; const ms = await db.all('mesajlar'); const f = ms.filter((m) => m.foto); const gorsel = await db.anahtarlar('gorseller')
  return f.length === 0 && gorsel.length === 0
}), 8000))

console.log('5) Yetkisiz silme')
const idBir = await A.evaluate(async () => (await window.__yagimesaj.db.all('mesajlar')).find((m) => m.metin === 'üç').id)
const havuz = new SimplePool()
const silYolla = async (sk, icerik, alici) => { const r = nip59.createRumor({ kind: 7105, content: JSON.stringify(icerik), created_at: Math.floor(Date.now() / 1000), tags: [['p', alici]] }, sk); await Promise.any(havuz.publish(['ws://localhost:7777'], nip59.createWrap(nip59.createSeal(r, sk, alici), alici))) }
const skB = Uint8Array.from(await B.evaluate(() => [...window.__yagimesaj.D.sk]))
await silYolla(skB, { kapsam: 'herkes', ids: [idBir] }, pkA)            // B, A'nın mesajını silmeye çalışıyor
await silYolla(skB, { kapsam: 'ben', ids: [idBir] }, pkA)               // "benden" kapsamını başkası kullanamaz
await silYolla(generateSecretKey(), { kapsam: 'herkes', ids: [idBir] }, pkA)
await bekle(2000)
kontrol('Başkası benim mesajımı silemiyor', (await balonlar(A)).includes('üç'), JSON.stringify(await balonlar(A)))
havuz.close(['ws://localhost:7777'])

console.log('6) İnternetsizken herkesten sil → internet gelince')
await cB.setOffline(true); await B.evaluate(() => window.dispatchEvent(new Event('offline')))
await balonaBasiliTut(B, 'İnternetsiz deneme').catch(() => {})
await B.keyboard.press('Escape').catch(() => {})
await B.evaluate(() => document.getElementById('menu').classList.remove('acik'))
await B.fill('#s-metin', 'B yazdı sonra silecek'); await B.click('#s-gonder')
await bekle(500)
await balonaBasiliTut(B, 'B yazdı sonra silecek'); await menuSec(B, 'Herkesten sil'); await onayla(B)
kontrol('Gönderilemeden silinen mesaj B\'de "silindi"', await sartBekle(async () => (await balonlar(B)).at(-1) === '[silindi]', 3000))
await cB.setOffline(false); await B.evaluate(() => window.dispatchEvent(new Event('online')))
await bekle(4000)
kontrol('Mesaj geri dirilmedi (gönderim iptal)', (await balonlar(B)).at(-1) === '[silindi]' && !(await balonlar(A)).includes('B yazdı sonra silecek'), JSON.stringify((await balonlar(A)).slice(-2)))
kontrol('Silme kuyruğu boşaldı', await sartBekle(async () => (await B.evaluate(async () => ((await window.__yagimesaj.db.get('ayar', 'silKuyrugu')) || []).length)) === 0, 8000))

console.log('7) Geri yüklemede silinenler geri gelmiyor')
const nsecB = await B.evaluate(async () => (await import('./lib/nostr.js')).nip19.nsecEncode(window.__yagimesaj.D.sk))
const { p: C } = await cihaz('C')
await C.click('#k-kurtar-ac'); await C.fill('#k-anahtar', nsecB); await C.fill('#k-ad2', 'Burak'); await C.click('#k-geri-yukle'); await C.waitForSelector('#liste.acik')
await sartBekle(async () => (await C.evaluate(async () => (await window.__yagimesaj.db.all('mesajlar')).length)) >= 4, 15000)
await bekle(3000)
const cMesaj = await C.evaluate(async () => (await window.__yagimesaj.db.all('mesajlar')).map((m) => m.silindi ? '[silindi]' : (m.metin || '?')))
kontrol('"Benden sil"inen "bir" geri gelmedi', !cMesaj.includes('bir'), JSON.stringify(cMesaj))
kontrol('Herkesten silinenler metinsiz "silindi" olarak geldi', !cMesaj.includes('gizli şey') && !cMesaj.includes('son mesaj') && cMesaj.filter((x) => x === '[silindi]').length >= 2, JSON.stringify(cMesaj))
kontrol('Silinmeyenler yerinde', ['iki', 'üç'].every((x) => cMesaj.includes(x)))

console.log(hatalar.length ? 'SAYFA HATALARI:\n' + hatalar.join('\n') : 'SAYFA HATALARI: yok')
if (hatalar.length) hata++
console.log(hata ? `SONUÇ: ${hata} HATA` : 'SONUÇ: HEPSİ GEÇTİ')
await t.close()
