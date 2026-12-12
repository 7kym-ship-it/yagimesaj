# YagiMesaj

Sunucusuz, uçtan uca şifreli mesajlaşma. iPhone, Android ve bilgisayarda tarayıcıdan çalışır; "Ana Ekrana Ekle" ile uygulama gibi kurulur.

## Nasıl çalışır

- **Hesap yok, telefon numarası yok.** Her cihaz kendi şifre anahtarını üretir. Arkadaş eklemek için QR kod okutulur.
- **Kimse okuyamaz.** Mesaj, sadece alıcının açabileceği kilitli bir zarfa konur (NIP-17 / NIP-44 şifreleme).
- **Kendi sunucusu yok.** Zarflar herkese açık, ücretsiz Nostr posta noktalarına (röle) bırakılır. Röle zarfın içini göremez; kimin kime yazdığını da göremez. Mesaj aynı anda 6 röleye gider, biri çökse de diğerleri taşır.
- **Arkadaşın kapalıysa** zarf rölede bekler, uygulamayı açınca gelir.
- **Kurtarma anahtarı** ile hesap ve mesajlar başka cihazda geri yüklenir.

## Bilinen sınırlar (ilk sürüm)

- Uygulama tamamen kapalıyken bildirim gelmez; açınca mesajlar düşer.
- iPhone'da Safari sekmesinde bırakılırsa Safari bir süre kullanılmayan sitelerin verisini silebilir. **Ana Ekrana Ekle** ile kurulduğunda bu olmaz. Yine de kurtarma anahtarını kaydedin.

Kullanılan kütüphanelerin lisansları: `lib/LISANSLAR.txt`
