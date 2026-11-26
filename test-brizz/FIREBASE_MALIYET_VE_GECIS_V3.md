# Tekstil ERP V3 · Firebase / GitHub Maliyet ve Geçiş Kararı

**Karar:** Tasarım onayı sonrası gerçek 10 kullanıcılı web ERP için **P4 Firebase Auth + Firestore Standard + Firebase Hosting + Cloud Storage yedekleme**. GitHub Free üzerinde özel kaynak kodu deposu. Bu sayfa yalnızca planlama belgesidir, bağlantı kurulmadı.

## Güncel resmi ücretsiz kotalar (9 Kasım 2026 tarife doğrulaması)

| Servis | Ücretsiz kaynak | Sınır aşımı / not |
|---|---|---|
| Firebase Hosting (klasik) | 10 GB dosya depolama, 360 MB/gün aktarım | Blaze üzerinde depolama yaklaşık $0,026/GB, aktarım yaklaşık $0,15/GB (resmî sayfa; uygulanabilir bölgeye bakın) |
| Cloud Firestore Standard | 1 GiB depolama, 50.000 belge okuma/gün, 20.000 yazma/gün, 20.000 silme/gün, 10 GiB/ay çıkış | Bölgeye, indeks okumalarına ve ek özelliklere göre kullanım bazlı USD |
| Firebase Authentication | E-posta/şifre kullanımı 10 kişi ölçeğinde ücretsiz kotada | Identity Platform özelliklerinde ve telefon doğrulamada ayrı ücret/kota olabilir |
| GitHub Free | Ücretsiz özel depolar, 2.000 Actions dakikası/ay | Kaynak kontrolü; müşteri hareketlerini/şifrelerini burada tutmayın |
| Cloud Storage for Firebase | Spark'ta kullanılamaz | **Blaze faturalandırması gerekli**, ücretsiz kotalar bölgeye göre değişir |

Resmi kaynaklar:  
https://firebase.google.com/pricing  
https://firebase.google.com/docs/firestore/pricing  
https://firebase.google.com/docs/hosting/usage-quotas-pricing  
https://firebase.google.com/docs/auth  
https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024  
https://firebase.google.com/docs/projects/billing/budget-alerts  
https://github.com/pricing

## Kullanıma göre maliyet tahmini [Varsayım]

10 çalışan, 550 cari, 2.000 stok kartı, günde yaklaşık 10.000–30.000 Firestore belge okuması, 1.000–3.000 yazma, 1 GiB altı veri, 10 GiB altı aylık çıkış ve Hosting ücretsiz kotasında kalınırsa **Firestore + Hosting + standart e-posta/şifre Auth kullanım ücreti $0/ay olabilir**. Bu **garanti değildir**, gerçek sorgu sayacı ve bölge belirler. Domain, yedekleme Storage, tarife aşımı, yönetim/destek ve vergiler bu tutara dahil değildir.

Örnek risk: Personel başına tüm 550 cariyi bir günde 15 kez yeniden okutmak: 10 × 550 × 15 = **82.500 belge okuması/gün**, 50.000 ücretsiz kota aşılır. Bu nedenle sayfalama 25–50, filtreli sorgular, gerçek zamanlı dinleyici sınırı ve sorgu başına faturalama takibi gerekir. Sabit sınırsız `onSnapshot(550+ belgeler)` maliyet riskidir.

**Maliyet güvenlik politikası:** Müşterinin ayrı Firebase projesi + faturalama hesabı kullanılmalı; Cloud Billing 50/80/100% uyarısı, API kota sınırlamaları, iş başına sorgu tavanı, günlük tüketim raporu kurulmalı. Genel bütçe uyarısı hizmeti durdurmaz ve sert üst harcama limiti değildir. Bu nedenle "kesin zarar ettirmeyen $0 hosting" taahhüdü verilmez.

## Sunucuya bağlamadan önce kapsam

- `tenants/{tenantId}` izolasyonu, her Firebase Auth UID'ye `staffCode` ve rol eşleme, deny-by-default Firestore Security Rules.
- Tek SKU benzersizliği transaction/ayrı registry, stok eksiye düşürmeme, cari hareket ve belge/audit birlikte atomik commit, idempotency key.
- Otomatik günlük ayrı Storage yedeği + geri yükleme tatbikatı, KVKK erişim/retention ve personel çıkarma politikası.
- GitHub özel repo → test pipeline → onaylı Firebase Hosting yayını; GitHub token/şifre/ekstre örnekleri commit edilmez.
- Tek kullanıcı/yerel veri → P4 göçünde önce sayım, SKU/alias, cari bakiye, stok ve belgelere ait hash karşılaştırmaları.
