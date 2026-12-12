import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import { writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
const URL_ = 'http://localhost:8080/?roleler=ws://localhost:7777'
const CHROME = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'
const telefon = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'tr-TR' }
let hata = 0
const kontrol = (ad, k, d = '') => { console.log((k ? '  OK   ' : '  HATA ') + ad + (d ? '  -> ' + d : '')); if (!k) hata++ }

// 1) A'nın QR kodunu uygulamanın kendisinden al
let t = await chromium.launch({ executablePath: CHROME })
const A = await (await t.newContext(telefon)).newPage()
await A.goto(URL_); await A.fill('#k-ad', 'Yağız'); await A.click('#k-basla'); await A.waitForSelector('#liste.acik')
await A.click('#l-ekle'); await A.waitForSelector('#ekle.acik')
const png = await A.evaluate(() => document.getElementById('qr').toDataURL('image/png'))
const pkA = await A.evaluate(() => window.__yagimesaj.D.pk)
writeFileSync('/home/claude/yagimesaj_dev/qr.png', Buffer.from(png.split(',')[1], 'base64'))
await t.close()

// 2) QR'dan "kamera görüntüsü" videosu: ekranda biraz eğik ve küçük dursun (gerçekçi)
execSync(`ffmpeg -y -loglevel error -loop 1 -i qr.png -vf "scale=300:300,rotate=0.12:fillcolor=white:ow=330:oh=330,pad=640:480:(ow-iw)/2+30:(oh-ih)/2-10:color=0xd8d4c8" -t 4 -r 15 -pix_fmt yuv420p qr.y4m`)
console.log('  kamera videosu hazır')

// 3) Ahmet kamerayla okutuyor
t = await chromium.launch({ executablePath: CHROME, args: [
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--use-file-for-fake-video-capture=/home/claude/yagimesaj_dev/qr.y4m'] })
const bB = await t.newContext({ ...telefon, permissions: ['camera'] })
const B = await bB.newPage()
const hatalar = []; B.on('pageerror', (e) => hatalar.push(e.message))
await B.goto(URL_); await B.fill('#k-ad', 'Ahmet'); await B.click('#k-basla'); await B.waitForSelector('#liste.acik')
await B.click('#l-ekle'); await B.click('.sekme[data-bolum="okut"]')
const okundu = await B.waitForSelector('#sohbet.acik', { timeout: 10000 }).then(() => true).catch(() => false)
kontrol('kamera QR kodu okudu ve sohbet açıldı', okundu)
if (okundu) {
  kontrol('eklenen kişi "Yağız"', (await B.textContent('#s-ad')) === 'Yağız')
  const eklenen = await B.evaluate(() => [...window.__yagimesaj.D.kisiler.keys()])
  kontrol('doğru anahtar eklendi', eklenen.length === 1 && eklenen[0] === pkA)
  const kameraKapali = await B.evaluate(() => !document.getElementById('video').srcObject)
  kontrol('okuduktan sonra kamera kapandı', kameraKapali)
} else {
  console.log('  bilgi:', await B.textContent('#okut-bilgi'))
  await B.screenshot({ path: '/home/claude/yagimesaj_dev/goruntu/qr-hata.png' })
}
kontrol('sayfa hatası yok', !hatalar.length, hatalar.join(' | '))
await t.close()
console.log('SONUÇ:', hata ? hata + ' HATA' : 'HEPSİ GEÇTİ')
