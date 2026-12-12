# Kaldığım yer (13 Aralık 2026, gece)

## Bu dalda (foto) olanlar — henüz canlıda DEĞİL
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

## Yarın yapılacaklar
1. Canlı sitede (dalı önce önizleyerek) gerçek rölelerle iki cihaz arasında fotoğraf gidip geliyor mu dene.
2. Sorun yoksa `foto` dalını `main`e birleştir → yayına çıkar.
3. Bilinen risk: röleler bir sorguda en fazla 500 zarf veriyor; çok fotoğraflı uzun geri yüklemelerde
   eski zarflar eksik gelebilir → sayfalı çekme eklenmeli.
