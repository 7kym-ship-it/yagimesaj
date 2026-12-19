# Not

Güncel ve eksiksiz bilgi için **PROJE_KILAVUZU.md** dosyasına bak. Bu dosya 13 Aralık 2026 tarihli eski kısa nottur.

# Durum notu (13 Aralık 2026)

## 0.3.0 — 13 Aralık öğleden sonra yayına alındı
- **Fotoğraf gönderme (0.3.0):** küçültme (en uzun kenar ≤1600, ~≤320KB JPEG, EXIF yönü düzeltilir),
  ~40.7K karakterlik parçalar, her parça ayrı şifreli zarf (mühürsüz), imzalı "içindekiler" (kind 7102)
  parmak izleriyle doğrulama, birleştirme, tam ekran + Kaydet/Paylaş, veritabanı v2.
- **Röle listesi güncellendi:** offchain.pub ve nostr.bitcoiner.social artık tanımadığı göndericiyi
  reddediyor (canlıda mesajlar fiilen 4 röleden gidiyor!). Yerine relay.nos.social, nostr.data.haus,
  nostr.sathoarder.com eklendi (Türkiye'den yazıp geri okuma testi geçti). relay.primal.net 32KB üstü
  şifreli zarfı reddediyor → fotoğraf parçaları BUYUK_ROLELER'den gider.

## Testler
- `gelistirme/test_foto.mjs` dahil yerel testlerin hepsi geçti (fotoğraf: 8 bölüm, sahte parça, yeniden yükleme, eski veritabanı yükseltme).
- Çalıştırmak: `gelistirme/hepsi.sh` (yerel röleler + http sunucusu açar).

## Gerçek rölelerle deneme (13 Aralık, Türkiye'den)
- 270KB fotoğraf → 10 parça (en büyük zarf 55KB), parçalar 2 sn'de gitti, toplam 3.3 sn.
- Alıcı 10/10 parçayı + içindekileri aldı, fotoğraf birebir aynı; kendi kopyaları da 10/10.
- relay.nos.social art arda gönderimde ara sıra "rate-limited" diyor; diğer röleler karşılıyor.

## Sıradaki
1. Bilinen risk: röleler bir sorguda en fazla 500 zarf veriyor; çok fotoğraflı uzun geri yüklemelerde
   eski zarflar eksik gelebilir → sayfalı çekme eklenmeli.
