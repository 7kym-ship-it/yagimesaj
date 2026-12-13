// YagiMesaj — sunucusuz, uçtan uca şifreli mesajlaşma
// Mesajlar NIP-17 "hediye paketi" zarflarıyla (NIP-44 şifreleme) herkese açık
// Nostr rölelerine bırakılır. Röle zarfın içini de, gerçek göndereni de göremez.
import {
  generateSecretKey, getPublicKey, finalizeEvent, verifyEvent, getEventHash,
  SimplePool, nip19, nip44, nip59, bytesToHex, hexToBytes,
} from './lib/nostr.js'
import { vapidOlustur, vapidAcik, vapidYetki, pushSifrele, b64u } from './bildirim.js'

const SURUM = '0.6.3'
// Türkiye'den ölçüldü (13 Aralık 2026): hepsi kimliği her seferinde değişen şifreli zarfı
// kabul edip '#p' aramasıyla geri veriyor. Elenenler: relay.damus.io, relay.0xchat.com,
// nostr.oxtr.dev (bağlanamadı), relay.nostr.net (standart dışı kimlik isteği),
// offchain.pub ve nostr.bitcoiner.social (artık tanımadığı göndericiyi reddediyor),
// yabu.me (Türkiye'yi engelliyor), nostr.wine / nostr.land (ücretli).
const VARSAYILAN_ROLELER = [
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://nostr.mom',
  'wss://nos.lol',
  'wss://relay.nos.social',
  'wss://nostr.data.haus',
  'wss://nostr.sathoarder.com',
]
// ~60KB'lık zarfı kabul edenler (primal 32KB üstü şifreli zarfı reddediyor). Fotoğraf parçaları buradan gider.
const BUYUK_ROLELER = [
  'wss://relay.snort.social', 'wss://nos.lol', 'wss://nostr.mom', 'wss://relay.nos.social',
  'wss://nostr.data.haus', 'wss://nostr.sathoarder.com',
]
const IKI_GUN = 2 * 24 * 3600          // zarf zamanları gizlilik için en çok 2 gün geriye kaydırılır
const AD_SINIR = 32
const METIN_SINIR = 4000
// Bildirim aracısı (Cloudflare Worker): şifreli bildirim zarfını Apple/Google'a iletir, başka bir şey yapmaz.
const VARSAYILAN_ARACI = 'https://hidden-limit-82ad.yagimesaj.workers.dev/'
// Şifreli kanaldan arkadaşa giden "bana bildirim böyle gönderilir" bileti (mesaj değil, listede görünmez)
const BILET_TURU = 7101
// Fotoğraf: imzalı "içindekiler" mesajı + ayrı şifreli parçalar. Parçaların doğruluğu
// içindekilerdeki parmak izleriyle (SHA-256) kontrol edilir, bu yüzden parçalar imzasız olabilir.
const FOTO_TURU = 7102
// Makbuz: "teslim edildi" / "görüldü" (şifreli, sadece mesajı gönderene)
const MAKBUZ_TURU = 7103
// "Yazıyor…": röleler saklamaz, sadece o an dinleyene iletir (geçici zarf)
const YAZIYOR_TURU = 7104
const GECICI_ZARF = 21059
const YAZIYOR_ROLELER = ['wss://nostr.mom', 'wss://nos.lol', 'wss://relay.snort.social', 'wss://nostr.data.haus']
// Silme isteği (şifreli): "herkesten" → arkadaşa ve kendime, "benden" → sadece kendi cihazlarıma
const SILME_TURU = 7105
// Arama sinyalleri (şifreli): teklif, cevap, bitir; "çalıyor" geçici zarfla gider
const ARAMA_TEKLIF = 7110, ARAMA_CEVAP = 7111, ARAMA_BITIR = 7112, ARAMA_CALIYOR = 7113
const ARAMA_GECERLILIK = 60      // sn: bundan eski teklif çalmaz
let ARAMA_ZAMAN_ASIMI = 45       // sn: cevap gelmezse cevapsız
const VARSAYILAN_ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }]
const SILINDI_YAZI = '🚫 Bu mesaj silindi'
const DURUM_SIRA = { hata: 0, bekliyor: 0, gonderiliyor: 1, iletildi: 2, teslim: 3, goruldu: 4 }
const MAKBUZ_GUN = 7    // daha eski mesajlar için makbuz gönderilmez (ör. geri yüklemede)
const PARCA_ISARET = 'yp1'
const PARCA_BOY = 40700          // base64 karakter: şifreli zarf 64KB röle sınırının altında kalsın (~55KB)
const FOTO_HEDEF = 320 * 1024    // küçültme hedefi
const FOTO_AZAMI_BAYT = 900 * 1024
const FOTO_AZAMI_PARCA = 30
const PUSH_SUNUCULARI = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/]

const now = () => Math.floor(Date.now() / 1000)
const $ = (id) => document.getElementById(id)

// ───────────────────────── Veritabanı (IndexedDB) ─────────────────────────
let _db
function dbAc() {
  return new Promise((ok, red) => {
    const r = indexedDB.open('yagimesaj', 2)
    r.onupgradeneeded = (e) => {
      const d = r.result
      if (e.oldVersion < 1) {
        d.createObjectStore('ayar')
        d.createObjectStore('kisiler', { keyPath: 'pk' })
        d.createObjectStore('mesajlar', { keyPath: 'id' }).createIndex('kisi_t', ['kisi', 't'])
        d.createObjectStore('zarflar')
      }
      if (e.oldVersion < 2) {
        d.createObjectStore('gorseller')                  // mesaj numarası → fotoğraf (Blob)
        d.createObjectStore('parcalar')                   // "f:i" → { v: base64, t }
        d.createObjectStore('fotolar', { keyPath: 'f' })  // fotoğraf numarası → mesaj numarası
      }
    }
    r.onsuccess = () => { _db = r.result; ok() }
    r.onerror = () => red(r.error)
    r.onblocked = () => red(new Error('veritabanı başka sekmede açık'))
  })
}
function islem(depo, mod, fn) {
  return new Promise((ok, red) => {
    const tx = _db.transaction(depo, mod)
    const istek = fn(tx.objectStore(depo))
    tx.oncomplete = () => ok(istek ? istek.result : undefined)
    tx.onerror = () => red(tx.error)
    tx.onabort = () => red(tx.error)
  })
}
const db = {
  get: (depo, k) => islem(depo, 'readonly', (s) => s.get(k)),
  put: (depo, v, k) => islem(depo, 'readwrite', (s) => (k === undefined ? s.put(v) : s.put(v, k))),
  all: (depo) => islem(depo, 'readonly', (s) => s.getAll()),
  del: (depo, k) => islem(depo, 'readwrite', (s) => s.delete(k)),
  anahtarlar: (depo, aralik) => islem(depo, 'readonly', (s) => s.getAllKeys(aralik)),
  sohbet: (pk) => islem('mesajlar', 'readonly', (s) =>
    s.index('kisi_t').getAll(IDBKeyRange.bound([pk, -Infinity], [pk, Infinity]))),
  // Oku-değiştir-yaz tek işlemde: araya başka güncelleme giremez (eski kopyayla üzerine yazma olmaz).
  // fn kaydı yerinde değiştirir; false dönerse yazılmaz. Kayıt yoksa fn çağrılmaz. Sonuç: son hali.
  guncelle: (k, fn) => new Promise((ok, red) => {
    const tx = _db.transaction('mesajlar', 'readwrite')
    const st = tx.objectStore('mesajlar')
    let son
    const istek = st.get(k)
    istek.onsuccess = () => {
      const v = istek.result
      if (v === undefined) return
      if (fn(v) === false) { son = v; return }
      st.put(v); son = v
    }
    tx.oncomplete = () => ok(son)
    tx.onerror = () => red(tx.error)
    tx.onabort = () => red(tx.error)
  }),
}

// ───────────────────────── Durum ─────────────────────────
const D = {
  sk: null, pk: null, ad: '',
  roleler: [], sonEsitleme: 0,
  kisiler: new Map(), aktif: null,
  havuz: null, abonelik: null,
  gorulen: new Set(),
  kurulumOlayi: null,
  vapid: null, abone: null, biletler: {}, biletGonderildi: {}, araci: '',
  yaziyor: new Map(),   // kişi → zamanlayıcı
}

function yerelMi() { return ['localhost', '127.0.0.1'].includes(location.hostname) }
function araciAdresi() {
  const p = new URLSearchParams(location.search).get('araci')
  return p && yerelMi() ? p : VARSAYILAN_ARACI
}

function roleListesi() {
  // Test için: sadece bu bilgisayarda çalışırken ?roleler=ws://... ile değiştirilebilir
  const yerel = ['localhost', '127.0.0.1'].includes(location.hostname)
  const p = new URLSearchParams(location.search).get('roleler')
  if (yerel && p) return p.split(',').map((s) => s.trim()).filter(Boolean)
  return VARSAYILAN_ROLELER
}

// Kütüphane adresleri "ws://x:1/" biçimine çevirir; karşılaştırmada sondaki / önemsiz.
const adresAyni = (a, b) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
function baglantiDurumu() {
  const sonuc = new Map(D.roleler.map((u) => [u, false]))
  try {
    for (const [url, acik] of D.havuz.listConnectionStatus())
      for (const u of D.roleler) if (adresAyni(url, u) && acik) sonuc.set(u, true)
  } catch {}
  return sonuc
}

function adTemizle(s) {
  if (typeof s !== 'string') return ''
  return s.replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, '').trim().slice(0, AD_SINIR)
}

// ───────────────────────── Kimlik ─────────────────────────
async function kimlikYukle() {
  const h = await db.get('ayar', 'sk')
  if (!h) return false
  D.sk = hexToBytes(h)
  D.pk = getPublicKey(D.sk)
  D.ad = (await db.get('ayar', 'ad')) || ''
  D.sonEsitleme = (await db.get('ayar', 'sonEsitleme')) || 0
  D.vapid = (await db.get('ayar', 'vapid')) || null
  D.abone = (await db.get('ayar', 'abone')) || null
  D.biletler = (await db.get('ayar', 'biletler')) || {}
  D.biletGonderildi = (await db.get('ayar', 'biletGonderildi')) || {}
  for (const k of await db.all('kisiler')) D.kisiler.set(k.pk, k)
  return true
}

async function kimlikOlustur(ad, varolanSk) {
  D.sk = varolanSk || generateSecretKey()
  D.pk = getPublicKey(D.sk)
  D.ad = ad
  // Yeni kimlikte geçmiş yok; geri yüklemede her şeyi baştan çek.
  D.sonEsitleme = varolanSk ? 0 : now()
  await db.put('ayar', bytesToHex(D.sk), 'sk')
  await db.put('ayar', ad, 'ad')
  await db.put('ayar', D.sonEsitleme, 'sonEsitleme')
}

const npub = () => nip19.npubEncode(D.pk)

function paylasimLinki() {
  const yol = location.pathname.replace(/index\.html$/, '')
  return `${location.origin}${yol}#ekle=${npub()}&ad=${encodeURIComponent(D.ad)}`
}

// ───────────────────────── Röle bağlantısı ─────────────────────────
function baglan() {
  D.roleler = roleListesi()
  D.havuz = new SimplePool({ enablePing: true, enableReconnect: true })
  // Bazı röleler "önce kim olduğunu kanıtla" der (NIP-42); anahtarımızla imzalarız.
  // Hem röle kendiliğinden sorduğunda hem de isteğimiz "önce kimlik" diye
  // geri çevrildiğinde (abonelik/gönderim) aynı imzacı kullanılır.
  D.havuz.automaticallyAuth = () => imzala
  D.havuz.onRelayConnectionSuccess = () => baglantiGoster()
  D.havuz.onRelayConnectionFailure = () => baglantiGoster()
  aboneOl()
  setInterval(baglantiGoster, 3000)
}

const imzala = async (sablon) => finalizeEvent(sablon, D.sk)

function aboneOl() {
  if (!D.havuz) return
  try { D.abonelik?.close() } catch {}
  const since = Math.max(0, D.sonEsitleme - IKI_GUN - 3600)
  let ilkEose = true
  D.abonelik = D.havuz.subscribeMany(
    D.roleler,
    { kinds: [1059, GECICI_ZARF], '#p': [D.pk], since },
    {
      onauth: imzala,
      onevent: (e) => { zarfGeldi(e).catch((h) => console.warn('zarf', h)) },
      oneose: () => {
        if (!ilkEose) return
        ilkEose = false
        D.sonEsitleme = now()
        db.put('ayar', D.sonEsitleme, 'sonEsitleme')
      },
    },
  )
}

function bagliSayisi() {
  if (!D.havuz) return 0
  return [...baglantiDurumu().values()].filter(Boolean).length
}

function baglantiGoster() {
  const n = bagliSayisi(), top = D.roleler.length
  const el = $('s-durum')
  if (el && !(D.aktif && D.yaziyor.has(D.aktif))) {
    const nokta = n === 0 ? 'hata' : n < Math.ceil(top / 2) ? 'uyari' : 'iyi'
    el.innerHTML = ''
    const s = document.createElement('span'); s.className = 'durum-nokta ' + nokta
    el.append(s, document.createTextNode(
      !navigator.onLine ? 'İnternet yok · mesajlar bekletilecek'
        : n === 0 ? 'Bağlanıyor…' : `Şifreli · ${n}/${top} bağlantı`))
  }
  if ($('ayarlar').classList.contains('acik')) rolelerCiz()
}

// ───────────────────────── Mesaj gönderme ─────────────────────────
function zarfla(metin, karsi) {
  // Tek bir "söylenti" (imzasız iç mesaj) hazırlanır; aynı söylenti hem arkadaşa
  // hem kendimize ayrı zarflarda gider. Böylece kurtarma anahtarıyla geri
  // yüklendiğinde kendi gönderdiğimiz mesajların kime gittiği de bilinir.
  // 'ms': aynı saniyedeki mesajların sırası için (şifreli kısımda, sadece alıcı görür)
  const ms = Date.now()
  const rumor = nip59.createRumor({
    kind: 14, content: metin, created_at: Math.floor(ms / 1000),
    tags: [['p', karsi], ['ad', D.ad], ['ms', String(ms)]],
  }, D.sk)
  const ona = nip59.createWrap(nip59.createSeal(rumor, D.sk, karsi), karsi)
  const bana = nip59.createWrap(nip59.createSeal(rumor, D.sk, D.pk), D.pk)
  return { rumor, ona, bana }
}

