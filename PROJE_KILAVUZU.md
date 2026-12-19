# YagiMesaj — Proje kılavuzu

> Bu dosya, projeye sonradan katılan biri (başka bir yapay zeka yardımcısı ya da yeni bir sohbet) için yazıldı.
> **İşe başlamadan önce baştan sona oku.** Son güncelleme: 19 Aralık 2026, sürüm 0.6.3.

---

## 1. Projenin kuralları

- **Ücretsiz kalmalı.** Ücretli sunucu, ücretli API ya da kart isteyen hiçbir hizmet kullanılmaz; her şey ücretsiz katmanlarla kurulur.
- **Reklam yok.**
- Herkese görünen adlarda (alan adı, paket adı, hesap alt adı…) **kişisel ad kullanılmaz**; "yagi" ile başlayan marka adları kullanılır.
- Proje sahibiyle **Türkçe**, sade ve teknik terim boğmadan konuşulur. Değişiklikleri sahibi telefonlarda dener; kodu yapay zeka yazar.
- Asıl hedef: iPhone ve Android'de çalışan, farklı şehirlerdeki insanlar arasında **sunucusuz** ve **uçtan uca şifreli** mesajlaşma.

## 2. Nerede ne var

| Ne | Nerede |
|---|---|
| Canlı uygulama | https://7kym-ship-it.github.io/yagimesaj/ (GitHub Pages, `main` dalının kökü) |
| Kod deposu | `github.com/7kym-ship-it/yagimesaj` (herkese açık) |
| Bildirim aracısı | Cloudflare Worker `hidden-limit-82ad`, adresi `https://hidden-limit-82ad.yagimesaj.workers.dev/` (hesap alt adı `yagimesaj` yapıldı) |
| Aracının kaynak kodu | `arac/bildirim-araci.js` (Cloudflare panelindeki kodla aynı, küçültülmüş hali yazılarak yüklendi) |
| Testler | `gelistirme/` |
| Bu kılavuz | `PROJE_KILAVUZU.md` (`DEVAM.md` eski kısa nottur) |

**Yayına alma:** `main`'e push → GitHub Pages ~1 dk içinde yayınlar. Tarayıcılar dosyaları 10 dk önbellekte tutabilir (aşağıda "sürüm uyumu"na bak).

## 3. Mimari (büyük resim)

- **PWA** (web uygulaması, "Ana Ekrana Ekle" ile kurulur). App Store yok, çünkü Mac ve yıllık 99$ gerekiyor.
- **Hesap/telefon numarası yok.** Her cihaz kendi Nostr anahtarını üretir. Arkadaş, QR ya da paylaşım linkiyle eklenir (`#ekle=<npub>&ad=<ad>`).
- **Mesajlar**, herkese açık ücretsiz **Nostr röleleri** üzerinden **NIP-17** ile gider: rumor (kind 14) → mühür (kind 13) → hediye paketi (kind 1059), NIP-44 şifreleme. Röleler içeriği de kimin kime yazdığını da göremez.
- Her mesaj **iki kez** paketlenir: biri arkadaşa, biri kendine. Kurtarma anahtarıyla başka cihaza geçince karşı tarafın kim olduğu buradan bilinir.
- Mesaj numarası (`rumor.id`) her gelişte `getEventHash` ile yeniden hesaplanır; sahte numara reddedilir.
- **Abonelik:** `{ kinds:[1059, 21059], '#p':[benim_pk], since: sonEşitleme − 2 gün − 1 saat }`. Hediye paketlerinin zamanı 2 güne kadar geriye rastgele kaydırıldığı için bu pay gerekli.

### Kütüphaneler (`lib/`)
- `lib/nostr.js`: `gelistirme/giris.js`'ten esbuild ile paketlenmiş nostr-tools 2.26.1 (pure, pool, nip19, nip44, nip59, noble). Yeniden üretmek için: `npx esbuild giris.js --bundle --format=esm --minify --target=es2020 --outfile=lib/nostr.js`
- `lib/qrcode.min.js` (qrcode-generator), `lib/jsqr.min.js` (jsQR). Lisanslar: `lib/LISANSLAR.txt`.

