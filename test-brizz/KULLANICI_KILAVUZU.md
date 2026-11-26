# BrizzKids Kurumsal Tekstil, Fason & Üretim ERP — Detaylı Kullanım Kılavuzu (V10.5)

**Canlı Web Adresi:** https://brizzkids.web.app  
**Mimari Sürüm:** V10.5 Çift Katmanlı Canlı Kurumsal ERP (Google Cloud Firestore ACID + Node.js SQLite WAL + AES-256-GCM Şifreli Kasa)  
**Hedef Kullanıcılar:** Firma Yöneticisi, Muhasebe & Finans, Üretim & Planlama Şefi, Depo & Sevkiyat, Satış & E-Ticaret, Fason Takip Sorumlusu

---

## İçindekiler

1. [Sisteme Giriş, Güvenlik, 6 Kurumsal Rol (RBAC) ve Şifre Yönetimi](#1-sisteme-giriş-güvenlik-6-kurumsal-rol-rbac-ve-şifre-yönetimi)
2. [Ekran Yerleşimi: Üst 7 Açılır Menü, 0→4 İş Akışı Pusulası ve Alt 1–16 Kısayollar](#2-ekran-yerleşimi-üst-7-açılır-menü-04-iş-akışı-pusulası-ve-alt-116-kısayollar)
3. [Ana Ekran: Yönetim & Üretim Kokpiti](#3-ana-ekran-yönetim--üretim-kokpiti)
4. [Menü 1 · Kartlar (13 Ana Tanım Modülü)](#4-menü-1--kartlar-13-ana-tanım-modülü)
5. [Stok Tanımları (#1 Stok): Bulunan Kart Listesi, 17 Sekmeli İşlenen Kayıt ve Beden Partisi](#5-stok-tanımları-1-stok-bulunan-kart-listesi-17-sekmeli-işlenen-kayıt-ve-beden-partisi)
6. [Menü 2 · İşlemler (#4 Fatura): Stok İşlemleri, GİB UBL-TR Fatura, TDHP Mizan ve Yetkiler](#6-menü-2--işlemler-4-fatura-stok-işlemleri-gib-ubl-tr-fatura-tdhp-mizan-ve-yetkiler)
7. [Menü 3 · Üretim & Fason (#5, #7, #8): BOM Reçete, 7 İstasyon Hattı, Fason Zimmet ve Fire Motoru](#7-menü-3--üretim--fason-5-7-8-bom-reçete-7-istasyon-hattı-fason-zimmet-ve-fire-motoru)
8. [Cari Hesap Tanımları (#2 Cari) ve Mamul Sevkiyat / Çıkış İrsaliyesi (#6 Çıkış İrs.)](#8-cari-hesap-tanımları-2-cari-ve-mamul-sevkiyat--çıkış-irsaliyesi-6-çıkış-irs)
9. [Finans Merkezi (#11 Kasa/Ödeme, #13 Çek/Senet, #14 Banka/Kredi)](#9-finans-merkezi-11-kasaödeme-13-çeksenet-14-bankakredi)
10. [Menü 4 · Raporlar (#3 Rapor): 3 Ana Depo, 7 İstasyon Envanteri ve CSV Çıktıları](#10-menü-4--raporlar-3-rapor-3-ana-depo-7-istasyon-envanteri-ve-csv-çıktıları)
11. [Menü 5 · E-Ticaret & Pazaryeri (#9 Alınan Sip., #10 Teklif, #12 E-Ticaret)](#11-menü-5--e-ticaret--pazaryeri-9-alınan-sip-10-teklif-12-e-ticaret)
12. [80mm Termal Fiş, ESC/POS USB Yazıcı ve Barkod Etiketi (#15 Barkod)](#12-80mm-termal-fiş-escpos-usb-yazıcı-ve-barkod-etiketi-15-barkod)
13. [Menü 6 · Ayarlar, Sesli İkaz Alarmları ve P01–P10 Personel Görev Yönetimi](#13-menü-6--ayarlar-sesli-ikaz-alarmları-ve-p01p10-personel-görev-yönetimi)
14. [Menü 7 · Hizmetler, Canlı Bulut / SQLite Yedeği ve AES-256-GCM (.hhbak) Şifreli Kasa](#14-menü-7--hizmetler-canlı-bulut--sqlite-yedeği-ve-aes-256-gcm-hhbak-şifreli-kasa)
15. [Sabah Açılıştan Akşam Kapanışa Günlük Standart İşleyiş Rehberi (SOP)](#15-sabah-açılıştan-akşam-kapanışa-günlük-standart-işleyiş-rehberi-sop)

---

## 1. Sisteme Giriş, Güvenlik, 6 Kurumsal Rol (RBAC) ve Şifre Yönetimi

### 1.1. Yetkili Personel Girişi
1. Tarayıcınızdan **https://brizzkids.web.app** adresini (veya kurum içi sunucu adresinizi) açın.
2. **Yetkili Personel Girişi** penceresinde:
   - **Kullanıcı Kodu:** Size tanımlanan personel kodunu girin (örn. `ADM-01`, `MUH-01`, `URT-01`, `DEP-01`, `SAT-01`, `FAS-01`). Büyük/küçük harf duyarlılığı yoktur; sistem kodu otomatik standartlaştırır.
   - **Giriş Şifresi:** En az 8 karakterli kurumsal şifrenizi girin.
3. **Güvenli Oturum Aç** düğmesine tıklayın.

### 1.2. 6 Kurumsal Departman Rolü ve Yetki Matrisi (RBAC)

| Kullanıcı Kodu | Kurumsal Rol | Temel Sorumluluk Alanı | Maliyet Kasası (Alış/Maliyet Görme) | Kayıt Silme / Storno Yetkisi | Yedek Alma & Geri Yükleme |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **`ADM-01`** | **YÖNETİCİ** | Tüm modüller, kullanıcı/şifre yönetimi, firma konsolu | Açık | Açık | Yedek Alır + Geri Yükler |
| **`MUH-01`** | **MUHASEBE** | Fatura (UBL-TR), TDHP mizan, kasa, çek/senet, banka/kredi | Açık | Açık | Yedek İndirir |
| **`URT-01`** | **ÜRETİM ŞEFİ** | BOM reçete, 7 istasyon üretim akışı, fason iş emirleri, fire/KK | Açık | Kısıtlı | Görüntüleme |
| **`DEP-01`** | **DEPO & SEVKİYAT** | Stok kartı, beden sayımı, hammadde kabul, çıkış irsaliyesi, 80mm fiş | Gizli | Kapalı | Görüntüleme |
| **`SAT-01`** | **SATIŞ & E-TİCARET** | 8 pazaryeri kanalı, sipariş stok rezerve, resimli PDF teklif, cari | Gizli | Kapalı | Görüntüleme |
| **`FAS-01`** | **FASON TAKİP** | Dış fason iş emri, FASON DEPO zimmet fişi, fason dönüş/fire kabul | Gizli | Kapalı | Görüntüleme |

- **Maliyet Kasası Koruması:** `canSeeCost` yetkisi kapalı olan roller ürün alış fiyatlarını ve reçete maliyetlerini göremez.
- **Silme Koruması:** `canDelete` yetkisi kapalı olan rollerde kayıt silme ve ters kayıt (storno) düğmeleri arayüzde ve veritabanı kurallarında otomatik engellenir.

### 1.3. Şifre Değiştirme ve Yeni Personel Açma
- **Kendi Şifrenizi Değiştirme:** Üst araç çubuğundaki **`Şifre Değiştir`** düğmesine (veya **Ayarlar → Giriş Şifremi Değiştir** menüsüne) tıklayın. Mevcut şifrenizi ve en az 8 karakterli yeni şifrenizi iki kez girip onaylayın.
- **Yeni Personel Açma / Şifre Sıfırlama (Yalnızca Yönetici):** **İşlemler → Kullanıcı & Şube/Kur** sekmesini açın. Yeni kullanıcı kodu, ad-soyad, departman rolü, şifre ve maliyet/silme yetkilerini seçerek anında yeni hesap oluşturabilir veya mevcut personelin şifresini sıfırlayabilirsiniz.

### 1.4. Gerçek Zamanlı Çoklu Cihaz Senkronizasyonu
- Ekranın en üstündeki lacivert sistem çubuğunda **`Cloud Firestore · Canlı (X Cihaz)`** veya **`SQLite WAL · Canlı (X Cihaz)`** yeşil rozeti görünür.
- Kesimhanede girilen bir beden partisi, depoda kesilen bir sevk irsaliyesi veya muhasebede işlenen bir tahsilat **sayfa yenilemeye gerek kalmadan** tüm açık bilgisayar, tablet ve telefon ekranlarına saniyeler içinde yansır.

---

## 2. Ekran Yerleşimi: Üst 7 Açılır Menü, 0→4 İş Akışı Pusulası ve Alt 1–16 Kısayollar

BrizzKids ERP ekranı hız ve sıfır karışıklık için 4 yatay kontrol katmanına ayrılmıştır:

### 2.1. Katman 1 — Üst Lacivert Sistem Çubuğu
- **Sol:** Aktif modül ve düzenlenen kartın kodu/adı (`BrizzKids Tekstil & Üretim Yönetimi · [Aktif Pencere]`).
- **Sağ:** Canlı bulut/sunucu senkron rozeti + bağlı terminal sayısı, **3 Ana Depo Özeti (`KESİM · FASON · MAĞAZA`)** ve aktif kullanıcı kodu/rolü.

### 2.2. Katman 2 — Üst 7 Renk Kodlu Açılır ERP Menüsü ve Hızlı Araçlar
- **Sol Çekmece Düğmesi (`▶|`):** 13 modüllük sol dikey navigasyon çekmecesini açar/kapatır.
- **`BK BrizzKids` Logosu:** Hangi ekranda olursanız olun tek tıkla **Ana Ekran Yönetim & Üretim Kokpitine** döner.
- **7 Açılır Ana Menü + Kılavuz:**
  1. **Kartlar** *(İndigo)*: 13 temel tanım modülü (Stok, Hizmet, Masraf, Cari, Banka, Kasa, Personel, BOM, Paket, Genel Tanımlar, Marka/Model, Hızlı Stok, Zorunlu Alan).
  2. **İşlemler** *(Mavi)*: Stok işlemleri, GİB UBL-TR Fatura/E-Arşiv, Muhasebe & TDHP Mizan, Yönetici Konsolu, Kullanıcı Yetkileri.
  3. **Üretim & Fason** *(Mor)*: BOM reçete, Fason iş emirleri & zimmet, 7 istasyon canlı akış, MRP sipariş, Kalite kontrol & kumaş fire motoru, 12 MRP tanım kartı.
  4. **Raporlar** *(Gök Mavisi)*: Depo miktarları, 7 istasyon envanteri, fason zimmet/fire raporu, cari ekstre, TDHP mizan ve CSV veri ihracı.
  5. **E-Ticaret** *(Turuncu)*: 8 pazaryeri/satış kanalı, alınan siparişler & otomatik stok rezerve, Bilgi (20) sanal envanter, resimli A4/PDF teklif.
  6. **Ayarlar** *(Kehribar)*: Firma konsolu, kullanıcı yetkileri, zorunlu alan kuralları, sesli ikaz alarmları, görünüm temaları, şifre değiştirme ve güvenli çıkış.
  7. **Hizmetler** *(Zümrüt)*: Hizmet kartları, canlı bulut / SQLite WAL yedeği alma, JSON yedek, AES-256-GCM `.hhbak` şifreli kasa, canlı öz-denetim testi ve tek parça HTML indirme.
  8. **Kılavuz** *(Açık Mavi)*: Uygulama içi arama ve kategori filtreli detaylı kullanım kılavuzunu açar.
- **Sağ Hızlı Araçlar:** `1 · Stok Gir` (hızlı stok/parti girişi), `Şifre Değiştir`, `Oturumu Kapat`, sistem durum rozeti (`Hazır`), tema seçici (`Açık Ferah / Zümrüt Atölye / Gece Koyu`) ve hızlı A4 özet yazdır düğmesi.

### 2.3. Katman 3 — `0 → 4` Renk Kodlu İş Akışı Pusulası
Üst menünün hemen altındaki şerit üretim sırasını canlı sayaçlarla gösterir:
- **`0` Kartlar (13 Modül)** → **`1` Stok & Beden (X Kart)** → **`2` Atölye Hattı (X Ad)** → **`3` Cari & Dağıtım (X Cari)** → **`4` E-Ticaret & Fiş (8 Kanal / X Rez.)**
- Sağ uçtaki mavi **Önerilen Adım** düğmesi sistemdeki mevcut duruma göre sıradaki en mantıklı işleme tek tıkla yönlendirir.

### 2.4. Katman 4 — Alt Görev Çubuğu (`1–16` Hızlı Erişim Kısayolları)

Ekranın en altında sabit duran 16 numaralı kısayol düğmesi, yoğun atölye ve muhasebe temposunda menü aramadan doğrudan hedef sekmeyi açar:

| No | Düğme Adı | Açtığı Ekran / Sekme | Kullanım Amacı |
| :---: | :--- | :--- | :--- |
| **`1`** | **Stok** | Stok Tanımları → Bulunan Kart Listesi | Tüm stok/model kartlarını filtreleme, arama ve çift tıkla düzenleme |
| **`2`** | **Cari** | Cari & Dağıtım → Bulunan Cari Listesi | Müşteri, fason atölye, tedarikçi ve şube kartlarını listeleme |
| **`3`** | **Rapor** | Depo Miktarları & Envanter Penceresi | KESİM, FASON ve MAĞAZA depolarındaki beden bazlı stokları görme |
| **`4`** | **Fatura** | İşlemler → Fatura & E-Dönüşüm | Satış/alış faturası kesme, GİB UBL-TR 1.2 `.xml` ve A4 E-Arşiv alma |
| **`5`** | **Giriş İrs.** | Üretim & Fason → MRP Sipariş & Hammadde | Kumaş/aksesuar tedarik siparişi ve hammadde giriş irsaliyesi işleme |
| **`6`** | **Çıkış İrs.** | Mamul Sevk / Çıkış İrsaliyesi Penceresi | MAĞAZA(DEPO) mamul stoğundan müşteriye beden kırılımlı sevk kesme |
| **`7`** | **MRP Üretim** | Üretim & Fason → 7 İstasyon Canlı Akış | Giriş → Kesim → Dikim → Baskı → Nakış → Ütü/Paket → Depo parti geçişi |
| **`8`** | **Fason İş** | Üretim & Fason → Fason İş Emirleri | Dış fasona zimmetli iş emri açma, fiş basma ve dönüş/fire kabulü |
| **`9`** | **Alınan Sip.** | E-Ticaret → Alınan Siparişler & Rezerve | Online/toptan sipariş girme, CSV yükleme ve stoğu otomatik rezerve etme |
| **`10`** | **Teklif** | E-Ticaret → Resimli Toptan Teklif | Ürün görselli A4/PDF fiyat teklifi hazırlama ve WhatsApp'tan paylaşma |
| **`11`** | **Kasa/Ödeme** | Finans → Kasa, Tahsilat & Mahsup | Müşteri tahsilatı alma, fason/tedarikçi ödeme ve gider fişi işleme |
| **`12`** | **E-Ticaret** | E-Ticaret → 8 Satış Kanalı Yönetimi | Trendyol, Hepsiburada, N11, Amazon, Pazarama, Çiçeksepeti, B2C, B2B ayarları |
| **`13`** | **Çek/Senet** | Finans → Çek & Senet Portföyü | Müşteri çeki/senedi giriş bordrosu, vade takibi, tahsil ve fasona ciro |
| **`14`** | **Banka/Kredi** | Finans → Banka, POS & Ticari Kredi | Banka hesapları, POS gün sonu komisyon çözümü ve kredi taksit takibi |
| **`15`** | **Barkod** | 80mm Termal Fiş & Barkod Etiketi | Xprinter ESC/POS USB direkt fiş yazdırma, `.prn` çıktı ve barkod etiketi |
| **`16`** | **Kılavuz** | Uygulama İçi Detaylı Kullanım Kılavuzu | Arama ve kategori destekli tüm menü/sekme kullanım rehberi |

---

## 3. Ana Ekran: Yönetim & Üretim Kokpiti

Sisteme giriş yaptığınızda açılan komuta ekranıdır:

1. **Üst Eylem Düğmeleri:**
   - **`Bulut Yedek & Kasa` / `SQLite Yedek & Kasa`:** Anlık SHA-256 yedek alma ve şifreli kasa ekranına götürür.
   - **`+ Yeni Stok Kartı`:** Doğrudan yeni model ve beden partisi açılış formunu başlatır.
2. **4 Büyük Başlatıcı Kart:**
   - **`0 · TANIM — Kartlar`:** 13 tanım modülüne geçer.
   - **`1 · GİRİŞ — Stok & Beden Gir`:** 17 sekmeli stok kartını açar.
   - **`2 · ÜRETİM — Atölye Hattı`:** Kesim → Dikim → Depo üretim akışına geçer.
   - **`3 · SATIŞ & SEVK — E-Ticaret & Cari`:** Pazaryeri rezerve siparişleri ve cari sevkiyata geçer.
3. **Atölye İş Sırası (7 İstasyon Canlı Bandı):**
   - **1. GİRİŞ → 2. KESİM → 3. DİKİM → 4. BASKI → 5. NAKIŞ → 6. ÜTÜ/PAKET → 7. MAĞAZA(DEPO)** kutularında o an bekleyen toplam adetleri canlı gösterir. Herhangi bir kutuya tıkladığınızda doğrudan ilgili üretim ekranı açılır.
4. **4 Canlı KPI Kartı:**
   - **Atölye Toplam Stok (Ad):** Tüm istasyonlardaki aktif yarı mamul + mamul toplamı.
   - **Mağaza(Depo) Hazır (Ad):** Sevkiyata ve e-ticarete hazır net mamul adedi.
   - **Kasa Net Bakiye (TL):** Kuruş hatasız (`BigInt`) kasa giriş-çıkış net bakiyesi.
   - **Açık Cari Alacak (TL):** Müşterilerden tahsil bekleyen açık bakiye toplamı.

---

## 4. Menü 1 · Kartlar (13 Ana Tanım Modülü)

Üst menüden **`Kartlar`** başlığına veya sol menüden **`Kartlar (13 Modül)`** satırına tıkladığınızda açılır. Sol dikey raydan 13 alt modül seçilir:

1. **Stok Kartları:** 17 sekmeli ana ürün/model tanımlama ekranına yönlendirir.
2. **Hizmet Kartları:** Dış fason dikim, serigrafi baskı, nakış, ilik-düğme, ütü/paket, nakliye gibi alınan/verilen hizmetlerin birim fiyat ve KDV (%10/%20) tanımları.
3. **Masraf Kartları:** Atölye kira, elektrik/doğalgaz, personel yemek, kargo/ambar, pazaryeri komisyonu gibi gider kalemlerinin TDHP muhasebe kodlarıyla (`730`, `760`, `770`) tanımlanması.
4. **Cari Hesap Kartları:** Müşteri, Fason Atölye, Kumaş/Aksesuar Tedarikçisi ve Şube/Mağaza tanımlarına geçiş.
5. **Banka Kartları:** Şirket banka hesapları, şube, IBAN, döviz cinsi (`TRY`, `USD`, `EUR`), sanal/fiziksel POS komisyon oranı ve kredi limitleri.
6. **Kasa Kartları:** Merkez Nakit TL Kasası, Mağaza Perakende Kasası ve Döviz Kasası tanımları.
7. **Personel Kartları:** `P01–P10` atölye ustaları, kesim şefi, depo sorumlusu ve satış temsilcilerinin departman/görev kartları.
8. **Üretim Ağacı (BOM Reçete):** Model başına harcanan kumaş, ribana, çıtçıt, fermuar, düğme, koli ve etiket reçeteleri.
9. **Paket / Asorti Stok:** Çocuk giyim seri paket şablonları (örn. `SERİ-5`: 1-2 Yaş ×1, 3-4 Yaş ×1, 5-6 Yaş ×1, 7-8 Yaş ×1, 9-10 Yaş ×1 = 5 Adet/Paket).
10. **Genel Tanımlar:** Ürün grupları (`ALT`, `ÜST`, `TAKIM`, `ELBİSE`, `BEBE`), ölçü birimleri (`ADET`, `SERİ`, `KG`, `METRE`), sezon ve KDV oranları.
11. **Marka & Model Tanımları:** Marka (`BrizzKids` vb.) ve sezon koleksiyon kartları.
12. **Hızlı Stok Tanımı:** Tek pencerede yalnızca SKU, ürün adı, grup, satış fiyatı ve barkod girerek saniyeler içinde stok kartı açma aracı.
13. **Zorunlu Alan Kontrolü:** Stok veya cari kart kaydedilirken boş geçilmesi yasaklanan alanların (örn. Barkod, Grup, VKN, Telefon) yönetici tarafından işaretlendiği kural motoru.

---

## 5. Stok Tanımları (#1 Stok): Bulunan Kart Listesi, 17 Sekmeli İşlenen Kayıt ve Beden Partisi

Alt çubuktan **`1 Stok`** düğmesine, üstten **`1 · Stok Gir`** düğmesine veya **Kartlar → Stok Tanımları** menüsüne tıklayarak açılır.

### 5.1. Üst Sekme 1 — Bulunan Kart Listesi (Arama ve Filtreleme)
- **Filtre Alanları:** Stok Kodu (`SKU`), Stok Adı, Barkod, Grup Kodu, Marka, Sezon, Tedarikçi ve Stok Durumu (*Tümü / Stokta Olanlar / Kritik Stoktakiler*).
- Sağdaki dikey **`BUL`** düğmesine (veya `Enter` tuşuna) bastığınızda tablo anında filtrelenir; **`Temizle`** tüm filtreleri sıfırlar.
- Listeden bir satıra **tek tıkladığınızda** seçilir; **çift tıkladığınızda** doğrudan **İşlenen Kayıt (17 Sekme)** düzenleme modunda açılır.

### 5.2. Üst Sekme 2 — İşlenen Kayıt (17 Sekmeli Kurumsal Stok Kartı)
Üst formda temel kimlik alanları (**Stok Kodu, Stok Adı, Barkod, Birim Fiyat, Giriş/Çıkış/Kalan Sayaçları**) sabit durur; alt gövdede sol dikey ray üzerinden **17 uzman sekme** yönetilir:

| Sekme No | Sekme Adı | İçerdiği Alanlar ve İşlevi |
| :---: | :--- | :--- |
| **1** | **Genel Bilgiler** | Stok cinsi (Mamul / Yarı Mamul / Hammadde Kumaş / Aksesuar), ana birim, KDV oranı, grup, marka, sezon, model kodu |
| **2** | **Fiyatlar** | Alış/maliyet fiyatı + 5 kademeli satış fiyatı (1. Toptan, 2. Perakende, 3. Bayi Özel, 4. E-Ticaret B2C, 5. Pazaryeri) ve döviz cinsi |
| **3** | **Barkodlar** | Ana EAN-13 barkodu, otomatik barkod üretici ve beden/renk bazlı alt barkod tanımları |
| **4** | **Birimler** | 1. Birim (`ADET`), 2. Birim (`SERİ PAKET`), 3. Birim (`KOLİ`) çevrim katsayıları ve boyut/ağırlık bilgileri |
| **5** | **Depolar** | `KESİM DEPO`, `FASON DEPO`, `MAĞAZA DEPO` raf/koridor/göz adresleri ile **Minimum Kritik Güvenlik Stoku** ve Maksimum Stok limiti |
| **6** | **Beden / Renk** | Yaş ve beden serisi şablonu seçimi (`1-2..11-12 Yaş`, `3-6..18-24 Ay`, `S-XL`) ve her beden için açılış/yeni parti miktarlarının girilmesi |
| **7** | **Üretim Reçetesi (BOM)** | Bu modele bağlı kumaş ve aksesuar reçetesinin birim sarfiyat ve tahmini hammadde maliyet özeti |
| **8** | **E-Ticaret (Bilgi 20)** | Ürünü e-ticarete açma/kapatma anahtarı, pazaryeri kategori kodu, kargo desisi ve sanal stok senkron durumu |
| **9** | **Tedarikçiler** | Kumaş/aksesuar ana tedarikçi carisi, tedarikçi ürün kodu ve ortalama termin günü |
| **10** | **Resim & Medya** | Çocuk giyim hazır vektör şablonları veya bilgisayardan/kameradan yüklenen ürün fotoğrafı (otomatik `240×240` optimize edilir, tekliflerde çıkar) |
| **11** | **Muhasebe Kodları** | Tekdüzen Hesap Planı (`150`, `151`, `152`, `153`, `600`, `610`, `620`) otomatik entegrasyon hesap kodları |
| **12** | **Özel Kodlar** | Esnek gruplama ve raporlama için `Özel Kod 1` – `Özel Kod 5` ve yetki kodu alanları |
| **13** | **Kalite & Yıkama** | Kumaş içeriği (örn. `%95 Pamuk %5 Elastan, 3 İplik Şardonlu`), yıkama talimatı (`30°C`), çekmezlik ve kalite kontrol notları |
| **14** | **Asorti / Paket** | Seri kolide hangi bedenden kaç adet bulunduğunu belirleyen asorti dizilimi |
| **15** | **Kampanya & İskonto** | Toptan satış maksimum iskonto tavanı, sezon indirimi ve vade farkı kuralları |
| **16** | **Stok Hareketleri** | Bu stok kartına ait tüm parti girişleri, istasyon geçişleri, fason zimmetleri ve müşteri sevklerinin kronolojik föyü |
| **17** | **Notlar & Ekler** | Kalıpçı, kesimhane ustası ve dikim atölyesi için kalıcı teknik üretim notları |

### 5.3. Adım Adım Yeni Model ve Kesim/Giriş Partisi Başlatma
1. Stok ekranının alt veya üst çubuğundan **`+ Yeni (Ekle)`** düğmesine tıklayın (sistem sıradaki boş `SKU` kodunu otomatik önerir).
2. **Stok Kodu**, **Stok Adı**, **Birim Satış Fiyatı** ve (yetkiniz varsa) **Birim Maliyet** alanlarını doldurun.
3. **Beden / Renk** bölümünden yaş grubunu seçip her bedenin karşısına kesilecek/girecek adetleri yazın (örn. `3-4 Yaş: 40`, `5-6 Yaş: 40`, `7-8 Yaş: 40`, `9-10 Yaş: 40` → Toplam `160 Adet`).
4. **Başlangıç İstasyonu** alanından partinin başlayacağı noktayı seçin (`GİRİŞ`, `KESİM` veya hazır mamul alımıysa doğrudan `MAĞAZA(DEPO)`).
5. **`Kaydet & Parti Başlat`** düğmesine tıklayın. Kart kaydedilir ve beden kırılımlı parti anında üretim hattına düşer.

---

## 6. Menü 2 · İşlemler (#4 Fatura): Stok İşlemleri, GİB UBL-TR Fatura, TDHP Mizan ve Yetkiler

Üst menüden **`İşlemler`** veya alt çubuktan **`4 Fatura`** ile açılır. Pencere üstünde **5 sekme** bulunur:

1. **Stok İşlemleri:**
   - **Toplu Fiyat Güncelleme:** Seçilen ürün grubuna veya tüm ürünlere `%` oranında toplu fiyat artışı/indirimi uygular.
   - **Sayım Farkı Eşitleme:** Depo fiziksel sayımında çıkan fazla veya eksik adetleri resmi sayım fişiyle envantere eşitler.
   - **Stok Kartı Birleştirme:** Yanlışlıkla mükerrer açılmış iki stok kartının tüm geçmiş hareketlerini hedef kartta kayıpsız birleştirir.
   - **Excel / TSV Toplu Stok Aktarımı:** Excel tablosundan kopyalanan `SKU | Ürün Adı | Grup | Fiyat | Adet` satırlarını tek seferde içeri alır.
2. **Fatura & E-Dönüşüm (`#4 Fatura`):**
   - Cari hesabı, fatura tipini (**Satış E-Fatura / E-Arşiv** veya **Alış Faturası**), stok kalemini, miktarı ve KDV oranını (`%10` tekstil, `%20` genel) seçip faturayı kesin.
   - Kesilen her faturanın satırındaki **`UBL-TR XML`** düğmesi Gelir İdaresi Başkanlığı **UBL-TR 1.2** şemasına uyumlu `.xml` dosyasını indirir; **`A4 Yazdır`** düğmesi kurumsal E-Arşiv/E-Fatura görüntüsünü yazdırır.
3. **Muhasebe & Hesap Planı (Canlı TDHP Mizan):**
   - Sistemdeki tüm ticari hareketlerden otomatik olarak `100 Kasa`, `101 Alınan Çekler`, `102 Bankalar`, `120 Alıcılar`, `150 İlk Madde ve Malzeme`, `151 Yarı Mamuller`, `152 Mamuller`, `320 Satıcılar`, `391 Hesaplanan KDV`, `600 Yurtiçi Satışlar`, `730 Genel Üretim Giderleri`, `760 Pazarlama Satış Dağıtım` hesap bakiyelerini ve borç/alacak mizan denkliğini üretir.
4. **Yönetici Konsolu & Analiz:**
   - Şirket resmi unvanı, VKN, vergi dairesi, adres, iletişim ve belge numarası öneklerinin güncellendiği yönetim panelidir.
5. **Kullanıcı & Şube/Kur:**
   - Yalnızca **`YÖNETİCİ`** rolüne açıktır. Personel şifreleri, rol atamaları, maliyet kasası izinleri ve aktif personel durumları buradan kontrol edilir.

---

## 7. Menü 3 · Üretim & Fason (#5, #7, #8): BOM Reçete, 7 İstasyon Hattı, Fason Zimmet ve Fire Motoru

Üst menüden **`Üretim & Fason`** veya alt çubuktan **`5 Giriş İrs.` / `7 MRP Üretim` / `8 Fason İş`** düğmeleriyle açılır.

### 7.1. Üretim Ağacı (BOM Reçete)
- **Kartlar → Üretim Ağacı (BOM)** veya **Üretim & Fason → Üretim Reçetesi (BOM)** adımından açılır.
- Bir model seçilir (örn. `BRZ-201 Şardonlu Eşofman Takımı`) ve 1 adet ürün için gereken bileşenler girilir:
  - Örn: `0,320 KG` 3 İplik Kumaş + `0,065 KG` Kaşkorse Ribana + `1 ADET` Nakış Arma + `2 ADET` Kordon Ucu + `1 ADET` Yıkama Talimat Etiketi.
- Parti adedini yazdığınızda sistem toplam kaç kg kumaş ve kaç adet aksesuar çekilmesi gerektiğini ve **1 adet ürünün hammadde reçete maliyetini** anında hesaplar.

### 7.2. Sekme 1 — Fason İş Emirleri & Zimmet (`#8 Fason İş`)
1. **İş Emri Açma:** Model/partiyi, dış **Fason Atölye** carisini, prosesi (*Kesim, Dikim, Baskı, Nakış, İlik/Düğme, Ütü/Paket*), birim işçilik ücretini (TL) ve termin tarihini seçip **`Fason İş Emri Oluştur & Zimmetle`** düğmesine basın.
2. **FASON DEPO Güvencesi:** Zimmetlenen beden adetleri otomatik olarak **`FASON DEPO`** takibine alınır; hangi atölyede kaç adet yarı mamul bulunduğu anlık izlenir.
3. **80mm Barkodlu Zimmet Fişi:** Satırdaki **`Zimmet Fişi`** düğmesiyle fasoncuya imza karşılığı teslim edilecek barkodlu iş emri fişini yazdırın.
4. **Fason Dönüş, Fire ve Otomatik İşçilik Tahakkuku:**
   - Ürünler fasoncudan döndüğünde **`Dönüş / Kabul`** düğmesine tıklayın.
   - Teslim alınan **Sağlam Adet** ve varsa **Fire / Defolu Adet** miktarını girin; hedef sonraki istasyonu (örn. `ÜTÜ/PAKET` veya `MAĞAZA(DEPO)`) seçip onaylayın.
   - Sistem sağlam adetleri yeni istasyona taşır, **`Sağlam Adet × Birim İşçilik`** tutarını fason atölyenin carisine otomatik **Alacak (Ödenecek İşçilik)** olarak yazar ve fire oranı **%5 eşiğini aşarsa** otomatik uyarı kaydı düşer.

### 7.3. Sekme 2 — 7 İstasyon Canlı Akış (`#7 MRP Üretim`)
- BrizzKids üretim hattı şu sırayla çalışır:
  **`1. GİRİŞ` → `2. KESİM` → `3. DİKİM` → `4. BASKI` → `5. NAKIŞ` → `6. ÜTÜ/PAKET` → `7. MAĞAZA(DEPO)`**
- Her aktif parti kartında hangi bedenden kaç adet bulunduğu görünür. **`Sonraki İstasyona Sevk Et`** düğmesiyle partinin tamamını veya kısmi beden adetlerini bir ileri istasyona (veya ara işlem yoksa doğrudan `ÜTÜ/PAKET` / `MAĞAZA(DEPO)` adımına) aktarabilirsiniz.
- **İleri Yönlü Akış Koruması:** Mamul stoğa girmiş bir partinin yanlışlıkla geriye çekilip stok dengesini bozması sistem tarafından engellenir.

### 7.4. Sekme 3 — MRP Sipariş & Hammadde Giriş (`#5 Giriş İrs.`)
- Kumaş ve aksesuar tedarikçilerine verilen satın alma siparişleri oluşturulur; malzeme depoya ulaştığında **`Teslim Al (Giriş İrsaliyesi)`** düğmesiyle `KESİM DEPO` hammadde stoğuna ve tedarikçi cari borcuna işlenir.

### 7.5. Sekme 4 — Kalite Kontrol (Karantina) & Kumaş Fire Motoru
- **Karantina Yönetimi:** Üretim veya fason dönüşünde defolu ayrılan ürünler karantina listesinde tutulur:
  - **`Tamir Edildi → Depoya Al`:** Ürün onarıldıysa `MAĞAZA(DEPO)` sağlam stoğuna kazandırılır.
  - **`Fason İade / Kesinti Yansıt`:** Kusur dış atölye kaynaklıysa defolu ürün bedeli fason atölye carisine borç/kesinti olarak yansıtılır.
- **Kumaş Kg / Gramaj Fire Hesaplayıcı:** Kesimhaneye verilen toplam kumaş kilosu, çıkan kesim adedi ve birim ürün gramajı girildiğinde gerçek kesim fire yüzdesi (`%`) ve net fire kilosu hesaplanıp kayıt altına alınır.

### 7.6. Sekme 5 — 12 MRP Kart & Tanımları
- Sol alt menüden **Atölyeler, Makineler, Operasyonlar, Vardiyalar, Kalıp & Pastal Kartları, Kesim Emirleri, Numune Takip, Kalite Kriterleri, Makine Duruş Nedenleri, Maliyet Merkezleri, Üretim Rotaları ve Sezon Kapasite Planları** yönetilir.

---

## 8. Cari Hesap Tanımları (#2 Cari) ve Mamul Sevkiyat / Çıkış İrsaliyesi (#6 Çıkış İrs.)

Alt çubuktan **`2 Cari`** (veya sevkiyat için **`6 Çıkış İrs.`**) düğmesiyle açılır.

### 8.1. Bulunan Cari Listesi ve 4 Cari Rolü
- Tüm iş ortakları 4 rolde sınıflandırılır: **`Müşteri (Alıcı)`**, **`Fason Atölye`**, **`Tedarikçi (Kumaş/Aksesuar)`** ve **`Mağaza / Şube`**.
- Rol çiplerine tıklayarak yalnızca müşterileri veya yalnızca fason atölyeleri süzebilir, satıra çift tıklayarak 5 sekmeli cari editörü açabilirsiniz.

### 8.2. 5 Sekmeli Cari Kart Editörü (`İşlenen Kayıt`)
1. **Ticari Bilgiler:** Cari kodu, unvan, rol, vergi dairesi, VKN/TCKN, kredi/risk limiti, ödeme vadesi (gün), sabit iskonto oranı ve TDHP muhasebe kodu (`120.01.xxx` / `320.01.xxx`).
2. **İletişim & Adres:** Yetkili kişi, telefon, **WhatsApp numarası**, e-posta, il/ilçe ve sevkiyat/fatura adresi.
3. **Banka & IBAN:** Ödeme yapılacak fason/tedarikçi banka adı ve `TR` IBAN bilgisi.
4. **CRM Ajanda & Notlar:** Müşteri veya atölye ile yapılan görüşme notları ve özel ticari şartlar.
5. **Cari Hareket Ekstresi:** Seçili cariye ait tüm sevkler, fason hak edişleri, faturalar ve tahsilat/ödemelerin tarih sıralı **Yürüyen Bakiyeli** hesap föyü.

### 8.3. Mamul Sevkiyat / Çıkış İrsaliyesi Kesme (`#6 Çıkış İrs.`)
1. Alt çubuktan **`6 Çıkış İrs.`** düğmesine veya cari satırındaki **`Sevk Fişi Kes`** düğmesine tıklayın.
2. Müşteriyi ve **`MAĞAZA(DEPO)`** içinde sevke hazır olan mamul partisini seçin (e-ticaret siparişleri için rezerve edilmiş adetler otomatik korunur, yalnızca serbest stok sevk edilebilir).
3. Gönderilecek beden adetlerini ve birim satış fiyatını kontrol edip **`Sevkiyatı Tamamla`** düğmesine basın.
4. Sistem mamul stoğunu düşer, müşteri carisini borçlandırır ve belgeyi anında **80mm Fiş** ve **WhatsApp Ekstre** gönderimine hazır hale getirir.

### 8.4. WhatsApp Ekstre ve Güvenli Storno (Ters Kayıt)
- **`WP Ekstre`:** Müşteri veya fason atölyeye tek tıkla güncel yürüyen bakiyeli hesap özeti mesajı hazırlar ve WhatsApp Web / Uygulama üzerinden gönderir.
- **`Storno (İptal)`:** Hatalı kesilen bir sevkiyat veya fason kaydı veritabanından izsiz silinmez; **`Storno`** düğmesiyle muhasebe standartlarına uygun ters kayıt oluşturularak stok ve cari bakiye hatasız eski haline döndürülür.

---

## 9. Finans Merkezi (#11 Kasa/Ödeme, #13 Çek/Senet, #14 Banka/Kredi)

Üst KPI şeridinde **Net Kasa Bakiyesi, Banka & POS Mevduatı, Portföydeki Çek/Senet ve Alacak/Borç Dengesi** canlı gösterilir. Altında **3 ana sekme** yer alır:

### 9.1. Sekme 1 — Kasa, Tahsilat & Mahsup (`#11 Kasa/Ödeme`)
- **1. Cari Tahsilat Al (+):** Açık alacak belgesini (sevk irsaliyesi veya satış faturası) seçin; kalan tutar otomatik gelir (kısmi tahsilat yapılabilir). **`Tahsilatı Kasaya İşle`** ile hem kasa artar hem müşteri borcu kapanır.
- **2. Fason / Tedarikçi Ödeme Yap (-):** Fason atölyelerin biriken işçilik alacakları veya kumaş tedarikçi borçları seçilerek kasadan kapatılır.
- **3. Genel Kasa Gelir / Gider Girişi:** Kira, elektrik, yemek, nakliye/kargo gibi cari dışı günlük gelir-gider fişleri işlenir.

### 9.2. Sekme 2 — Çek & Senet Portföyü (`#13 Çek/Senet`)
- Müşteriden alınan çek veya senetler; **Evrak Tipi, Vade Tarihi, Tutar, Keşideci ve Banka** bilgisiyle portföye kaydedilir.
- Portföydeki her evrak üzerinde tek tıkla:
  - **`Tahsil Et (+)`:** Çek bedelini kasaya/bankaya alır.
  - **`Fasona / Tedarikçiye Ciro Et`:** Portföydeki müşteri çekini dış fason atölyeye veya kumaşçıya ödeme olarak devreder ve cari bakiyeden düşer.
  - **`Karşılıksız / İade`:** Risk durumunu işaretler.

### 9.3. Sekme 3 — Banka, POS Gün Sonu & Ticari Kredi (`#14 Banka/Kredi`)
- **Banka Hesap Listesi:** Kayıtlı tüm banka hesaplarının IBAN, POS komisyon oranı ve güncel bakiyelerini gösterir.
- **POS Gün Sonu Çözümü:** Kredi kartı/sanal POS tahsilatlarının komisyon düşülmüş net tutarını tek tıkla kasaya/bankaya aktarır.
- **Ticari Kredi & Taksit Ödeme Planı:** Bankadan çekilen ticari kredinin anapara, toplam geri ödeme ve taksit sayısını kaydeder; her ay **`Taksit Öde (-)`** düğmesiyle kalan taksitleri düşüp ödemeyi giderleştirir.

---

## 10. Menü 4 · Raporlar (#3 Rapor): 3 Ana Depo, 7 İstasyon Envanteri ve CSV Çıktıları

Üst menüden **`Raporlar`** veya alt çubuktan **`3 Rapor`** ile erişilir:

- **3 Ana Depo Mimarisi:**
  1. **`KESİM DEPO`:** Hammadde kumaş/aksesuar girişleri ile kesimhanede bekleyen partiler.
  2. **`FASON DEPO`:** Dış dikim, baskı, nakış ve ütü atölyelerinde zimmetli bulunan yarı mamuller.
  3. **`MAĞAZA DEPO`:** Kalite kontrolden geçmiş, kargoya ve toptan satışa hazır mamuller (*Fiziksel Stok − E-Ticaret Rezerve = Serbest Satılabilir Stok*).
- **Stok Envanter CSV İndir:** Tüm modellerin 7 istasyondaki miktarlarını, birim fiyatlarını ve toplam envanter değerini Excel'de açılabilen UTF-8 `.csv` dosyası olarak indirir.
- **TDHP Mizan & Cari Yaşlandırma:** İşlemler → Muhasebe ve Cari → Ekstre ekranlarıyla tam entegre mali müşavir raporları sunar.

---

## 11. Menü 5 · E-Ticaret & Pazaryeri (#9 Alınan Sip., #10 Teklif, #12 E-Ticaret)

4 sekmeli çok kanallı satış ve stok koruma merkezidir:

1. **8 Satış Kanalı (`#12 E-Ticaret`):**
   - **BrizzKids B2C Web, B2B Toptan Bayi Portalı, Trendyol, Hepsiburada, N11, Amazon TR, Pazarama ve Çiçeksepeti** kanallarının komisyon oranları, fiyat katsayıları ve aktif/pasif yayın durumları yönetilir.
2. **Alınan Siparişler & Otomatik Stok Rezerve (`#9 Alınan Sip.`):**
   - Yeni sipariş girildiğinde veya **Toplu CSV/TSV Sipariş Aktarımı** kutusundan pazaryeri sipariş listesi yapıştırıldığında sistem `MAĞAZA(DEPO)` içindeki ilgili bedeni anında **`REZERVE`** statüsüne alır.
   - Böylece depodaki son seri hem mağazadan toptan müşteriye hem Trendyol'da aynı anda satılamaz (**Sıfır Yok Satma / Overselling Koruması**).
   - Kargoya hazırlanan siparişin yanındaki **`Sevk Fişine Dönüştür`** düğmesine tıklandığında rezerve stok kalıcı olarak düşülür ve resmi çıkış irsaliyesi oluşur.
3. **Bilgi (20) Sanal Envanter Matrisi:**
   - Hangi modelin hangi pazaryerlerinde yayında olduğunu, fiziksel mağaza stoğunu, rezerve adedini ve pazaryerine bildirilen net satılabilir stoğu tek tabloda gösterir.
4. **Resimli Toptan Fiyat Teklifi (`#10 Teklif`):**
   - Toptan müşterilere veya ihracat alıcılarına ürün fotoğraflı, beden asortili, iskontolu ve geçerlilik tarihli kurumsal **A4 / PDF Fiyat Teklifi** üretir; tek tıkla yazdırılır, WhatsApp ile gönderilir veya onaylandığında siparişe dönüştürülür.

---

## 12. 80mm Termal Fiş, ESC/POS USB Yazıcı ve Barkod Etiketi (#15 Barkod)

Alt çubuktan **`15 Barkod`** düğmesiyle açılır. Xprinter başta olmak üzere tüm 80mm termal fiş yazıcılarla tam uyumludur:

1. **Belge Seçimi:** Üst açılır menüden kesilmiş herhangi bir **Sevk İrsaliyesi**, **Tahsilat/Ödeme Makbuzu** veya **Fason Zimmet İş Emrini** seçin.
2. **Canlı 80mm Rulo Önizleme:** Kağıt israfını önlemek için fişin birebir termal rulo çıktısı (BrizzKids başlığı, tarih/saat, cari unvanı, beden kırılımlı satırlar, önceki bakiye, fiş tutarı, **güncel son bakiye** ve vektörel barkod) ekranda görünür.
3. **3 Yazdırma Seçeneği:**
   - **`80mm Termal Yazdır`:** Tarayıcı üzerinden sürücülü kurulu Xprinter/POS yazıcıya sıfır kenar boşluklu çıktı gönderir.
   - **`USB ESC/POS Direkt Yazdır`:** Chrome/Edge WebUSB üzerinden USB kablosuyla bağlı termal yazıcıya sürücüsüz doğrudan ESC/POS komutu yollar (Türkçe karakter kodlaması ve otomatik kağıt kesme `GS V` dahildir).
   - **`.prn ESC/POS Dosyası İndir`:** Yerel yazıcı portuna gönderilmek üzere ham ikili ESC/POS komutu indirir.
4. **WhatsApp Fiş Paylaşımı:** Fişin metin dökümünü tek tıkla müşteri veya fasoncunun WhatsApp hattına iletir.

---

## 13. Menü 6 · Ayarlar, Sesli İkaz Alarmları ve P01–P10 Personel Görev Yönetimi

- **Otomatik Kritik Stok İkazı:** Herhangi bir modelin `MAĞAZA(DEPO)` serbest bakiyesi stok kartında belirlenen minimum eşiğin altına indiğinde sistem otomatik uyarı üretir ve sol menüdeki **Alarmlar & Görevler** rozetini kırmızıya çevirir.
- **Sesli Hatırlatıcı Alarmlar (Web Audio API):** Belirlediğiniz tarih ve saat geldiğinde tarayıcı dahili ses sentezleyicisiyle sesli uyarı çalar; harici ses dosyasına ihtiyaç duymaz.
- **P01–P10 Personel Görev Takibi:** Kesimhane, dikim takip, kalite kontrol, depo veya muhasebe personeline öncelik dereceli (*Normal / Yüksek / Kritik*) görev atanır; tamamlanan görevler tek tıkla kapatılır.
- **3 Kurumsal Renk Teması:**
  - **Safir Pro (Açık Ferah — Varsayılan):** Gün boyu ofis ve muhasebe kullanımı için yüksek kontrastlı aydınlık kurumsal tema.
  - **Zümrüt Atölye:** Üretim ve depo ekranları için yumuşak yeşil vurgulu aydınlık tema.
  - **Gece Koyu:** Düşük ışıklı ortamlar için koyu mod.

---

## 14. Menü 7 · Hizmetler, Canlı Bulut / SQLite Yedeği ve AES-256-GCM (.hhbak) Şifreli Kasa

Üst menüden **`Hizmetler`** veya Kokpitteki **`Bulut Yedek & Kasa`** düğmesiyle açılır. Verileriniz 3 bağımsız güvenlik halkasıyla korunur:

### 14.1. Halka 1 — Canlı Otomatik Veritabanı + Sunucu Yedek Kasası
- **Web Bulut Modunda (`https://brizzkids.web.app`):** Her işlem Google Cloud Firestore üzerinde **ACID transaction** ve revizyon kilidiyle anında kaydedilir; ayrıca her 25 revizyonda bir otomatik bulut anlık görüntüsü alınır. **`+ Şimdi Canlı Bulut Yedeği Al (SHA-256)`** düğmesiyle dilediğiniz an manuel bulut yedeği oluşturup `.json` olarak indirebilirsiniz.
- **Şirket İçi Sunucu Modunda (`server.mjs` / Docker):** Veriler `SQLite WAL` (`brizzkids.sqlite`) motorunda tutulur; sunucu her 6 saatte bir ve her kritik eşikte `VACUUM INTO` ile kesintisiz sıcak `.sqlite` yedeği üretir.

### 14.2. Halka 2 — Askeri Standartta Şifreli Kasa (`.hhbak`)
1. **`Şifreli Kasa İndir (.hhbak)`** düğmesine tıklayın ve güçlü bir kasa parolası belirleyin.
2. Sistem tüm verilerinizi tarayıcı içinde **PBKDF2-SHA256 (210.000 iterasyon) + AES-256-GCM** algoritmasıyla şifreleyip `.hhbak` uzantılı tek dosya olarak indirir. Bu dosyayı harici diske, USB belleğe veya e-postanıza güvenle yedekleyebilirsiniz; parolayı bilmeyen hiç kimse içeriği okuyamaz.
3. Geri yüklemek gerektiğinde (`YÖNETİCİ` yetkisiyle) **`Şifreli Kasa Çöz & Yükle`** düğmesinden dosyayı ve parolanızı girerek sistemi saniyeler içinde birebir geri yükleyebilirsiniz.

### 14.3. Halka 3 — SHA-256 İmzalı JSON Yedek, Tek Parça HTML ve Öz-Denetim
- **`JSON Yedek İndir`:** Tüm stok, BOM, üretim, cari, finans ve denetim kayıtlarını SHA-256 bütünlük özetiyle indirir. Bozuk veya kurcalanmış dosyalar geri yükleme sırasında otomatik reddedilir.
- **`Canlı Öz-Denetim & Bütünlük Testini Çalıştır`:** Tek tıkla tüm stok partilerini, cari borç/alacak toplamlarını, kasa kuruş denkliğini ve veri şemasını tarayarak sistem sağlık raporunu ekrana basar.
- **Son Denetim İzi:** Sağ panelde hangi işlemin hangi revizyon numarası ve saatte yapıldığı değiştirilemez günlük olarak listelenir.

---

## 15. Sabah Açılıştan Akşam Kapanışa Günlük Standart İşleyiş Rehberi (SOP)

Müşteri ekibinin hiçbir adımı atlamadan her gün uygulayabileceği **6 Adımlı Standart Operasyon Akışı**:

1. **08:30 — Sabah Açılış & Kontrol (`Kokpit` + `Alarmlar`):**
   - Kendi personel kodunuzla giriş yapın; üst çubukta **`Canlı`** senkron ışığının yeşil yandığını görün.
   - Kokpitteki **7 İstasyon** bekleyen adetlerini ve varsa kırmızı **Kritik Stok / Termin Alarmlarını** kontrol edin.
2. **09:00 — Yeni Model, BOM Reçete & Kesim Partisi (`#1 Stok` + `Kartlar`):**
   - Yeni model üretilecekse önce **Kartlar → Üretim Ağacı (BOM)** reçetesini tanımlayın, ardından **`#1 Stok`** ekranından 17 sekmeli stok kartını ve beden serisi adetlerini girip `GİRİŞ` / `KESİM` partisini başlatın.
   - Depoya gelen kumaş ve aksesuarları **`#5 Giriş İrs.`** ekranından teslim alın.
3. **10:30 — Kesimhane & Dış Fason Sevk/Kabul (`#7 MRP Üretim` + `#8 Fason İş`):**
   - Kesimi biten partileri dış atölyeye gidecekse **`#8 Fason İş`** sekmesinden zimmetleyip 80mm zimmet fişiyle teslim edin; iç atölyede ilerliyorsa **`#7 MRP Üretim`** sekmesinden bir sonraki istasyona aktarın.
   - Fasoncudan dönen ürünleri sağlam/fire adetleriyle teslim alın (fason işçilik alacağı otomatik oluşur).
4. **14:00 — Mamul Depo Kabul & Pazaryeri Sipariş Rezerve (`#9 Alınan Sip.`):**
   - Ütü/paket kalite kontrolünden geçen partileri **`MAĞAZA(DEPO)`** istasyonuna alın.
   - **`#9 Alınan Sip.`** ekranından Trendyol/Hepsiburada/B2B siparişlerini girin veya CSV ile yapıştırıp stoğu otomatik **`REZERVE`** edin.
5. **16:00 — Sevkiyat, E-Fatura & 80mm Fiş (`#6 Çıkış İrs.` + `#4 Fatura` + `#15 Barkod`):**
   - Toptan ve e-ticaret siparişlerini **`#6 Çıkış İrs.`** (veya sipariş satırındaki *Sevk Fişine Dönüştür*) ile sevk edin.
   - **`#4 Fatura`** sekmesinden GİB UBL-TR 1.2 E-Fatura / E-Arşiv belgesini oluşturun; **`#15 Barkod`** ekranından 80mm Xprinter sevk fişini basıp müşteriye **WhatsApp Yürüyen Bakiyeli Ekstre** gönderin.
6. **18:00 — Gün Sonu Kasa Mutabakatı & Şifreli Yedek (`#11 Kasa` + `Hizmetler`):**
   - Gün içi nakit tahsilatları, alınan müşteri çeklerini (`#13`), POS gün sonunu (`#14`) ve yapılan fason ödemelerini **Finans Merkezine** işleyip fiziki kasayla **Net Kasa Bakiyesini** mutabık kılın.
   - **Hizmetler → Canlı Bulut / SQLite Yedeği Al** düğmesine tıklayın ve haftalık/günlük periyotta bir adet **`.hhbak` Şifreli Kasa** yedeğini harici diskinize indirin.

---

*BrizzKids Kurumsal Tekstil & Üretim ERP V10.5 — Sıfır Veri Kaybı, Kuruş Hassasiyetli Muhasebe ve Gerçek Zamanlı Çoklu Cihaz Mimarisi.*
