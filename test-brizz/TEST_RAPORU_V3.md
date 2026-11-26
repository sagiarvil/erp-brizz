# V3 Kabul ve Doğrulama Raporu

**Sürüm:** 3.0.0  
**Son index.html SHA-256:** `2c8482bc9386d743905685731f633b33e67f9afa10936b23a664e1e7133ec91e`

## PASS — Doğrudan çalıştırılmış Node testleri

1. Türkçe sayı ayrıştırma: 1.234,56 → 123456 kuruş.
2. Hatalı `12abc` girdisinin reddedilmesi.
3. 10 × 280,00 TL = 2.800,00 TL hesaplaması.
4. Personel kodu P01 PBKDF2 şifre doğrulaması.
5. Yanlış şifrenin reddedilmesi.
6. Cari işlem delta'sının yazılan durumla mutabakatı.
7. Stok artış ve azalışlarının bir arada doğru uygulanması.
8. Audit ve ticari durumu aynı transaction içerisinde güncelleme modeli (mock IndexedDB).
9. Stok/cari hareket mutabakatı.
10. Negatif stok denemesinin tamamen reddi.
11. Eşzamanlı revizyon çakışmasında kaydın reddi (mock IndexedDB).
12. ODS ZIP belgesinin üretilmesi.
13. Fotoğraftaki fiş örneğiyle tutarlı 16.410,00 TL son bakiye metni.
14. Türkiye GSM numarasını WhatsApp uluslararası biçimine dönüştürme.
15. Dashboard HTML üretimi.
16. Finans/Ods ekranı HTML üretimi.
17. Yedek/diagnostik ekranı HTML üretimi.
18. Fiş WhatsApp ekranı HTML üretimi.
19. SHA-256 checksum üretimi.
20. Toplu cari/ürün CSV import butonları ekrana basılıyor.
21. 2 farklı rolü olan carinin CSV ile tek işlemde açılması.
22. Ürün/etiket SKU ile eski kod eşlemesinin CSV üzerinden açılması.
23. Yinelenen SKU / eski kod CSV aktarımının hiçbir kısmi kayıt bırakmadan reddi.
24. JavaScript modül sözdizimi `node --check`: PASS.
25. Gerçek ODS çıktısı Python ZIP/ElementTree ile kontrol: PK, sıkıştırılmamış mimetype ilk sırada; content, styles, manifest XML geçerli.

## TEST EDİLEMEDİ / KANIT EKSİĞİ

- Chromium görsel/e2e testi: test konteynerindeki tarayıcı `ERR_BLOCKED_BY_ADMINISTRATOR` ile hem file hem localhost gezinmesini engelledi. Bu nedenle tıklama, baskı, gerçek IndexedDB, PNG paylaşımına **PASS verilmedi**.
- macOS Safari/Chrome, Windows Edge/Chrome, iOS Safari, Android Chrome gerçek cihaz testleri yapılmadı.
- Gerçek termal yazıcı ve kağıt kesici baskı testi yapılmadı.
- LibreOffice / Excel / Numbers içinde ODS açılışı doğrulanmadı (ZIP/XML düzeyi doğrulandı).
- 500 gerçek cari, 10 eşzamanlı aktif kullanıcı, güncel müşteri verisi migrasyonu, 50.000 hareket/perf testi yapılmadı.
- Firebase/Auth/Firestore/GitHub bağlantısı kurulmadı; P4 kanıtı yok.
- Yetkisiz kullanıcıların veriyi değiştirmesini önleyen sunucu kuralları yok.
- ODF belgesinin hukukî ekstre mutabakatı işlevi yok; bilgi amaçlıdır.

## Önemli kabul kararı

**SONUÇ: PRODUCTION-APPROVED DEĞİL.** Dosya, V3 çalışma akışlarını ve baskı/ODS/WhatsApp özelliklerini taşıyan test edilmiş çekirdekli **tasarım adayıdır**. V3'ün 100 kabul, 20 platform ve 16 web geçiş kontrolünün tamamlandığı iddia edilmez.
