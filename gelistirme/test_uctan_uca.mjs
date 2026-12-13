import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import { WebSocket } from 'ws'
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools/pure'
import * as nip59 from 'nostr-tools/nip59'
import * as nip19 from 'nostr-tools/nip19'

const ROLELER = 'ws://localhost:7777,ws://localhost:7778,ws://localhost:7799'  // 7799: bilerek ölü
const URL_ = `http://localhost:8080/?roleler=${ROLELER}`
const GORUNTU = '/home/claude/yagimesaj_dev/goruntu'
let hata = 0
const kontrol = (ad, kosul, detay = '') => { console.log((kosul ? '  OK   ' : '  HATA ') + ad + (detay ? '  -> ' + detay : '')); if (!kosul) hata++ }
const bekle = (ms) => new Promise((r) => setTimeout(r, ms))
async function sartBekle(fn, ms = 8000) { const s = Date.now(); while (Date.now() - s < ms) { if (await fn()) return true; await bekle(150) } return false }

const tarayici = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' })
const telefon = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' }
const konsolHatalari = []
async function sayfaAc(baglam, ad) {
  const s = await baglam.newPage()
  s.on('pageerror', (e) => konsolHatalari.push(`[${ad}] sayfa hatası: ${e.message}`))
  s.on('console', (m) => { if (m.type() === 'error' && !/7799|ERR_CONNECTION_REFUSED/.test(m.text())) konsolHatalari.push(`[${ad}] ${m.text()}`) })
  s.on('dialog', (d) => { konsolHatalari.push(`[${ad}] BEKLENMEYEN DİYALOG: ${d.message()}`); d.dismiss() })
  await s.goto(URL_)
  return s
}
async function kaydol(s, ad) {
  await s.waitForSelector('#karsilama.acik')
  await s.fill('#k-ad', ad)
  await s.click('#k-basla')
  await s.waitForSelector('#liste.acik')
}
const kisiSayisi = (s) => s.evaluate(() => document.querySelectorAll('#kisiler .kisi').length)
const balonlar = (s) => s.evaluate(() => [...document.querySelectorAll('#mesajlar .balon-satir')].map((b) => ({ ben: b.classList.contains('ben'), metin: b.querySelector('.balon > span').textContent, durum: b.querySelector('.alt span:nth-child(2)')?.title || '' })))
async function yaz(s, metin) { await s.fill('#s-metin', metin); await s.click('#s-gonder') }

console.log('1) Kayıt')
const bA = await tarayici.newContext(telefon), bB = await tarayici.newContext(telefon)
let A = await sayfaAc(bA, 'A'), B = await sayfaAc(bB, 'B')
await s_ekran(A, '01-karsilama')
await kaydol(A, 'Yağız'); await kaydol(B, 'Ahmet')
kontrol('iki kişi de kayıt oldu', true)
await s_ekran(A, '02-bos-liste')