async function gonder(karsi, metin) {
  const { rumor, ona, bana } = zarfla(metin, karsi)
  D.gorulen.add(bana.id)
  await db.put('zarflar', 1, bana.id)
  const m = { id: rumor.id, kisi: karsi, benden: true, metin, t: rumor.created_at,
    ms: msOku(rumor, rumor.created_at), durum: 'gonderiliyor', zarflar: [ona, bana] }
  await db.put('mesajlar', m)
  const k = D.kisiler.get(karsi)
  if (k) { k.son_t = m.t; k.son_metin = 'Sen: ' + metin; await db.put('kisiler', k) }
  sohbetCiz()
  listeCiz()
  await yayinla(m)
}

function zamanAsimi(soz, ms) {
  return Promise.race([soz, new Promise((_, red) => setTimeout(() => red(new Error('zaman aşımı')), ms))])
}

const yayinlaniyor = new Set()
async function yayinla(m) {
  if (!m.zarflar || yayinlaniyor.has(m.id)) return
  if (!navigator.onLine) {
    if (m.durum !== 'bekliyor') {
      m.durum = 'bekliyor'
      await db.guncelle(m.id, (g) => { if (g.silindi || (DURUM_SIRA[g.durum] ?? 0) > DURUM_SIRA.gonderiliyor) return false; g.durum = 'bekliyor' })
      sohbetCiz()
    }
    return
  }
  yayinlaniyor.add(m.id)
  try {
    if (m.durum !== 'gonderiliyor') { m.durum = 'gonderiliyor'; sohbetCiz() }
    if (m.tur === 'foto') { await fotoYayinla(m); sohbetCiz(); return }
    const [ona, bana] = m.zarflar
    const onaSonuc = Promise.allSettled(D.havuz.publish(D.roleler, ona, { onauth: imzala }).map((p) => zamanAsimi(p, 15000)))
    Promise.allSettled(D.havuz.publish(D.roleler, bana, { onauth: imzala })).catch(() => {})
    const kac = (await onaSonuc).filter((s) => s.status === 'fulfilled').length
    m.durum = kac > 0 ? 'iletildi' : (navigator.onLine ? 'hata' : 'bekliyor')
    if (m.durum === 'iletildi') { delete m.zarflar; bildirimGonder(m.kisi, m.metin) }
    await durumuKoruyarakKaydet(m)
  } finally {
    yayinlaniyor.delete(m.id)
  }
  sohbetCiz()
}

// Gönderim bitmeden arkadaştan "teslim/görüldü" gelmiş olabilir: durumu asla geri düşürme
async function durumuKoruyarakKaydet(m) {
  await db.guncelle(m.id, (g) => {
    if (g.silindi) return false                              // gönderilirken silindi: geri getirme
    const durum = (DURUM_SIRA[g.durum] ?? 0) > (DURUM_SIRA[m.durum] ?? 0) ? g.durum : m.durum
    g.durum = durum
    if ('zarflar' in m && durum === m.durum) g.zarflar = m.zarflar; else delete g.zarflar
    if (typeof m.ilerleme === 'number' && durum === m.durum) g.ilerleme = m.ilerleme; else delete g.ilerleme
  })
  m.durum = (await db.get('mesajlar', m.id))?.durum ?? m.durum
}

async function bekleyenleriGonder() {
  for (const m of await db.all('mesajlar')) {
    if (m.benden && m.zarflar && !m.silindi && m.durum !== 'iletildi') yayinla(m)
  }
  silmeKuyrugunuGonder()
}

// ───────────────────────── Mesaj alma ─────────────────────────
function msOku(r, t) {
  const v = Number((r.tags.find((x) => x[0] === 'ms') || [])[1])
  // saniyeyle tutarlı değilse (başka uygulama ya da bozuk) saniyeyi kullan
  return Number.isFinite(v) && Math.abs(v - t * 1000) < 2000 ? v : t * 1000
}
const sira = (a, b) => (a.ms ?? a.t * 1000) - (b.ms ?? b.t * 1000) || (a.id < b.id ? -1 : 1)

async function zarfGeldi(w) {
  if (D.gorulen.has(w.id)) return
  D.gorulen.add(w.id)
  if (w.kind === GECICI_ZARF) { yaziyorGeldi(w); return }   // kalıcı değil, veritabanına yazılmaz
  if (await db.get('zarflar', w.id)) return
  await db.put('zarflar', 1, w.id)

  // Fotoğraf parçası mı? (mühürsüz; doğruluğu içindekilerdeki parmak iziyle kontrol edilir)
  let ic
  try { ic = JSON.parse(nip44.decrypt(w.content, nip44.getConversationKey(D.sk, w.pubkey))) } catch { return }
  if (ic && ic.t === PARCA_ISARET) { await parcaGeldi(ic); return }

  let r
  try { r = nip59.unwrapEvent(w, D.sk) } catch { return }   // mühür ve gönderen burada doğrulanır
  if (typeof r.content !== 'string' || getEventHash(r) !== r.id) return   // sahte mesaj numarası
  if (r.kind === BILET_TURU) { await biletGeldi(r); return }
  if (r.kind === MAKBUZ_TURU) { await makbuzGeldi(r); return }
  if (r.kind === SILME_TURU) { await silmeGeldi(r); return }
  if (r.kind >= ARAMA_TEKLIF && r.kind <= ARAMA_CALIYOR) { aramaSinyali(r); return }
  let foto = null
  if (r.kind === FOTO_TURU) {
    foto = fotoIcindekiler(r.content)
    if (!foto) return
  } else if (r.kind !== 14 || r.content.length > METIN_SINIR * 2) return

  const benden = r.pubkey === D.pk
  const pEtiketi = (r.tags.find((t) => t[0] === 'p') || [])[1]
  const karsi = benden ? pEtiketi : r.pubkey
  if (!karsi || !/^[0-9a-f]{64}$/.test(karsi) || karsi === D.pk) return

  let t = r.created_at
  const simdi = now()
  if (!Number.isFinite(t) || t > simdi + 600) t = simdi

  const varolan = await db.get('mesajlar', r.id)
  if (varolan) {
    if (benden && (DURUM_SIRA[varolan.durum] ?? 0) < DURUM_SIRA.iletildi && !foto) {
      await db.guncelle(r.id, (g) => {
        if ((DURUM_SIRA[g.durum] ?? 0) >= DURUM_SIRA.iletildi || g.silindi) return false
        g.durum = 'iletildi'; delete g.zarflar
      })
      sohbetCiz()
    }
    return
  }
  const m = { id: r.id, kisi: karsi, benden, metin: foto ? '📷 Fotoğraf' : r.content, t, ms: msOku(r, t),
    durum: benden ? 'iletildi' : 'alindi' }
  if (foto) { m.tur = 'foto'; m.foto = { ...foto, gelen: 0, hazir: false } }
  // Silme isteği mesajdan önce geldiyse (ör. geri yüklemede)
  const mezar = await db.get('ayar', 'sil:' + r.id)
  if (mezar && (mezar.yazar === r.pubkey || (mezar.yazar === '*' && mezar.ben === D.pk))) {
    if (mezar.yazar === '*') return                       // "benden sil": hiç kaydetme
    m.silindi = true; m.metin = ''; delete m.tur; delete m.foto; foto = null
  }
  if (!benden) {
    m.makbuz = t > simdi - MAKBUZ_GUN * 86400 ? 0 : 2    // 0: hiç gönderilmedi, 1: teslim, 2: görüldü
    if (D.yaziyor.delete(karsi)) yaziyorGoster()
  }
  await db.put('mesajlar', m)
  if (foto) await db.put('fotolar', { f: foto.f, mesajId: m.id, tamam: false })
  // Silme isteği tam bu sırada geldiyse ikisi birbirini ıskalamasın: kaydettikten sonra bir daha bak
  if (!m.silindi) {
    const mezar2 = await db.get('ayar', 'sil:' + r.id)
    if (mezar2 && mezar2.yazar === '*' && mezar2.ben === D.pk) { await mesajiYerelSil(m, true); return }
    if (mezar2 && mezar2.yazar === r.pubkey) { await mesajiYerelSil(m, false); m.silindi = true; m.metin = ''; foto = null }
  }

  const gelenAd = benden ? '' : adTemizle((r.tags.find((x) => x[0] === 'ad') || [])[1])
  let k = D.kisiler.get(karsi)
  if (!k) {
    k = { pk: karsi, ad: gelenAd || 'Yeni kişi', adElle: false, eklendi: simdi, son_t: 0, son_metin: '', okunmamis: 0 }
    D.kisiler.set(karsi, k)
    setTimeout(biletleriPaylas, 0)
  } else if (gelenAd && !k.adElle) {
    k.ad = gelenAd
  }
  if (t >= (k.son_t || 0)) { k.son_t = t; k.son_metin = (benden ? 'Sen: ' : '') + (m.silindi ? SILINDI_YAZI : m.metin) }
  if (!benden && !m.silindi && !(D.aktif === karsi && !document.hidden)) k.okunmamis = (k.okunmamis || 0) + 1
  await db.put('kisiler', k)
  if (D.aktif === karsi) sohbetCiz()
  listeCiz()
  if (foto) fotoBirlestir(foto.f)
  if (!benden && m.makbuz === 0) makbuzlariGonder()
}

// ───────────────────────── Teslim / görüldü / yazıyor ─────────────────────────
const gorulduAcik = () => localStorage.getItem('gorulduKapali') !== '1'

// Gönderen tarafı: arkadaştan gelen makbuz mesajlarımın durumunu yükseltir (hiç düşürmez)
async function makbuzGeldi(r) {
  let v
  try { v = JSON.parse(r.content) } catch { return }
  if (!v || !['teslim', 'goruldu'].includes(v.tur) || !Array.isArray(v.ids)) return
  let degisti = false
  for (const id of v.ids.slice(0, 300)) {
    if (typeof id !== 'string' || !HEX(64).test(id)) continue
    let oldu = false
    await db.guncelle(id, (m) => {
      if (!m.benden || m.kisi !== r.pubkey || m.silindi) return false   // sadece mesajın alıcısı işaretleyebilir
      if ((DURUM_SIRA[m.durum] ?? 0) >= DURUM_SIRA[v.tur]) return false
      m.durum = v.tur
      delete m.zarflar; delete m.ilerleme                          // alıcı aldıysa yeniden göndermeye gerek yok
      oldu = true
    })
    if (oldu) degisti = true
  }
  if (degisti && D.aktif === r.pubkey) sohbetCiz()
}

// Alıcı tarafı: teslim/görüldü bilgisini toplu gönderir. Gönderemezse sonra tekrar dener.
let makbuzZamanlayici = null, makbuzGonderiliyor = false
function makbuzlariGonder(gecikme = 800) {
  clearTimeout(makbuzZamanlayici)
  makbuzZamanlayici = setTimeout(() => makbuzTuru().catch((h) => console.warn('makbuz', h)), gecikme)
}
async function makbuzTuru() {
  if (makbuzGonderiliyor || !D.havuz || !navigator.onLine) return
  makbuzGonderiliyor = true
  try {
    const sinir = now() - MAKBUZ_GUN * 86400
    const gruplar = new Map()   // kisi → { teslim: [m], goruldu: [m] }
    for (const m of await db.all('mesajlar')) {
      if (m.benden || m.makbuz === undefined || m.makbuz >= 2 || m.t < sinir) continue
      const tur = m.goruldu && gorulduAcik() ? 'goruldu' : m.makbuz < 1 ? 'teslim' : null
      if (!tur) continue
      if (!gruplar.has(m.kisi)) gruplar.set(m.kisi, { teslim: [], goruldu: [] })
      gruplar.get(m.kisi)[tur].push(m)
    }
    for (const [kisi, g] of gruplar) {
      for (const tur of ['goruldu', 'teslim']) {
        for (let i = 0; i < g[tur].length; i += 200) {
          const dilim = g[tur].slice(i, i + 200)
          const rumor = nip59.createRumor({ kind: MAKBUZ_TURU, created_at: now(), tags: [['p', kisi]],
            content: JSON.stringify({ tur, ids: dilim.map((m) => m.id) }) }, D.sk)
          const w = nip59.createWrap(nip59.createSeal(rumor, D.sk, kisi), kisi)
          const sonuc = await Promise.allSettled(D.havuz.publish(D.roleler, w, { onauth: imzala }).map((p) => zamanAsimi(p, 15000)))
          if (!sonuc.some((x) => x.status === 'fulfilled')) continue
          for (const m of dilim) await db.guncelle(m.id, (g2) => { g2.makbuz = Math.max(g2.makbuz || 0, tur === 'goruldu' ? 2 : 1) })
        }
      }
    }
  } finally { makbuzGonderiliyor = false }
}

// Sohbet ekranda açıkken görünen gelen mesajları "görüldü" işaretle
async function gorulenleriIsaretle(mesajlar) {
  if (document.hidden) return
  let var_ = false
  for (const m of mesajlar) {
    if (m.benden || m.goruldu || m.makbuz === undefined || m.makbuz >= 2) continue
    await db.guncelle(m.id, (g) => { if (g.goruldu) return false; g.goruldu = true })
    var_ = true
  }
  if (var_ && gorulduAcik()) makbuzlariGonder(400)
}

// "Yazıyor…": en fazla 3 saniyede bir haber verilir, karşı tarafta 6 saniye görünür
let sonYaziyor = 0
function yaziyorHaberVer() {
  const kime = D.aktif
  if (!kime || !D.havuz || !navigator.onLine || !gorulduAcik() || Date.now() - sonYaziyor < 3000) return
  sonYaziyor = Date.now()
  const rumor = nip59.createRumor({ kind: YAZIYOR_TURU, content: '', created_at: now(), tags: [['p', kime]] }, D.sk)
  const muhur = nip59.createSeal(rumor, D.sk, kime)
  const gecici = generateSecretKey()
  const w = finalizeEvent({ kind: GECICI_ZARF, created_at: now(), tags: [['p', kime]],
    content: nip44.encrypt(JSON.stringify(muhur), nip44.getConversationKey(gecici, kime)) }, gecici)
  const roleler = YAZIYOR_ROLELER.filter((r) => D.roleler.some((x) => adresAyni(x, r)))
  D.havuz.publish(roleler.length ? roleler : D.roleler, w).forEach((p) => p.catch(() => {}))
}

