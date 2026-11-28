# ERP-Brizz

Klasik E-Yaz / HTML&HTML ERP sadeliğini ve BrizzKids Web ERP yeteneklerini birleştiren sade cari, fatura, stok, üretim ve ön muhasebe web uygulaması.

## Canlı ve Depo Adresleri

- **Canlı Web Uygulaması (Firebase Hosting):** https://erp-brizz.web.app
- **GitHub Deposu:** https://github.com/sagiarvil/erp-brizz

## Klasör Yapısı

- `erp-brizz/` — Firebase Hosting yayın paketi (`index.html`, `firebase.json`, `manifest.json`, `sw.js`, `ipad.html`, `package.json`, `test/`)
- `erp-brizz.html` — Tek dosya bağımsız ERP-Brizz sürümü (`erp-brizz/index.html` ile birebir aynı)
- `index.html`, `htmlandhtml-erp.html` — Klasik HTML&HTML ERP V13.2 sürümleri
- `YAZYAZ_VS_BRIZZKIDS_KARSILASTIRMA.md`, `YAZYAZ_VS_BRIZZKIDS_KARSILASTIRMA.html` — Yetenek ve mimari karşılaştırma raporu

## Doğrulama ve Yayın Komutları

```bash
npm --prefix erp-brizz run check
npm --prefix erp-brizz run test:local
npm --prefix erp-brizz run deploy:cloud
```

> Not: `erp-brizz.web.app` varsayılan olarak izole **`erpbrizz_*`** Cloud Firestore veritabanına (`erp-proje-51aa1`) bağlıdır ve `brizzkids.web.app` canlı veritabanına (`brizzkids_*`) kesinlikle dokunmaz. Yerel sunucu veya `?offline=1` ile tarayıcı içi modda da çalışabilir.
