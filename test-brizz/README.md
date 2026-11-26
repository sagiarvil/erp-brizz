# Brizz Kids ERP v10.5 · Çift Motorlu Canlı Üretim & Kurumsal Veri Sistemi

Brizz Kids Çocuk Giyim San. ve Tic. Ltd. Şti. için hem **doğrudan canlı kurumsal web adresinde (`https://brizzkids.web.app` — Google Cloud Firestore ACID Çok Parçalı Bulut + Firebase Auth + Otomatik Bulut Yedekleme)** hem de **şirket/VPS sunucusunda (`server.mjs` — Node.js 22+ `node:sqlite` WAL + SSE)** sıfır demo verisiyle çalışan kurumsal tekstil üretim ve ön muhasebe ERP sistemi.

---

## Temel Altyapı, Güvenlik ve Entegrasyon Mimarisi

1. **Çift Motorlu Kayıpsız ACID Veritabanı (`https://brizzkids.web.app` Bulut + `server.mjs` SQLite WAL):**
   - **Canlı Web Bulut Motoru (`https://brizzkids.web.app`):** Ek bir VPS sunucuya ihtiyaç duymadan internet üzerindeki tüm telefon, tablet ve bilgisayarlardan anında kullanılır. Çalışma alanı 650 KB'lık atomik parçalara (`brizzkids_workspace_chunks/chunk_000..049`, ~32 MB kapasite) bölünerek Firestore'un 1 MiB tek belge sınırını aşar; her işlem `expectedRevision` çakışma kontrolü, `BigInt` kuruş/miktar kesinliği ve `SHA-256` bütünlük doğrulamasıyla kaydedilir.
   - **Yerel / Docker SQLite WAL Motoru (`server.mjs`):** `PRAGMA journal_mode = WAL` ve `PRAGMA synchronous = FULL` ile yerel ağda veya Docker konteynerinde çalışır; her komut hem `erp_snapshots` tablosuna hem de değiştirilemez `erp_command_log` denetim izine yazılır.
   - Demo modu ve tarayıcıdan veri sıfırlama tamamen kaldırılmıştır; sistem **Revizyon #0** temiz defterle çalışır.

2. **Şifreli Personel Girişi, Rol Bazlı Yetki (RBAC) ve Gizli Maliyet Kasası:**
   - Bulut modunda **Firebase Authentication + Firestore Security Rules (`firestore.rules`)**, sunucu modunda **`scrypt` (`N=16384`) + `HttpOnly; SameSite=Strict` çerez + `X-HH-CSRF`** ile korunur.
   - Ürün/reçete (BOM) birim maliyetleri ve fason işçilik fiyatları ana çalışma alanından izole edilerek yalnızca `ADMIN` ve `MUHASEBE` rollerinin okuyabildiği sunucu korumalı **`/brizzkids_cost_vault`** kasasında saklanır; yetkisiz roller (`URT-04`, `DEPO-05`, `ETC-03`) ağ trafiğini dinlese bile maliyet verisine erişemez (`HTTP 403`).
   - Pasife alınan personelin açık oturumu ve canlı veri akışı (`onSnapshot` / `SSE`) anında sonlandırılır.
   - **6 Hazır Kurumsal Hesap ve Rol Matrisi:**
     - `ESİLA_SU` & `ADM-01` (`YÖNETİCİ - TAM YETKİ`): Tüm modüller, maliyet kasası, silme/storno, kullanıcı/şifre yönetimi ve canlı yedek alma/geri yükleme.
     - `MUH-02` (`MUHASEBE & FİNANS`): Cari, fatura, GİB UBL-TR 1.2 XML e-fatura, çek/senet, kasa/banka, maliyet görme ve yedek listesi izleme (silme kapalı).
     - `ETC-03` (`E-TİCARET OPERASYON`): 8 satış kanalı, Trendyol/Hepsiburada/N11 CSV toplu sipariş aktarımı, otomatik stok rezerve, resimli teklif ve sevkiyat (maliyet ve silme kapalı).
     - `URT-04` (`ÜRETİM & FASON`): Stok/parti, BOM, 7 istasyon yönlendirme, MRP iş emirleri ve karantina (birim maliyetler maskeli, kasa ve silme kapalı).
     - `DEPO-05` (`DEPO & SEVKİYAT`): Stok kartı/parti girişi, sevkiyat irsaliyesi, e-ticaret sipariş karşılama ve 80mm ESC/POS fiş/barkod (maliyet ve kasa kapalı).

