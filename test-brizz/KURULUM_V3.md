# HTMLANDHTML · TEKSTİL ERP V3 — KURULUM VE KULLANIM

**Sürüm:** 3.0.0 — **Durum:** P1 Yerel Tasarım/İş Akışı Adayı, Üretim Onayı Yok.  
**Dosya SHA-256:** `2c8482bc9386d743905685731f633b33e67f9afa10936b23a664e1e7133ec91e`  
**Kimlik:** HH-TEXTILE-FASON-ERP

## Kapsam ve kurulum

- `index.html` tek başına HTML/CSS/JS içeren bağımsız uygulamadır; harici CSS/JS, CDN veya sunucu çağrısı yoktur. Yalnızca WhatsApp paylaşım düğmesi kullanıcı tıklayınca WhatsApp'ın `wa.me` adresini açar.
- macOS/Windows üzerinde tarayıcıyla dosyayı açın. `file://` protokolünde IndexedDB ve WebCrypto yetenekleri tarayıcı/sürüme göre değişebilir; doğrulanmamış cihazda ticari veri girmeyin.
- Yerel sunucu üzerinde deneyebilirsiniz: Projenin bulunduğu dizinde `python3 -m http.server 8765` ve tarayıcıda `http://127.0.0.1:8765/index.html`. Port/host/origin değişince tarayıcı deposu farklıdır. Aynı bilgisayarda bile dosya yolu ile localhost verileri **ortak değildir**.
- Personel kodu P01..P10 ve ayrı geçici şifreler `DEMO_PERSONEL_GIRISLERI.txt` içindedir. **Bu sürümde gerçek merkezi kimlik/rol güvenliği bulunmaz.**
- İlk kurulumda firma adını Yönetim & Rehber ekranından belirleyin.

## Günlük iş akışı

1. **Cari Hesaplar → Yeni Cari veya CSV Toplu Aktar:** Müşteri, fason atölyesi, ara ürün tedarikçisi veya birden fazla rol kaydedin. 500'den fazla kayıt için isim/kod/telefon araması kullanın.
2. **Ürün & Etiket Kodları → Yeni Ürün veya CSV Toplu Aktar:** Kategori, marka, ürün, yaş/beden, renk, model girin. Üretilen kodun çakışması engellenir; örn. `1033` gibi eski stok kodları ayrı alias alanındadır.
3. **Alış & Satış → Yeni Fiş:** Stok kodundan satır, miktar ve fiyat girin. Alış stok artırır, satış stoktan düşer. Fiş, cari ve tahsilat/ödeme hareketleri tek işlemde kayıt edilir.
4. **Fason İşler:** Müşteriden fason iş kabulü ile dışarı fason iş verme ayrı akışlardır. Kısmi sevk/kabul, kısmi tamamlama ve fason hizmet bedeli kayda geçer.
5. **Gelir/Gider & Tahsilat:** Cari hareketler ve diğer gelir-gider işlemleri ayrı tutulur. **Stok alış bedeli otomatik net kâr gideri değildir**; maliyet politikası doğrulanmadan net kâr hesaplanmaz.
6. **Cari Ekstre:** Cari seçin → isteğe bağlı tarih aralığı → `ODF / ODS İndir`, `CSV`, `Ekstreyi Yazdır`. İndirilen `.ods`, OpenDocument Spreadsheet biçimidir.
7. **Fiş & Barkod Baskı:** Fişi aç → `WhatsApp Metni`, `Fişi Görsel Olarak Paylaş / İndir`, `Fişi Yazdır`. Termal 80 mm baskıda yazıcı sürücüsünden kağıt genişliğini ayrıca seçin. WhatsApp metni **otomatik gönderilmez**.
8. **Yönetim & Rehber:** `JSON Verisini İndir` ile SHA-256 kontrollü yedek alın. `Yedek Geri Yükleme` mevcut verinin yerini alır. `Stok ve Cari Kontrolünü Çalıştır` ile hareket mutabakatını kontrol edin.

## İşletme sınırları

- Bu aşamada 10 personel kodu yalnızca **yerel test/işlem etiketi** içindir. 10 cihazın ortak canlı verisi veya güvenli rol yetkisi yoktur.
- İnternet bağlantısı olmadan sadece yerel işlemler yürür. WhatsApp için ağ, WhatsApp hesabı ve kullanıcının son onayı gerekir.
- `.ods` bir tablo belgesidir; e-Fatura/e-Arşiv, resmi muhasebe defteri veya imzalı cari mutabakat yerine geçmez.
- Stok değerlemesi, birim dönüşümleri, müşteri malı fason lot izleme, malzeme sarf/BOM reçetesi, fire ve yasal vergi süreci müşteri kabulünden önce ayrıca tamamlanmalıdır.
- Aynı kişi hem müşteri hem tedarikçi olabilir. Net cari bakiye tek toplamda hesaplanır; hukukî karşılıklı mahsup yetkisi olduğu anlamına gelmez.
- Türkiye KVKK bakımından WhatsApp'a paylaşılacak belge ve telefon verileri için yetki/uygun bildirim işletme sorumluluğundadır.

## Sonraki aşama — P4/Firebase

Tasarım onayından sonra Firebase Auth + Firestore + Hosting + sunucu kuralları + roller + audit + yedekleme kurulur. GitHub sadece **özel kaynak kodu deposudur**; iş verisi ve şifreler GitHub'a konulmaz. Yerel JSON'dan buluta aktarım önce kuruş bazlı cari/stok mutabakatıyla karşılaştırılmalıdır. Sonrasında 10 ayrı cihaz, mobil Safari/Chrome, Windows Edge/Chrome ve macOS Safari/Chrome üzerinde test gerekir.
