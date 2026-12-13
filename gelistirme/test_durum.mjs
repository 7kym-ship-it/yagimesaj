// Gönderildi / telefonuna ulaştı / görüldü / yazıyor testi
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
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
  const p = await c.newPage(); p.on('pageerror', (e) => hatalar.push(`[${ad}] ${e.message}`))
  await p.goto(URL_); return { c, p }
}
const { c: cA, p: A } = await cihaz('A'), { c: cB, p: B } = await cihaz('B')
for (const [p, ad] of [[A, 'Ayşe'], [B, 'Burak']]) { await p.fill('#k-ad', ad); await p.click('#k-basla'); await p.waitForSelector('#liste.acik') }
const linkA = await A.evaluate(() => window.__yagimesaj.paylasimLinki()), linkB = await B.evaluate(() => window.__yagimesaj.paylasimLinki())
await B.click('#l-ekle'); await B.click('.sekme[data-bolum="yapistir"]'); await B.fill('#yapistir-alan', linkA); await B.click('#yapistir-ekle'); await B.waitForSelector('#sohbet.acik')
await A.click('#l-ekle'); await A.click('.sekme[data-bolum="yapistir"]'); await A.fill('#yapistir-alan', linkB); await A.click('#yapistir-ekle'); await A.waitForSelector('#sohbet.acik')
await B.click('#s-geri')   // B listede bekliyor, sohbet kapalı
const pkA = await A.evaluate(() => window.__yagimesaj.D.pk), pkB = await B.evaluate(() => window.__yagimesaj.D.pk)

const sonDurum = (p) => p.evaluate(() => { const l = [...document.querySelectorAll('.balon-satir.ben .durum-ik')]; return l.length ? l[l.length - 1].className.replace('durum-ik ', '') : null })
const dbDurum = (p, metin) => p.evaluate((x) => window.__yagimesaj.db.all('mesajlar').then((l) => l.find((m) => m.metin === x)?.durum), metin)
const yaz = async (p, metin) => { await p.fill('#s-metin', metin); await p.click('#s-gonder') }

console.log('1) Gönderildi → telefonuna ulaştı (B sohbeti açmadı)')
await yaz(A, 'Selam Burak')
kontrol('Önce gönderildi ya da ulaştı', await sartBekle(async () => ['iletildi', 'teslim'].includes(await sonDurum(A)), 6000))
kontrol('B\'nin telefonu alınca çift tik (teslim)', await sartBekle(async () => (await sonDurum(A)) === 'teslim', 8000), await sonDurum(A))
await bekle(1500)
kontrol('B sohbeti açmadığı için "görüldü" değil', (await sonDurum(A)) === 'teslim')

console.log('2) B sohbeti açınca görüldü')
await B.click('#kisiler .kisi')
kontrol('A\'da renkli çift tik (görüldü)', await sartBekle(async () => (await sonDurum(A)) === 'goruldu', 8000), await sonDurum(A))
const renk = await A.evaluate(() => { const l = [...document.querySelectorAll('.balon-satir.ben .durum-ik')]; return getComputedStyle(l[l.length - 1]).color })
kontrol('Görüldü tiki farklı renkte', renk === 'rgb(127, 240, 255)', renk)
await A.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/durum-goruldu.png' })

console.log('3) Yazıyor…')
await A.type('#s-metin', 'nası', { delay: 60 })
kontrol('B\'nin başlığında "yazıyor…"', await sartBekle(async () => (await B.textContent('#s-durum')).includes('yazıyor'), 4000), await B.textContent('#s-durum'))
await B.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/durum-yaziyor.png' })
kontrol('Yazmayı bırakınca 6-7 sn içinde kayboluyor', await sartBekle(async () => !(await B.textContent('#s-durum')).includes('yazıyor'), 9000))
await A.type('#s-metin', 'lsın', { delay: 60 })
await sartBekle(async () => (await B.textContent('#s-durum')).includes('yazıyor'), 4000)
await A.click('#s-gonder')
kontrol('Mesaj gelince "yazıyor…" hemen kalkıyor', await sartBekle(async () => !(await B.textContent('#s-durum')).includes('yazıyor') && (await B.textContent('#mesajlar')).includes('nasılsın'), 4000))
const yaziyorZarfiSaklandi = await B.evaluate(async () => (await window.__yagimesaj.db.all('zarflar')).length)
await B.click('#s-geri')
await A.type('#s-metin', 'x', { delay: 10 }); await bekle(3200); await A.type('#s-metin', 'y', { delay: 10 })
kontrol('Listede de "yazıyor…" görünüyor', await sartBekle(async () => (await B.textContent('#kisiler')).includes('yazıyor'), 4000))
await A.fill('#s-metin', '')
await B.click('#kisiler .kisi')

// Sahte ya da bayat "yazıyor" zarfları
{
  const { finalizeEvent } = await import('nostr-tools/pure'); const nip44 = await import('nostr-tools/nip44')
  const havuz2 = new SimplePool()
  const gecici = async (sk, zaman) => {
    const r = nip59.createRumor({ kind: 7104, content: '', created_at: zaman, tags: [['p', pkB]] }, sk)
    const muhur = nip59.createSeal(r, sk, pkB); const g = generateSecretKey()
    await Promise.any(havuz2.publish(['ws://localhost:7777'], finalizeEvent({ kind: 21059, created_at: Math.floor(Date.now() / 1000), tags: [['p', pkB]], content: nip44.encrypt(JSON.stringify(muhur), nip44.getConversationKey(g, pkB)) }, g)))
  }
  await gecici(generateSecretKey(), Math.floor(Date.now() / 1000))           // tanımadığı biri
  const skA = await A.evaluate(() => [...window.__yagimesaj.D.sk])
  await gecici(Uint8Array.from(skA), Math.floor(Date.now() / 1000) - 120)   // 2 dakika önceki
  await bekle(1500)
  kontrol('Tanımadığı kişinin ve bayat "yazıyor" gösterilmiyor', !(await B.textContent('#s-durum')).includes('yazıyor'))
  havuz2.close(['ws://localhost:7777'])
}