// Geçici zarfı aç: kütüphanenin açıcısı sadece kalıcı zarf türünü kabul ettiği için aynı kontrolleri burada yapıyoruz
function geciciZarfAc(w) {
  const kapali = (e, sk) => JSON.parse(nip44.decrypt(e.content, nip44.getConversationKey(sk, e.pubkey)))
  const muhur = kapali(w, D.sk)
  if (muhur.kind !== 13 || !verifyEvent(muhur)) throw new Error('mühür geçersiz')
  const r = kapali(muhur, D.sk)
  if (r.pubkey !== muhur.pubkey || getEventHash(r) !== r.id) throw new Error('gönderen tutmuyor')
  return r
}

function yaziyorGeldi(w) {
  let r
  try { r = geciciZarfAc(w) } catch { return }
  if (r.kind === ARAMA_CALIYOR) { aramaSinyali(r); return }
  if (r.kind !== YAZIYOR_TURU || !D.kisiler.has(r.pubkey) || Math.abs(now() - r.created_at) > 20) return
  clearTimeout(D.yaziyor.get(r.pubkey))
  D.yaziyor.set(r.pubkey, setTimeout(() => { D.yaziyor.delete(r.pubkey); yaziyorGoster() }, 6000))
  yaziyorGoster()
}

function yaziyorGoster() {
  if (D.aktif) {
    if (D.yaziyor.has(D.aktif)) {
      const el = $('s-durum'); el.innerHTML = ''
      const s = document.createElement('span'); s.className = 'yaziyor'; s.textContent = 'yazıyor…'
      el.append(s)
    } else baglantiGoster()
  }
  if ($('liste').classList.contains('acik')) listeCiz()
}

// ───────────────────────── Fotoğraflar ─────────────────────────
const HEX = (n) => new RegExp(`^[0-9a-f]{${n}}$`)
const TIPLER = ['image/jpeg', 'image/webp', 'image/png']

function fotoIcindekiler(metin) {
  let v
  try { v = JSON.parse(metin) } catch { return null }
  const tam = (x, a, b) => Number.isInteger(x) && x >= a && x <= b
  if (!v || typeof v !== 'object' || !HEX(32).test(v.f) || !TIPLER.includes(v.tip) || !HEX(64).test(v.sha) ||
    !tam(v.w, 1, 10000) || !tam(v.h, 1, 10000) || !tam(v.boyut, 1, FOTO_AZAMI_BAYT) ||
    !Array.isArray(v.parcalar) || !tam(v.parcalar.length, 1, FOTO_AZAMI_PARCA) ||
    !v.parcalar.every((x) => HEX(64).test(x))) return null
  return { f: v.f, tip: v.tip, w: v.w, h: v.h, boyut: v.boyut, sha: v.sha, parcalar: v.parcalar }
}

async function parcaGeldi(ic) {
  if (!HEX(32).test(ic.f) || !Number.isInteger(ic.i) || ic.i < 0 || ic.i >= FOTO_AZAMI_PARCA ||
    typeof ic.v !== 'string' || ic.v.length > PARCA_BOY || !/^[A-Za-z0-9+/]*={0,2}$/.test(ic.v)) return
  // Anahtar parmak izini de içerir: aynı numaranın bozuk bir kopyası doğrusunu engelleyemez
  const anahtar = `${ic.f}:${String(ic.i).padStart(2, '0')}:${(await sha256(ic.v)).slice(0, 16)}`
  if (await db.get('parcalar', anahtar)) return
  if ((await db.anahtarlar('parcalar', IDBKeyRange.bound(ic.f + ':', ic.f + ':~'))).length >= FOTO_AZAMI_PARCA * 2) return
  await db.put('parcalar', { v: ic.v, t: now() }, anahtar)
  fotoBirlestir(ic.f)
}

const sha256 = async (veri) => bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256',
  typeof veri === 'string' ? new TextEncoder().encode(veri) : veri)))
function b64yap(u) {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
function b64coz(s) {
  const h = atob(s), u = new Uint8Array(h.length)
  for (let i = 0; i < h.length; i++) u[i] = h.charCodeAt(i)
  return u
}

const birlesiyor = new Set(), birlesimTekrar = new Set()
async function fotoBirlestir(f) {
  if (birlesiyor.has(f)) { birlesimTekrar.add(f); return }
  birlesiyor.add(f)
  try {
    const kayit = await db.get('fotolar', f)
    if (!kayit || kayit.tamam) {
      if (kayit?.tamam) for (const a of await db.anahtarlar('parcalar', IDBKeyRange.bound(f + ':', f + ':~'))) await db.del('parcalar', a)
      return
    }
    const m = await db.get('mesajlar', kayit.mesajId)
    if (!m?.foto) return
    const n = m.foto.parcalar.length
    const anahtarlar = await db.anahtarlar('parcalar', IDBKeyRange.bound(f + ':', f + ':~'))
    // her numara için içindekilerdeki parmak iziyle eşleşen kopyayı seç
    const secilen = []
    for (let i = 0; i < n; i++) {
      const on = `${f}:${String(i).padStart(2, '0')}:${m.foto.parcalar[i].slice(0, 16)}`
      if (anahtarlar.includes(on)) secilen[i] = on
    }
    const gelen = secilen.filter(Boolean).length
    if (gelen !== m.foto.gelen) {
      await db.guncelle(m.id, (g) => { if (!g.foto) return false; g.foto.gelen = gelen })
      if (D.aktif === m.kisi) sohbetCiz()
    }
    if (gelen < n) return
    const parcalar = []
    for (let i = 0; i < n; i++) {
      const p = await db.get('parcalar', secilen[i])
      if (!p) return
      if (await sha256(p.v) !== m.foto.parcalar[i]) { await db.del('parcalar', secilen[i]); return }
      parcalar.push(p.v)
    }
    const bayt = b64coz(parcalar.join(''))
    if (bayt.length !== m.foto.boyut || await sha256(bayt) !== m.foto.sha) return
    await db.put('gorseller', new Blob([bayt], { type: m.foto.tip }), m.id)
    const son = await db.guncelle(m.id, (g) => { if (!g.foto) return false; g.foto.hazir = true; g.foto.gelen = n })
    if (!son?.foto) { await db.del('gorseller', m.id); return }   // bu arada silindiyse görseli de at
    kayit.tamam = true
    await db.put('fotolar', kayit)
    for (const a of anahtarlar) await db.del('parcalar', a)
    if (D.aktif === m.kisi) sohbetCiz()
  } finally {
    birlesiyor.delete(f)
    if (birlesimTekrar.delete(f)) fotoBirlestir(f)
  }
}

function fotoRoleleri() {
  if (yerelMi() && new URLSearchParams(location.search).get('roleler')) return { ona: D.roleler, bana: D.roleler }
  const b = BUYUK_ROLELER.filter((r) => D.roleler.some((x) => adresAyni(x, r)))
  return { ona: b.slice(0, 4), bana: b.length > 4 ? b.slice(4) : b.slice(0, 2) }
}

// Fotoğrafı yön bilgisine uygun çevirip küçült, JPEG yap
async function fotoHazirla(dosya) {
  if (dosya.type && !dosya.type.startsWith('image/')) throw new Error('Bu bir fotoğraf değil')
  const url = URL.createObjectURL(dosya)
  try {
    const img = new Image()
    img.src = url
    try { await img.decode() } catch { throw new Error('Bu fotoğraf açılamadı') }
    const W = img.naturalWidth, H = img.naturalHeight
    if (!W || !H) throw new Error('Bu fotoğraf açılamadı')
    let enBuyuk = 1600, kalite = 0.8, son = null
    for (let deneme = 0; deneme < 6; deneme++) {
      const oran = Math.min(1, enBuyuk / Math.max(W, H))
      const w = Math.max(1, Math.round(W * oran)), h = Math.max(1, Math.round(H * oran))
      const c = document.createElement('canvas'); c.width = w; c.height = h
      const x = c.getContext('2d')
      x.fillStyle = '#fff'; x.fillRect(0, 0, w, h)    // saydam PNG'ler siyah olmasın
      x.drawImage(img, 0, 0, w, h)
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', kalite))
      if (blob && blob.type === 'image/jpeg') son = { blob, w, h }
      if (son && son.blob.size <= FOTO_HEDEF) return son
      kalite = Math.max(0.55, kalite - 0.08); enBuyuk = Math.round(enBuyuk * 0.82)
    }
    if (son && son.blob.size <= FOTO_AZAMI_BAYT) return son
    throw new Error('Fotoğraf çok büyük')
  } finally { URL.revokeObjectURL(url) }
}

// Mühürsüz parça zarfı: içi sadece alıcının açabileceği şekilde şifreli, dışı rastgele kimlikle imzalı
function parcaZarfi(alici, f, i, v) {
  const sk = generateSecretKey()
  const icerik = nip44.encrypt(JSON.stringify({ t: PARCA_ISARET, f, i, v }), nip44.getConversationKey(sk, alici))
  return finalizeEvent({ kind: 1059, created_at: now() - Math.floor(Math.random() * IKI_GUN),
    tags: [['p', alici]], content: icerik }, sk)
}

async function fotoGonder(karsi, dosya) {
  let hazir
  try { hazir = await fotoHazirla(dosya) } catch (h) { tost(h.message || 'Fotoğraf açılamadı'); return }
  const bayt = new Uint8Array(await hazir.blob.arrayBuffer())
  const b64 = b64yap(bayt)
  const parcalar = []
  for (let i = 0; i < b64.length; i += PARCA_BOY) parcalar.push(b64.slice(i, i + PARCA_BOY))
  if (parcalar.length > FOTO_AZAMI_PARCA) { tost('Fotoğraf çok büyük'); return }
  const f = bytesToHex(crypto.getRandomValues(new Uint8Array(16)))
  const foto = { f, tip: 'image/jpeg', w: hazir.w, h: hazir.h, boyut: bayt.length, sha: await sha256(bayt),
    parcalar: await Promise.all(parcalar.map(sha256)) }
  const ms = Date.now()
  const rumor = nip59.createRumor({ kind: FOTO_TURU, content: JSON.stringify({ v: 1, ...foto }),
    created_at: Math.floor(ms / 1000), tags: [['p', karsi], ['ad', D.ad], ['ms', String(ms)]] }, D.sk)
  const bas = [nip59.createWrap(nip59.createSeal(rumor, D.sk, karsi), karsi),
    nip59.createWrap(nip59.createSeal(rumor, D.sk, D.pk), D.pk)]
  const ona = parcalar.map((v, i) => parcaZarfi(karsi, f, i, v))
  const bana = parcalar.map((v, i) => parcaZarfi(D.pk, f, i, v))
  for (const w of [bas[1], ...bana]) { D.gorulen.add(w.id); await db.put('zarflar', 1, w.id) }
  await db.put('gorseller', hazir.blob, rumor.id)
  await db.put('fotolar', { f, mesajId: rumor.id, tamam: true })
  const m = { id: rumor.id, kisi: karsi, benden: true, tur: 'foto', metin: '📷 Fotoğraf',
    foto: { ...foto, gelen: parcalar.length, hazir: true }, t: rumor.created_at, ms: msOku(rumor, rumor.created_at),
    durum: 'gonderiliyor', ilerleme: 0, zarflar: { bas, ona, bana, giden: [] } }
  await db.put('mesajlar', m)
  const k = D.kisiler.get(karsi)
  if (k) { k.son_t = m.t; k.son_metin = 'Sen: 📷 Fotoğraf'; await db.put('kisiler', k) }
  sonaKaydir = true
  sohbetCiz(); listeCiz()
  await yayinla(m)
}

async function fotoYayinla(m) {
  const z = m.zarflar
  const { ona: rOna, bana: rBana } = fotoRoleleri()
  const yolla = async (w, roleler) => (await Promise.allSettled(
    D.havuz.publish(roleler, w, { onauth: imzala }).map((p) => zamanAsimi(p, 25000)))).some((x) => x.status === 'fulfilled')
  const toplam = z.ona.length + 1
  // 1) parçalar, üçer üçer
  const kalan = z.ona.map((_, i) => i).filter((i) => !z.giden.includes(i))
  for (let k = 0; k < kalan.length && navigator.onLine; k += 3) {
    const grup = kalan.slice(k, k + 3)
    const sonuc = await Promise.all(grup.map((i) => yolla(z.ona[i], rOna)))
    grup.forEach((i, j) => { if (sonuc[j]) z.giden.push(i) })
    m.ilerleme = z.giden.length / toplam
    const simdiki = await db.guncelle(m.id, (g) => { if (g.silindi) return false; g.zarflar = z; g.ilerleme = m.ilerleme })
    if (!simdiki || simdiki.silindi) return                 // gönderilirken silindi
    sohbetCiz()
  }
  // 2) içindekiler (parçalar yerine ulaştıktan sonra, alıcı hepsini bir arada bulsun)
  if (z.giden.length === z.ona.length && navigator.onLine && await yolla(z.bas[0], D.roleler)) {
    // 3) kendime kopya (başka cihazda geri yükleme için; sonucu beklenmez)
    for (const w of z.bana) D.havuz.publish(rBana, w, { onauth: imzala }).forEach((p) => p.catch(() => {}))
    D.havuz.publish(D.roleler, z.bas[1], { onauth: imzala }).forEach((p) => p.catch(() => {}))
    m.durum = 'iletildi'; delete m.zarflar; delete m.ilerleme
    await durumuKoruyarakKaydet(m)
    bildirimGonder(m.kisi, '📷 Fotoğraf')
  } else {
    m.durum = navigator.onLine ? 'hata' : 'bekliyor'
    await durumuKoruyarakKaydet(m)
  }
}

// Sahibi hiç gelmeyen parçaları 4 gün sonra temizle
async function eskiParcalariSil() {
  const sinir = now() - 4 * 86400
  for (const a of await db.anahtarlar('parcalar')) {
    const p = await db.get('parcalar', a)
    if (p && p.t < sinir) {
      const k = await db.get('fotolar', a.split(':')[0])
      if (!k || k.tamam) await db.del('parcalar', a)
    }
  }
}

// ───────────────────────── Sesli / görüntülü arama ─────────────────────────
// Ses ve görüntü telefondan telefona doğrudan gider (WebRTC, DTLS-SRTP ile şifreli).
// Bağlantı bilgileri (SDP) mevcut şifreli kanaldan; mühür sayesinde kimin aradığı doğrulanır.
let A = null              // { cid, kisi, yon, video, pc, yerel, durum, bas, zaman, sayac }
const bitenAramalar = new Set()

if (yerelMi() && new URLSearchParams(location.search).get('aramasure')) ARAMA_ZAMAN_ASIMI = Number(new URLSearchParams(location.search).get('aramasure'))

function iceSunuculari() {
  const p = new URLSearchParams(location.search).get('ice')
  if (p === 'yok' && yerelMi()) return []
  return VARSAYILAN_ICE
}

function aramaZarfi(kisi, tur, icerik, gecici = false) {
  const rumor = nip59.createRumor({ kind: tur, created_at: now(), tags: [['p', kisi]], content: JSON.stringify(icerik) }, D.sk)
  const muhur = nip59.createSeal(rumor, D.sk, kisi)
  if (!gecici) return nip59.createWrap(muhur, kisi)
  const g = generateSecretKey()
  return finalizeEvent({ kind: GECICI_ZARF, created_at: now(), tags: [['p', kisi]],
    content: nip44.encrypt(JSON.stringify(muhur), nip44.getConversationKey(g, kisi)) }, g)
}
function sinyalYolla(kisi, tur, icerik, gecici = false) {
  const w = aramaZarfi(kisi, tur, icerik, gecici)
  return Promise.allSettled(D.havuz.publish(D.roleler, w, { onauth: imzala }).map((p) => zamanAsimi(p, 10000)))
}

// Adayları tek seferde göndermek için toplanmalarını bekle (en fazla 2.5 sn)
function adaylariBekle(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((ok) => {
    const t = setTimeout(ok, 2500)
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok() } })
  })
}

