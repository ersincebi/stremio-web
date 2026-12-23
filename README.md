# Ikili

İki Mac'te aynı filmi aynı anda izlemek için kişisel masaüstü uygulaması. [stremio-web](https://github.com/Stremio/stremio-web) çatalıdır, resmi Stremio uygulaması değildir.

## Kurulum

1. **[Ikili'yi indir](https://github.com/ersincebi/stremio-web/releases/latest)** (Apple çip, macOS 13+). Sayfadaki `Ikili-….dmg` dosyasını al.
2. DMG'ye çift tıkla, Ikili'yi Uygulamalar klasörüne sürükle ve aç.
3. Mac engelleyince: Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç. Bir kere yeter; uygulamanın Apple sertifikası yok.

## Güncelleme

Yeni sürüm çıkınca uygulama kendisi haber verir (Yardım → Güncellemeleri denetle… ile de bakılır). "Güncelle"ye basmadan hiçbir şey kurulmaz; basınca indirir, kendini yeniler ve yeniden açılır. Uygulamanın Uygulamalar klasöründe olması gerekir.

### Windows

[Releases](https://github.com/ersincebi/stremio-web/releases/latest) sayfasından `Ikili-….-win-x64.exe` dosyasını indirip çalıştır; kurulum tek adım. Windows "bilinmeyen yayıncı" derse: Ek bilgi → Yine de çalıştır (uygulamanın sertifikası yok). Windows sürümünde otomatik güncelleme yok; yeni sürümü aynı sayfadan indir.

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

DMG için (Mac'te): `desktop/package-mac.sh`. Windows kurulum dosyası için: `desktop/package-win.sh` (Mac'te de çalışır). Yeni sürümü yayınlamak için `desktop/package.json` içindeki sürümü artır, `desktop/ui.sh` ve `desktop/package-mac.sh` çalıştır, sonra `desktop/release.sh`; açık olan uygulamalar güncellemeyi önerir.

## Kod

| Yer | Ne |
|---|---|
| `src/common/WatchParty` | Senkron mantığı ve şifreli kanal |
| `src/App/WatchPartyPanel` | Panel |
| `src/App/starterAddons.json` | İlk açılışta kurulan katalog eklentileri |
| `desktop/main.js` | Masaüstü kabuğu |
| `desktop/updater.js` | GitHub sürümlerinden güncelleme |
| `desktop/resources/server/server.js` | Stremio'nun yayın sunucusu, [stremio-shell-ng](https://github.com/Stremio/stremio-shell-ng) deposundan |
| `tests/watchParty.test.js` | Senkron testleri |

Lisans: GPL-2.0, bkz. [LICENSE.md](LICENSE.md). Asıl projenin tanıtımı: [UPSTREAM_README.md](UPSTREAM_README.md).