console.log('4) İnternetsizken')
await cB.setOffline(true); await B.evaluate(() => window.dispatchEvent(new Event('offline')))
await B.click('#s-geri')
await yaz(A, 'B internetsizken')
kontrol('B internetsizken "gönderildi"de kalıyor', await sartBekle(async () => (await dbDurum(A, 'B internetsizken')) === 'iletildi', 6000) && (await bekle(2500), (await dbDurum(A, 'B internetsizken')) === 'iletildi'))
await cB.setOffline(false); await B.evaluate(() => window.dispatchEvent(new Event('online')))
kontrol('B internete dönünce "ulaştı"', await sartBekle(async () => (await dbDurum(A, 'B internetsizken')) === 'teslim', 12000), await dbDurum(A, 'B internetsizken'))

console.log('5) Gizlilik ayarı kapalı')
await B.click('#l-ayarlar'); await B.click('label:has(#a-goruldu)')
kontrol('Ayar kapandı', !(await B.isChecked('#a-goruldu')))
await B.click('#a-geri'); await B.click('#kisiler .kisi')
await yaz(A, 'Gizli okuma')
kontrol('Yine de "ulaştı" gidiyor', await sartBekle(async () => (await dbDurum(A, 'Gizli okuma')) === 'teslim', 8000))
await bekle(2500)
kontrol('B sohbet açıkken bile "görüldü" gitmiyor', (await dbDurum(A, 'Gizli okuma')) === 'teslim')
await B.type('#s-metin', 'gizli yazıyorum', { delay: 50 }); await bekle(1500)
kontrol('B yazarken A\'da "yazıyor…" çıkmıyor', !(await A.textContent('#s-durum')).includes('yazıyor'))
await B.fill('#s-metin', '')
await B.click('#s-geri'); await B.click('#l-ayarlar'); await B.click('label:has(#a-goruldu)'); await B.click('#a-geri')
await B.click('#kisiler .kisi')
kontrol('Ayar tekrar açılınca bekleyen "görüldü" gidiyor', await sartBekle(async () => (await dbDurum(A, 'Gizli okuma')) === 'goruldu', 8000))

console.log('6) Sahte makbuzlar')
await B.click('#s-geri')
await yaz(A, 'Sahte deneme')
await sartBekle(async () => (await dbDurum(A, 'Sahte deneme')) === 'teslim', 8000)
const idSahte = await A.evaluate(() => window.__yagimesaj.db.all('mesajlar').then((l) => l.find((m) => m.metin === 'Sahte deneme').id))
const havuz = new SimplePool()
const yolla = async (sk, icerik) => { const r = nip59.createRumor({ kind: 7103, content: JSON.stringify(icerik), created_at: Math.floor(Date.now() / 1000), tags: [['p', pkA]] }, sk); await Promise.any(havuz.publish(['ws://localhost:7777'], nip59.createWrap(nip59.createSeal(r, sk, pkA), pkA))) }
await yolla(generateSecretKey(), { tur: 'goruldu', ids: [idSahte] })     // başka biri
await bekle(1500)
kontrol('Üçüncü kişi "görüldü" yapamıyor', (await dbDurum(A, 'Sahte deneme')) === 'teslim')
const skB = await B.evaluate(() => [...window.__yagimesaj.D.sk])
await yolla(Uint8Array.from(skB), { tur: 'tuhaf', ids: [idSahte] })
await yolla(Uint8Array.from(skB), { tur: 'goruldu', ids: 'liste değil' })
await bekle(1200)
kontrol('Bozuk makbuzlar yok sayılıyor', (await dbDurum(A, 'Sahte deneme')) === 'teslim')
await B.click('#kisiler .kisi')
await sartBekle(async () => (await dbDurum(A, 'Sahte deneme')) === 'goruldu', 8000)
await yolla(Uint8Array.from(skB), { tur: 'teslim', ids: [idSahte] })    // geç gelen eski makbuz
await bekle(1500)
kontrol('Durum geri düşmüyor (görüldü → teslim olmaz)', (await dbDurum(A, 'Sahte deneme')) === 'goruldu')
havuz.close(['ws://localhost:7777'])

console.log('7) Fotoğraf da "görüldü" alıyor')
await A.setInputFiles('#s-dosya', '/home/claude/yagimesaj_dev/deneme_foto/yonlu.jpg')
kontrol('Fotoğraf görüldü', await sartBekle(async () => (await A.evaluate(() => window.__yagimesaj.db.all('mesajlar').then((l) => l.find((m) => m.tur === 'foto')?.durum))) === 'goruldu', 15000))

console.log('8) "Yazıyor" kalıcı kayıt bırakmıyor')
const zarfSayisiA = await A.evaluate(async () => (await window.__yagimesaj.db.all('zarflar')).length)
kontrol('B\'nin veritabanında yazıyor zarfı birikmedi', yaziyorZarfiSaklandi < 20, String(yaziyorZarfiSaklandi))

console.log(hatalar.length ? 'SAYFA HATALARI:\n' + hatalar.join('\n') : 'SAYFA HATALARI: yok')
if (hatalar.length) hata++
console.log(hata ? `SONUÇ: ${hata} HATA` : 'SONUÇ: HEPSİ GEÇTİ')
await t.close()