async function medyaAl(video) {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: video ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false,
    })
  } catch (h) {
    // Bazı cihazlar ayrıntılı istekleri kabul etmiyor: en sade haliyle bir kez daha dene
    if (['OverconstrainedError', 'ConstraintNotSatisfiedError', 'TypeError'].includes(h?.name)) {
      return navigator.mediaDevices.getUserMedia({ audio: true, video: !!video })
    }
    throw h
  }
}

// Hatanın gerçek sebebini söyle (izin mi, cihaz yok mu, başka uygulama mı kullanıyor)
function medyaHatasi(h, video) {
  const n = h?.name || ''
  const neyi = video ? 'mikrofona ve kameraya' : 'mikrofona'
  const ad = video ? 'Mikrofon ve Kamera' : 'Mikrofon'
  console.warn('medya', n, h?.message)
  if (['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(n)) {
    const ua = navigator.userAgent
    const sistem = /by system/i.test(h?.message || '')            // Chrome'un kendisinin mikrofon izni kapalı
    const kurulu = window.matchMedia('(display-mode: standalone)').matches
    const nasil = iosBilgi()
      ? `iPhone'da Ayarlar → Safari → ${ad} → "Sor" ya da "İzin Ver" yap. Sonra YagiMesaj'ı tamamen kapatıp yeniden aç ve tekrar ara; izin sorunca "İzin Ver" de.`
      : /android/i.test(ua)
        ? (sistem
          ? `Chrome'un kendi ${ad.toLowerCase()} izni kapalı. Telefonun Ayarlar → Uygulamalar → Chrome → İzinler → ${ad} → "Uygulama kullanılırken izin ver" yap, sonra YagiMesaj'ı kapatıp aç.`
          : kurulu
            ? `Ana ekrandaki YagiMesaj ikonuna basılı tut → ⓘ (Uygulama bilgisi) → İzinler / Site ayarları → ${ad} → "İzin ver". Sonra YagiMesaj'ı kapatıp aç. Bulamazsan: Chrome → ⋮ → Ayarlar → Site ayarları → ${ad} → 7kym-ship-it.github.io → İzin ver.`
            : `Adres çubuğunun solundaki simgeye dokun → İzinler → ${ad} → "İzin ver", sonra sayfayı yenile.`)
        : `Adres çubuğunun solundaki kilit/ayar simgesine tıkla → ${ad} → "İzin ver", sonra sayfayı yenile. (Claude uygulamasının içindeki tarayıcı ${neyi} erişimi hiç vermez; normal tarayıcıda aç.)`
    sor(`${ad} izni yok`, `Aramak için YagiMesaj'ın ${neyi} erişmesi gerekiyor. Telefon bu izni daha önce kapatmış, o yüzden soramıyor. Bir kerelik açman yeterli: ${nasil}`, 'Tamam')
  } else if (['NotFoundError', 'DevicesNotFoundError'].includes(n)) {
    tost(video ? 'Kamera ya da mikrofon bulunamadı' : 'Mikrofon bulunamadı')
  } else if (['NotReadableError', 'TrackStartError', 'AbortError'].includes(n)) {
    tost(`${ad} başka bir uygulamada kullanılıyor (ör. Discord, oyun, başka bir arama). Onu kapatıp tekrar dene.`)
  } else {
    tost(`${ad} açılamadı (${n || 'bilinmeyen hata'})`)
  }
}

function baglantiKur() {
  const pc = new RTCPeerConnection({ iceServers: iceSunuculari() })
  pc.ontrack = (e) => {
    const akim = e.streams[0] || new MediaStream([e.track])
    $('ar-ses').srcObject = akim
    $('ar-ses').play().catch(() => {})
    if (A?.video) { $('ar-uzak').srcObject = akim; $('ar-uzak').play().catch(() => {}) }
  }
  pc.onconnectionstatechange = () => {
    if (!A || A.pc !== pc) return
    const d = pc.connectionState
    if (d === 'connected') {
      clearTimeout(A.kopma)
      if (A.durum !== 'konusuluyor') { A.durum = 'konusuluyor'; A.bas = Date.now(); clearTimeout(A.zaman) }
      aramaCiz()
    } else if (d === 'disconnected') {
      A.durum = 'kopuk'; aramaCiz()
      clearTimeout(A.kopma)
      A.kopma = setTimeout(() => { if (A?.pc === pc && pc.connectionState !== 'connected') aramaBitir('kapat', 'Bağlantı koptu') }, 12000)
    } else if (d === 'failed') {
      aramaBitir('kapat', A.bas ? 'Bağlantı koptu' : 'Bağlantı kurulamadı')
    }
  }
  return pc
}

async function aramaBaslat(kisi, video) {
  if (A) { tost('Zaten bir aramadasın'); return }
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) { tost('Bu tarayıcı aramayı desteklemiyor'); return }
  if (!navigator.onLine) { tost('İnternet yok'); return }
  const cid = bytesToHex(crypto.getRandomValues(new Uint8Array(12)))
  // Ses motorunu dokunuş anında aç (iPhone sonradan açılan sesi susturur); bekleme sesi bunu kullanır
  let sesBaglam = null
  try { sesBaglam = new (window.AudioContext || window.webkitAudioContext)(); sesBaglam.resume() } catch {}
  A = { cid, kisi, yon: 'giden', video, durum: 'hazirlaniyor', sesBaglam }
  aramaCiz()
  try { A.yerel = await medyaAl(video) } catch (h) {
    A = null; aramaCiz()
    medyaHatasi(h, video); return
  }
  if (!A || A.cid !== cid) { A?.yerel?.getTracks().forEach((t) => t.stop()); return }
  yerelGoster()
  A.pc = baglantiKur()
  for (const t of A.yerel.getTracks()) A.pc.addTrack(t, A.yerel)
  await A.pc.setLocalDescription(await A.pc.createOffer())
  await adaylariBekle(A.pc)
  if (!A || A.cid !== cid) return
  A.durum = 'araniyor'; aramaCiz()
  const sonuc = await sinyalYolla(kisi, ARAMA_TEKLIF, { cid, video, sdp: A.pc.localDescription.sdp })
  if (!A || A.cid !== cid) return
  if (!sonuc.some((x) => x.status === 'fulfilled')) { aramaBitir(null, 'Aranamadı, internetini kontrol et'); return }
  bildirimGonder(kisi, video ? '📹 Görüntülü arıyor' : '📞 Arıyor')
  A.zaman = setTimeout(() => { if (A?.cid === cid && !A.bas) aramaBitir('cevapsiz', 'Cevap yok') }, ARAMA_ZAMAN_ASIMI * 1000)
}

async function aramaSinyali(r) {
  let v
  try { v = JSON.parse(r.content) } catch { return }
  if (!v || typeof v.cid !== 'string' || !/^[0-9a-f]{24}$/.test(v.cid)) return
  const kisi = r.pubkey
  if (kisi === D.pk || !D.kisiler.has(kisi)) return               // sadece eklediğim kişiler arayabilir
  const taze = Math.abs(now() - r.created_at) <= ARAMA_GECERLILIK

  if (r.kind === ARAMA_TEKLIF) {
    if (!taze || bitenAramalar.has(v.cid) || typeof v.sdp !== 'string' || v.sdp.length > 20000) return
    if (A?.cid === v.cid) return
    if (A) { sinyalYolla(kisi, ARAMA_BITIR, { cid: v.cid, neden: 'mesgul' }); return }
    A = { cid: v.cid, kisi, yon: 'gelen', video: !!v.video, durum: 'caliyor', teklif: v.sdp }
    sinyalYolla(kisi, ARAMA_CALIYOR, { cid: v.cid }, true)
    zilCal(true)
    aramaCiz()
    A.zaman = setTimeout(() => { if (A?.cid === v.cid && A.durum === 'caliyor') aramaBitir(null, 'Cevapsız arama', true) }, ARAMA_ZAMAN_ASIMI * 1000)
    return
  }
  if (!A || A.cid !== v.cid || A.kisi !== kisi) {
    if (r.kind === ARAMA_BITIR) bitenAramalar.add(v.cid)     // teklif daha gelmediyse sonradan çalmasın
    return
  }
  if (r.kind === ARAMA_CALIYOR && A.yon === 'giden' && A.durum === 'araniyor') { A.durum = 'caliyor'; aramaCiz() }
  else if (r.kind === ARAMA_CEVAP && A.yon === 'giden' && typeof v.sdp === 'string' && !A.cevaplandi) {
    A.cevaplandi = true
    clearTimeout(A.zaman)
    A.durum = 'baglaniyor'; aramaCiz()
    try { await A.pc.setRemoteDescription({ type: 'answer', sdp: v.sdp }) } catch { aramaBitir('kapat', 'Bağlantı kurulamadı') }
    A && (A.zaman = setTimeout(() => { if (A && !A.bas) aramaBitir('kapat', 'Bağlantı kurulamadı') }, 20000))
  } else if (r.kind === ARAMA_BITIR) {
    const neden = { red: 'Reddedildi', mesgul: 'Meşgul', iptal: 'Cevapsız arama', cevapsiz: 'Cevapsız arama', kapat: '' }[v.neden] ?? ''
    aramaBitir(null, neden, A.yon === 'gelen' && !A.bas)
  }
}

async function aramayiAc() {
  if (!A || A.yon !== 'gelen' || A.durum !== 'caliyor') return
  zilCal(false)
  const cid = A.cid
  A.durum = 'baglaniyor'; aramaCiz()
  clearTimeout(A.zaman)
  try { A.yerel = await medyaAl(A.video) } catch (h1) {
    // görüntülüde kamera açılamazsa sesle devam et
    try { if (A?.video) { A.yerel = await medyaAl(false); A.video = false } else throw h1 } catch (h2) {
      const v = A?.video
      aramaBitir('red', ''); medyaHatasi(h2, v); return
    }
  }
  if (!A || A.cid !== cid) { return }
  yerelGoster()
  A.pc = baglantiKur()
  for (const t of A.yerel.getTracks()) A.pc.addTrack(t, A.yerel)
  try {
    await A.pc.setRemoteDescription({ type: 'offer', sdp: A.teklif })
    await A.pc.setLocalDescription(await A.pc.createAnswer())
  } catch { aramaBitir('kapat', 'Bağlantı kurulamadı'); return }
  await adaylariBekle(A.pc)
  if (!A || A.cid !== cid) return
  sinyalYolla(A.kisi, ARAMA_CEVAP, { cid, sdp: A.pc.localDescription.sdp })
  A.zaman = setTimeout(() => { if (A?.cid === cid && !A.bas) aramaBitir('kapat', 'Bağlantı kurulamadı') }, 20000)
}

// neden: karşıya gönderilecek sebep (null ise gönderme). yazi: ekranda/geçmişte gösterilecek
async function aramaBitir(neden, yazi = '', cevapsiz = false) {
  if (!A) return
  const a = A
  A = null
  bitenAramalar.add(a.cid)
  zilCal(false)
  geriDonusSesi(false)
  try { a.sesBaglam?.close() } catch {}
  clearTimeout(a.zaman); clearTimeout(a.kopma)
  if (neden) sinyalYolla(a.kisi, ARAMA_BITIR, { cid: a.cid, neden })
  try { a.pc?.close() } catch {}
  a.yerel?.getTracks().forEach((t) => t.stop())
  for (const id of ['ar-ses', 'ar-uzak', 'ar-yerel']) { const el = $(id); el.srcObject = null }
  // arama geçmişi (sadece bu cihazda)
  const sure = a.bas ? Math.round((Date.now() - a.bas) / 1000) : 0
  const tur = a.video ? 'görüntülü' : 'sesli'
  const metin = sure ? `${a.video ? '📹' : '📞'} ${tur[0].toUpperCase() + tur.slice(1)} arama · ${sureFmt(sure)}`
    : a.yon === 'gelen' ? (cevapsiz ? `${a.video ? '📹' : '📞'} Cevapsız ${tur} arama` : `${a.video ? '📹' : '📞'} ${tur[0].toUpperCase() + tur.slice(1)} arama reddedildi`)
    : `${a.video ? '📹' : '📞'} ${yazi && yazi !== 'Cevap yok' ? yazi : 'Cevapsız'} · ${tur} arama`
  const ms = Date.now()
  const m = { id: 'arama:' + a.cid, kisi: a.kisi, benden: a.yon === 'giden', tur: 'arama', metin,
    cevapsiz: !sure && (cevapsiz || a.yon === 'giden'), t: Math.floor(ms / 1000), ms, durum: 'iletildi' }
  await db.put('mesajlar', m)
  const k = D.kisiler.get(a.kisi)
  if (k) {
    k.son_t = m.t; k.son_metin = metin
    if (a.yon === 'gelen' && cevapsiz && !(D.aktif === a.kisi && !document.hidden)) k.okunmamis = (k.okunmamis || 0) + 1
    await db.put('kisiler', k)
  }
  if (yazi) tost(yazi)
  aramaCiz()
  listeCiz()
  if (D.aktif === a.kisi) sohbetCiz(true)
}

const sureFmt = (sn) => `${Math.floor(sn / 60)}:${String(sn % 60).padStart(2, '0')}`

