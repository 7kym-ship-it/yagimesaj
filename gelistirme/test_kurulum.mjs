import { nip19, getPublicKey } from 'nostr-tools'
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
const URL_ = 'http://localhost:8080/?roleler=ws://localhost:7777'
const t = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' })
const UA = {
  safari26: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  safari17: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1',
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22G86 Instagram 380.0.0.29.98',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
}
const sonuc = []; let hata = 0
const kontrol = (ad, kosul, ek = '') => { sonuc.push(`${kosul ? 'GEÇTİ' : 'KALDI'}  ${ad} ${ek}`); if (!kosul) hata++ }
async function ac(ua, { tema = 'dark', standalone = false, yol = '' } = {}) {
  const c = await t.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'tr-TR', colorScheme: tema, userAgent: ua })
  await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:8080' })
  if (standalone) await c.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }))
  const p = await c.newPage(); const hatalar = []; p.on('pageerror', (e) => hatalar.push(e.message))
  await p.goto(URL_ + yol); await p.waitForTimeout(700)
  return { c, p, hatalar }
}
const ekran = (p) => p.evaluate(() => document.querySelector('.ekran.acik')?.id)
const adimlar = (p) => p.$$eval('#kur-adimlar li', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
const okGorunur = (p) => p.$eval('#kur-ok', (e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().right)

// 1) iOS 26 Safari, yeni kullanıcı
{ const { c, p, hatalar } = await ac(UA.safari26)
  kontrol('iOS26: kurulum ekranı ilk açılışta çıkıyor', await ekran(p) === 'kur')
  const a = await adimlar(p)
  kontrol('iOS26: ••• → Paylaş → Ana Ekrana Ekle → Ekle → ikondan aç', a.length === 5 && a[0].includes('•••') && a[1].includes('Paylaş') && a[2].includes('Ana Ekrana Ekle') && a[4].includes('ikon'), JSON.stringify(a))
  const sag = await okGorunur(p); kontrol('iOS26: ok sağ altta', sag > 330, String(sag))
  kontrol('iOS26: not kutusu yok (yeni kullanıcı)', await p.$eval('#kur-not', (e) => e.hidden))
  await p.screenshot({ path: 'goruntu/kur-ios26-koyu.png' })
  await p.click('#kur-gec'); kontrol('Eklemeden devam et → karşılama', await ekran(p) === 'karsilama')
  await p.reload(); await p.waitForTimeout(500); kontrol('Geçtikten sonra tekrar çıkmıyor', await ekran(p) === 'karsilama')
  await p.fill('#k-ad', 'Deneme'); await p.click('#k-basla'); await p.waitForSelector('#liste.acik')
  kontrol('Listede ana ekran ipucu var', await p.$eval('#ipucu', (e) => e.classList.contains('acik')))
  await p.click('#ipucu-metin'); kontrol('İpucuna dokununca rehber açılıyor', await ekran(p) === 'kur')
  const notMetin = await p.$eval('#kur-not', (e) => e.hidden ? '' : e.innerText)
  kontrol('Kayıtlı kullanıcıya anahtar taşıma notu', notMetin.includes('Kurtarma anahtarım var'))
  await p.click('#kur-not .btn'); await p.waitForTimeout(300)
  const pano = await p.evaluate(() => navigator.clipboard.readText())
  const pk = await p.evaluate(() => window.__yagimesaj.D.pk)
  kontrol('Anahtar panoya doğru kopyalandı (kendi hesabının anahtarı)', pano.startsWith('nsec1') && getPublicKey(nip19.decode(pano).data) === pk)
  await p.screenshot({ path: 'goruntu/kur-ios26-kayitli.png' })
  await p.click('#kur-gec'); kontrol('Kayıtlıyken geç → liste', await ekran(p) === 'liste')
  kontrol('iOS26: sayfa hatası yok', hatalar.length === 0, hatalar.join(' | '))
  await c.close() }

// 2) iOS 17 Safari, açık tema
{ const { c, p } = await ac(UA.safari17, { tema: 'light' })
  const a = await adimlar(p)
  kontrol('iOS17: Paylaş ile başlıyor, ••• yok', a[0].includes('Alttaki Paylaş') && !a.join().includes('•••') && a.length === 4, JSON.stringify(a))
  const sag = await okGorunur(p); kontrol('iOS17: ok ortada', sag > 200 && sag < 230, String(sag))
  await p.screenshot({ path: 'goruntu/kur-ios17-acik.png' }); await c.close() }

// 3) iOS Chrome + davet linki
{ const davet = '#ekle=npub1xyz&ad=Ali'
  const { c, p } = await ac(UA.chrome, { yol: davet })
  const a = await adimlar(p)
  kontrol('Chrome iOS: Safari\'de aç yönlendirmesi', a[1].includes('Safari') && a.length === 3, JSON.stringify(a))
  kontrol('Chrome iOS: ok yok', !(await okGorunur(p)))
  await p.click('#kur-not .btn'); await p.waitForTimeout(300)
  const pano = await p.evaluate(() => navigator.clipboard.readText())
  kontrol('Chrome iOS: davetli link kopyalandı', pano.endsWith(davet), pano)
  await p.screenshot({ path: 'goruntu/kur-chrome.png' }); await c.close() }

// 4) Instagram içi tarayıcı
{ const { c, p } = await ac(UA.instagram)
  kontrol('Instagram: uygulama içi uyarısı', (await p.textContent('#kur-aciklama')).includes('uygulamanın içinden')); await c.close() }

// 5) iOS 26 Safari + davet linki (yeni kullanıcı)
{ const davet = '#ekle=npub1abc&ad=Elif'
  const { c, p } = await ac(UA.safari26, { yol: davet })
  kontrol('Davetle gelen: davet notu var', (await p.$eval('#kur-not', (e) => e.innerText)).includes('Davet'))
  await p.click('#kur-not .btn'); await p.waitForTimeout(300)
  kontrol('Davet kopyalandı', (await p.evaluate(() => navigator.clipboard.readText())).endsWith(davet)); await c.close() }

// 6) Ana ekrandan açılmış (standalone)
{ const { c, p } = await ac(UA.safari26, { standalone: true })
  kontrol('Ana ekrandan açılınca rehber çıkmıyor', await ekran(p) === 'karsilama')
  await p.fill('#k-ad', 'X'); await p.click('#k-basla'); await p.waitForSelector('#liste.acik')
  kontrol('Ana ekrandan açılınca ipucu yok', !(await p.$eval('#ipucu', (e) => e.classList.contains('acik')))); await c.close() }

// 7) Android ve masaüstü etkilenmiyor
{ const { c, p } = await ac(UA.android); kontrol('Android: rehber yok', await ekran(p) === 'karsilama'); await c.close() }

console.log(sonuc.join('\n')); console.log(hata ? `\nSONUÇ: ${hata} KALDI` : '\nSONUÇ: HEPSİ GEÇTİ')
await t.close()
