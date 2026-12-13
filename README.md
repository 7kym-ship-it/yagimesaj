# YagiMesaj

Sunucusuz, uçtan uca şifreli mesajlaşma. iPhone, Android ve bilgisayarda tarayıcıdan çalışır; "Ana Ekrana Ekle" ile uygulama gibi kurulur.

## Nasıl çalışır

- **Hesap yok, telefon numarası yok.** Her cihaz kendi şifre anahtarını üretir. Arkadaş eklemek için QR kod okutulur.
- **Kimse okuyamaz.** Mesaj, sadece alıcının açabileceği kilitli bir zarfa konur (NIP-17 / NIP-44 şifreleme).
- **Kendi sunucusu yok.** Zarflar herkese açık, ücretsiz Nostr posta noktalarına (röle) bırakılır. Röle zarfın içini göremez; kimin kime yazdığını da göremez. Mesaj aynı anda 6 röleye gider, biri çökse de diğerleri taşır.
- **Arkadaşın kapalıysa** zarf rölede bekler, uygulamayı açınca gelir.
- **Gönderildi / Telefonuna ulaştı / Görüldü** tikleri ve **yazıyor…** göstergesi. Bunlar da şifreli gider; "yazıyor" bilgisi posta noktalarında kalıcı saklanmaz. Ayarlar → Gizlilik'ten kapatılabilir.
- **Sesli ve görüntülü arama:** ses/görüntü telefondan telefona doğrudan gider (WebRTC, şifreli). Arama sinyalleri de şifreli kanaldan. Uygulama kapalıysa bildirim gider, açınca 60 sn içinde çalar.
- **Mesaj silme:** mesaja basılı tut → "Benden sil" ya da kendi mesajında "Herkesten sil". Silinenler geri yüklemede de geri gelmez.
- **Fotoğraf gönderme:** küçültülür, parçalara bölünür, her parça ayrı şifreli zarfla gider, karşıda parmak iziyle doğrulanıp birleştirilir.
- **Kurtarma anahtarı** ile hesap ve mesajlar başka cihazda geri yüklenir.
- **Bildirimler:** Bildirimi açan kişinin telefonu, "bana bildirim şöyle gönderilir" biletini şifreli kanaldan sadece arkadaşlarına verir. Arkadaşı mesaj atınca bildirim onun telefonunda şifrelenir; küçük bir aracı (`arac/bildirim-araci.js`, Cloudflare Workers) bu kilitli zarfı Apple/Google'a iletir. Aracı hiçbir şey saklamaz, içeriği göremez.

## Bilinen sınırlar (ilk sürüm)

- iPhone'da bildirim sadece ana ekrana eklenmiş uygulamada çalışır (Apple'ın kuralı).
- Bildirim, sadece bildirimi açmış arkadaşlara gider.
- Arama için aktarıcı (TURN) yok: iki tarafın interneti birbirine doğrudan ulaşamıyorsa (bazı mobil hatlar) arama "Bağlantı kurulamadı" der.
- Arama sırasında uygulama açık kalmalı; iPhone'da uygulamadan çıkınca arama düşebilir.
- iPhone'da Safari sekmesinde bırakılırsa Safari bir süre kullanılmayan sitelerin verisini silebilir. **Ana Ekrana Ekle** ile kurulduğunda bu olmaz. Yine de kurtarma anahtarını kaydedin.

Kullanılan kütüphanelerin lisansları: `lib/LISANSLAR.txt`