function yerelGoster() {
  if (A?.video && A.yerel) { $('ar-yerel').srcObject = A.yerel; $('ar-yerel').play().catch(() => {}) }
}

// Arayan tarafta "dıt… dıt…" (Türkiye'deki çalma sesi gibi: 425 Hz, 1 sn çal, 4 sn bekle)
let geriDonus = null
function geriDonusSesi(ac) {
  if (!ac) { if (geriDonus) { clearInterval(geriDonus.t); try { geriDonus.o.stop() } catch {} ; geriDonus = null } return }
  if (geriDonus || !A?.sesBaglam) return
  const ctx = A.sesBaglam
  try {
    ctx.resume()
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.frequency.value = 425; o.type = 'sine'
    g.gain.value = 0
    o.connect(g).connect(ctx.destination); o.start()
    const dit = () => {
      const t = ctx.currentTime
      g.gain.cancelScheduledValues(t)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.18, t + 0.03)
      g.gain.setValueAtTime(0.18, t + 0.97)
      g.gain.linearRampToValueAtTime(0, t + 1)
    }
    dit()
    geriDonus = { o, t: setInterval(dit, 5000) }
  } catch {}
}

function aramaCiz() {
  const ekran = $('arama')
  clearInterval(aramaCiz.sayac)
  geriDonusSesi(!!A && A.yon === 'giden' && A.durum === 'caliyor')
  if (!A) { ekran.classList.remove('acik', 'video', 'gelen'); return }
  const k = D.kisiler.get(A.kisi) || { ad: 'Bilinmeyen' }
  ekran.classList.add('acik')
  ekran.classList.toggle('video', !!A.video && ['baglaniyor', 'konusuluyor', 'kopuk'].includes(A.durum))
  ekran.classList.toggle('gelen', A.yon === 'gelen' && A.durum === 'caliyor')
  $('ar-ad').textContent = k.ad
  avatarYap($('ar-avatar'), k)
  const durumYaz = () => {
    $('ar-durum').textContent = {
      hazirlaniyor: 'Hazırlanıyor…', araniyor: 'Aranıyor…', caliyor: A.yon === 'gelen' ? (A.video ? 'Görüntülü arıyor…' : 'Sesli arıyor…') : 'Çalıyor…',
      baglaniyor: 'Bağlanıyor…', kopuk: 'Bağlantı zayıf, yeniden bağlanıyor…',
      konusuluyor: sureFmt(Math.round((Date.now() - (A.bas || Date.now())) / 1000)),
    }[A.durum] || ''
  }
  durumYaz()
  if (A.durum === 'konusuluyor') aramaCiz.sayac = setInterval(() => A ? durumYaz() : clearInterval(aramaCiz.sayac), 1000)
  $('ar-sessiz').classList.toggle('kapali', !!A.sessiz)
  $('ar-kamera').hidden = !A.video
  $('ar-kamera').classList.toggle('kapali', !!A.kameraKapali)
}

// Zil: dosya yerine tarayıcının ses motoruyla küçük bir melodi
let zil = null
function zilCal(ac) {
  if (zil) { clearInterval(zil.t); try { zil.ctx.close() } catch {} ; zil = null }
  if (!ac) { navigator.vibrate?.(0); return }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const cal = () => {
      navigator.vibrate?.([400, 200, 400])
      for (const [f, bas] of [[880, 0], [660, 0.18], [880, 0.5], [660, 0.68]]) {
        const o = ctx.createOscillator(), g = ctx.createGain()
        o.frequency.value = f; o.type = 'sine'
        g.gain.setValueAtTime(0.0001, ctx.currentTime + bas)
        g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + bas + 0.02)
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + bas + 0.16)
        o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + bas); o.stop(ctx.currentTime + bas + 0.17)
      }
    }
    cal()
    zil = { ctx, t: setInterval(cal, 2500) }
  } catch {}
}

function aramaOlaylari() {
  $('s-ara').onclick = () => D.aktif && aramaBaslat(D.aktif, false)
  $('s-goruntulu').onclick = () => D.aktif && aramaBaslat(D.aktif, true)
  $('ar-kabul').onclick = aramayiAc
  $('ar-red').onclick = () => aramaBitir('red', '')
  $('ar-kapat').onclick = () => {
    if (!A) return
    aramaBitir(A.bas ? 'kapat' : (A.yon === 'giden' ? 'iptal' : 'red'), '')
  }
  $('ar-sessiz').onclick = () => {
    if (!A?.yerel) return
    A.sessiz = !A.sessiz
    A.yerel.getAudioTracks().forEach((t) => { t.enabled = !A.sessiz })
    aramaCiz()
  }
  $('ar-kamera').onclick = () => {
    if (!A?.yerel) return
    A.kameraKapali = !A.kameraKapali
    A.yerel.getVideoTracks().forEach((t) => { t.enabled = !A.kameraKapali })
    aramaCiz()
  }
  addEventListener('pagehide', () => { if (A) aramaBitir(A.bas ? 'kapat' : 'iptal', '') })
}

// ───────────────────────── Mesaj silme ─────────────────────────
async function mesajiYerelSil(m, tamamen) {
  if (m.tur === 'foto' || m.foto) {
    await db.del('gorseller', m.id)
    if (m.foto?.f) {
      await db.del('fotolar', m.foto.f)
      for (const a of await db.anahtarlar('parcalar', IDBKeyRange.bound(m.foto.f + ':', m.foto.f + ':~'))) await db.del('parcalar', a)
    }
    const u = gorselAdres.get(m.id)
    if (u) { URL.revokeObjectURL(u); gorselAdres.delete(m.id) }
  }
  if (tamamen) await db.del('mesajlar', m.id)
  else {
    const son = await db.guncelle(m.id, (g) => {
      g.silindi = true; g.metin = ''
      delete g.tur; delete g.foto; delete g.zarflar; delete g.ilerleme
    })
    if (!son) {                                              // henüz kayıtlı değilse (çok nadir) silinmiş olarak kaydet
      const g = { ...m, silindi: true, metin: '' }
      delete g.tur; delete g.foto; delete g.zarflar; delete g.ilerleme
      await db.put('mesajlar', g)
    }
  }
  await kisiOnizlemeGuncelle(m.kisi)
}

async function kisiOnizlemeGuncelle(pk) {
  const k = D.kisiler.get(pk); if (!k) return
  const ms = (await db.sohbet(pk)).sort(sira)
  const son = ms[ms.length - 1]
  k.son_metin = son ? (son.benden ? 'Sen: ' : '') + (son.silindi ? SILINDI_YAZI : son.metin) : ''
  if (son) k.son_t = son.t
  await db.put('kisiler', k)
  listeCiz()
  if (D.aktif === pk) sohbetCiz()
}

// kapsam: 'herkes' (kendi mesajım; arkadaşa + kendime) ya da 'ben' (sadece kendi cihazlarıma)
async function silmeIstegi(m, kapsam) {
  const ids = [m.id]
  const rumor = (alici) => nip59.createRumor({ kind: SILME_TURU, created_at: now(), tags: [['p', alici]],
    content: JSON.stringify({ kapsam, ids }) }, D.sk)
  const bana = nip59.createWrap(nip59.createSeal(rumor(D.pk), D.sk, D.pk), D.pk)
  D.gorulen.add(bana.id); await db.put('zarflar', 1, bana.id)
  const zarflar = [bana]
  if (kapsam === 'herkes') zarflar.unshift(nip59.createWrap(nip59.createSeal(rumor(m.kisi), D.sk, m.kisi), m.kisi))
  for (const id of ids) await db.put('ayar', kapsam === 'herkes' ? { yazar: D.pk } : { yazar: '*', ben: D.pk }, 'sil:' + id)
  const kuyruk = (await db.get('ayar', 'silKuyrugu')) || []
  kuyruk.push(zarflar)
  await db.put('ayar', kuyruk, 'silKuyrugu')
  silmeKuyrugunuGonder()
}

let silmeGonderiliyor = false
async function silmeKuyrugunuGonder() {
  if (silmeGonderiliyor || !D.havuz || !navigator.onLine) return
  silmeGonderiliyor = true
  try {
    const kuyruk = (await db.get('ayar', 'silKuyrugu')) || []
    const kalan = []
    for (const zarflar of kuyruk) {
      const sonuclar = await Promise.all(zarflar.map(async (w) => (await Promise.allSettled(
        D.havuz.publish(D.roleler, w, { onauth: imzala }).map((p) => zamanAsimi(p, 15000)))).some((x) => x.status === 'fulfilled')))
      if (!sonuclar.every(Boolean)) kalan.push(zarflar)
    }
    await db.put('ayar', kalan, 'silKuyrugu')
  } finally { silmeGonderiliyor = false }
}

async function silmeGeldi(r) {
  let v
  try { v = JSON.parse(r.content) } catch { return }
  if (!v || !['herkes', 'ben'].includes(v.kapsam) || !Array.isArray(v.ids)) return
  if (v.kapsam === 'ben' && r.pubkey !== D.pk) return          // "benden sil"i sadece ben yapabilirim
  for (const id of v.ids.slice(0, 100)) {
    if (typeof id !== 'string' || !HEX(64).test(id)) continue
    // Önce kaydı yaz (mesaj sonradan ya da aynı anda gelirse görsün), sonra varsa mesajı sil
    await db.put('ayar', v.kapsam === 'ben' ? { yazar: '*', ben: D.pk } : { yazar: r.pubkey }, 'sil:' + id)
    const m = await db.get('mesajlar', id)
    if (!m) continue
    if (v.kapsam === 'ben') { await mesajiYerelSil(m, true); continue }
    const yazan = m.benden ? D.pk : m.kisi                       // herkesten: sadece mesajı yazan silebilir
    if (yazan === r.pubkey && !m.silindi) await mesajiYerelSil(m, false)
  }
}

// Basılı tutma (dokunmatik) — kaydırırken tetiklenmez
function uzunBasma(el, is) {
  let zaman = null, x = 0, y = 0
  const iptal = () => { clearTimeout(zaman); zaman = null }
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return
    x = e.clientX; y = e.clientY
    zaman = setTimeout(() => { zaman = null; navigator.vibrate?.(12); is() }, 450)
  })
  el.addEventListener('pointermove', (e) => { if (zaman && Math.hypot(e.clientX - x, e.clientY - y) > 10) iptal() })
  for (const o of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(o, iptal)
}

function menuAc(secenekler) {
  const kutu = $('menu-kutu'); kutu.textContent = ''
  const kapat = () => $('menu').classList.remove('acik')
  for (const s of [...secenekler, { metin: 'Vazgeç', vazgec: true }]) {
    const b = document.createElement('button')
    b.textContent = s.metin
    b.className = 'menu-oge' + (s.tehlike ? ' tehlike' : '') + (s.vazgec ? ' vazgec' : '')
    b.onclick = (e) => { e.stopPropagation(); kapat(); s.is?.() }
    kutu.append(b)
  }
  $('menu').onclick = (e) => { if (e.target.id === 'menu') kapat() }
  $('menu').classList.add('acik')
}

function mesajMenusu(m) {
  if ($('menu').classList.contains('acik')) return
  const s = []
  if (!m.silindi && m.tur !== 'foto' && m.metin) s.push({ metin: 'Kopyala', is: () => kopyala(m.metin, 'Kopyalandı') })
  if (!m.silindi && m.tur === 'foto' && m.foto?.hazir) s.push({ metin: 'Kaydet / Paylaş', is: () => { gorusMesaj = m; fotoKaydet() } })
  s.push({ metin: 'Benden sil', tehlike: true, is: async () => {
    if (!(await sor('Mesaj silinsin mi?', 'Sadece senin cihazlarından silinir, arkadaşında kalır.', 'Sil', true))) return
    await mesajiYerelSil(m, true)
    if (m.tur !== 'arama') await silmeIstegi(m, 'ben')
    tost('Silindi')
  } })
  if (m.benden && !m.silindi && m.tur !== 'arama') s.push({ metin: 'Herkesten sil', tehlike: true, is: async () => {
    if (!(await sor('Herkesten silinsin mi?', 'Mesaj arkadaşının telefonundan da silinir ve yerine "Bu mesaj silindi" yazar. Arkadaşın görmüş olabilir.', 'Herkesten sil', true))) return
    await mesajiYerelSil(m, false)
    await silmeIstegi(m, 'herkes')
    tost('Herkesten silindi')
  } })
  menuAc(s)
}

// ───────────────────────── Bildirimler ─────────────────────────
// Her telefon kendi bildirim aboneliğini açar ve "bana bildirim şöyle gönderilir"
// biletini şifreli kanaldan SADECE arkadaşlarına verir. Arkadaş mesaj atınca kendi
// telefonu bildirimi şifreleyip aracıya verir, aracı Apple/Google'a iletir.
const bildirimDestekli = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext

async function aboneligiHazirla(izinIste) {
  if (!bildirimDestekli()) return 'desteklenmiyor'
  let izin = Notification.permission
  // Not: iPhone izni sadece dokunuşla açılan bu ilk adımda sorar, araya bekleme girmemeli
  if (izin === 'default' && izinIste) izin = await Notification.requestPermission()
  if (izin !== 'granted') return izin
  const reg = await zamanAsimi(navigator.serviceWorker.ready, 15000)
  if (!D.vapid) { D.vapid = await vapidOlustur(); await db.put('ayar', D.vapid, 'vapid') }
  const bizim = vapidAcik(D.vapid)
  let s = await reg.pushManager.getSubscription()
  const eskiAnahtar = s?.options?.applicationServerKey
  if (s && eskiAnahtar && b64u(new Uint8Array(eskiAnahtar)) !== b64u(bizim)) { await s.unsubscribe(); s = null }
  if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bizim })
  const j = s.toJSON()
  if (!D.abone || D.abone.endpoint !== j.endpoint || D.abone.keys?.p256dh !== j.keys?.p256dh) {
    D.abone = { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } }
    await db.put('ayar', D.abone, 'abone')
  }
  biletleriPaylas()
  return 'granted'
}

function benimBiletim() {
  return { adres: D.abone.endpoint, p256dh: D.abone.keys.p256dh, auth: D.abone.keys.auth,
    vapid: { d: D.vapid.d, x: D.vapid.x, y: D.vapid.y } }
}

