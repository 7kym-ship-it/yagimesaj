// Önbellekten eski sayfa + yeni kod gelirse: bir kere taze yükleyip düzgün açılmalı, döngüye girmemeli
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'
import fs from 'node:fs'
let hata = 0; const k = (a, c, d = '') => { console.log((c ? '  OK   ' : '  HATA ') + a + (d ? '  -> ' + d : '')); if (!c) hata++ }
const t = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' })
const yeni = fs.readFileSync('/home/claude/yagimesaj/index.html', 'utf8')
const eski = yeni.replace(/<meta name="yagimesaj-surum"[^>]*>\n?/, '').replace(/<button class="ek-btn" id="s-foto"[\s\S]*?<\/button>/, '')
for (const [ad, kacKereEski] of [['eski sayfa bir kez', 1], ['sunucu hep eski veriyor (döngü olmamalı)', 99]]) {
  const c = await t.newContext(); const p = await c.newPage(); const hatalar = []; p.on('pageerror', (e) => hatalar.push(e.message))
  let sayfaIstegi = 0
  await c.route('http://localhost:8080/', (r) => { sayfaIstegi++; r.fulfill({ status: 200, contentType: 'text/html', body: sayfaIstegi <= kacKereEski ? eski : yeni }) })
  let yuklenme = 0; p.on('load', () => yuklenme++)
  await p.goto('http://localhost:8080/'); await p.waitForTimeout(2500)
  const durum = await p.evaluate(() => ({ surum: window.__yagimesaj?.SURUM, ekran: document.querySelector('.ekran.acik')?.id }))
  console.log(ad)
  if (kacKereEski === 1) {
    k('Bir kere yeniden yüklendi', yuklenme === 2, String(yuklenme))
    k('Yeni sürümle açıldı, hata yok', durum.surum === '0.6.2' && durum.ekran === 'karsilama' && !hatalar.length, JSON.stringify(durum) + hatalar.join('|'))
  } else {
    k('En fazla bir kere yeniden yükledi (döngü yok)', yuklenme === 2, String(yuklenme))
  }
  await c.close()
}
console.log(hata ? `SONUÇ: ${hata} HATA` : 'SONUÇ: HEPSİ GEÇTİ'); await t.close()