3. **Gerçek Zamanlı Çoklu Cihaz Senkronizasyonu ve Otomatik Yedekleme:**
   - Herhangi bir cihazda kaydedilen işlem tüm açık ekranlara (`Firestore onSnapshot` veya `/api/events` SSE) anında yansır.
   - Bulut modunda her 5 revizyonda (veya 15 dakikada) bir `SHA-256` özetli otomatik bulut yedeği (`/brizzkids_cloud_backups`) alınır; sunucu modunda `node:sqlite backup()` ile sıcak `.sqlite` yedeği alınır. Arayüzden ayrıca `AES-256-GCM` şifreli `.hhbak` kasa yedeği indirilebilir.

4. **Donanım ve Resmi Entegrasyon Motorları (`core.mjs` + `index.html` + `server.mjs`):**
   - **80mm Termal Xprinter ESC/POS Motoru (`buildEscPos80mmBytes`):** CP857 Türkçe karakter tablosu, donanımsal `GS k` CODE128 barkod, otomatik kağıt kesici (`GS V 66 0`), Chrome/Edge **WebSerial USB doğrudan yazdırma** ve ham `.prn` indirme.
   - **Resmi GİB UBL-TR 1.2 (OASIS UBL 2.1) E-Fatura / E-Arşiv XML Motoru (`buildGibUblInvoiceXml`):** ETTN UUID, KDV matrah/oran kırılımı ve `TRY` kuruş toplamlarıyla entegratör portallarına yüklenmeye hazır `.xml` üretimi (`GET /api/invoices/ubl?id=...` ve arayüz indirme butonu).
   - **Pazaryeri Toplu Sipariş CSV/TSV Aktarımı (`parseMarketplaceOrdersCsv` + `ecom.bulkImport`):** Trendyol, Hepsiburada, N11 ve B2B sipariş listelerini tek tıkla içeri aktarır, aynı sipariş numaralı beden satırlarını birleştirir, otomatik stok rezervi koyar ve eksiye düşmeyi (oversell) atomik olarak engeller.

---

## Kullanım ve Dağıtım Seçenekleri

### Seçenek 1: Doğrudan Canlı Web Adresi (Kurulum Gerektirmez — Aktif)

- **Canlı Adres:** `https://brizzkids.web.app` (Yedek: `https://erp-proje-51aa1.web.app`)
- Başlangıç personel şifreleri yerel diskte `0600` izniyle (Git ve CDN dışında) `GIRIS_BILGILERI.cloud.local.txt` dosyasında yer alır.
- Bulut kullanıcılarını doğrulamak ve canlıya dağıtmak için:

```bash
npm run provision:cloud
npm run deploy:cloud
```

### Seçenek 2: Şirket İçi / Docker / Cloudflare Tunnel SQLite WAL Sunucusu

```bash
# Doğrudan çalıştırma (http://localhost:8787)
npm start

# Docker ile kalıcı diskli (./data:/app/data) çalıştırma
docker compose up -d --build

# Şirket bilgisayarından anında HTTPS tünel açma
npm run tunnel
```

---

## Doğrulama ve Kalite Komutları

```bash
# Tüm modül ve test dosyaları için sözdizimi denetimi
npm run check

# Manuel sıcak SQLite WAL yedeği alma
npm run backup

# Yerel SQLite WAL + 360° Stres + Canlı Bulut/ESC-POS/UBL-TR/CSV uçtan uca test paketi
npm test
```

---

## Lisans
© 2026 Brizz Kids Çocuk Giyim San. ve Tic. Ltd. Şti. Tüm hakları saklıdır.