let biletPaylasiliyor = false, biletTekrar = false
async function biletleriPaylas() {
  if (!D.abone || !D.vapid || !D.havuz || !navigator.onLine) return
  if (biletPaylasiliyor) { biletTekrar = true; return }
  biletPaylasiliyor = true
  try {
    for (const k of [...D.kisiler.values()]) {
      if (D.biletGonderildi[k.pk] === D.abone.endpoint) continue
      const rumor = nip59.createRumor({ kind: BILET_TURU, content: JSON.stringify({ v: 1, ...benimBiletim() }),
        created_at: now(), tags: [['p', k.pk]] }, D.sk)
      const w = nip59.createWrap(nip59.createSeal(rumor, D.sk, k.pk), k.pk)
      const sonuc = await Promise.allSettled(D.havuz.publish(D.roleler, w, { onauth: imzala }).map((p) => zamanAsimi(p, 15000)))
      if (sonuc.some((x) => x.status === 'fulfilled')) {
        D.biletGonderildi[k.pk] = D.abone.endpoint
        await db.put('ayar', D.biletGonderildi, 'biletGonderildi')
      }
    }
  } finally {
    biletPaylasiliyor = false
    if (biletTekrar) { biletTekrar = false; biletleriPaylas() }
  }
}

function biletGecerli(b) {
  try {
    const u = new URL(b.adres)
    const v = b.vapid || {}
    return u.protocol === 'https:' && PUSH_SUNUCULARI.some((r) => r.test(u.hostname)) &&
      /^[\w-]{86,88}$/.test(b.p256dh) && /^[\w-]{16,32}$/.test(b.auth) &&
      [v.d, v.x, v.y].every((z) => typeof z === 'string' && /^[\w-]{42,44}$/.test(z))
  } catch { return false }
}

async function biletGeldi(r) {
  if (r.pubkey === D.pk) return
  let b
  try { b = JSON.parse(r.content) } catch { return }
  if (!b || !biletGecerli(b)) return
  const eski = D.biletler[r.pubkey]
  if (eski && eski.t > r.created_at) return
  D.biletler[r.pubkey] = { adres: b.adres, p256dh: b.p256dh, auth: b.auth,
    vapid: { d: b.vapid.d, x: b.vapid.x, y: b.vapid.y }, t: r.created_at }
  await db.put('ayar', D.biletler, 'biletler')
  // Arkadaş bildirim açtı; bende açıksa ve ona henüz vermediysem benimkini de vereyim
  if (D.kisiler.has(r.pubkey)) biletleriPaylas()
  if ($('ayarlar').classList.contains('acik')) bildirimDurumCiz()
}

const kisalt = (s, n) => { const h = [...s]; return h.length > n ? h.slice(0, n).join('') + '…' : s }

async function pushYolla(b, yuk) {
  const zarf = await pushSifrele(b.p256dh, b.auth, JSON.stringify(yuk))
  const yetki = await vapidYetki(b.adres, b.vapid)
  const r = await zamanAsimi(fetch(D.araci, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adres: b.adres, yetki, govde: b64u(zarf), ttl: 86400, aciliyet: 'high' }),
  }), 15000)
  const j = await r.json().catch(() => ({}))
  return j.durum ?? (r.ok ? 0 : r.status)
}

async function bildirimGonder(pk, metin) {
  const b = D.biletler[pk]
  if (!b || !D.araci || D.araci.includes('ARACI_ADRESI')) return
  try {
    const durum = await pushYolla(b, { pk: D.pk, ad: D.ad, metin: kisalt(metin, 140) })
    D.sonBildirim = { pk, durum }
    if (durum === 404 || durum === 410) {          // arkadaş bildirimi kapatmış ya da uygulamayı silmiş
      delete D.biletler[pk]
      await db.put('ayar', D.biletler, 'biletler')
    }
  } catch (h) { console.warn('bildirim', h) }
}

async function kendimeDene() {
  if (!D.abone || !D.vapid) return false
  try {
    const durum = await pushYolla({ ...benimBiletim() }, { pk: '', ad: 'YagiMesaj', metin: 'Bildirimler çalışıyor 🎉' })
    return durum >= 200 && durum < 300
  } catch { return false }
}

async function bildirimleriTemizle(pk) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    for (const n of (await reg?.getNotifications({ tag: pk })) || []) n.close()
  } catch {}
}

function bildirimDurumCiz() {
  const d = $('a-bildirim-durum'), b1 = $('a-bildirim'), b2 = $('a-bildirim-dene')
  const ios = iosBilgi()
  b1.hidden = true; b2.hidden = true
  if (!bildirimDestekli()) {
    if (ios && !ios.kurulu) {
      d.textContent = 'iPhone\'da bildirim sadece ana ekrana eklenmiş uygulamada çalışır.'
      b1.textContent = 'Ana ekrana nasıl eklenir'; b1.hidden = false; b1.onclick = kurAc
    } else d.textContent = 'Bu tarayıcı bildirimleri desteklemiyor.'
    return
  }
  const izin = Notification.permission
  if (izin === 'denied') {
    d.textContent = 'Bildirim izni kapalı. Telefonun ayarlarından YagiMesaj\'a bildirim izni ver, sonra uygulamayı yeniden aç.'
    return
  }
  if (izin === 'granted' && D.abone) {
    const acik = [...D.kisiler.keys()].filter((pk) => D.biletler[pk]).length
    d.textContent = `Açık. ${D.kisiler.size ? `Arkadaşlarından ${acik}/${D.kisiler.size} kişi de açmış; sadece açanlara bildirim gider.` : ''}`
    b2.hidden = false
    return
  }
  d.textContent = 'Kapalı. Açarsan uygulama kapalıyken de mesaj gelince haberin olur.'
  b1.textContent = 'Bildirimleri aç'; b1.hidden = false
  b1.onclick = () => bildirimAcDokunus()
}

async function bildirimAcDokunus() {
  let sonuc
  try { sonuc = await aboneligiHazirla(true) } catch (h) { console.warn(h); sonuc = 'hata' }
  if (sonuc === 'granted') tost('Bildirimler açık 🔔')
  else if (sonuc === 'denied') tost('İzin verilmedi. Telefon ayarlarından açabilirsin.')
  else if (sonuc !== 'default') tost('Bildirim açılamadı, biraz sonra tekrar dene')
  $('ipucu').classList.remove('acik')
  if ($('ayarlar').classList.contains('acik')) bildirimDurumCiz()
  else ipucuGoster()
}

// ───────────────────────── Kişiler ─────────────────────────
function kodCoz(metin) {
  const bul = String(metin).match(/npub1[02-9ac-hj-np-z]{58}/i)
  if (!bul) return null
  let pk
  try {
    const d = nip19.decode(bul[0].toLowerCase())
    if (d.type !== 'npub') return null
    pk = d.data
  } catch { return null }
  let ad = ''
  const a = String(metin).match(/[#&?]ad=([^&\s#]+)/)
  if (a) { try { ad = adTemizle(decodeURIComponent(a[1])) } catch {} }
  return { pk, ad }
}

async function kisiEkle({ pk, ad }, elleAd = '') {
  if (pk === D.pk) { tost('Bu senin kendi kodun 🙂'); return false }
  let k = D.kisiler.get(pk)
  if (k) {
    if (elleAd) { k.ad = elleAd; k.adElle = true; await db.put('kisiler', k) }
    tost(`${k.ad} zaten listende`)
  } else {
    k = { pk, ad: elleAd || ad || 'Yeni kişi', adElle: !!elleAd, eklendi: now(),
      son_t: now(), son_metin: '', okunmamis: 0 }
    D.kisiler.set(pk, k)
    await db.put('kisiler', k)
    tost(`${k.ad} eklendi`)
    biletleriPaylas()
  }
  listeCiz()
  sohbetAc(pk)
  return true
}

function renk(pk) {
  const h = parseInt(pk.slice(0, 6), 16) % 360
  return `hsl(${h} 55% 46%)`
}
function avatarYap(el, k) {
  el.style.background = renk(k.pk)
  el.textContent = (k.ad || '?').trim().charAt(0).toLocaleUpperCase('tr-TR') || '?'
}

// ───────────────────────── Zaman biçimleri ─────────────────────────
const saatFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })
const gunAyFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long' })
const gunAyYilFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
const haftaGunFmt = new Intl.DateTimeFormat('tr-TR', { weekday: 'long' })
const kisaTarihFmt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit' })
const gunBasi = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
function gunFarki(t) { return Math.round((gunBasi(new Date()) - gunBasi(new Date(t * 1000))) / 86400000) }
function gunEtiketi(t) {
  const f = gunFarki(t), d = new Date(t * 1000)
  if (f === 0) return 'Bugün'
  if (f === 1) return 'Dün'
  return d.getFullYear() === new Date().getFullYear() ? gunAyFmt.format(d) : gunAyYilFmt.format(d)
}
function listeZamani(t) {
  if (!t) return ''
  const f = gunFarki(t), d = new Date(t * 1000)
  if (f === 0) return saatFmt.format(d)
  if (f === 1) return 'Dün'
  if (f < 7) return haftaGunFmt.format(d)
  return kisaTarihFmt.format(d)
}

// ───────────────────────── Ekranlar ─────────────────────────
let kameraAkisi = null
function ekranAc(ad) {
  for (const e of document.querySelectorAll('.ekran')) e.classList.toggle('acik', e.id === ad)
  if (ad !== 'ekle') kameraKapat()
  if (ad !== 'sohbet') D.aktif = null
}

const SVG = {
  saat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/></svg>',
  tik: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  ciftTik: '<svg viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12.5l4.5 4.5L16.5 7.5"/><path d="M12.5 16l1 1L23 7.5"/></svg>',
  uyari: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>',
  bos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
}

function listeCiz() {
  const kutu = $('kisiler')
  if (!kutu) return
  const liste = [...D.kisiler.values()].sort((a, b) => (b.son_t || 0) - (a.son_t || 0))
  kutu.textContent = ''
  if (!liste.length) {
    const b = document.createElement('div'); b.className = 'bos'
    b.innerHTML = SVG.bos
    const baslik = document.createElement('b'); baslik.textContent = 'Henüz kimse yok'
    const a = document.createElement('div'); a.textContent = 'Arkadaşını eklemek için QR kodunu okut ya da kendi kodunu ona gönder.'
    const btn = document.createElement('button'); btn.className = 'btn'; btn.textContent = 'Arkadaş ekle'
    btn.onclick = () => ekleAc('kodum')
    b.append(baslik, a, btn)
    kutu.append(b)
    return
  }
  for (const k of liste) {
    const satir = document.createElement('button'); satir.className = 'kisi'
    satir.dataset.pk = k.pk
    const av = document.createElement('div'); av.className = 'avatar'; avatarYap(av, k)
    const orta = document.createElement('div'); orta.className = 'orta'
    const s1 = document.createElement('div'); s1.className = 'satir'
    const ad = document.createElement('span'); ad.className = 'ad'; ad.textContent = k.ad
    const z = document.createElement('span'); z.className = 'zaman'; z.textContent = listeZamani(k.son_t)
    s1.append(ad, z)
    const s2 = document.createElement('div'); s2.className = 'satir'
    const on = document.createElement('span'); on.className = 'onizle'
    on.textContent = D.yaziyor.has(k.pk) ? 'yazıyor…' : (k.son_metin || 'Merhaba de 👋')
    if (D.yaziyor.has(k.pk)) on.classList.add('yaziyor')
    s2.append(on)
    if (k.okunmamis > 0) {
      const r = document.createElement('span'); r.className = 'rozet'
      r.textContent = k.okunmamis > 99 ? '99+' : String(k.okunmamis)
      s2.append(r)
    }
    orta.append(s1, s2)
    satir.append(av, orta)
    satir.onclick = () => sohbetAc(k.pk)
    kutu.append(satir)
  }
}

async function sohbetAc(pk) {
  const k = D.kisiler.get(pk)
  if (!k) return
  ekranAc('sohbet')
  D.aktif = pk
  $('s-ad').textContent = k.ad
  avatarYap($('s-avatar'), k)
  if (k.okunmamis) { k.okunmamis = 0; await db.put('kisiler', k); listeCiz() }
  bildirimleriTemizle(pk)
  baglantiGoster()
  await sohbetCiz(true)
}

let cizimSirada = false, sonaKaydir = false
function sohbetCiz(zorlaAsagi = false) {
  if (zorlaAsagi) sonaKaydir = true
  if (cizimSirada) return Promise.resolve()
  cizimSirada = true
  return new Promise((bitti) => requestAnimationFrame(async () => {
    cizimSirada = false
    const pk = D.aktif
    if (!pk) return bitti()
    const kutu = $('mesajlar')
    const dipte = kutu.scrollHeight - kutu.scrollTop - kutu.clientHeight < 80
    const mesajlar = (await db.sohbet(pk)).sort(sira)
    if (D.aktif !== pk) return bitti()
    kutu.textContent = ''
    let sonGun = null
    for (const m of mesajlar) {
      const g = gunEtiketi(m.t)
      if (g !== sonGun) {
        sonGun = g
        const ayrac = document.createElement('div'); ayrac.className = 'gun'
        const s = document.createElement('span'); s.textContent = g
        ayrac.append(s); kutu.append(ayrac)
      }
      const satir = document.createElement('div')
      satir.className = 'balon-satir ' + (m.benden ? 'ben' : 'onu')
      satir.dataset.id = m.id
      const b = document.createElement('div'); b.className = 'balon'
      const yazi = m.tur === 'foto' && !m.silindi ? fotoKutusu(m) : document.createElement('span')
      if (m.silindi) { yazi.textContent = SILINDI_YAZI; yazi.className = 'silindi' }
      else if (m.tur === 'arama') { yazi.textContent = m.metin; yazi.className = 'arama-kayit' + (m.cevapsiz ? ' cevapsiz' : '') }
      else if (m.tur === 'foto') b.classList.add('foto-balon')
      else yazi.textContent = m.metin
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); mesajMenusu(m) })
      uzunBasma(b, () => mesajMenusu(m))
      const alt = document.createElement('div'); alt.className = 'alt'
      const saat = document.createElement('span'); saat.textContent = saatFmt.format(new Date(m.t * 1000))
      alt.append(saat)
      if (m.benden && !m.silindi && m.tur !== 'arama') {
        const ik = document.createElement('span')
        ik.innerHTML = m.durum === 'goruldu' || m.durum === 'teslim' ? SVG.ciftTik
          : m.durum === 'iletildi' ? SVG.tik : m.durum === 'hata' ? SVG.uyari : SVG.saat
        ik.className = 'durum-ik ' + m.durum
        ik.title = { goruldu: 'Görüldü', teslim: 'Telefonuna ulaştı', iletildi: 'Gönderildi', hata: 'Gönderilemedi',
          bekliyor: 'İnternet bekleniyor', gonderiliyor: 'Gönderiliyor' }[m.durum] || ''
        alt.append(ik)
        if (m.durum === 'hata') b.classList.add('hatali')
      }
      b.append(yazi, alt)
      satir.append(b)
      kutu.append(satir)
      if (m.benden && m.durum === 'hata') {
        const y = document.createElement('button'); y.className = 'yeniden'
        y.textContent = 'Gönderilemedi · tekrar dene'
        y.onclick = async () => { const g = await db.get('mesajlar', m.id); if (g) yayinla(g) }
        kutu.append(y)
      }
    }
    if (!mesajlar.length) {
      const b = document.createElement('div'); b.className = 'bos'
      const k = D.kisiler.get(pk)
      b.innerHTML = SVG.bos
      const bb = document.createElement('b'); bb.textContent = 'Uçtan uca şifreli'
      const a = document.createElement('div')
      a.textContent = `${k ? k.ad : 'Arkadaşın'} ile yazdıklarınızı sizden başka kimse okuyamaz.`
      b.append(bb, a); kutu.append(b)
    }
    if (dipte || sonaKaydir) kutu.scrollTop = kutu.scrollHeight
    sonaKaydir = false
    gorulenleriIsaretle(mesajlar)
    bitti()
  }))
}