### Dosyalar
- `index.html`: Bütün ekranlar ve CSS. Sayfa sürümü: `<meta name="yagimesaj-surum">`.
- `app.js`: Uygulamanın tamamı (~2100 satır). Bölüm başlıkları `// ─────` ile ayrılmış. Sürüm: `const SURUM`.
- `bildirim.js`: Web Push şifrelemesi (aes128gcm, RFC 8291) ve VAPID imzası (RFC 8292), WebCrypto ile.
- `sw.js`: Servis çalışanı (önbellek adı `yagimesaj-<sürüm>`). İnternet önce, 3.5 sn'de cevap gelmezse önbellekten. Push bildirimlerini gösterir, bildirime dokununca sohbeti açar.

**Sürüm artırırken üç yeri birlikte değiştir:** `app.js` → `SURUM`, `index.html` → meta, `sw.js` → `ONBELLEK`. Sonra `gelistirme/test_surum.mjs` içindeki beklenen sürümü de güncelle.

## 4. Şifreli kanaldan giden özel mesaj türleri (rumor `kind`)

| kind | Ne | Nasıl gider |
|---|---|---|
| 14 | Normal yazı mesajı | NIP-17, arkadaşa + kendine |
| 7101 | Bildirim bileti (push adresi + VAPID anahtarı) | Sadece arkadaşlara |
| 7102 | Fotoğraf "içindekiler"i (boyut, SHA-256, parça parmak izleri) | Arkadaşa + kendine |
| — | Fotoğraf parçası: `{t:'yp1', f, i, v}` | **Mühürsüz** 1059 (doğruluğu 7102'deki parmak iziyle kontrol edilir) |
| 7103 | Makbuz: `{tur:'teslim'|'goruldu', ids}` | Mesajı gönderene |
| 7104 | "Yazıyor…" | **Geçici zarf kind 21059** (röle saklamaz) |
| 7105 | Silme: `{kapsam:'herkes'|'ben', ids}` | herkes → arkadaşa + kendine, ben → sadece kendine |
| 7110 | Arama teklifi (SDP) | 1059 |
| 7111 | Arama cevabı (SDP) | 1059 |
| 7112 | Arama bitti (`neden`: kapat/red/mesgul/iptal/cevapsiz) | 1059 |
| 7113 | Çalıyor | Geçici zarf 21059 |

**Dikkat:** `nip59.unwrapEvent` sadece kind 1059 kabul eder. Geçici zarf (21059) için `geciciZarfAc()` aynı kontrolleri elle yapar: mühür imzası, gönderen eşleşmesi, id hash'i.

## 5. Röleler (Türkiye'den ölçüldü, 13 Aralık 2026)

`VARSAYILAN_ROLELER`: primal, snort, nostr.mom, nos.lol, relay.nos.social, nostr.data.haus, nostr.sathoarder.com

- **Elenenler:** relay.damus.io, relay.0xchat.com, nostr.oxtr.dev (Türkiye'den bağlanamıyor); relay.nostr.net (standart dışı kimlik isteği); offchain.pub ve nostr.bitcoiner.social (artık tanımadığı göndericiyi reddediyor, hediye paketleri her seferinde yeni kimlikle geldiği için işe yaramaz); yabu.me (Türkiye'yi engelliyor); nostr.wine, nostr.land (ücretli); nostr.einundzwanzig.space (NIP-05 istiyor); relay.nostromo.social (beyaz liste).
- **Boyut sınırları:** strfry röleleri olay başına ~64KB'a kadar kabul ediyor. **relay.primal.net 32KB üstü hediye paketini reddediyor**, bu yüzden fotoğraf parçaları `BUYUK_ROLELER`'den gidiyor (arkadaşa ilk 4, kendine son 2).
- NIP-44'te düz metin en fazla 65535 bayt. Parça boyu `PARCA_BOY = 40700` karakter seçildi, paket ~55KB tutuyor.
- relay.nos.social, kind 21059'u ("yazıyor") kabul etmiyor; o yüzden `YAZIYOR_ROLELER` ayrı.
- nostr-tools adresleri sonuna `/` ekleyerek saklıyor; durum kontrolünde `adresAyni()` kullan.
- Kimlik isteyen (AUTH) röleler için `subscribeMany` ve `publish` çağrılarına mutlaka `onauth: imzala` verilmeli.
- Röle bir sorguda en fazla 500 olay veriyor (bilinen risk, bkz. Sıradakiler).

## 6. Özellikler ve sürümler

| Sürüm | Ne geldi |
|---|---|
| 0.1.0 | Kimlik, QR/link ile ekleme, şifreli mesaj, çevrimdışı kuyruk, kurtarma anahtarı |
| 0.1.1 | iPhone için resimli "Ana Ekrana Ekle" rehberi (iOS 26'da Paylaş, ••• menüsünde). **iPhone'da Safari ile ana ekran uygulamasının depolaması ayrı**; rehber bu yüzden kayıttan önce çıkıyor. |
| 0.2.0 | Bildirimler (aşağıya bak) |
| 0.3.0–0.3.1 | Fotoğraf; röle listesi yenilendi; sürüm uyumu koruması |
| 0.4.0 | Tikler (gönderildi / telefonuna ulaştı / görüldü), yazıyor, Gizlilik ayarı |
| 0.5.0 | Mesaj silme (benden / herkesten), basılı tutma menüsü |
| 0.6.0–0.6.3 | Sesli/görüntülü arama, arama geçmişi, mikrofon hatası rehberi, arayana çalma sesi |

### Bildirimler
- Her cihaz kendi VAPID anahtarını üretir, bildirim aboneliği açar ve bileti (kind 7101) **sadece arkadaşlarına** verir.
- Mesaj atan telefon bildirimi alıcının anahtarıyla şifreler, VAPID ile imzalar ve aracıya yollar. Aracı sadece fcm.googleapis.com, *.push.apple.com, Mozilla ve Windows bildirim sunucularına iletir, hiçbir şey saklamaz.
- Neden aracı gerekiyor: Tarayıcılar Apple/Google'ın bildirim sunucusuna doğrudan istek atamıyor (CORS).
- 404/410 dönerse bilet silinir. iPhone'da bildirim sadece ana ekrana eklenmiş uygulamada çalışır.

### Arama
- WebRTC; teklif ve cevap, ICE adayları toplandıktan sonra (en fazla 2.5 sn) **tek seferde** gider.
- Sadece STUN (Cloudflare + Google). **TURN yok:** Cloudflare Realtime TURN kart istediği için kurulmadı. Gerekirse ücretsiz seçenekler: ExpressTURN (ayda 1 TB, kayıt gerekli) ya da Open Relay (ayda 20 GB).
- Teklif 60 sn geçerli, cevap beklenmezse 45 sn sonra "Cevap yok".
- Uygulama kapalıysa push gider ("📞 Arıyor"); 60 sn içinde açılırsa arama çalar.
- Arama geçmişi sadece o cihazda tutulur (`id: 'arama:<cid>'`).

### Silme
- Silme kaydı `ayar` deposunda `sil:<id>` olarak tutulur. Mesajdan önce de gelse, sonra da gelse uygulanır.
- İki taraf da önce kendi kaydını yazıp sonra ötekini kontrol eder; aynı anda gelirlerse birbirini ıskalamasınlar diye.

## 7. Veritabanı (IndexedDB `yagimesaj`, sürüm 2)

`ayar` (anahtar–değer), `kisiler` (anahtar `pk`), `mesajlar` (anahtar `id`, `kisi_t` dizini), `zarflar` (görülen paket id'leri), `gorseller` (mesaj id → Blob), `parcalar` (`f:ii:sha16` → {v,t}), `fotolar` (anahtar `f`).

**ÖNEMLİ KURAL:** Var olan bir mesaj kaydını değiştirirken **her zaman `db.guncelle(id, fn)`** kullan; oku-değiştir-yaz tek işlemde yapılır. `get` + `put` ayrı yapılırsa eşzamanlı başka bir güncellemeyi (ör. "görüldü" işaretlemesi fotoğrafın "hazır" bilgisini) eziyor. Bu hata gerçekten yaşandı ve test aralıklı olarak bozuluyordu.

## 8. Testler

- `gelistirme/hepsi.sh`: Yerel röleleri (7777 açık, 7778 kimlik isteyen), http sunucusunu (8080) açar ve bütün testleri çalıştırır. Hepsi "HEPSİ GEÇTİ" demeden yayına alma.
- Playwright (`/opt/npm-tools/node_modules/playwright`) ve Chromium (`/opt/pw-browsers/chromium-1243`) kullanılıyor. Yollar çalışma ortamına göre değişebilir.
- Testler: `test_uctan_uca` (temel akış, geri yükleme, sahte mesajlar), `test_foto`, `test_bildirim` (sahte abonelikle tüm zincir + http_ece ile çapraz kontrol), `test_durum` (tikler/yazıyor), `test_silme`, `test_arama` (sahte kamera/mikrofonla gerçek WebRTC), `test_kurulum` (iPhone rehberi, farklı tarayıcı kimlikleri), `test_surum`, `test_qr_kamera`, `test_gorsel`, `test_sifre`, `test_worker`.
- Yerel testte röle adresi `?roleler=ws://localhost:7777,...`, aracı `?araci=`, `?ice=yok`, `?aramasure=12` ile değiştirilebilir. Bu parametreler sadece localhost'ta geçerli.
- **Gerçek röle denemesi** sadece proje sahibinin bilgisayarındaki tarayıcı paneliyle yapılabiliyor (bulut çalışma alanı rölelere ulaşamıyor). O panel servis çalışanı kaydedemiyor, kamera/mikrofon da vermiyor; bunlar panelin sınırı, uygulamanın hatası değil.

## 9. Yaşanmış tuzaklar (tekrar düşme)

1. **Sürüm uyumu:** GitHub Pages dosyaları 10 dk önbellekte tutturuyor. Eski sayfa + yeni kod gelirse uygulama çökebilir. Çözüm: `ana()` sayfa ile kod sürümünü karşılaştırır, farklıysa oturumda **bir kez** taze yükler. Servis çalışanı da `cache: 'no-cache'` ile ister.
2. **Durum geri düşmesin:** Makbuz, gönderim bitmeden gelebilir. `durumuKoruyarakKaydet` sırayı korur: hata/bekliyor < gönderiliyor < iletildi < teslim < görüldü.
3. **Silinen mesaj dirilmesin:** Gönderim yolları kaydetmeden önce `silindi`'ye bakar.
4. **Bazı Android telefonlarda (Chrome):** İzin penceresi hiç çıkmıyordu, çünkü Chrome'un kendi (Android) mikrofon izni kapalıydı. Çözüm: Ayarlar → Uygulamalar → Chrome → İzinler → Mikrofon. Uygulama hata mesajından (`by system`) bunu ayırt edip söylüyor.
5. **Ana ekran uygulamasının "Uygulama bilgisi"nde** mikrofon izni hiç görünmez, izinler Chrome üzerinden yürür.
6. **iOS'ta ses:** Bekleme sesi için AudioContext, arama düğmesine dokunulduğu anda açılır; sonradan açılırsa iPhone susturur.
7. **Cloudflare paneline kod yapıştırma çalışmıyor** (editör ayrı çerçevede). Kod, küçültülüp tek satır halinde yazdırılarak yüklendi.
8. **Gizli bilgi:** API anahtarı, şifre ya da token'ı hiçbir alana yapay zeka girmez; bunları proje sahibi kendisi girer. Bu depo **herkese açık**: kişisel bilgi, e-posta, gizli anahtar asla commit'lenmez.

## 10. Sıradakiler

1. **Mesajlarda arama** (kelime arama). Küçük iş, sıradaki ilk özellik.
2. **TURN aktarıcısı:** Mobil hatlarda "Bağlantı kurulamadı" görülürse ExpressTURN ücretsiz kaydı (proje sahibi yapar) + uygulamaya ekleme.
3. **500 olay sınırı:** Çok fotoğraflı uzun geri yüklemelerde eski zarflar eksik gelebilir; sayfalı çekme (`until` ile geriye doğru) eklenmeli.
4. Fikir listesinde: grup sohbeti, sesli mesaj, ileride Play Store paketi.

## 11. Yardımcıya talimat

1. Bu kılavuzu oku, sonra `git log` ile son değişikliklere bak.
2. Değişikliği yap → ilgili testi yaz/güncelle → `gelistirme/hepsi.sh` ile **bütün** testleri çalıştır.
3. Sürümü üç yerde artır, `test_surum.mjs`'i güncelle, commit mesajını Türkçe yaz (`0.x.y: ne değişti`).
4. `main`'e push et, birkaç dakika sonra canlı `app.js`'in yeni sürümü verdiğini kontrol et.
5. Proje sahibine ne değiştiğini sade Türkçeyle anlat: ne yaptın, neyi denedin, neyi deneyemedin (ör. gerçek iPhone), onun ne yapması gerekiyor.
6. Emin olmadığın ya da geri alınamayacak bir şey varsa (hesap ayarı, para, silme) önce proje sahibine sor.
