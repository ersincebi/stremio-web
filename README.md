# Ikili

İki Mac'te aynı filmi aynı anda izlemek için kişisel masaüstü uygulaması. [stremio-web](https://github.com/Stremio/stremio-web) çatalıdır, resmi Stremio uygulaması değildir.

## Kurulum

1. **[Ikili'yi indir](https://github.com/ersincebi/stremio-web/raw/dmg/Ikili-0.2.3.tar.xz)** (Apple çip, macOS 13+).
2. İnen dosyaya çift tıkla, çıkan Ikili'yi Uygulamalar klasörüne sürükle ve aç.
3. Mac engelleyince: Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç. Bir kere yeter; uygulamanın Apple sertifikası yok.

## Birlikte izleme

1. Sağ alttan "Birlikte izle" → "Oda kur", kodu karşı tarafa gönder.
2. Karşı taraf adını ve kodu yazıp katılır. Eklenti ya da hesap gerekmez.
3. Odayı kuran filmi açar, diğerinde aynı kaynakla açılır. Oynatma, durdurma ve sarma ortaktır.

Video karşıya gönderilmez, herkes kendi bilgisayarında oynatır. Odaya sadece şifreli komutlar ve kaynağın adresi gider; adres kişisel anahtar içerebilir, bu yüzden kodu yalnızca izleyeceğin kişiye ver.

## Kaynaktan çalıştırma

Node 22+ ve pnpm 11+ gerekir.

    pnpm install
    desktop/ui.sh
    cd desktop && npm install && npm start

DMG için (Mac'te): `desktop/package-mac.sh`

## Kod

| Yer | Ne |
|---|---|
| `src/common/WatchParty` | Senkron mantığı ve şifreli kanal |
| `src/App/WatchPartyPanel` | Panel |
| `src/App/starterAddons.json` | İlk açılışta kurulan katalog eklentileri |
| `desktop/main.js` | Masaüstü kabuğu |
| `desktop/resources/server/server.js` | Stremio'nun yayın sunucusu, [stremio-shell-ng](https://github.com/Stremio/stremio-shell-ng) deposundan |
| `tests/watchParty.test.js` | Senkron testleri |

Lisans: GPL-2.0, bkz. [LICENSE.md](LICENSE.md). Asıl projenin tanıtımı: [UPSTREAM_README.md](UPSTREAM_README.md).