// Fotoğrafların ekrandaki adresleri (her çizimde yeniden üretmeyelim)
const gorselAdres = new Map(), gorselYukleniyor = new Set()
function gorselUrl(m) {
  if (gorselAdres.has(m.id)) return gorselAdres.get(m.id)
  if (!m.foto?.hazir || gorselYukleniyor.has(m.id)) return null
  gorselYukleniyor.add(m.id)
  db.get('gorseller', m.id).then((blob) => {
    gorselYukleniyor.delete(m.id)
    if (blob) { gorselAdres.set(m.id, URL.createObjectURL(blob)); sohbetCiz() }
  }).catch(() => gorselYukleniyor.delete(m.id))
  return null
}

function fotoKutusu(m) {
  const kap = document.createElement('div'); kap.className = 'foto-kap'
  kap.style.aspectRatio = `${m.foto.w} / ${m.foto.h}`
  if (m.foto.h > m.foto.w * 1.15) kap.classList.add('dik')
  const url = gorselUrl(m)
  if (url) {
    const img = document.createElement('img'); img.src = url; img.alt = 'Fotoğraf'
    img.onclick = () => fotoBuyut(m)
    kap.append(img)
  } else {
    kap.classList.add('bekliyor')
    const y = document.createElement('div'); y.className = 'foto-durum'
    y.textContent = m.foto.hazir ? '' : `Fotoğraf geliyor… ${m.foto.gelen || 0}/${m.foto.parcalar.length}`
    kap.append(y)
  }
  if (m.benden && m.durum !== 'iletildi' && typeof m.ilerleme === 'number') {
    const ust = document.createElement('div'); ust.className = 'foto-ilerleme'
    ust.textContent = m.durum === 'bekliyor' ? 'İnternet bekleniyor' : m.durum === 'hata' ? 'Gönderilemedi' : `Gönderiliyor %${Math.round(m.ilerleme * 100)}`
    kap.append(ust)
  }
  return kap
}

let gorusMesaj = null
function fotoBuyut(m) {
  const url = gorselAdres.get(m.id); if (!url) return
  gorusMesaj = m
  $('g-resim').src = url
  $('gorus').classList.add('acik')
}
async function fotoKaydet() {
  if (!gorusMesaj) return
  const blob = await db.get('gorseller', gorusMesaj.id); if (!blob) return
  const ad = `yagimesaj-${new Date(gorusMesaj.t * 1000).toISOString().slice(0, 19).replace(/[-:T]/g, '')}.jpg`
  const dosya = new File([blob], ad, { type: blob.type || 'image/jpeg' })
  if (navigator.canShare?.({ files: [dosya] })) {
    try { await navigator.share({ files: [dosya] }) } catch {}
    return
  }
  const a = document.createElement('a'); a.href = gorselAdres.get(gorusMesaj.id); a.download = ad
  document.body.append(a); a.click(); a.remove()
}

function metinGonder() {
  const alan = $('s-metin')
  const metin = alan.value.replace(/\s+$/, '').replace(/^\s+\n/, '')
  if (!metin.trim() || !D.aktif) return
  if (metin.length > METIN_SINIR) { tost(`Mesaj en fazla ${METIN_SINIR} karakter olabilir`); return }
  alan.value = ''
  boyutla()
  $('s-gonder').disabled = true
  sonaKaydir = true
  gonder(D.aktif, metin).catch((h) => { console.error(h); tost('Mesaj gönderilemedi') })
}
function boyutla() {
  const a = $('s-metin')
  a.style.height = 'auto'
  a.style.height = Math.min(a.scrollHeight, 140) + 'px'
}

// ───────────────────────── Arkadaş ekle ─────────────────────────
function ekleAc(bolum = 'kodum') {
  ekranAc('ekle')
  qrCiz(paylasimLinki())
  $('qr-ad').textContent = D.ad
  bolumSec(bolum)
}

function bolumSec(ad) {
  for (const s of document.querySelectorAll('.sekme')) s.classList.toggle('secili', s.dataset.bolum === ad)
  for (const b of document.querySelectorAll('.bolum')) b.classList.toggle('acik', b.id === 'b-' + ad)
  if (ad === 'okut') kameraAc(); else kameraKapat()
}

function qrCiz(metin) {
  const q = window.qrcode(0, 'M')
  q.addData(metin)
  q.make()
  const n = q.getModuleCount(), kenar = 3, olcek = 8
  const c = $('qr'), boyut = (n + kenar * 2) * olcek
  c.width = c.height = boyut
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, boyut, boyut)
  g.fillStyle = '#111'
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
    if (q.isDark(y, x)) g.fillRect((x + kenar) * olcek, (y + kenar) * olcek, olcek, olcek)
}

let taramaZamanlayici = null
async function kameraAc() {
  const bilgi = $('okut-bilgi')
  if (!navigator.mediaDevices?.getUserMedia) { bilgi.textContent = 'Bu tarayıcı kameraya izin vermiyor. Yapıştır sekmesini kullan.'; return }
  try {
    kameraAkisi = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
  } catch {
    bilgi.textContent = 'Kamera izni verilmedi. Yapıştır sekmesini kullanabilirsin.'
    return
  }
  if (!$('ekle').classList.contains('acik')) { kameraKapat(); return }
  const v = $('video')
  v.srcObject = kameraAkisi
  try { await v.play() } catch {}
  bilgi.textContent = 'Arkadaşının QR kodunu çerçeveye getir.'
  const tuval = document.createElement('canvas')
  const g = tuval.getContext('2d', { willReadFrequently: true })
  clearInterval(taramaZamanlayici)
  taramaZamanlayici = setInterval(() => {
    if (!v.videoWidth) return
    const olcek = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight))
    tuval.width = Math.round(v.videoWidth * olcek); tuval.height = Math.round(v.videoHeight * olcek)
    g.drawImage(v, 0, 0, tuval.width, tuval.height)
    const veri = g.getImageData(0, 0, tuval.width, tuval.height)
    const sonuc = window.jsQR(veri.data, veri.width, veri.height, { inversionAttempts: 'dontInvert' })
    if (!sonuc) return
    const kod = kodCoz(sonuc.data)
    if (!kod) { bilgi.textContent = 'Bu bir YagiMesaj kodu değil.'; return }
    kameraKapat()
    if (navigator.vibrate) navigator.vibrate(40)
    kisiEkle(kod)
  }, 140)
}
function kameraKapat() {
  clearInterval(taramaZamanlayici); taramaZamanlayici = null
  if (kameraAkisi) { for (const t of kameraAkisi.getTracks()) t.stop(); kameraAkisi = null }
  const v = $('video'); if (v) v.srcObject = null
}