console.log('2) Kodumu göster (QR)')
await A.click('#l-ekle'); await A.waitForSelector('#ekle.acik')
const qrDolu = await A.evaluate(() => { const c = document.getElementById('qr'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 50) k++; return { w: c.width, koyu: k } })
kontrol('QR çizildi', qrDolu.w > 200 && qrDolu.koyu > 1000, JSON.stringify(qrDolu))
await s_ekran(A, '03-kodum')
const linkA = await A.evaluate(() => window.__yagimesaj.paylasimLinki())
kontrol('paylaşım linki npub ve ad içeriyor', /#ekle=npub1[a-z0-9]{58}&ad=Ya%C4%9F%C4%B1z/.test(linkA), linkA.split('#')[1])
await A.click('#e-geri')

console.log('3) B, A\'nın kodunu yapıştırıp ekliyor')
await B.click('#l-ekle'); await B.click('.sekme[data-bolum="yapistir"]')
await B.fill('#yapistir-alan', 'Selam, beni ekle: ' + linkA)
await B.click('#yapistir-ekle')
await B.waitForSelector('#sohbet.acik')
kontrol('B sohbet ekranında, başlık "Yağız"', (await B.textContent('#s-ad')) === 'Yağız')

console.log('4) B -> A ilk mesaj')
await yaz(B, 'Merhaba Yağız!')
const ULASTI = ['Gönderildi', 'Telefonuna ulaştı', 'Görüldü']
const iletildiB = await sartBekle(async () => (await balonlar(B)).some((b) => b.metin === 'Merhaba Yağız!' && ULASTI.includes(b.durum)))
kontrol('B tarafında tik (iletildi)', iletildiB, JSON.stringify(await balonlar(B)))
const geldiA = await sartBekle(async () => (await kisiSayisi(A)) === 1)
kontrol('A listesinde yeni kişi belirdi', geldiA)
const satirA = await A.evaluate(() => { const k = document.querySelector('#kisiler .kisi'); return k && { ad: k.querySelector('.ad').textContent, onizle: k.querySelector('.onizle').textContent, rozet: k.querySelector('.rozet')?.textContent } })
kontrol('ad mesajdan öğrenildi: "Ahmet"', satirA?.ad === 'Ahmet', JSON.stringify(satirA))
kontrol('okunmamış rozeti 1', satirA?.rozet === '1')
await s_ekran(A, '04-liste-yeni-mesaj')

console.log('5) A cevap veriyor, B açık sohbette alıyor')
await A.click('#kisiler .kisi')
await A.waitForSelector('#sohbet.acik')
await sartBekle(async () => (await balonlar(A)).length === 1)
await yaz(A, 'Selam Ahmet, nasılsın? 🙂')
await yaz(A, 'Bu mesajı kimse okuyamıyor.\nİki satır da yazabiliyorum.')
const geldiB = await sartBekle(async () => (await balonlar(B)).filter((b) => !b.ben).length === 2)
kontrol('B iki cevabı da aldı', geldiB, JSON.stringify(await balonlar(B)))
const sira = (await balonlar(B)).map((b) => b.metin)
kontrol('sıra doğru', sira[0] === 'Merhaba Yağız!' && sira[1].startsWith('Selam') && sira[2].startsWith('Bu mesaj'), JSON.stringify(sira))
await sartBekle(async () => (await balonlar(A)).filter((b) => b.ben && ULASTI.includes(b.durum)).length === 2)
await s_ekran(A, '05-sohbet-A'); await s_ekran(B, '06-sohbet-B')

console.log('5b) Aynı saniyede 5 mesaj: sıra korunmalı')
for (let i = 1; i <= 5; i++) await yaz(A, 'hızlı ' + i)
await sartBekle(async () => (await balonlar(B)).filter((b) => b.metin.startsWith('hızlı')).length === 5)
const hizli = (await balonlar(B)).filter((b) => b.metin.startsWith('hızlı')).map((b) => b.metin)
kontrol('B tarafında 1-2-3-4-5 sırasıyla', JSON.stringify(hizli) === JSON.stringify(['hızlı 1','hızlı 2','hızlı 3','hızlı 4','hızlı 5']), JSON.stringify(hizli))
const hizliA = (await balonlar(A)).filter((b) => b.metin.startsWith('hızlı')).map((b) => b.metin)
kontrol('A tarafında da sıralı', JSON.stringify(hizliA) === JSON.stringify(['hızlı 1','hızlı 2','hızlı 3','hızlı 4','hızlı 5']), JSON.stringify(hizliA))

console.log('6) Zararlı içerik metin olarak gösterilmeli')
await yaz(B, '<img src=x onerror="document.title=\'HACK\'"><b>kalın değil</b>')
await sartBekle(async () => (await balonlar(A)).some((b) => b.metin.includes('<img')))
const baslikA = await A.title(), htmlVarMi = await A.evaluate(() => !!document.querySelector('#mesajlar img, #mesajlar .balon b'))
kontrol('kod çalışmadı, etiket oluşmadı', baslikA === 'YagiMesaj' && !htmlVarMi, `başlık=${baslikA} etiket=${htmlVarMi}`)

console.log('7) A kapalıyken gelen mesaj, A açınca düşmeli')
const skA = await A.evaluate(async () => { const { db } = window.__yagimesaj; return db.get('ayar', 'sk') })
await A.close()
await yaz(B, 'Sen yokken yazdım, görüyor musun?')
await sartBekle(async () => (await balonlar(B)).some((b) => b.metin.startsWith('Sen yokken') && ULASTI.includes(b.durum)))
A = await sayfaAc(bA, 'A2')
await A.waitForSelector('#liste.acik')
const cevrimdisi = await sartBekle(async () => A.evaluate(() => document.querySelector('#kisiler .onizle')?.textContent.startsWith('Sen yokken')))
kontrol('kapalıyken gelen mesaj açılınca geldi', cevrimdisi)

console.log('8) Sayfa yenilenince geçmiş duruyor')
await B.reload(); await B.waitForSelector('#liste.acik'); await B.click('#kisiler .kisi')
await sartBekle(async () => (await balonlar(B)).length >= 10)
kontrol('B geçmişi 10 mesaj', (await balonlar(B)).length === 10, String((await balonlar(B)).length))

console.log('9) Sahte mesaj numarası reddedilmeli')
const pkA = await A.evaluate(() => window.__yagimesaj.D.pk)
const kotuSk = generateSecretKey()
const r = nip59.createRumor({ kind: 14, content: 'SAHTE', created_at: Math.floor(Date.now() / 1000), tags: [['p', pkA], ['ad', 'Kötü']] }, kotuSk)
r.id = 'ab'.repeat(32)
const sahte = nip59.createWrap(nip59.createSeal(r, kotuSk, pkA), pkA)
await new Promise((ok) => { const w = new WebSocket('ws://localhost:7777'); w.on('open', () => w.send(JSON.stringify(['EVENT', sahte]))); w.on('message', () => { w.close(); ok() }) })
// ayrıca: geçerli imzalı ama başkası adına konuşan (söylenti pubkey'i farklı) sahte
const masum = getPublicKey(generateSecretKey())
const r2 = nip59.createRumor({ kind: 14, content: 'BAŞKASI ADINA', created_at: Math.floor(Date.now() / 1000), tags: [['p', pkA]] }, kotuSk)
r2.pubkey = masum
const sahte2 = nip59.createWrap(nip59.createSeal(r2, kotuSk, pkA), pkA)
await new Promise((ok) => { const w = new WebSocket('ws://localhost:7777'); w.on('open', () => w.send(JSON.stringify(['EVENT', sahte2]))); w.on('message', () => { w.close(); ok() }) })
await bekle(1500)
const metinlerA = await A.evaluate(async () => (await window.__yagimesaj.db.all('mesajlar')).map((m) => m.metin))
kontrol('sahte numaralı mesaj kayda girmedi', !metinlerA.includes('SAHTE'))
kontrol('başkası adına mesaj kayda girmedi', !metinlerA.includes('BAŞKASI ADINA'))
kontrol('A listesinde hâlâ 1 kişi', (await kisiSayisi(A)) === 1, String(await kisiSayisi(A)))

console.log('10) Kurtarma anahtarıyla başka cihazda geri yükleme (sadece kimlik soran röle)')
const nsecA = nip19.nsecEncode(Uint8Array.from(Buffer.from(skA, 'hex')))
const bC = await tarayici.newContext(telefon)
const C = await bC.newPage()
C.on('pageerror', (e) => konsolHatalari.push('[C] ' + e.message))
await C.goto('http://localhost:8080/?roleler=ws://localhost:7778')        // sadece kimlik isteyen röle
await C.waitForSelector('#karsilama.acik')
await C.click('#k-kurtar-ac'); await C.fill('#k-anahtar', nsecA); await C.fill('#k-ad2', 'Yağız'); await C.click('#k-geri-yukle')
await C.waitForSelector('#liste.acik')
const geriGeldi = await sartBekle(async () => (await kisiSayisi(C)) === 1, 10000)
kontrol('kişi geri geldi', geriGeldi)
if (geriGeldi) {
  await C.click('#kisiler .kisi'); await sartBekle(async () => (await balonlar(C)).length >= 10, 8000)
  const bc = await balonlar(C)
  kontrol('kendi gönderdiklerim de doğru sohbete geldi (7 benden, 3 ondan)', bc.filter((b) => b.ben).length === 7 && bc.filter((b) => !b.ben).length === 3, JSON.stringify(bc.map((b) => (b.ben ? 'BEN: ' : 'O: ') + b.metin.slice(0, 18))))
  kontrol('karşı tarafın adı "Ahmet"', (await C.textContent('#s-ad')) === 'Ahmet')
  const bSira = (await balonlar(B)).map((b) => b.metin), cSira = bc.map((b) => b.metin)
  kontrol('geri yüklenen sohbet B ile aynı sırada', JSON.stringify(bSira) === JSON.stringify(cSira), JSON.stringify(cSira.map((m) => m.slice(0, 10))))
}

console.log('11) İnternet kesilince mesaj bekletilip, gelince gönderilmeli')
await B.click('#s-geri').catch(() => {}); await B.click('#kisiler .kisi')
await bB.setOffline(true)
await B.evaluate(() => window.dispatchEvent(new Event('offline')))
await yaz(B, 'İnternetsiz yazdım')
await bekle(800)
const bekleyen = (await balonlar(B)).find((b) => b.metin === 'İnternetsiz yazdım')
kontrol('internetsizken "bekliyor" durumunda', bekleyen?.durum === 'İnternet bekleniyor', bekleyen?.durum)
await bB.setOffline(false)
await B.evaluate(() => window.dispatchEvent(new Event('online')))
const gitti = await sartBekle(async () => (await balonlar(B)).some((b) => b.metin === 'İnternetsiz yazdım' && ULASTI.includes(b.durum)), 10000)
kontrol('internet gelince gitti', gitti, (await balonlar(B)).find((b) => b.metin === 'İnternetsiz yazdım')?.durum)
await A.click('#kisiler .kisi')
kontrol('A aldı', await sartBekle(async () => (await balonlar(A)).some((b) => b.metin === 'İnternetsiz yazdım')))

console.log('12) Kendi kodunu ekleyemesin')
await A.click('#s-geri'); await A.click('#l-ekle'); await A.click('.sekme[data-bolum="yapistir"]')
await A.fill('#yapistir-alan', linkA); await A.click('#yapistir-ekle')
await bekle(300)
kontrol('kendini ekleyemedi', (await kisiSayisi(A)) === 1)
await A.click('#e-geri')

console.log('13) Ayarlar ekranı')
await A.click('#l-ayarlar'); await A.waitForSelector('#ayarlar.acik'); await bekle(3200)
const roleDurum = await A.evaluate(() => [...document.querySelectorAll('.role-satir')].map((r) => r.textContent))
kontrol('3 röle listelendi, 2 bağlı, ölü olan bağlı değil', roleDurum.length === 3 && roleDurum.filter((t) => t.endsWith('bağlı') && !t.endsWith('değil')).length === 2, JSON.stringify(roleDurum))
await s_ekran(A, '07-ayarlar')

console.log()
console.log('KONSOL HATALARI:', konsolHatalari.length ? '\n  ' + konsolHatalari.join('\n  ') : 'yok')
console.log('SONUÇ:', hata === 0 && !konsolHatalari.length ? 'HEPSİ GEÇTİ' : `${hata} HATA, ${konsolHatalari.length} konsol hatası`)
await tarayici.close()

async function s_ekran(s, ad) { await bekle(250); await s.screenshot({ path: `${GORUNTU}/${ad}.png` }) }
