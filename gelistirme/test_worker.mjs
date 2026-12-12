// Worker'ı yerelde çalıştır: sahte push sunucusuna ilettiğini ve kötü istekleri reddettiğini dene
import w from './worker.mjs'
let hata = 0; const k = (a, c, e = '') => { console.log((c ? 'GEÇTİ ' : 'KALDI ') + a, e); if (!c) hata++ }
let son = null
globalThis.fetch = async (u, o) => { son = { u, o }; return new Response(null, { status: 201 }) }
const ist = (govde, yontem = 'POST', koken = 'https://7kym-ship-it.github.io') => w.fetch(new Request('https://x.workers.dev/', { method: yontem, headers: { Origin: koken, 'Content-Type': 'application/json' }, body: yontem === 'POST' ? JSON.stringify(govde) : undefined }))
const iyi = { adres: 'https://fcm.googleapis.com/fcm/send/abc', yetki: 'vapid t=aa.bb.cc, k=BXyz_-', govde: Buffer.from('merhaba').toString('base64url'), ttl: 60, aciliyet: 'high' }
let r = await ist(null, 'OPTIONS'); k('OPTIONS 204 + CORS', r.status === 204 && r.headers.get('access-control-allow-origin') === 'https://7kym-ship-it.github.io')
r = await ist(null, 'GET'); k('GET sağlık', (await r.json()).calisiyor === true)
r = await ist(iyi); const j = await r.json()
k('İletiyor, push sunucusunun cevabını döndürüyor', j.durum === 201 && son.u === iyi.adres)
k('Başlıklar doğru', son.o.headers.Authorization === iyi.yetki && son.o.headers.TTL === '60' && son.o.headers['Content-Encoding'] === 'aes128gcm' && Buffer.from(son.o.body).toString() === 'merhaba')
son = null; r = await ist({ ...iyi, adres: 'https://kotu.example.com/x' }); k('Yabancı sunucuya iletmiyor', r.status === 400 && son === null)
son = null; r = await ist({ ...iyi, adres: 'https://fcm.googleapis.com.kotu.com/x' }); k('Benzer adla kandırılamıyor', r.status === 400 && son === null)
son = null; r = await ist({ ...iyi, adres: 'https://web.push.apple.com/Qabc' }); k('Apple adresine iletiyor', (await r.json()).durum === 201 && son)
son = null; r = await ist({ ...iyi, yetki: 'Bearer xyz' }); k('Bozuk yetki reddediliyor', r.status === 400 && son === null)
son = null; r = await ist({ ...iyi, govde: Buffer.alloc(5000).toString('base64url') }); k('4KB üstü reddediliyor', r.status === 413 && son === null)
r = await w.fetch(new Request('https://x/', { method: 'POST', body: 'json degil' })); k('JSON değilse 400', r.status === 400)
r = await ist(iyi, 'POST', 'https://kotu.com'); k('Başka siteye CORS izni vermiyor', r.headers.get('access-control-allow-origin') === 'https://7kym-ship-it.github.io')
console.log(hata ? `SONUÇ: ${hata} KALDI` : 'SONUÇ: HEPSİ GEÇTİ')