// ───────────────────────── Ayarlar ─────────────────────────
function ayarlarAc() {
  ekranAc('ayarlar')
  $('a-ad').value = D.ad
  $('a-anahtar').textContent = '•••••••••••••••••••••••••••••••'
  $('a-anahtar-goster').textContent = 'Göster'
  $('a-surum').textContent = `YagiMesaj ${SURUM}`
  rolelerCiz()
  bildirimDurumCiz()
}
function rolelerCiz() {
  const kutu = $('a-roleler')
  const durum = baglantiDurumu()
  kutu.textContent = ''
  for (const url of D.roleler) {
    const s = document.createElement('div'); s.className = 'role-satir'
    const n = document.createElement('span'); n.className = 'durum-nokta ' + (durum.get(url) ? 'iyi' : 'hata')
    const a = document.createElement('span'); a.textContent = url.replace(/^wss?:\/\//, '')
    const d = document.createElement('span'); d.textContent = durum.get(url) ? 'bağlı' : 'bağlı değil'
    s.append(n, a, d); kutu.append(s)
  }
}

// ───────────────────────── Yardımcılar ─────────────────────────
let tostZaman
function tost(metin) {
  const t = $('tost')
  t.textContent = metin
  t.classList.add('acik')
  clearTimeout(tostZaman)
  tostZaman = setTimeout(() => t.classList.remove('acik'), 2600)
}

function sor(baslik, metin, evet = 'Tamam', tehlike = false) {
  return new Promise((ok) => {
    $('d-baslik').textContent = baslik
    $('d-metin').textContent = metin
    const e = $('d-evet'), h = $('d-hayir')
    e.textContent = evet
    e.style.background = tehlike ? 'var(--hata)' : ''
    $('diyalog').classList.add('acik')
    const kapat = (sonuc) => { $('diyalog').classList.remove('acik'); e.onclick = h.onclick = null; ok(sonuc) }
    e.onclick = () => kapat(true)
    h.onclick = () => kapat(false)
  })
}

async function kopyala(metin, mesaj) {
  try { await navigator.clipboard.writeText(metin); tost(mesaj) }
  catch { tost('Kopyalanamadı, uzun basıp elle kopyala') }
}

// ───────────────────────── iPhone kurulum rehberi ─────────────────────────
// iPhone'da Safari sekmesi ile ana ekrandaki uygulama AYRI depolama kullanır.
// Bu yüzden rehber kayıttan önce çıkar; kayıtlı biri için anahtarı taşıma yolu gösterir.
function iosBilgi() {
  const ua = navigator.userAgent
  const ipad = /ipad/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  const ios = /iphone|ipod/i.test(ua) || ipad
  if (!ios) return null
  const kurulu = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
  const baskaTarayici = /CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|DuckDuckGo/i.test(ua)
  const uygulamaIci = /FBAN|FBAV|Instagram|Line\/|Twitter|GSA\/|Snapchat|TikTok|musical_ly|Bytedance|Telegram/i.test(ua) || !/Safari\//.test(ua)
  const surum = parseInt((ua.match(/Version\/(\d+)/) || [])[1] || '0', 10)
  return { ipad, kurulu, safari: !baskaTarayici && !uygulamaIci, uygulamaIci, yeni: surum >= 26 || surum === 0 }
}

const GLIF = {
  nokta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><circle cx="7.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="16.5" cy="12" r="1.3" fill="currentColor" stroke="none"/></svg>',
  paylas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 9.5H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7.5a2 2 0 0 0-2-2h-1.5"/><path d="M12 15V3M8 6.5L12 3l4 3.5"/></svg>',
  ekle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M12 8v8M8 12h8"/></svg>',
  tamam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  pusula: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
  kopya: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
}

function kurAdimlariCiz(bilgi) {
  const ol = $('kur-adimlar'); ol.textContent = ''
  const adim = (glif, html) => {
    const li = document.createElement('li')
    li.innerHTML = `<span class="no">${ol.children.length + 1}</span><span class="gl">${GLIF[glif]}</span><span>${html}</span>`
    ol.appendChild(li)
  }
  const ok = $('kur-ok'); ok.classList.remove('acik')
  if (!bilgi.safari) {
    $('kur-aciklama').textContent = bilgi.uygulamaIci
      ? 'Linki bir uygulamanın içinden açtın. Ana ekrana ekleme sadece Safari\'de çalışır.'
      : 'Ana ekrana ekleme en sorunsuz Safari\'de çalışır.'
    adim('kopya', '<b>Linki kopyala</b> (aşağıdaki düğme)')
    adim('pusula', '<b>Safari</b>\'yi aç, adres çubuğuna yapıştır ve git')
    adim('ekle', 'Orada bu ekran tekrar çıkacak, adımları izle')
    return 'link'
  }
  $('kur-aciklama').textContent = 'Ana ekrandan açınca YagiMesaj normal bir uygulama gibi tam ekran çalışır ve mesajların silinmez. Bir kere yapman yeterli.'
  if (bilgi.yeni) {
    adim('nokta', 'Adres çubuğunun yanındaki <b>•••</b> düğmesine dokun')
    adim('paylas', '<b>Paylaş</b>\'a dokun')
    adim('ekle', 'Listeyi biraz aşağı kaydır, <b>Ana Ekrana Ekle</b>\'ye dokun')
    adim('tamam', '<b>Web uygulaması olarak aç</b> açık kalsın, <b>Ekle</b>\'ye dokun')
  } else {
    adim('paylas', bilgi.ipad ? 'Üstteki <b>Paylaş</b> düğmesine dokun' : 'Alttaki <b>Paylaş</b> düğmesine dokun (oklu kare)')
    adim('ekle', 'Listeyi biraz aşağı kaydır, <b>Ana Ekrana Ekle</b>\'ye dokun')
    adim('tamam', 'Sağ üstteki <b>Ekle</b>\'ye dokun')
  }
  adim('pusula', 'Safari\'yi kapat, ana ekrandaki <b>YagiMesaj</b> ikonundan aç')
  if (!bilgi.ipad) {
    // iPhone'da düğme altta: yenide sağ alt köşe, eskide alt orta
    ok.style.left = bilgi.yeni ? 'auto' : 'calc(50% - 22px)'
    ok.style.right = bilgi.yeni ? '14px' : 'auto'
    ok.classList.add('acik')
  }
  return 'safari'
}

function kurAc() {
  const bilgi = iosBilgi(); if (!bilgi) return
  const tur = kurAdimlariCiz(bilgi)
  const not = $('kur-not'); not.textContent = ''; not.hidden = true
  const notEkle = (html, dugme, is) => {
    const d = document.createElement('div'); d.innerHTML = html; not.appendChild(d)
    if (dugme) { const b = document.createElement('button'); b.className = 'btn ikinci'; b.textContent = dugme; b.onclick = is; not.appendChild(b) }
    not.hidden = false
  }
  if (tur === 'link') {
    notEkle('', 'Linki kopyala', () => kopyala(D.davetLinki || location.href, 'Link kopyalandı, Safari\'ye yapıştır'))
  } else if (D.pk) {
    notEkle('<b>Zaten burada kayıtlısın.</b> iPhone, ana ekrandaki uygulamayı Safari\'den ayrı tutar, o yüzden uygulama boş açılacak. Önce kurtarma anahtarını kopyala; uygulamada <b>Kurtarma anahtarım var</b>\'a yapıştır, her şey geri gelir.',
      'Kurtarma anahtarımı kopyala', () => kopyala(nip19.nsecEncode(D.sk), 'Kopyalandı. Kimseyle paylaşma!'))
  } else if (D.davetLinki) {
    notEkle('<b>Davet linkiyle geldin.</b> Ana ekrandaki uygulama bu daveti göremez. Şimdi kopyala; uygulamada kayıt olunca <b>arkadaş ekle → Yapıştır</b> de.',
      'Davet kodunu kopyala', () => kopyala(D.davetLinki, 'Davet kopyalandı'))
  }
  ekranAc('kur')
}

function kurGerekli() {
  const b = iosBilgi()
  return !!b && !b.kurulu && localStorage.getItem('kurGec') !== '1'
}

function ipucuGoster() {
  const ios = iosBilgi()
  const kurulu = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone || ios?.kurulu
  const kutu = $('ipucu'), m = $('ipucu-metin')
  kutu.classList.remove('acik'); kutu.onclick = null
  const goster = (tur, html, is) => {
    kutu.dataset.tur = tur; m.innerHTML = html; kutu.classList.add('acik')
    kutu.onclick = (e) => { if (e.target.id !== 'ipucu-kapat') is() }
  }
  // 1) önce kurulum (iPhone'da bildirim de buna bağlı)
  if (!kurulu && localStorage.getItem('ipucuKapandi') !== '1') {
    if (ios) return goster('kurulum', '<b>Ana ekrana eklemedin.</b> Eklemezsen Safari bir süre sonra mesajlarını silebilir, bildirim de gelmez. <b>Nasıl eklenir →</b>', kurAc)
    if (D.kurulumOlayi) return goster('kurulum', '<b>Uygulama olarak yükle</b> — ana ekranında ikonuyla dursun.', () => {
      D.kurulumOlayi.prompt(); D.kurulumOlayi = null; kutu.classList.remove('acik')
    })
  }
  // 2) sonra bildirim
  if (bildirimDestekli() && Notification.permission === 'default' && localStorage.getItem('bildirimIpucuKapandi') !== '1') {
    return goster('bildirim', '🔔 <b>Bildirimleri aç</b> — uygulama kapalıyken de mesaj gelince haberin olsun. <b>Aç →</b>', bildirimAcDokunus)
  }
}

// ───────────────────────── Olaylar ─────────────────────────
function olaylariBagla() {
  // karşılama
  $('k-ad').addEventListener('input', () => { $('k-basla').disabled = !adTemizle($('k-ad').value) })
  $('k-ad').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('k-basla').disabled) $('k-basla').click() })
  $('k-basla').onclick = async () => {
    const ad = adTemizle($('k-ad').value); if (!ad) return
    $('k-basla').disabled = true
    await kimlikOlustur(ad)
    basla()
  }
  $('k-kurtar-ac').onclick = () => { $('k-adim1').style.display = 'none'; $('k-adim2').style.display = '' }
  $('k-geri').onclick = () => { $('k-adim2').style.display = 'none'; $('k-adim1').style.display = '' }
  $('k-geri-yukle').onclick = async () => {
    const ham = $('k-anahtar').value.trim()
    const ad = adTemizle($('k-ad2').value) || 'Ben'
    let sk
    try {
      const d = nip19.decode(ham.match(/nsec1[02-9ac-hj-np-z]+/i)?.[0].toLowerCase() || '')
      if (d.type !== 'nsec') throw 0
      sk = d.data
    } catch { tost('Bu bir kurtarma anahtarı değil (nsec1... ile başlamalı)'); return }
    await kimlikOlustur(ad, sk)
    tost('Geri yüklendi, mesajların geliyor…')
    basla()
  }

  // liste
  $('l-ekle').onclick = () => ekleAc('kodum')
  $('l-ayarlar').onclick = ayarlarAc
  $('kur-gec').onclick = () => {
    localStorage.setItem('kurGec', '1')
    $('kur-ok').classList.remove('acik')
    if (D.pk) { ekranAc('liste'); listeCiz() } else ekranAc('karsilama')
  }
  $('ipucu-kapat').onclick = (e) => {
    e.stopPropagation(); $('ipucu').classList.remove('acik')
    localStorage.setItem($('ipucu').dataset.tur === 'bildirim' ? 'bildirimIpucuKapandi' : 'ipucuKapandi', '1')
  }
  $('a-bildirim-dene').onclick = async () => {
    $('a-bildirim-dene').disabled = true
    tost('Deneme bildirimi gönderiliyor…')
    const ok = await kendimeDene()
    $('a-bildirim-dene').disabled = false
    tost(ok ? 'Gönderildi. Birkaç saniye içinde bildirim gelmeli.' : 'Gönderilemedi. İnternetini kontrol edip tekrar dene.')
  }

  // sohbet
  $('s-geri').onclick = () => { ekranAc('liste'); listeCiz() }
  $('s-foto').onclick = () => $('s-dosya').click()
  $('s-dosya').onchange = async () => {
    const dosyalar = [...$('s-dosya').files].slice(0, 10)
    $('s-dosya').value = ''
    const kime = D.aktif
    if (!kime) return
    for (const d of dosyalar) await fotoGonder(kime, d).catch((h) => { console.error(h); tost('Fotoğraf gönderilemedi') })
  }
  $('g-kapat').onclick = () => { $('gorus').classList.remove('acik'); gorusMesaj = null }
  $('gorus').onclick = (e) => { if (e.target.id === 'gorus' || e.target.id === 'g-resim') $('g-kapat').click() }
  $('g-kaydet').onclick = (e) => { e.stopPropagation(); fotoKaydet() }
  const alan = $('s-metin')
  alan.addEventListener('input', () => {
    boyutla(); $('s-gonder').disabled = !alan.value.trim()
    if (alan.value.trim()) yaziyorHaberVer()
  })
  alan.addEventListener('keydown', (e) => {
    const dokunmatik = window.matchMedia('(pointer: coarse)').matches
    if (e.key === 'Enter' && !e.shiftKey && !dokunmatik && !e.isComposing) { e.preventDefault(); metinGonder() }
  })
  $('s-gonder').onclick = metinGonder

  // ekle
  $('e-geri').onclick = () => { ekranAc('liste'); listeCiz() }
  for (const s of document.querySelectorAll('.sekme')) s.onclick = () => bolumSec(s.dataset.bolum)
  $('kod-kopyala').onclick = () => kopyala(paylasimLinki(), 'Kodun kopyalandı, arkadaşına gönder')
  $('kod-paylas').onclick = async () => {
    const veri = { title: 'YagiMesaj', text: `${D.ad} seni YagiMesaj'a ekledi. Linki aç ya da kodu uygulamada yapıştır:`, url: paylasimLinki() }
    if (navigator.share) { try { await navigator.share(veri) } catch {} }
    else kopyala(paylasimLinki(), 'Paylaşım desteklenmiyor, kodun kopyalandı')
  }
  $('yapistir-ekle').onclick = async () => {
    const kod = kodCoz($('yapistir-alan').value)
    if (!kod) { tost('Kod bulunamadı. npub1... ile başlayan kodu yapıştır.'); return }
    const ok = await kisiEkle(kod, adTemizle($('yapistir-ad').value))
    if (ok) { $('yapistir-alan').value = ''; $('yapistir-ad').value = '' }
  }

  // ayarlar
  $('a-geri').onclick = () => { ekranAc('liste'); listeCiz() }
  $('a-ad-kaydet').onclick = async () => {
    const ad = adTemizle($('a-ad').value)
    if (!ad) { tost('Ad boş olamaz'); return }
    D.ad = ad; await db.put('ayar', ad, 'ad'); tost('Adın güncellendi')
  }
  $('a-anahtar-goster').onclick = async () => {
    const el = $('a-anahtar')
    if (el.textContent.startsWith('nsec')) { el.textContent = '•••••••••••••••••••••••••••••••'; $('a-anahtar-goster').textContent = 'Göster'; return }
    if (!await sor('Anahtarı göster', 'Etrafında ekrana bakan kimse olmadığından emin ol. Bu anahtar senin hesabının kendisi.', 'Göster')) return
    el.textContent = nip19.nsecEncode(D.sk)
    $('a-anahtar-goster').textContent = 'Gizle'
    localStorage.setItem('anahtarGoruldu', '1')
  }
  $('a-anahtar-kopyala').onclick = async () => {
    if (!await sor('Anahtarı kopyala', 'Kopyaladığın anahtarı güvenli bir yere yapıştır (ör. şifre yöneticisi). Kimseyle paylaşma.', 'Kopyala')) return
    localStorage.setItem('anahtarGoruldu', '1')
    kopyala(nip19.nsecEncode(D.sk), 'Kurtarma anahtarı kopyalandı')
  }
  $('a-sil').onclick = async () => {
    if (!await sor('Her şeyi sil', 'Bu cihazdaki hesabın, arkadaşların ve mesajların silinecek.', 'Devam', true)) return
    if (!await sor('Emin misin?', 'Kurtarma anahtarını kaydetmediysen geri dönüşü yok.', 'Sil', true)) return
    try { D.abonelik?.close() } catch {}
    try { await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription().then((a) => a?.unsubscribe()) } catch {}
    _db.close()
    await new Promise((ok) => { const r = indexedDB.deleteDatabase('yagimesaj'); r.onsuccess = r.onerror = r.onblocked = ok })
    localStorage.clear()
    location.replace(location.pathname)
  }

  // bağlantı
  addEventListener('online', () => { baglantiGoster(); aboneOl(); bekleyenleriGonder(); makbuzlariGonder(2000) })
  addEventListener('offline', baglantiGoster)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !D.havuz) return
    aboneOl()
    bekleyenleriGonder()
    makbuzlariGonder(2000)
    if (D.aktif) sohbetAc(D.aktif)
  })
  $('a-goruldu').checked = gorulduAcik()
  $('a-goruldu').onchange = () => {
    localStorage.setItem('gorulduKapali', $('a-goruldu').checked ? '0' : '1')
    if ($('a-goruldu').checked) makbuzlariGonder(500)
  }
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); D.kurulumOlayi = e; if (D.pk) ipucuGoster() })
}

// ───────────────────────── Başlangıç ─────────────────────────
async function linktenEkle() {
  if (!location.hash.includes('ekle=')) return
  const kod = kodCoz(decodeURIComponent(location.hash))
  history.replaceState(null, '', location.pathname + location.search)
  if (!kod || kod.pk === D.pk || D.kisiler.has(kod.pk)) {
    if (kod && D.kisiler.has(kod.pk)) sohbetAc(kod.pk)
    return
  }
  if (await sor('Arkadaş ekle', `${kod.ad || 'Bu kişi'} seni YagiMesaj'a davet etti. Ekleyelim mi?`, 'Ekle')) kisiEkle(kod)
}

function basla() {
  ekranAc('liste')
  listeCiz()
  baglan()
  bekleyenleriGonder()
  ipucuGoster()
  linktenEkle()
  setTimeout(() => eskiParcalariSil().catch(() => {}), 5000)
  makbuzlariGonder(3000)
  if (bildirimDestekli() && Notification.permission === 'granted') aboneligiHazirla(false).catch((h) => console.warn('abonelik', h))
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
}

async function ana() {
  // Sayfa ile kod farklı sürümden geldiyse (önbellek) bir kere ikisini de taze yükle
  const sayfaSurumu = document.querySelector('meta[name="yagimesaj-surum"]')?.content
  if (sayfaSurumu !== SURUM && !sessionStorage.getItem('tazeYukleme')) {
    sessionStorage.setItem('tazeYukleme', '1')
    await Promise.all([location.pathname, 'app.js', 'bildirim.js', 'sw.js'].map((u) => fetch(u, { cache: 'reload' }).catch(() => {})))
    location.reload()
    return
  }
  olaylariBagla()
  aramaOlaylari()
  if ('serviceWorker' in navigator && isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch(() => {})
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.tip === 'sohbetAc' && D.kisiler.has(e.data.pk)) sohbetAc(e.data.pk)
    })
  }
  D.araci = araciAdresi()
  const acilacak = (location.hash.match(/^#sohbet=([0-9a-f]{64})$/) || [])[1]
  if (acilacak) history.replaceState(null, '', location.pathname + location.search)
  try {
    await dbAc()
  } catch (h) {
    document.body.innerHTML = '<div class="bos" style="height:100vh"><b>Depolama açılamadı</b>Gizli sekmede olabilirsin. Normal bir sekmede aç.</div>'
    return
  }
  if (location.hash.includes('ekle=')) D.davetLinki = location.href
  if (await kimlikYukle()) { basla(); if (acilacak && D.kisiler.has(acilacak)) sohbetAc(acilacak) }
  else ekranAc('karsilama')
  if (kurGerekli()) kurAc()
}

ana()

// test ve hata ayıklama için (konsoldan durum görmek)
window.__yagimesaj = { D, db, kodCoz, npub, paylasimLinki, bagliSayisi, SURUM, aboneligiHazirla, biletleriPaylas, fotoBirlestir, eskiParcalariSil, silmeKuyrugunuGonder, aramaDurumu: () => A && { durum: A.durum, yon: A.yon, video: A.video, bas: A.bas, beklemeSesi: !!geriDonus },
  aramaIstatistik: async () => {
    if (!A?.pc) return null
    let ses = 0, goruntu = 0
    for (const r of (await A.pc.getStats()).values()) if (r.type === 'inbound-rtp') { if (r.kind === 'audio') ses += r.bytesReceived; else goruntu += r.bytesReceived }
    return { ses, goruntu, sessiz: !!A.sessiz, sesIziAcik: A.yerel?.getAudioTracks().every((t) => t.enabled) }
  } }
