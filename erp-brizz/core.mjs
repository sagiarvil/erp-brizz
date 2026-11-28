/* MODULE core.mjs */
/* BrizzKids Tekstil, Fason Üretim & E-Ticaret Süreç Yönetimi — V10.1 Birleşik Domain Çekirdeği
   (Kartlar 13 Modül + Stok Tanımları Bulunan Kart Listesi/İşlenen Kayıt + 7 İstasyon: GİRİŞ -> KESİM -> DİKİM -> BASKI -> NAKIŞ -> ÜTÜ/PAKET -> MAĞAZA(DEPO)
    + Çok Kanallı E-Ticaret & Pazaryeri Otomatik Stok Rezerve + Resimli Teklif + BigInt Kuruş & Miktar + Tam CRUD & Storno) */
const SCHEMA_VERSION = 1;
const STATIONS = ['giris', 'kesim', 'dikim', 'baski', 'nakis', 'utu', 'depo'];
const STATION_LABELS = { giris: 'GİRİŞ', kesim: 'KESİM', dikim: 'DİKİM', baski: 'BASKI', nakis: 'NAKIŞ', utu: 'ÜTÜ/PAKET', depo: 'MAĞAZA(DEPO)' };
const PARTY_ROLES = [
  'musteri',
  'fason_yaptirdigim',
  'fason_yaptigim',
  'tedarikci',
  'imalat_kesimhane',
  'imalat_baski',
  'imalat_dikimhane',
  'imalat_nakis',
  'imalat_paket'
];
const isPayablePartyRole = (role) => [
  'tedarikci',
  'fason_yaptirdigim',
  'imalat_kesimhane',
  'imalat_baski',
  'imalat_dikimhane',
  'imalat_nakis',
  'imalat_paket'
].includes(role);

const ROLE_TO_DEFAULT_DEPOT = {
  musteri: 'depo',
  fason_yaptigim: 'depo',
  tedarikci: 'giris',
  fason_yaptirdigim: 'dikim',
  imalat_kesimhane: 'kesim',
  imalat_baski: 'baski',
  imalat_dikimhane: 'dikim',
  imalat_nakis: 'nakis',
  imalat_paket: 'utu'
};

const GROUP_TO_DEFAULT_DEPOT = {
  musteri_grubu: 'depo',
  magaza_grubu: 'depo',
  toptan_grubu: 'depo',
  tedarikci_grubu: 'giris',
  imalat_grubu: 'dikim',
  kesimhane_grubu: 'kesim',
  baski_grubu: 'baski',
  dikimhane_grubu: 'dikim',
  nakis_grubu: 'nakis',
  paket_grubu: 'utu'
};

const STATION_TO_PARTY_ROLE = {
  giris: 'tedarikci',
  kesim: 'imalat_kesimhane',
  baski: 'imalat_baski',
  dikim: 'imalat_dikimhane',
  nakis: 'imalat_nakis',
  utu: 'imalat_paket',
  depo: 'musteri'
};

function inferImalatDepotFromText(text) {
  const s = String(text || '').toLocaleLowerCase('tr-TR');
  if (!s) return '';
  if (s.includes('kesim')) return 'kesim';
  if (s.includes('baskı') || s.includes('baski') || s.includes('serigraf')) return 'baski';
  if (s.includes('dikim') || s.includes('konfeksiyon') || s.includes('overlok')) return 'dikim';
  if (s.includes('nakış') || s.includes('nakis')) return 'nakis';
  if (s.includes('ütü') || s.includes('utu') || s.includes('paket')) return 'utu';
  if (s.includes('fason') || s.includes('imalat') || s.includes('atölye') || s.includes('atolye')) return 'dikim';
  return '';
}

function resolvePartyBoundDepot(partyOrDraft) {
  if (!partyOrDraft) return 'depo';
  const explicit = String(partyOrDraft.defaultDepot || partyOrDraft.station || '').trim();
  const grp = String(partyOrDraft.categoryGroup || partyOrDraft.group || '').trim();
  const role = String(partyOrDraft.role || partyOrDraft.partyRole || '').trim();
  const inferred = inferImalatDepotFromText(partyOrDraft.name || partyOrDraft.partyName);
  if (explicit && STATIONS.includes(explicit)) {
    if (explicit === 'depo' || explicit === 'giris') {
      if (grp && GROUP_TO_DEFAULT_DEPOT[grp] && !['depo', 'giris'].includes(GROUP_TO_DEFAULT_DEPOT[grp])) return GROUP_TO_DEFAULT_DEPOT[grp];
      if (role && ROLE_TO_DEFAULT_DEPOT[role] && !['depo', 'giris'].includes(ROLE_TO_DEFAULT_DEPOT[role])) return ROLE_TO_DEFAULT_DEPOT[role];
      if (inferred) return inferred;
    }
    return explicit;
  }
  if (grp && GROUP_TO_DEFAULT_DEPOT[grp] && !['depo', 'giris'].includes(GROUP_TO_DEFAULT_DEPOT[grp])) return GROUP_TO_DEFAULT_DEPOT[grp];
  if (role && ROLE_TO_DEFAULT_DEPOT[role] && !['depo', 'giris'].includes(ROLE_TO_DEFAULT_DEPOT[role])) return ROLE_TO_DEFAULT_DEPOT[role];
  if (inferred) return inferred;
  if (grp && GROUP_TO_DEFAULT_DEPOT[grp]) return GROUP_TO_DEFAULT_DEPOT[grp];
  if (role && ROLE_TO_DEFAULT_DEPOT[role]) return ROLE_TO_DEFAULT_DEPOT[role];
  return 'depo';
}

const ALLOWED_STATION_TARGETS = {
  giris: ['kesim', 'dikim', 'baski', 'nakis', 'utu', 'depo'],
  kesim: ['dikim', 'baski', 'nakis', 'utu', 'depo'],
  dikim: ['baski', 'nakis', 'utu', 'depo'],
  baski: ['dikim', 'nakis', 'utu', 'depo'],
  nakis: ['dikim', 'baski', 'utu', 'depo'],
  utu:   ['depo'],
  depo:  ['utu']
};

const MAX_MINOR = 9_000_000_000_000_000n;
const MAX_MILLS = 9_000_000_000_000n;

class DomainError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

function assert(cond, code, msg) {
  if (!cond) throw new DomainError(code, msg);
}

function plainString(x, max = 160, allowEmpty = false) {
  assert(typeof x === 'string' || typeof x === 'number', 'TYPE', 'Metin alanı geçersiz.');
  const s = String(x).trim();
  if (allowEmpty && s.length === 0) return '';
  assert(s.length > 0 && s.length <= max, 'LENGTH', `Metin 1-${max} karakter olmalı.`);
  return s;
}

function uniqueId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{4,100}$/.test(id);
}

function normalizeDecimalInput(raw, scale) {
  let s = String(raw ?? '').trim().replace(/[₺%]/g, '').replace(/\bTL\b/gi, '').replace(/\s+/g, '');
  if (!s) return s;
  if (/^\d{1,3}(?:\.\d{3})+\.\d{1,2}$/.test(s)) {
    const lastDot = s.lastIndexOf('.');
    s = s.slice(0, lastDot).replace(/\./g, '') + ',' + s.slice(lastDot + 1);
  } else if (s.includes(',') && s.includes('.')) {
    const lastComma = s.lastIndexOf(',');
    const beforeComma = s.slice(0, lastComma).replace(/\./g, '');
    const afterComma = s.slice(lastComma + 1);
    s = `${beforeComma},${afterComma}`;
  } else if (!s.includes(',') && /^\d+\.\d+$/.test(s)) {
    const [intPart, fracPart] = s.split('.');
    const looksThousands = scale === 2 && intPart !== '0' && intPart.length <= 3 && fracPart.length === 3;
    if (!looksThousands && fracPart.length <= scale) {
      s = `${intPart},${fracPart}`;
    }
  }
  return s;
}

function decimalTr(value, scale, maxValue) {
  assert(typeof value === 'string' || typeof value === 'number', 'NUMBER', 'Sayısal değer gerekli.');
  const s = normalizeDecimalInput(value, scale);
  assert(/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(s), 'NUMBER', 'Geçerli bir sayı girin (Örn: 250 veya 1.250,50).');
  const split = s.split(',');
  assert(split.length <= 2 && (!split[1] || split[1].length <= scale), 'PRECISION', `En fazla ${scale} ondalık basamak girilebilir.`);
  const whole = split[0].replaceAll('.', '');
  const frac = (split[1] || '').padEnd(scale, '0');
  const out = BigInt(whole) * (10n ** BigInt(scale)) + BigInt(frac || '0');
  assert(out <= maxValue, 'RANGE', 'Tutar veya miktar izin verilen üst sınırı aşıyor.');
  return out;
}

function parseMoney(s) {
  const v = decimalTr(s, 2, MAX_MINOR);
  assert(v > 0n, 'PRICE', 'Tutar sıfırdan büyük olmalı.');
  return v.toString();
}

function parseMoneyAllowZero(s) {
  if (s === undefined || s === null || String(s).trim() === '') return '0';
  return decimalTr(String(s), 2, MAX_MINOR).toString();
}

function parseQuantity(s) {
  const v = decimalTr(s, 3, MAX_MILLS);
  assert(v > 0n, 'QTY', 'Miktar sıfırdan büyük olmalı.');
  return v.toString();
}

function parseQtyAllowZero(s) {
  if (s === undefined || s === null || String(s).trim() === '') return '0';
  return decimalTr(String(s), 3, MAX_MILLS).toString();
}

function parseSignedIntStr(s) {
  const raw = String(s ?? '0').trim().replace(/\s+/g, '');
  if (!raw) return '0';
  const m = /^([+-]?)(\d+)$/.exec(raw);
  if (!m) return '0';
  const sign = m[1] === '-' ? -1n : 1n;
  return (sign * BigInt(m[2]) * 1000n).toString();
}

const TR_INT_FMT = new Intl.NumberFormat('tr-TR', { useGrouping: true });

function formatGroupedNonNegBigInt(n) {
  return n < 1000n ? n.toString() : TR_INT_FMT.format(n);
}

function formatMoney(s) {
  const v = BigInt(s || '0');
  const neg = v < 0n ? '-' : '';
  const a = v < 0n ? -v : v;
  const cents = a % 100n;
  const centsStr = cents < 10n ? '0' + cents.toString() : cents.toString();
  return neg + formatGroupedNonNegBigInt(a / 100n) + ',' + centsStr + ' ₺';
}

function formatMoneyPlain(s) {
  const v = BigInt(s || '0');
  const neg = v < 0n ? '-' : '';
  const a = v < 0n ? -v : v;
  const cents = a % 100n;
  const centsStr = cents < 10n ? '0' + cents.toString() : cents.toString();
  return neg + formatGroupedNonNegBigInt(a / 100n) + ',' + centsStr;
}

function formatQty(s) {
  const v = BigInt(s || '0');
  const neg = v < 0n ? '-' : '';
  const a = v < 0n ? -v : v;
  const main = a / 1000n;
  const rem = a % 1000n;
  if (rem === 0n) return neg + formatGroupedNonNegBigInt(main);
  const frac = rem.toString().padStart(3, '0').replace(/0+$/, '');
  return neg + formatGroupedNonNegBigInt(main) + ',' + frac;
}

function mulRoundHalfAway(x, y, div) {
  const a = BigInt(x) * BigInt(y);
  return ((a + div / 2n) / div).toString();
}

function lineAmount(quantityMills, unitPriceMinor) {
  const v = BigInt(mulRoundHalfAway(quantityMills, unitPriceMinor, 1000n));
  assert(v <= MAX_MINOR, 'RANGE', 'Hesaplanan tutar işlem üst sınırını aşıyor.');
  return v.toString();
}

function makeDefaultBarcode(sku = 'BRZ101') {
  let digits = '869';
  for (let i = 0; i < sku.length && digits.length < 12; i++) {
    digits += String(sku.charCodeAt(i) % 10);
  }
  return digits.padEnd(13, '7').slice(0, 13);
}

function defaultGeneralDefs() {
  return {
    groups: ['ALT', 'ÜST', 'TAKIM', 'ÜRETİM', 'BEBEK', 'AKSESUAR'],
    units: ['ADET', 'KG', 'PAKET', 'TAKIM', 'METRE', 'TOP'],
    seasons: ['2026-YAZ', '2026-KIŞ', '2026-BAHAR', 'DÖRT MEVSİM'],
    branches: ['1 · KESİM DEPO (Merkez Kesimhane)', '2 · MAĞAZA DEPO (Merkez Satış & Sevk)', '3 · FASON DEPO (Dış Fason Atölyeler)'],
    currencies: ['TRY · 1,0000', 'USD · 36,5000', 'EUR · 39,8000', 'GBP · 46,2000'],
    vatWithholding: ['Tevkifatsız (0/10)', 'Fason Tekstil Dikim/Ütü (7/10)', 'Fason Baskı/Nakış (7/10)', 'Kargo/Taşımacılık (2/10)'],
    cargoFirms: ['Yurtiçi Kargo', 'Aras Kargo', 'Trendyol Express', 'HepsiJet', 'MNG Kargo'],
    paymentTypes: ['Nakit Kasa', 'Sanal POS / Kredi Kartı', 'Banka Havale / EFT', 'Açık Hesap (Vadeli)', 'Çek / Senet'],
    returnReasons: ['Beden / Yaş Değişimi', 'Kalıp Uyumsuzluğu', 'Baskı / Dikim Hatası', 'Kargo Hasarı'],
    cancelReasons: ['Müşteri Talebiyle İptal', 'Termin / Stok Uyuşmazlığı', 'Fiyat / Vade Revizyonu']
  };
}

function defaultMrpDefs() {
  return {
    factories: ['FAB-01 · Brizz Kids Merkez İmalat & Kesimhane (İzmir)', 'FAB-02 · Brizz Kids Toptan & E-Ticaret Paketleme Tesisi'],
    workshops: ['ATL-01 · Merkez Pastal & Motorlu Kesimhane (İç)', 'ATL-02 · Özlem Dikim & Overlok Atölyesi (Dış Fason)', 'ATL-03 · Ege Serigrafi & Su Bazlı Baskı (Dış Fason)', 'ATL-04 · Yıldız Bilgisayarlı Nakış Atölyesi (Dış Fason)', 'ATL-05 · Merkez Buharlı Ütü, Kalite Kontrol & Paket (İç)'],
    machines: ['MKN-01 · Otomatik Pastal Serim & Dik Bıçak Kesim', 'MKN-02 · 4 İplik Overlok Grubu (Juki/Pegasus)', 'MKN-03 · Etek/Kol Reçme & Reçme Biye Makinesi', 'MKN-04 · Bilgisayarlı Düz Dikiş & Çift İğne', 'MKN-05 · 12 Kafa Tajima Nakış & Ahtapot Baskı', 'MKN-06 · Sanayi Paskara Ütü & Buhar Kazanı'],
    processes: ['PRS-01 · Kumaş Top/Kazan Giriş & Dinlendirme', 'PRS-02 · Pastal Planlama & Kesim (KESİM DEPO)', 'PRS-03 · Tasnif, Metraj & Dış Fason Dikim (FASON DEPO)', 'PRS-04 · Parça Baskı / Taş / Nakış İşlemi (FASON DEPO)', 'PRS-05 · İlik, Çıtçıt, Kordon & Aksesuar Çakım', 'PRS-06 · Son Ütü, Ölçü Kalite Kontrol & Asorti Paket', 'PRS-07 · Barkodlama & Mağaza Depoya Giriş (MAĞAZA DEPO)'],
    patterns: ['KLP-1029 · Alt Üç İplik 8-16 Yaş Garson Kalıp (Seri 5)', 'KLP-2057 · Üç İplik 6-10 Yaş Eşofman Kalıbı', 'KLP-7006 · Alt 8-16 Yaş Rahat Kesim Kalıp', 'KLP-BRZ201 · 30/1 Süprem Basic Çocuk Tişört Kalıbı (2-8 Yaş)', 'KLP-BRZ202 · 3 İplik Kapüşonlu Sweatshirt Kalıbı (8-13 Yaş)'],
    qcUnits: ['KKB-01 · Kesim Öncesi Kumaş Gramaj & Çekmezlik Birimi', 'KKB-02 · Fason Dönüş Bandı %100 Ölçü & Dikiş Kontrol', 'KKB-03 · Ütü Sonrası Leke, İplik Temizleme & Metal Dedektör'],
    qcChecks: ['KKT-01 · En/Boy Çekme Testi (+/- %3 Tolerans)', 'KKT-02 · Ağ, Bel ve Yan Dikiş Patlama Kontrolü', 'KKT-03 · Baskı Yıkama Haslığı & Nakış Tela Kontrolü', 'KKT-04 · Asorti / Kavala Beden Dağılım Doğrulaması'],
    laborRates: ['ISC-01 · Pastal & Kesim İşçiliği: 5,50 TL/Adet', 'ISC-02 · 30/1 Tişört Fason Dikim: 25,00 TL/Adet', 'ISC-03 · 3 İplik Eşofman/Sweat Fason Dikim: 34,00 TL/Adet', 'ISC-04 · Parça Baskı / Nakış İşçiliği: 12,00 TL/Adet', 'ISC-05 · Son Ütü, Kalite & Poşetleme: 9,00 TL/Adet'],
    quarantineReasons: ['KRN-01 · Fason Dikiş / Overlok Kaçığı (Tamirlik)', 'KRN-02 · Baskı Kayması veya Nakış İplik Kopuğu', 'KRN-03 · Kumaş Abrajı / Boya Kazan Ton Farkı', 'KRN-04 · Yağ / Makine Lekesi (Leke Çıkarmaya Sevk)', 'KRN-05 · Kalıp / Beden Ölçü Tolerans Dışı (2. Kalite)'],
    terminals: ['TRM-01 · Kesimhane Barkod & İş Emri Terminali', 'TRM-02 · Fason Kabul / Kalite Kontrol El Terminali', 'TRM-03 · Mağaza Depo Sevkiyat & Xprinter 80mm İstasyonu']
  };
}

function defaultErpUsers() {
  return [
    { id: 'usr_esila', username: 'ESİLA_SU', code: 'ESİLA_SU', fullName: 'Esila Su (Brizz Kids Ana Kullanıcı)', role: 'YÖNETİCİ (TAM YETKİ)', roleName: 'YÖNETİCİ (TAM YETKİ)', branch: '2 · MAĞAZA DEPO (Merkez Satış & Sevk)', canSeeCost: true, canDelete: true, perms: 'Kartlar, Stok, MRP Üretim, Fason Takip, Cari, E-Fatura, Kasa, Raporlar', active: true },
    { id: 'usr_admin', username: 'ADM-01', code: 'ADM-01', fullName: 'Sistem Yöneticisi (Patron)', role: 'YÖNETİCİ (TAM YETKİ)', roleName: 'YÖNETİCİ (TAM YETKİ)', branch: '1 · KESİM DEPO (Merkez Kesimhane)', canSeeCost: true, canDelete: true, perms: 'Kartlar, İşlemler, Finans, E-Dönüşüm, Yönetici Konsolu, Yedekleme', active: true },
    { id: 'usr_muh', username: 'MUH-02', code: 'MUH-02', fullName: 'Ön Muhasebe & E-Fatura', role: 'MUHASEBE & FİNANS', roleName: 'MUHASEBE & FİNANS', branch: '2 · MAĞAZA DEPO (Merkez Satış & Sevk)', canSeeCost: true, canDelete: false, perms: 'Cari, Fatura, E-Dönüşüm, Çek/Senet, Kasa, Banka, Raporlar', active: true },
    { id: 'usr_etc', username: 'ETC-03', code: 'ETC-03', fullName: 'E-Ticaret & Pazaryeri Operasyon', role: 'E-TİCARET OPERASYON', roleName: 'E-TİCARET OPERASYON', branch: '2 · MAĞAZA DEPO (Merkez Satış & Sevk)', canSeeCost: false, canDelete: false, perms: '8 Kanal E-Ticaret, Pazaryeri CSV Aktarım, Stok Rezerve, Resimli Teklif, Sevk', active: true },
    { id: 'usr_urt', username: 'URT-04', code: 'URT-04', fullName: 'Atölye & Fason Planlama Şefi', role: 'ÜRETİM & FASON', roleName: 'ÜRETİM & FASON', branch: '3 · FASON DEPO (Dış Fason Atölyeler)', canSeeCost: false, canDelete: false, perms: 'MRP İş Emirleri, Fason Zimmet, 7 İstasyon Hattı, Fire & Karantina', active: true },
    { id: 'usr_depo', username: 'DEPO-05', code: 'DEPO-05', fullName: 'Mağaza & Sevkiyat Depo Sorumlusu', role: 'DEPO & SEVKİYAT', roleName: 'DEPO & SEVKİYAT', branch: '2 · MAĞAZA DEPO (Merkez Satış & Sevk)', canSeeCost: false, canDelete: false, perms: 'Stok Girişi, İstasyon Sevk, Cari Dağıtım, 80mm Fiş & Barkod', active: true }
  ];
}

function defaultMandatoryFields() {
  return {
    stockSku: true,
    stockName: true,
    stockGroup: true,
    stockPricePositive: false,
    stockAltName: false,
    stockBarcode: false,
    partyPhone: false,
    partyCity: false
  };
}

function defaultUiConfig() {
  return {
    hiddenApps: [],
    hiddenMenus: [],
    hiddenSections: [],
    hiddenShortcuts: [],
    hiddenStockTabs: [],
    hiddenCariTabs: [],
    hiddenKartlarModules: [],
    hiddenFields: []
  };
}

function defaultStockBooks() {
  return [
    { id: 'book_imalat', name: 'Üretim / İmalat' }
  ];
}

function defaultEcomChannels() {
  return [
    { id: 'ch_b2c', code: 'SITE-B2C', name: 'BrizzKids B2C Online Mağaza', kind: 'SITE', syncMinutes: 5, depot: 'depo', priceList: 'PERAKENDE_B2C', commissionPct: '2,20', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null },
    { id: 'ch_b2b', code: 'SITE-B2B', name: 'BrizzKids B2B Bayi & Asorti Portalı', kind: 'B2B', syncMinutes: 5, depot: 'depo', priceList: 'BAYI_B2B', commissionPct: '0,00', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null },
    { id: 'ch_exp', code: 'SITE-EXP', name: 'BrizzKids İhracat / Opencart Vitrin', kind: 'SITE', syncMinutes: 15, depot: 'depo', priceList: 'BAYI_B2B', commissionPct: '1,50', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null },
    { id: 'ch_ty',  code: 'PZR-TY',   name: 'Trendyol Pazaryeri Mağazası', kind: 'PAZARYERI', syncMinutes: 5, depot: 'depo', priceList: 'ETICARET_OZEL', commissionPct: '18,00', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null },
    { id: 'ch_hb',  code: 'PZR-HB',   name: 'Hepsiburada Pazaryeri Mağazası', kind: 'PAZARYERI', syncMinutes: 10, depot: 'depo', priceList: 'ETICARET_OZEL', commissionPct: '17,50', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null },
    { id: 'ch_n11', code: 'PZR-N11',  name: 'N11 Pazaryeri Mağazası', kind: 'PAZARYERI', syncMinutes: 15, depot: 'depo', priceList: 'ETICARET_OZEL', commissionPct: '16,00', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null },
    { id: 'ch_ptt', code: 'PZR-PTT',  name: 'ePttAVM Pazaryeri Mağazası', kind: 'PAZARYERI', syncMinutes: 15, depot: 'depo', priceList: 'ETICARET_OZEL', commissionPct: '12,00', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null },
    { id: 'ch_pzr', code: 'PZR-PZR',  name: 'Pazarama Pazaryeri Mağazası', kind: 'PAZARYERI', syncMinutes: 30, depot: 'depo', priceList: 'ETICARET_OZEL', commissionPct: '10,00', partyId: '', expenseCardId: '', active: true, syncedCount: 0, lastSyncAt: null }
  ];
}

function defaultProdRows() {
  return [
    { stage: 'Kumaş', itemName: '', qty: '', unit: 'Kg', unitPrice: '', note: '' },
    { stage: 'Ribana', itemName: '', qty: '', unit: 'Kg', unitPrice: '', note: '' },
    { stage: 'Kesim', itemName: '', qty: '', unit: 'Adet', unitPrice: '', note: '' },
    { stage: 'Baskı', itemName: '', qty: '', unit: 'Adet', unitPrice: '', note: '' },
    { stage: 'Dikim', itemName: '', qty: '', unit: 'Adet', unitPrice: '', note: '' },
    { stage: 'Ütü',   itemName: '', qty: '', unit: 'Adet', unitPrice: '', note: '' }
  ];
}

function normalizeErpCard(raw = {}, prev = {}, sku = 'BRZ-101') {
  const c = { ...prev, ...(raw || {}) };
  const s = (v, fb = '', max = 120) => plainString(String(v ?? fb), max, true);
  const extraBarcodes = Array.isArray(c.extraBarcodes)
    ? c.extraBarcodes.slice(0, 80).map(b => ({
        size: s(b?.size, 'ADET', 32),
        color: s(b?.color, '', 40),
        barcode: s(b?.barcode, '', 40),
        factor: s(b?.factor, '1', 16),
        price: s(b?.price, '0,00', 24),
        kind: s(b?.kind, 'EAN-13', 24),
        note: s(b?.note, '', 60)
      })).filter(b => b.barcode)
    : (prev.extraBarcodes || []);
  const techSpecs = Array.isArray(c.techSpecs)
    ? c.techSpecs.slice(0, 50).map(t => ({
        group: s(t?.group, 'Genel', 40),
        key: s(t?.key, '', 60),
        val: s(t?.val, '', 120)
      })).filter(t => t.key)
    : (prev.techSpecs || []);
  const altStocks = Array.isArray(c.altStocks)
    ? c.altStocks.slice(0, 25).map(a => ({
        productId: s(a?.productId, '', 60),
        code: s(a?.code, '', 40),
        name: s(a?.name, '', 120),
        note: s(a?.note, '', 120)
      })).filter(a => a.code || a.productId)
    : (prev.altStocks || []);
  const colors = Array.isArray(c.colors)
    ? [...new Set(c.colors.slice(0, 30).map(cl => plainString(String(cl), 40, true)).filter(Boolean))]
    : (prev.colors || []);
  const prevProdRows = Array.isArray(prev.prodRows) && prev.prodRows.length ? prev.prodRows : defaultProdRows();
  const prodRows = Array.isArray(c.prodRows) && c.prodRows.length
    ? c.prodRows.slice(0, 60).map((r, idx) => {
        const fallbackStage = ['Kumaş', 'Kesim', 'Baskı', 'Dikim', 'Ütü'][idx] || 'Hammadde';
        const stage = s(r?.stage, prevProdRows[idx]?.stage || fallbackStage, 40) || fallbackStage;
        const defUnit = stage.toLocaleLowerCase('tr-TR').includes('kumaş') ? 'Kg' : 'Adet';
        return {
          stage,
          itemName: s(r?.itemName, '', 120),
          qty: s(r?.qty, '', 24),
          unit: s(r?.unit, defUnit, 20) || defUnit,
          unitPrice: r?.unitPrice !== undefined ? s(r.unitPrice, '', 24) : (prevProdRows[idx]?.unitPrice || ''),
          note: s(r?.note, '', 120)
        };
      })
    : prevProdRows.map(r => ({ ...r }));

  return {
    // 1. Genel Tanımlar & Kategori Bilgileri
    stockType: s(c.stockType, prev.stockType || 'MALZEME', 30),
    batchCode: s(c.batchCode, prev.batchCode || '', 50),
    groupCode: s(c.groupCode, prev.groupCode || '', 24).toLocaleUpperCase('tr-TR'),
    defaultDepot: STATIONS.includes(String(c.defaultDepot || '').trim()) ? String(c.defaultDepot).trim() : (STATIONS.includes(String(prev.defaultDepot || '').trim()) ? String(prev.defaultDepot).trim() : 'giris'),
    groupName: s(c.groupName, prev.groupName || '', 60),
    season: s(c.season, prev.season || '', 40),
    cat4: s(c.cat4, prev.cat4 || '', 40),
    cat5: s(c.cat5, prev.cat5 || '', 40),
    brand: s(c.brand, prev.brand || '', 50),
    attributeCode: s(c.attributeCode, prev.attributeCode || '', 50),
    unit: s(c.unit, prev.unit || 'ADET', 20).toLocaleUpperCase('tr-TR') || 'ADET',
    buyVatRate: s(c.buyVatRate, prev.buyVatRate || '', 10),
    vatRate: s(c.vatRate, prev.vatRate || '', 10),
    oivRate: s(c.oivRate, prev.oivRate || '0', 10),
    pointsPct: s(c.pointsPct, prev.pointsPct || '0', 10),
    optionDays: s(c.optionDays, prev.optionDays || '0', 10),
    posDeptCode: s(c.posDeptCode, prev.posDeptCode || '', 24),
    scalePlu: s(c.scalePlu, prev.scalePlu || '', 24),
    origin: s(c.origin, prev.origin || '', 40),
    // 2. Fiyat (Stok Kart Fiyatları, Fiyat Politikası, Maliyetler, Özel Fiyat 1-6, E-Ticaret, Döviz)
    costPriceMinor: c.costPrice !== undefined ? parseMoneyAllowZero(c.costPrice) : (prev.costPriceMinor || '0'),
    usdPriceMinor: c.usdPrice !== undefined ? parseMoneyAllowZero(c.usdPrice) : (prev.usdPriceMinor || '0'),
    eurPriceMinor: c.eurPrice !== undefined ? parseMoneyAllowZero(c.eurPrice) : (prev.eurPriceMinor || '0'),
    retailPriceMinor: c.retailPrice !== undefined ? parseMoneyAllowZero(c.retailPrice) : (prev.retailPriceMinor || '0'),
    b2bPriceMinor: c.b2bPrice !== undefined ? parseMoneyAllowZero(c.b2bPrice) : (prev.b2bPriceMinor || '0'),
    ecomPriceMinor: c.ecomPrice !== undefined ? parseMoneyAllowZero(c.ecomPrice) : (prev.ecomPriceMinor || '0'),
    fasonPriceMinor: c.fasonPrice !== undefined ? parseMoneyAllowZero(c.fasonPrice) : (prev.fasonPriceMinor || '0'),
    specialPrice3: s(c.specialPrice3, prev.specialPrice3 || '0,00', 24),
    specialPrice4: s(c.specialPrice4, prev.specialPrice4 || '0,00', 24),
    specialPrice5: s(c.specialPrice5, prev.specialPrice5 || '0,00', 24),
    minSalePrice: s(c.minSalePrice, prev.minSalePrice || '0,00', 24),
    intWholesalePrice: s(c.intWholesalePrice, prev.intWholesalePrice || '0,00', 24),
    currency: s(c.currency, prev.currency || 'TRY', 10),
    buyCurrency: s(c.buyCurrency, prev.buyCurrency || 'TRY', 10),
    vatIncluded: s(c.vatIncluded, prev.vatIncluded || 'H', 6),
    salesPricePolicy: s(c.salesPricePolicy, prev.salesPricePolicy || '(0)Kart Satış fiyatı', 48),
    buyPricePolicy: s(c.buyPricePolicy, prev.buyPricePolicy || '(1)Kart Alış fiyatı', 48),
    priceMultiplierPct: s(c.priceMultiplierPct, prev.priceMultiplierPct || '0', 12),
    posPriceChangeable: s(c.posPriceChangeable, prev.posPriceChangeable || 'EVET', 24),
    fifoCost: s(c.fifoCost, prev.fifoCost || '0,00', 24),
    movingAvgCost: s(c.movingAvgCost, prev.movingAvgCost || '0,00', 24),
    avgCost: s(c.avgCost, prev.avgCost || '0,00', 24),
    prodCost: s(c.prodCost, prev.prodCost || '0,00', 24),
    usdRate: s(c.usdRate, prev.usdRate || '36,50', 16),
    eurRate: s(c.eurRate, prev.eurRate || '39,80', 16),
    // 3. Alış / Satış
    buyDiscountPct: s(c.buyDiscountPct, prev.buyDiscountPct || '0', 12),
    sellDiscountPct: s(c.sellDiscountPct, prev.sellDiscountPct || '0', 12),
    b2bDiscountPct: s(c.b2bDiscountPct, prev.b2bDiscountPct || '8', 12),
    minOrderQty: s(c.minOrderQty, prev.minOrderQty || '20', 16),
    leadDays: s(c.leadDays, prev.leadDays || '7', 12),
    salesStatus: s(c.salesStatus, prev.salesStatus || 'AKTİF', 20),
    flowPeriod: s(c.flowPeriod, prev.flowPeriod || 'aylar', 16),
    // 5-6. Barkod Basımı & Barkodlar
    barcodeChoice: s(c.barcodeChoice, prev.barcodeChoice || 'main', 20),
    labelTemplate: s(c.labelTemplate, prev.labelTemplate || 'ASKI_YIKAMA_80MM', 40),
    labelPrintQty: s(c.labelPrintQty, prev.labelPrintQty || '1', 10),
    copyCount: s(c.copyCount, prev.copyCount || '1', 10),
    printDepot: s(c.printDepot, prev.printDepot || 'depo', 20),
    mainBarcode: s(c.mainBarcode, prev.mainBarcode || makeDefaultBarcode(sku), 40),
    unit1Name: s(c.unit1Name, prev.unit1Name || 'PAKET', 24),
    unit1Factor: s(c.unit1Factor, prev.unit1Factor || '8', 12),
    unit1Barcode: s(c.unit1Barcode, prev.unit1Barcode || '', 40),
    unit2Name: s(c.unit2Name, prev.unit2Name || 'KOLİ', 24),
    unit2Factor: s(c.unit2Factor, prev.unit2Factor || '40', 12),
    unit2Barcode: s(c.unit2Barcode, prev.unit2Barcode || '', 40),
    extraBarcodes,
    // 7. Muhasebe Kodları
    accBuy: s(c.accBuy, prev.accBuy || '150.01.001', 32),
    accSell: s(c.accSell, prev.accSell || '600.01.001', 32),
    accReturn: s(c.accReturn, prev.accReturn || '610.01.001', 32),
    accSalesDisc: s(c.accSalesDisc, prev.accSalesDisc || '611.01.001', 32),
    accCost: s(c.accCost, prev.accCost || '710.01.001', 32),
    accExport: s(c.accExport, prev.accExport || '601.01.001', 32),
    // 8. Değerler (Seviyeler & Fiziksel)
    maxStock: s(c.maxStock, prev.maxStock || '500', 20),
    abcCode: s(c.abcCode, prev.abcCode || 'A', 10),
    fabricGsm: s(c.fabricGsm, prev.fabricGsm || '190', 20),
    netWeightGr: s(c.netWeightGr, prev.netWeightGr || '165', 20),
    packQty: s(c.packQty, prev.packQty || '40', 20),
    desi: s(c.desi, prev.desi || '12', 20),
    // 9. Diğer & E-Ticaret & Pazaryeri Alanları (Ölçüler + Bilgi 1-10 + Bilgi 20 Sanal Envanter)
    widthCm: s(c.widthCm, prev.widthCm || '32', 16),
    lengthCm: s(c.lengthCm, prev.lengthCm || '44', 16),
    depthCm: s(c.depthCm, prev.depthCm || '2', 16),
    weightKg: s(c.weightKg, prev.weightKg || '0,165', 16),
    colorCode: s(c.colorCode, prev.colorCode || 'RNK-01', 24),
    warrantyMonths: s(c.warrantyMonths, prev.warrantyMonths || '0', 12),
    extraProdCost: s(c.extraProdCost, prev.extraProdCost || '0,00', 20),
    procureDays: s(c.procureDays, prev.procureDays || '5', 12),
    prodStatus: s(c.prodStatus, prev.prodStatus || 'ÜRETİMDE', 30),
    info1: s(c.info1, prev.info1 || '', 60),
    info2: s(c.info2, prev.info2 || '', 60),
    info3: s(c.info3, prev.info3 || '', 60),
    info4: s(c.info4, prev.info4 || '', 60),
    info5: s(c.info5, prev.info5 || '', 60),
    info6: s(c.info6, prev.info6 || '', 60),
    info7: s(c.info7, prev.info7 || '', 60),
    info8: s(c.info8, prev.info8 || '', 60),
    info9: s(c.info9, prev.info9 || '', 60),
    info10: s(c.info10, prev.info10 || '', 60),
    cpaCode: s(c.cpaCode, prev.cpaCode || '14.14.30', 30),
    otvCode: s(c.otvCode, prev.otvCode || '', 30),
    specialCode1: s(c.specialCode1, prev.specialCode1 || 'BRZ-OZEL-1', 40),
    specialCode2: s(c.specialCode2, prev.specialCode2 || '', 40),
    shelfCode: s(c.shelfCode, prev.shelfCode || 'A-Blok Raf-01', 40),
    bilgi20VirtualQty: s(c.bilgi20VirtualQty, prev.bilgi20VirtualQty || '0', 16),
    ecomEnabled: s(c.ecomEnabled, prev.ecomEnabled || 'EVET', 12),
    ecomTitle: s(c.ecomTitle, prev.ecomTitle || '', 140),
    ecomCategory: s(c.ecomCategory, prev.ecomCategory || 'Çocuk Giyim > Üst & Takım', 90),
    lastSyncedAt: s(c.lastSyncedAt, prev.lastSyncedAt || '', 40),
    cardNote: s(c.cardNote, prev.cardNote || '', 240),
    // 10. Alıcılar / Satıcılar
    defaultBuyerPartyId: s(c.defaultBuyerPartyId, prev.defaultBuyerPartyId || '', 60),
    defaultFasonPartyId: s(c.defaultFasonPartyId, prev.defaultFasonPartyId || '', 60),
    // 11. Alternatif Stok
    altProductId: s(c.altProductId, prev.altProductId || '', 60),
    altStockCode: s(c.altStockCode, prev.altStockCode || '', 40),
    altNote: s(c.altNote, prev.altNote || '', 120),
    altStocks,
    // 12. Renk / Beden / Kavala (Tali Stok & Asorti Bayrakları)
    usesColor: c.usesColor !== undefined ? Boolean(c.usesColor) : (prev.usesColor ?? true),
    usesSize: c.usesSize !== undefined ? Boolean(c.usesSize) : (prev.usesSize ?? true),
    usesKavala: c.usesKavala !== undefined ? Boolean(c.usesKavala) : (prev.usesKavala ?? true),
    colors,
    kavalaRule: s(c.kavalaRule, prev.kavalaRule || '1-1-2-2-1-1 (8\'li Asorti)', 60),
    // 13. Seri/Lot Bilgisi
    lotPrefix: s(c.lotPrefix, prev.lotPrefix || 'LOT-2026', 40),
    rollNo: s(c.rollNo, prev.rollNo || '', 40),
    dyeLotNo: s(c.dyeLotNo, prev.dyeLotNo || '', 40),
    cuttingCode: s(c.cuttingCode, prev.cuttingCode || '', 40),
    // 14. Teknik Özellikler + Excel 2 Sütun Özellik Tablosu
    fabricType: s(c.fabricType, prev.fabricType || '%100 Pamuk Örme', 80),
    fitType: s(c.fitType, prev.fitType || 'Regular Çocuk Kalıp', 50),
    washCare: s(c.washCare, prev.washCare || '30°C Ters Yıkama · Ağartıcı Kullanılmaz', 120),
    shrinkagePct: s(c.shrinkagePct, prev.shrinkagePct || '3', 12),
    techSpecs,
    // 16. Doküman Takibi
    techSheetNo: s(c.techSheetNo, prev.techSheetNo || '', 50),
    patternFile: s(c.patternFile, prev.patternFile || '', 80),
    docApproval: s(c.docApproval, prev.docApproval || 'ONAYLANDI', 30),
    docNote: s(c.docNote, prev.docNote || '', 160),
    // 17. Tedarikçiler
    supplierPartyId: s(c.supplierPartyId, prev.supplierPartyId || '', 60),
    supplierName: s(c.supplierName, prev.supplierName || '', 100),
    supplierSku: s(c.supplierSku, prev.supplierSku || '', 50),
    supplierLeadDays: s(c.supplierLeadDays, prev.supplierLeadDays || '5', 12),
    // 18. Üretim (Kumaş -> Kesim -> Baskı -> Dikim -> Ütü Açık Satırlar)
    prodRows,
    batchOutputQty: s(c.batchOutputQty, prev.batchOutputQty || '', 24),
    totalBatchCost: s(c.totalBatchCost, prev.totalBatchCost || '0,00', 24),
    fabricUsageGr: s(c.fabricUsageGr, prev.fabricUsageGr || '250', 20),
    prodNote: s(c.prodNote, prev.prodNote || '', 200),
    percentDir: s(c.percentDir, prev.percentDir || '+', 2) || '+',
    percentVal: s(c.percentVal, prev.percentVal || '', 12),
    stockScope: ['magaza', 'imalat'].includes(String(c.stockScope ?? prev.stockScope ?? '').trim())
      ? String(c.stockScope ?? prev.stockScope).trim()
      : '',
    stockBookId: s(c.stockBookId, prev.stockBookId || '', 60),
    parentMagazaProductId: s(c.parentMagazaProductId, prev.parentMagazaProductId || '', 60),
    clonedFromProductId: s(c.clonedFromProductId, prev.clonedFromProductId || '', 60)
  };
}

function calcBomTotals(materials, operations) {
  let matMinor = 0n;
  const normMats = (materials || []).map((m, i) => {
    const name = plainString(String(m.name || `Malzeme ${i + 1}`), 100);
    const unit = plainString(String(m.unit || 'Kg'), 20);
    const netQtyMills = parseQuantity(String(m.netQty || '1'));
    const wastePctMinor = parseMoneyAllowZero(String(m.wastePct || '0'));
    const unitPriceMinor = parseMoneyAllowZero(String(m.unitPrice || '0'));
    const effQtyMills = (BigInt(netQtyMills) * (10000n + BigInt(wastePctMinor)) + 5000n) / 10000n;
    const costMinor = BigInt(lineAmount(effQtyMills.toString(), unitPriceMinor));
    matMinor += costMinor;
    return {
      name,
      unit,
      netQty: formatQty(netQtyMills),
      netQtyMills,
      wastePct: formatMoneyPlain(wastePctMinor),
      wastePctMinor,
      unitPrice: formatMoneyPlain(unitPriceMinor),
      unitPriceMinor,
      costMinor: costMinor.toString()
    };
  });

  let opMinor = 0n;
  const normOps = (operations || []).map((op, i) => {
    const name = plainString(String(op.name || `Operasyon ${i + 1}`), 100);
    const place = op.place === 'DIS_FASON' ? 'DIS_FASON' : 'IC_ATOLYE';
    const feeMinor = parseMoneyAllowZero(String(op.fee || '0'));
    opMinor += BigInt(feeMinor);
    return { stepNo: i + 1, name, place, fee: formatMoneyPlain(feeMinor), feeMinor };
  });

  return {
    materials: normMats,
    operations: normOps,
    materialCostMinor: matMinor.toString(),
    operationCostMinor: opMinor.toString(),
    totalUnitCostMinor: (matMinor + opMinor).toString()
  };
}

function calcTextileBatchMetrics(prodRows = [], explicitBatchQty = 0, percentAdjust = 0) {
  let totalCost = 0;
  let fabricKg = 0;
  let detectedAdetQty = 0;
  let filledCount = 0;
  let totalQty = 0;

  const toNumSafe = v => {
    if (v === null || v === undefined) return 0;
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const str = String(v).trim().replace(/\s+/g, '');
    if (!str) return 0;
    let clean = str;
    const lastDot = clean.lastIndexOf('.');
    const lastComma = clean.lastIndexOf(',');
    if (lastDot !== -1 && lastComma !== -1) {
      if (lastComma > lastDot) clean = clean.replace(/\./g, '').replace(',', '.');
      else clean = clean.replace(/,/g, '');
    } else if (lastComma !== -1) {
      clean = clean.replace(',', '.');
    }
    const n = parseFloat(clean);
    return Number.isFinite(n) ? n : 0;
  };

  let pctVal = 0;
  let pctDir = '+';
  if (typeof percentAdjust === 'number') {
    pctVal = Math.abs(percentAdjust);
    pctDir = percentAdjust < 0 ? '-' : '+';
  } else if (percentAdjust && typeof percentAdjust === 'object') {
    pctVal = toNumSafe(percentAdjust.pct || percentAdjust.val || percentAdjust.value || 0);
    pctDir = percentAdjust.dir === '-' ? '-' : '+';
  }

  const rows = Array.isArray(prodRows) ? prodRows : [];
  rows.forEach(r => {
    const q = toNumSafe(r?.qty);
    const pr = toNumSafe(r?.unitPrice);
    const lineTot = Math.round(q * pr * 100) / 100;
    const stage = String(r?.stage || '').toLocaleLowerCase('tr-TR');
    const unit = String(r?.unit || 'Adet');

    if (String(r?.itemName || '').trim() || q > 0 || pr > 0) filledCount++;
    if (q > 0) totalQty += q;
    if (lineTot > 0) totalCost += lineTot;

    const isFabric = unit === 'Kg' || unit === 'Metre' || unit === 'Top' || stage.includes('kumaş') || stage.includes('kumas') || stage.includes('ribana') || stage.includes('iplik') || stage.includes('kaşkorse') || stage.includes('garnitür') || stage.includes('astar');
    if (isFabric) {
      if (unit === 'Gr') fabricKg += (q / 1000);
      else fabricKg += q;
    }

    if (unit === 'Adet' && q > 0 && !detectedAdetQty) {
      detectedAdetQty = q;
    }
  });

  const effBatchQty = toNumSafe(explicitBatchQty) > 0 ? toNumSafe(explicitBatchQty) : (detectedAdetQty > 0 ? detectedAdetQty : 0);

  let calcFabricCost = 0;
  let calcFabricCount = 0;
  let calcFasonCost = 0;
  let calcFasonCount = 0;

  const rowShares = rows.map(r => {
    const q = toNumSafe(r?.qty);
    const pr = toNumSafe(r?.unitPrice);
    const stage = String(r?.stage || '').toLocaleLowerCase('tr-TR');
    const unit = String(r?.unit || 'Adet');
    const isFabric = unit === 'Kg' || unit === 'Metre' || unit === 'Top' || stage.includes('kumaş') || stage.includes('kumas') || stage.includes('ribana') || stage.includes('iplik') || stage.includes('kaşkorse') || stage.includes('garnitür') || stage.includes('astar');

    // Fason / İşçilik satırları (Kesim, Baskı, Dikim, Ütü vb.): Kullanıcı miktar girmeyip birim fiyat girdiyse, parti adedi çarpan olarak çalışır ("çarpan parti")
    let effectiveQty = q;
    if (unit === 'Adet' && q <= 0 && pr > 0 && effBatchQty > 0) {
      effectiveQty = effBatchQty;
    }

    const lineTot = Math.round(effectiveQty * pr * 100) / 100;
    let share = 0;
    const isAccessory = stage.includes('aksesuar') || stage.includes('düğme') || stage.includes('dugme') || stage.includes('ilik') || stage.includes('fermuar') || stage.includes('etiket') || stage.includes('kutu') || stage.includes('lastik') || stage.includes('malzeme');
    if (unit === 'Adet') {
      share = (pr > 0 && effectiveQty > 0 && effBatchQty > 0 && effectiveQty !== effBatchQty && isAccessory)
        ? Math.round((lineTot / effBatchQty) * 100) / 100
        : (pr > 0 ? pr : 0);
    } else if (effBatchQty > 0) {
      share = Math.round((lineTot / effBatchQty) * 100) / 100;
    }

    if (isFabric) {
      calcFabricCost += lineTot;
      if (q > 0 || pr > 0 || String(r?.itemName || '').trim()) calcFabricCount++;
    } else {
      calcFasonCost += lineTot;
      if (q > 0 || pr > 0 || String(r?.itemName || '').trim()) calcFasonCount++;
    }

    return { lineTot, share, effectiveQty, isFabric };
  });

  let calcTotalCost = 0;
  let calcTotalQty = 0;
  rowShares.forEach(rs => {
    if (rs.lineTot > 0) calcTotalCost += rs.lineTot;
    if (rs.effectiveQty > 0) calcTotalQty += rs.effectiveQty;
  });
  totalCost = Math.round(calcTotalCost * 100) / 100;
  totalQty = calcTotalQty;

  const fabricCost = Math.round(calcFabricCost * 100) / 100;
  const fasonCost = Math.round(calcFasonCost * 100) / 100;

  const fabricUnitCost = Math.round(rowShares.filter(rs => rs.isFabric).reduce((acc, rs) => acc + (rs.share || 0), 0) * 100) / 100;
  const fasonUnitCost = Math.round(rowShares.filter(rs => !rs.isFabric).reduce((acc, rs) => acc + (rs.share || 0), 0) * 100) / 100;
  const unitCost = Math.round((fabricUnitCost + fasonUnitCost) * 100) / 100;

  // Kademeli / Birikimli (Yürüyen) Birim Maliyet Hesabı: Kumaş payı üzerine her fason işleminin kümülatif eklenmesi
  let runningFabricShare = 0;
  let runningFasonShare = fabricUnitCost;
  rowShares.forEach(rs => {
    if (rs.isFabric) {
      runningFabricShare = Math.round((runningFabricShare + (rs.share || 0)) * 100) / 100;
      rs.cumulativeShare = runningFabricShare;
    } else {
      runningFasonShare = Math.round((runningFasonShare + (rs.share || 0)) * 100) / 100;
      rs.cumulativeShare = runningFasonShare;
    }
  });

  const fabricGramPerPiece = (effBatchQty > 0 && fabricKg > 0) ? ((fabricKg * 1000) / effBatchQty) : 0;
  const fabricKgPerPiece = fabricGramPerPiece / 1000;

  // Yüzdelik (+ / - %) Fire / Marj / İskonto Hesabı
  const adjustRate = (pctDir === '-' ? -1 : 1) * (pctVal / 100);
  const adjustUnitDiff = Math.round(unitCost * adjustRate * 100) / 100;
  const finalUnitCost = Math.max(0, Math.round((unitCost + adjustUnitDiff) * 100) / 100);
  const adjustTotalDiff = Math.round(totalCost * adjustRate * 100) / 100;
  const finalTotalCost = Math.max(0, Math.round((totalCost + adjustTotalDiff) * 100) / 100);

  return {
    filledCount,
    totalCost,
    totalQty,
    fabricKg,
    fabricCost,
    fabricUnitCost,
    fabricCount: calcFabricCount,
    fasonCost,
    fasonUnitCost,
    fasonCount: calcFasonCount,
    detectedAdetQty,
    effBatchQty,
    unitCost,
    cumulativeUnitCost: unitCost,
    cumulativeTotalCost: totalCost,
    pctVal,
    pctDir,
    adjustUnitDiff,
    finalUnitCost,
    adjustTotalDiff,
    finalTotalCost,
    fabricGramPerPiece,
    fabricKgPerPiece,
    rowShares
  };
}

function ensureExtendedCollections(st) {
  if (!st || typeof st !== 'object') return st;
  const arrKeys = [
    'boms', 'fireChecks', 'cashEntries', 'alarms', 'tasks',
    'serviceCards', 'expenseCards', 'bankCards', 'cashCards',
    'staffCards', 'packageCards', 'brandCards', 'ecomOrders', 'quotes',
    'invoices', 'cheques', 'stockOps', 'crmNotes',
    'workOrders', 'quarantineItems', 'purchaseOrders', 'bankLoans',
    'tdhpJournal', 'tdhpPayrolls', 'tdhpFxRevals'
  ];
  for (const k of arrKeys) {
    if (!Array.isArray(st[k])) st[k] = [];
  }
  if (!st.generalDefs || typeof st.generalDefs !== 'object') {
    st.generalDefs = defaultGeneralDefs();
  } else {
    const defG = defaultGeneralDefs();
    for (const gk of Object.keys(defG)) {
      if (!Array.isArray(st.generalDefs[gk])) st.generalDefs[gk] = defG[gk];
    }
  }
  if (!st.mrpDefs || typeof st.mrpDefs !== 'object') {
    st.mrpDefs = defaultMrpDefs();
  } else {
    const defM = defaultMrpDefs();
    for (const mk of Object.keys(defM)) {
      if (!Array.isArray(st.mrpDefs[mk])) st.mrpDefs[mk] = defM[mk];
    }
  }
  if (!st.mandatoryFields || typeof st.mandatoryFields !== 'object') st.mandatoryFields = defaultMandatoryFields();
  if (!st.uiConfig || typeof st.uiConfig !== 'object') {
    st.uiConfig = defaultUiConfig();
  } else {
    const defU = defaultUiConfig();
    for (const uk of Object.keys(defU)) {
      if (!Array.isArray(st.uiConfig[uk])) st.uiConfig[uk] = defU[uk];
    }
  }
  if (!Array.isArray(st.stockBooks)) {
    st.stockBooks = defaultStockBooks();
  }
  if (!Array.isArray(st.ecomChannels) || st.ecomChannels.length === 0) st.ecomChannels = defaultEcomChannels();
  if (!Array.isArray(st.erpUsers) || st.erpUsers.length === 0) st.erpUsers = defaultErpUsers();
  if (!st.deleted_ids || typeof st.deleted_ids !== 'object' || Array.isArray(st.deleted_ids)) st.deleted_ids = {};

  // BrizzKids Fatura & Alacak/Borç Bütünlüğü: Kayıtlı faturalar için receivableMovements / payableMovements eksikse onar
  if (Array.isArray(st.invoices)) {
    for (const inv of st.invoices) {
      const isAlis = (inv.invType || inv.docKind) === 'ALIS_FATURA';
      const isSatis = (inv.invType || inv.docKind || 'SATIS_FATURA') === 'SATIS_FATURA';
      const grandMinor = BigInt(inv.grandMinor || inv.grandTotalMinor || '0');
      if (isSatis && grandMinor > 0n) {
        inv.ledgerSide = 'receivable';
        if (Array.isArray(st.receivableMovements) && !st.receivableMovements.some(r => r.docId === inv.id)) {
          st.receivableMovements.push({
            id: `ari_heal_${inv.id}`,
            docId: inv.id,
            partyId: inv.partyId,
            amountMinor: grandMinor.toString(),
            kind: 'invoice-ar',
            at: inv.at || new Date().toISOString()
          });
        }
      } else if (isAlis && grandMinor > 0n) {
        inv.ledgerSide = 'payable';
        if (Array.isArray(st.payableMovements) && !st.payableMovements.some(p => p.docId === inv.id)) {
          st.payableMovements.push({
            id: `api_heal_${inv.id}`,
            docId: inv.id,
            partyId: inv.partyId,
            amountMinor: grandMinor.toString(),
            kind: 'invoice-ap',
            at: inv.at || new Date().toISOString()
          });
        }
      }
    }
  }

  return st;
}

function newState(instanceId = 'BRIZZKIDS-V10-2026', company = 'BrizzKids Çocuk Giyim & Tekstil') {
  return {
    schemaVersion: SCHEMA_VERSION,
    instanceId,
    company,
    revision: 0,
    userResetClean: false,
    lastBackupAt: null,
    customSizes: [],
    customAttrs: [],
    customColors: [],
    products: [],
    boms: [],
    parties: [],
    lots: [],
    routes: [],
    fireChecks: [],
    dispatches: [],
    stockMovements: [],
    receivableMovements: [],
    payableMovements: [],
    payments: [],
    allocations: [],
    cashMovements: [],
    cashEntries: [],
    alarms: [],
    tasks: [],
    serviceCards: [],
    expenseCards: [],
    bankCards: [],
    cashCards: [],
    staffCards: [],
    packageCards: [],
    brandCards: [],
    generalDefs: defaultGeneralDefs(),
    mrpDefs: defaultMrpDefs(),
    mandatoryFields: defaultMandatoryFields(),
    uiConfig: defaultUiConfig(),
    stockBooks: defaultStockBooks(),
    ecomChannels: defaultEcomChannels(),
    ecomOrders: [],
    quotes: [],
    invoices: [],
    cheques: [],
    stockOps: [],
    crmNotes: [],
    workOrders: [],
    quarantineItems: [],
    purchaseOrders: [],
    bankLoans: [],
    tdhpJournal: [],
    tdhpPayrolls: [],
    tdhpFxRevals: [],
    erpUsers: defaultErpUsers(),
    deleted_ids: {},
    audit: [],
    commands: []
  };
}

const TDHP_ACCOUNTS = {
  '100': '100 · KASA (MERKEZ NAKİT TL)',
  '101': '101 · ALINAN ÇEKLER PORTFÖYÜ',
  '102': '102 · BANKALAR & POS HESAPLARI',
  '120': '120 · ALICILAR (MÜŞTERİ CARİ)',
  '150': '150 · İLK MADDE VE MALZEME (KUMAŞ)',
  '151': '151 · YARI MAMULLER - ÜRETİM',
  '152': '152 · MAMULLER (NİHAİ STOK)',
  '153': '153 · TİCARİ MALLAR ENVANTERİ',
  '191': '191 · İNDİRİLECEK KDV',
  '320': '320 · SATICILAR & FASON ATÖLYELER',
  '335': '335 · PERSONELE BORÇLAR',
  '360': '360 · ÖDENECEK VERGİ VE FONLAR',
  '391': '391 · HESAPLANAN KDV',
  '600': '600 · YURTİÇİ SATIŞLAR',
  '610': '610 · SATIŞTAN İADELER',
  '646': '646 · KAMBİYO KÂRLARI',
  '649': '649 · SAYIM VE TESELLÜM FAZLALARI',
  '656': '656 · KAMBİYO ZARARLARI',
  '659': '659 · SAYIM VE TESELLÜM NOKSANLARI',
  '710': '710 · DİREKT İŞÇİLİK / FASON MALİYETİ',
  '760': '760 · PAZARLAMA & ATÖLYE GİDERLERİ',
  '770': '770 · GENEL YÖNETİM & BORDRO GİDERLERİ'
};

function normalizeTdhpCode(raw) {
  const c = String(raw || '').trim().split(/[\s.]/)[0];
  return c || '100';
}

function postTdhpVoucher(next, { id, date, docId = '', sourceType = 'OTOMATIK', description = '', lines = [] }) {
  if (!Array.isArray(next.tdhpJournal)) next.tdhpJournal = [];
  assert(uniqueId(id), 'TDHP_ID', 'Yevmiye fiş kimliği geçersiz.');
  assert(Array.isArray(lines) && lines.length >= 2, 'TDHP_LINES', 'Yevmiye fişinde en az 2 satır (Borç ve Alacak) olmalıdır.');
  let sumDebit = 0n;
  let sumCredit = 0n;
  const cleanLines = lines.map((ln) => {
    const code = plainString(String(ln.accountCode || ln.code || ''), 24);
    const baseCode = normalizeTdhpCode(code);
    const name = plainString(String(ln.accountName || TDHP_ACCOUNTS[baseCode] || TDHP_ACCOUNTS[code] || `Hesap ${code}`), 100);
    const debitMinor = BigInt(ln.debitMinor !== undefined ? ln.debitMinor : parseMoneyAllowZero(ln.debit || '0'));
    const creditMinor = BigInt(ln.creditMinor !== undefined ? ln.creditMinor : parseMoneyAllowZero(ln.credit || '0'));
    assert(debitMinor >= 0n && creditMinor >= 0n, 'TDHP_NEG', 'Yevmiye satırı negatif tutar içeremez.');
    assert(debitMinor > 0n || creditMinor > 0n, 'TDHP_ZERO_LINE', 'Yevmiye satırında Borç veya Alacak sıfırdan büyük olmalıdır.');
    assert(!(debitMinor > 0n && creditMinor > 0n), 'TDHP_BOTH', 'Aynı yevmiye satırında hem Borç hem Alacak olamaz.');
    sumDebit += debitMinor;
    sumCredit += creditMinor;
    return {
      accountCode: code,
      accountName: name,
      debitMinor: debitMinor.toString(),
      creditMinor: creditMinor.toString()
    };
  });
  assert(sumDebit > 0n && sumDebit === sumCredit, 'TDHP_IMBALANCE', `Yevmiye fişi dengesiz (Borç=${formatMoney(sumDebit.toString())}, Alacak=${formatMoney(sumCredit.toString())}). Çift kayıt kuralı ihlali.`);
  next.tdhpJournal.push({
    id,
    fisNo: `YEV-${String(next.tdhpJournal.length + 1).padStart(5, '0')}`,
    date: plainString(String(date || new Date().toISOString()), 32),
    docId: plainString(String(docId || ''), 80, true),
    sourceType: plainString(String(sourceType || 'OTOMATIK'), 32),
    description: plainString(String(description || 'Otomatik Yevmiye Kaydı'), 180),
    lines: cleanLines,
    totalMinor: sumDebit.toString()
  });
}

function removeTdhpVouchersByDocIds(next, idSet) {
  if (!Array.isArray(next.tdhpJournal) || !idSet || !idSet.size) return;
  next.tdhpJournal = next.tdhpJournal.filter(v => !v.docId || !idSet.has(v.docId));
}

function computeTdhpTrialBalance(st) {
  const byAcc = new Map();
  let totalDebit = 0n;
  let totalCredit = 0n;
  const journal = Array.isArray(st?.tdhpJournal) ? st.tdhpJournal : [];
  for (const v of journal) {
    for (const ln of (v.lines || [])) {
      const code = ln.accountCode;
      const baseCode = normalizeTdhpCode(code);
      const cur = byAcc.get(code) || {
        accountCode: code,
        accountName: ln.accountName || TDHP_ACCOUNTS[baseCode] || `Hesap ${code}`,
        debitMinor: 0n,
        creditMinor: 0n
      };
      const d = BigInt(ln.debitMinor || '0');
      const c = BigInt(ln.creditMinor || '0');
      cur.debitMinor += d;
      cur.creditMinor += c;
      totalDebit += d;
      totalCredit += c;
      byAcc.set(code, cur);
    }
  }
  const rows = [...byAcc.values()]
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode, 'tr-TR'))
    .map(r => {
      const diff = r.debitMinor - r.creditMinor;
      return {
        accountCode: r.accountCode,
        accountName: r.accountName,
        debitMinor: r.debitMinor.toString(),
        creditMinor: r.creditMinor.toString(),
        netDebitMinor: (diff > 0n ? diff : 0n).toString(),
        netCreditMinor: (diff < 0n ? -diff : 0n).toString()
      };
    });
  return {
    rows,
    totalDebitMinor: totalDebit.toString(),
    totalCreditMinor: totalCredit.toString(),
    diffMinor: (totalDebit - totalCredit).toString(),
    balanced: totalDebit === totalCredit,
    voucherCount: journal.length
  };
}

function get(st, col, id) {
  return (st[col] || []).find(x => x.id === id);
}

function need(st, col, id) {
  const x = get(st, col, id);
  assert(!!x, 'NOT_FOUND', `${col} kaydı bulunamadı.`);
  return x;
}

let _execDepth = 0;
const _stateIndexMap = new WeakMap();

function _addBigMap(map, key, delta) {
  map.set(key, (map.get(key) || 0n) + delta);
}

function _getDerivedIndex(st) {
  if (_execDepth > 0 || !st || typeof st !== 'object') return null;
  const sm = st.stockMovements;
  if (!Array.isArray(sm)) return null;
  const prods = Array.isArray(st.products) ? st.products : [];
  const eo = Array.isArray(st.ecomOrders) ? st.ecomOrders : [];
  const ar = Array.isArray(st.receivableMovements) ? st.receivableMovements : [];
  const ap = Array.isArray(st.payableMovements) ? st.payableMovements : [];
  const pay = Array.isArray(st.payments) ? st.payments : [];
  const hit = _stateIndexMap.get(st);
  if (
    hit &&
    hit.rev === st.revision &&
    hit.pRef === prods &&
    hit.pLen === prods.length &&
    hit.smRef === sm &&
    hit.smLen === sm.length &&
    hit.smLast === sm[sm.length - 1] &&
    hit.eoRef === eo &&
    hit.eoLen === eo.length &&
    hit.arLen === ar.length &&
    hit.apLen === ap.length &&
    hit.payLen === pay.length
  ) {
    return hit;
  }

  const prodById = new Map();
  for (let i = 0; i < prods.length; i++) {
    const p = prods[i];
    if (p && p.id) prodById.set(p.id, p);
  }

  const byPSS = new Map();
  const byPS = new Map();
  const byP = new Map();
  const byPEntry = new Map();
  const byPExit = new Map();
  const byS = new Map();
  let totalStock = 0n;

  for (let i = 0; i < sm.length; i++) {
    const m = sm[i];
    const q = BigInt(m.qtyMills);
    const psKey = m.productId + '\0' + m.station;
    _addBigMap(byPSS, psKey + '\0' + m.size, q);
    _addBigMap(byPS, psKey, q);
    _addBigMap(byP, m.productId, q);
    _addBigMap(byS, m.station, q);
    totalStock += q;
    if (m.kind === 'lot-in' || m.kind === 'lot-void' || m.kind === 'count-reset') {
      _addBigMap(byPEntry, m.productId, q);
    } else if (m.kind === 'dispatch-out' || m.kind === 'dispatch-void') {
      _addBigMap(byPExit, m.productId, q);
    }
  }

  const resPDS = new Map();
  const resPD = new Map();
  const resPAll = new Map();
  for (let i = 0; i < eo.length; i++) {
    const o = eo[i];
    if (o.status !== 'reserved') continue;
    const totQ = BigInt(o.totalQtyMills || '0');
    const pdKey = o.productId + '\0' + o.depot;
    _addBigMap(resPAll, o.productId, totQ);
    _addBigMap(resPD, pdKey, totQ);
    const lines = o.lines || [];
    for (let j = 0; j < lines.length; j++) {
      const ln = lines[j];
      _addBigMap(resPDS, pdKey + '\0' + ln.size, BigInt(ln.qtyMills || '0'));
    }
  }

  const partyArGross = new Map();
  const partyApGross = new Map();
  const partyArPaid = new Map();
  const partyApPaid = new Map();
  for (let i = 0; i < ar.length; i++) {
    _addBigMap(partyArGross, ar[i].partyId, BigInt(ar[i].amountMinor));
  }
  for (let i = 0; i < ap.length; i++) {
    _addBigMap(partyApGross, ap[i].partyId, BigInt(ap[i].amountMinor));
  }
  for (let i = 0; i < pay.length; i++) {
    const p = pay[i];
    if (p.side === 'receivable') _addBigMap(partyArPaid, p.partyId, BigInt(p.amountMinor));
    else if (p.side === 'payable') _addBigMap(partyApPaid, p.partyId, BigInt(p.amountMinor));
  }

  const built = {
    rev: st.revision,
    pRef: prods,
    pLen: prods.length,
    prodById,
    smRef: sm,
    smLen: sm.length,
    smLast: sm[sm.length - 1],
    eoRef: eo,
    eoLen: eo.length,
    arLen: ar.length,
    apLen: ap.length,
    payLen: pay.length,
    byPSS,
    byPS,
    byP,
    byPEntry,
    byPExit,
    byS,
    totalStock,
    resPDS,
    resPD,
    resPAll,
    partyArGross,
    partyApGross,
    partyArPaid,
    partyApPaid
  };
  _stateIndexMap.set(st, built);
  return built;
}

function sizeStationQty(st, productId, station, size) {
  const idx = _getDerivedIndex(st);
  if (idx) return (idx.byPSS.get(productId + '\0' + station + '\0' + size) || 0n).toString();
  return st.stockMovements
    .filter(m => m.productId === productId && m.station === station && m.size === size)
    .reduce((sum, m) => sum + BigInt(m.qtyMills), 0n)
    .toString();
}

function productStationQty(st, productId, station) {
  const idx = _getDerivedIndex(st);
  if (idx) return (idx.byPS.get(productId + '\0' + station) || 0n).toString();
  return st.stockMovements
    .filter(m => m.productId === productId && m.station === station)
    .reduce((sum, m) => sum + BigInt(m.qtyMills), 0n)
    .toString();
}

function productTotalQty(st, productId) {
  const idx = _getDerivedIndex(st);
  if (idx) return (idx.byP.get(productId) || 0n).toString();
  return st.stockMovements
    .filter(m => m.productId === productId)
    .reduce((sum, m) => sum + BigInt(m.qtyMills), 0n)
    .toString();
}

function productEntryTotalQty(st, productId) {
  const idx = _getDerivedIndex(st);
  if (idx) return (idx.byPEntry.get(productId) || 0n).toString();
  return st.stockMovements
    .filter(m => m.productId === productId && (m.kind === 'lot-in' || m.kind === 'lot-void' || m.kind === 'count-reset'))
    .reduce((sum, m) => sum + BigInt(m.qtyMills), 0n)
    .toString();
}

function productExitTotalQty(st, productId) {
  const idx = _getDerivedIndex(st);
  if (idx) return (-(idx.byPExit.get(productId) || 0n)).toString();
  const netOut = st.stockMovements
    .filter(m => m.productId === productId && (m.kind === 'dispatch-out' || m.kind === 'dispatch-void'))
    .reduce((sum, m) => sum + BigInt(m.qtyMills), 0n);
  return (-netOut).toString();
}

function sizeReservedQty(st, productId, depot, size) {
  const idx = _getDerivedIndex(st);
  if (idx) return (idx.resPDS.get(productId + '\0' + depot + '\0' + size) || 0n).toString();
  return (st.ecomOrders || [])
    .filter(o => o.status === 'reserved' && o.productId === productId && o.depot === depot)
    .reduce((acc, o) => {
      const hit = (o.lines || []).find(x => x.size === size);
      return acc + BigInt(hit?.qtyMills || '0');
    }, 0n)
    .toString();
}

function productReservedQty(st, productId, depot = '') {
  const idx = _getDerivedIndex(st);
  if (idx) {
    const val = depot ? (idx.resPD.get(productId + '\0' + depot) || 0n) : (idx.resPAll.get(productId) || 0n);
    return val.toString();
  }
  return (st.ecomOrders || [])
    .filter(o => o.status === 'reserved' && o.productId === productId && (!depot || o.depot === depot))
    .reduce((sum, o) => sum + BigInt(o.totalQtyMills || '0'), 0n)
    .toString();
}

function productOnlineAvailableQty(st, productId, depot = 'depo') {
  const idx = _getDerivedIndex(st);
  const p = idx ? idx.prodById.get(productId) : get(st, 'products', productId);
  if (!p) return '0';
  const base = depot === 'all' ? BigInt(productTotalQty(st, productId)) : BigInt(productStationQty(st, productId, depot));
  const virtualAdj = BigInt(parseSignedIntStr(p.card?.bilgi20VirtualQty || '0'));
  const reserved = BigInt(productReservedQty(st, productId, depot === 'all' ? '' : depot));
  const avail = base + virtualAdj - reserved;
  return (avail > 0n ? avail : 0n).toString();
}

function stationTotalQty(st, station) {
  const idx = _getDerivedIndex(st);
  if (idx) return (idx.byS.get(station) || 0n).toString();
  return st.stockMovements
    .filter(m => m.station === station)
    .reduce((sum, m) => sum + BigInt(m.qtyMills), 0n)
    .toString();
}

function totalActiveStockQty(st) {
  const idx = _getDerivedIndex(st);
  if (idx) return idx.totalStock.toString();
  return st.stockMovements
    .reduce((sum, m) => sum + BigInt(m.qtyMills), 0n)
    .toString();
}

function suggestNextCariCode(st) {
  const parties = st?.parties || [];
  let maxNum = 100;
  for (const p of parties) {
    if (p && p.code) {
      const m = String(p.code).match(/^(?:CRI|CR|CARI|MÜŞ|FAS|TED)-?(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    }
  }
  let step = Math.max(maxNum + 1, parties.length + 101);
  let candidate = `CRI-${step}`;
  while (parties.some(p => String(p.code || '').toLocaleUpperCase('tr-TR') === candidate)) {
    step += 1;
    candidate = `CRI-${step}`;
  }
  return candidate;
}

function bk3DepotSummary(st, productId = '') {
  const qOf = (station) => BigInt(productId ? productStationQty(st, productId, station) : stationTotalQty(st, station));
  const kesimMills = qOf('giris') + qOf('kesim');
  const fasonMills = qOf('dikim') + qOf('baski') + qOf('nakis') + qOf('utu');
  const magazaMills = qOf('depo');
  const kesim = kesimMills.toString();
  const fason = fasonMills.toString();
  const magaza = magazaMills.toString();
  const total = (kesimMills + fasonMills + magazaMills).toString();
  return {
    kesimDepoMills: kesim,
    fasonDepoMills: fason,
    magazaDepoMills: magaza,
    totalMills: total,
    kesimDepo: kesim,
    fasonDepo: fason,
    magazaDepo: magaza,
    total
  };
}

function criticalStockProducts(st) {
  return (st.products || []).filter(p => {
    const limit = BigInt(p.minStockMills || '0');
    return limit > 0n && BigInt(productTotalQty(st, p.id)) <= limit;
  });
}

function docReceivableOutstanding(st, docId) {
  let gross = st.receivableMovements
    .filter(r => r.docId === docId)
    .reduce((sum, r) => sum + BigInt(r.amountMinor), 0n);
  if (gross === 0n && Array.isArray(st.invoices)) {
    const inv = st.invoices.find(i => i.id === docId && (i.invType || i.docKind || 'SATIS_FATURA') === 'SATIS_FATURA');
    if (inv) gross = BigInt(inv.grandMinor || inv.grandTotalMinor || '0');
  }
  const paid = st.allocations
    .filter(a => a.docId === docId && a.side === 'receivable')
    .reduce((sum, a) => sum + BigInt(a.amountMinor), 0n);
  const diff = gross - paid;
  return (diff > 0n ? diff : 0n).toString();
}

function docPayableOutstanding(st, docId) {
  let gross = st.payableMovements
    .filter(p => p.docId === docId)
    .reduce((sum, p) => sum + BigInt(p.amountMinor), 0n);
  if (gross === 0n && Array.isArray(st.invoices)) {
    const inv = st.invoices.find(i => i.id === docId && (i.invType || i.docKind) === 'ALIS_FATURA');
    if (inv) gross = BigInt(inv.grandMinor || inv.grandTotalMinor || '0');
  }
  const paid = st.allocations
    .filter(a => a.docId === docId && a.side === 'payable')
    .reduce((sum, a) => sum + BigInt(a.amountMinor), 0n);
  const diff = gross - paid;
  return (diff > 0n ? diff : 0n).toString();
}

function totalReceivables(st) {
  return st.receivableMovements.reduce((s, r) => s + BigInt(r.amountMinor), 0n).toString();
}

function totalPayables(st) {
  return st.payableMovements.reduce((s, p) => s + BigInt(p.amountMinor), 0n).toString();
}

function totalCollected(st) {
  return st.allocations.filter(a => a.side === 'receivable').reduce((s, a) => s + BigInt(a.amountMinor), 0n).toString();
}

function totalPaidOut(st) {
  return st.allocations.filter(a => a.side === 'payable').reduce((s, a) => s + BigInt(a.amountMinor), 0n).toString();
}

function totalOpenReceivables(st) {
  return (BigInt(totalReceivables(st)) - BigInt(totalCollected(st))).toString();
}

function totalOpenPayables(st) {
  return (BigInt(totalPayables(st)) - BigInt(totalPaidOut(st))).toString();
}

function netDirectCash(st) {
  return (st.cashEntries || []).reduce((s, e) => s + BigInt(e.signedMinor), 0n).toString();
}

function netCash(st) {
  return st.cashMovements.reduce((s, c) => s + BigInt(c.amountMinor), 0n).toString();
}

function partyOpenBalance(st, partyId) {
  const idx = _getDerivedIndex(st);
  let arGross;
  let arPaid;
  let apGross;
  let apPaid;
  if (idx) {
    arGross = idx.partyArGross.get(partyId) || 0n;
    arPaid = idx.partyArPaid.get(partyId) || 0n;
    apGross = idx.partyApGross.get(partyId) || 0n;
    apPaid = idx.partyApPaid.get(partyId) || 0n;
  } else {
    arGross = st.receivableMovements.filter(r => r.partyId === partyId).reduce((s, r) => s + BigInt(r.amountMinor), 0n);
    arPaid = st.payments.filter(p => p.partyId === partyId && p.side === 'receivable').reduce((s, p) => s + BigInt(p.amountMinor), 0n);
    apGross = st.payableMovements.filter(p => p.partyId === partyId).reduce((s, p) => s + BigInt(p.amountMinor), 0n);
    apPaid = st.payments.filter(p => p.partyId === partyId && p.side === 'payable').reduce((s, p) => s + BigInt(p.amountMinor), 0n);
  }
  const arOpen = arGross - arPaid;
  const apOpen = apGross - apPaid;
  return {
    receivableMinor: arOpen > 0n ? arOpen.toString() : '0',
    payableMinor: apOpen > 0n ? apOpen.toString() : '0',
    totalDebitMinor: arGross.toString(),
    totalCreditMinor: (arPaid + apGross).toString(),
    netSignedMinor: (arOpen - apOpen).toString()
  };
}

function getPartyActivityMetrics(st, partyOrId) {
  if (!st || !partyOrId) return { days: null, lastDateStr: '', label: '— İşlem Yok', color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1', badgeText: 'İşlem Yok' };
  const partyId = typeof partyOrId === 'string' ? partyOrId : partyOrId.id;
  const party = typeof partyOrId === 'object' ? partyOrId : (st.parties || []).find(p => p.id === partyId);
  if (!partyId) return { days: null, lastDateStr: '', label: '— İşlem Yok', color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1', badgeText: 'İşlem Yok' };

  let latestTs = 0;
  let latestDateStr = '';

  const checkDate = (dStr) => {
    if (!dStr) return;
    const t = new Date(dStr).getTime();
    if (!isNaN(t) && t > latestTs) {
      latestTs = t;
      latestDateStr = dStr;
    }
  };

  if (Array.isArray(st.invoices)) {
    for (const inv of st.invoices) {
      if (inv.partyId === partyId) checkDate(inv.at || inv.date);
    }
  }
  if (Array.isArray(st.payments)) {
    for (const p of st.payments) {
      if (p.partyId === partyId || p.targetPartyId === partyId) checkDate(p.at || p.date);
    }
  }
  if (Array.isArray(st.dispatches)) {
    for (const d of st.dispatches) {
      if (d.partyId === partyId) checkDate(d.at);
    }
  }
  if (Array.isArray(st.routes)) {
    for (const r of st.routes) {
      if (r.partyId === partyId) checkDate(r.at);
    }
  }
  if (Array.isArray(st.crmNotes)) {
    for (const n of st.crmNotes) {
      if (n.partyId === partyId) checkDate(n.at || n.date);
    }
  }
  if (party && party.visitDate) checkDate(party.visitDate);
  if (party && party.lastVisit) checkDate(party.lastVisit);

  if (latestTs === 0) {
    return { days: null, lastDateStr: '', label: '— İşlem Yok', color: '#64748b', bg: '#f8fafc', border: '#cbd5e1', badgeText: 'İşlem Yok' };
  }

  const now = Date.now();
  const diffMs = Math.max(0, now - latestTs);
  const days = Math.floor(diffMs / 86400000);

  let label = '';
  let color = '';
  let bg = '';
  let border = '';
  let badgeText = '';

  if (days === 0) {
    label = '🟢 Bugün (0 Gün)';
    badgeText = '🟢 Bugün';
    color = '#15803d';
    bg = '#dcfce7';
    border = '#86efac';
  } else if (days === 1) {
    label = '1 Gün Önce';
    badgeText = '1 Gün';
    color = '#1e40af';
    bg = '#dbeafe';
    border = '#93c5fd';
  } else if (days <= 7) {
    label = `${days} Gün Önce`;
    badgeText = `${days} Gün`;
    color = '#1e40af';
    bg = '#eff6ff';
    border = '#bfdbfe';
  } else if (days <= 30) {
    label = `${days} Gün Önce`;
    badgeText = `${days} Gün`;
    color = '#b45309';
    bg = '#fef3c7';
    border = '#fde68a';
  } else {
    label = `${days} Gün Önce`;
    badgeText = `${days} Gün`;
    color = '#b91c1c';
    bg = '#fee2e2';
    border = '#fca5a5';
  }

  const dObj = new Date(latestTs);
  const formattedDate = `${String(dObj.getDate()).padStart(2, '0')}.${String(dObj.getMonth() + 1).padStart(2, '0')}.${dObj.getFullYear()}`;

  return { days, latestTs, lastDateStr: formattedDate, label, badgeText, color, bg, border };
}

function partyStatementRows(st, partyId, daysFilter = 0) {
  const cutoff = daysFilter > 0 ? Date.now() - daysFilter * 86400000 : 0;
  const events = [];

  for (const d of st.dispatches.filter(x => x.partyId === partyId)) {
    events.push({
      at: d.at,
      docNo: d.id.slice(-8).toUpperCase(),
      desc: `Sevk/Dağıtım: ${d.sku} · ${d.productName} (${formatQty(d.totalQtyMills)} Ad)${d.status === 'void' ? ' [İPTAL]' : ''}`,
      debitMinor: d.status === 'posted' && d.ledgerSide === 'receivable' ? d.amountMinor : '0',
      creditMinor: d.status === 'posted' && d.ledgerSide === 'payable' ? d.amountMinor : '0',
      rawId: d.id,
      kind: 'dispatch'
    });
  }
  for (const r of st.routes.filter(x => x.partyId === partyId)) {
    events.push({
      at: r.at,
      docNo: r.id.slice(-8).toUpperCase(),
      desc: `Fason Yönlendirme (${r.toStation.toUpperCase()}): ${r.sku} (${formatQty(r.totalQtyMills)} Ad)${r.status === 'void' ? ' [İPTAL]' : ''}`,
      debitMinor: '0',
      creditMinor: r.status === 'posted' ? r.totalFeeMinor : '0',
      rawId: r.id,
      kind: 'route'
    });
  }
  for (const f of (st.fireChecks || []).filter(x => x.partyId === partyId)) {
    events.push({
      at: f.at,
      docNo: f.id.slice(-8).toUpperCase(),
      desc: `Fason Fire Kesinti Mutabakatı (${formatQty(f.excessKgMills)} Kg Aşım)`,
      debitMinor: '0',
      creditMinor: (-BigInt(f.penaltyMinor)).toString(),
      rawId: f.id,
      kind: 'fire'
    });
  }
  for (const inv of (st.invoices || []).filter(x => x.partyId === partyId && !x.dispatchLinked)) {
    events.push({
      at: inv.at,
      docNo: inv.invNo || inv.id.slice(-8).toUpperCase(),
      desc: `${inv.eDocType || 'Fatura'}: ${inv.sku} · ${inv.productName} (${formatQty(inv.qtyMills)} Ad)`,
      debitMinor: inv.ledgerSide === 'receivable' ? inv.grandTotalMinor : '0',
      creditMinor: inv.ledgerSide === 'payable' ? inv.grandTotalMinor : '0',
      rawId: inv.id,
      kind: 'invoice'
    });
  }
  for (const wo of (st.workOrders || []).filter(x => x.partyId === partyId && BigInt(x.earnedFeeMinor || '0') > 0n)) {
    events.push({
      at: wo.returnedAt || wo.at,
      docNo: wo.woNo || wo.id.slice(-8).toUpperCase(),
      desc: `Fason İş Emri Hakedişi (${wo.processStep}): ${wo.sku} · Sağlam ${formatQty(wo.goodQtyMills)} Ad`,
      debitMinor: '0',
      creditMinor: wo.earnedFeeMinor,
      rawId: wo.id,
      kind: 'workOrder'
    });
  }
  for (const qr of (st.quarantineItems || []).filter(x => x.partyId === partyId && BigInt(x.penaltyMinor || '0') > 0n)) {
    events.push({
      at: qr.resolvedAt || qr.at,
      docNo: qr.id.slice(-8).toUpperCase(),
      desc: `Karantina / Defo Fason Kesintisi (${qr.reason}): ${qr.sku} (${formatQty(qr.qtyMills)} Ad)`,
      debitMinor: qr.penaltyMinor,
      creditMinor: '0',
      rawId: qr.id,
      kind: 'quarantine'
    });
  }
  for (const po of (st.purchaseOrders || []).filter(x => x.partyId === partyId && BigInt(x.billedMinor || '0') > 0n)) {
    events.push({
      at: po.receivedAt || po.at,
      docNo: po.poNo || po.id.slice(-8).toUpperCase(),
      desc: `Tedarik / Kumaş Sipariş Teslimi: ${po.materialName} (${formatQty(po.receivedQtyMills)} ${po.unit})`,
      debitMinor: '0',
      creditMinor: po.billedMinor,
      rawId: po.id,
      kind: 'purchaseOrder'
    });
  }
  for (const p of st.payments.filter(x => x.partyId === partyId)) {
    if (p.side === 'receivable') {
      events.push({
        at: p.at,
        docNo: p.id.slice(-8).toUpperCase(),
        desc: 'Tahsilat Makbuzu (Kasa Giriş)',
        debitMinor: '0',
        creditMinor: p.amountMinor,
        rawId: p.id,
        kind: 'payment'
      });
    } else {
      events.push({
        at: p.at,
        docNo: p.id.slice(-8).toUpperCase(),
        desc: 'Fason İşçilik Ödemesi (Kasa Çıkış)',
        debitMinor: p.amountMinor,
        creditMinor: '0',
        rawId: p.id,
        kind: 'payment'
      });
    }
  }

  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let running = 0n;
  const withRunning = events.map(ev => {
    running += BigInt(ev.debitMinor) - BigInt(ev.creditMinor);
    return { ...ev, runningMinor: running.toString() };
  });

  return cutoff > 0 ? withRunning.filter(e => Date.parse(e.at) >= cutoff) : withRunning;
}

function normalizeLines(rawLines) {
  assert(Array.isArray(rawLines) && rawLines.length > 0, 'LINES', 'En az bir beden kutusuna sıfırdan büyük adet girmelisiniz.');
  const merged = new Map();
  for (const item of rawLines) {
    assert(item && typeof item === 'object', 'LINE', 'Beden satırı geçersiz.');
    const size = plainString(String(item.size || ''), 32);
    const qtyStr = String(item.qty ?? item.qtyFmt ?? '').trim();
    if (!qtyStr || qtyStr === '0' || qtyStr === '0,000' || qtyStr === '0.000') continue;
    const q = BigInt(parseQuantity(qtyStr));
    merged.set(size, (merged.get(size) || 0n) + q);
  }
  const out = [...merged.entries()].map(([size, q]) => ({ size, qtyMills: q.toString() }));
  assert(out.length > 0, 'QTY_ZERO', 'Toplam miktar sıfır olamaz; en az bir bedene adet girin.');
  return out;
}

function validateEnvelope(cmd) {
  assert(cmd && typeof cmd === 'object' && !Array.isArray(cmd), 'CMD', 'Komut zarfı geçersiz.');
  assert(uniqueId(cmd.id), 'CMD_ID', 'İşlem kimliği geçersiz.');
  assert(Number.isSafeInteger(cmd.expectedRevision) && cmd.expectedRevision >= 0, 'REVISION', 'Sürüm bilgisi geçersiz.');
  assert(typeof cmd.type === 'string' && cmd.type.length > 0, 'CMD_TYPE', 'Komut türü eksik.');
  assert(typeof cmd.at === 'string' && !Number.isNaN(Date.parse(cmd.at)), 'TIME', 'Zaman damgası geçersiz.');
  assert(cmd.data && typeof cmd.data === 'object' && !Array.isArray(cmd.data), 'PAYLOAD', 'İşlem verisi geçersiz.');
}

function purgeDocsAndPayments(next, docIds) {
  const idSet = new Set(docIds);
  if (!idSet.size) return;
  const payIds = new Set(next.allocations.filter(a => idSet.has(a.docId)).map(a => a.paymentId));
  next.payments.filter(p => idSet.has(p.docId)).forEach(p => payIds.add(p.id));
  const purgedPayments = (next.payments || []).filter(p => payIds.has(p.id));
  for (const py of purgedPayments) {
    if (py.method === 'BANK') {
      let bCard = (next.bankCards || []).find(b => b.name === py.bankName);
      if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
      if (bCard) {
        if (py.side === 'receivable') {
          bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(py.amountMinor)).toString();
        } else {
          bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(py.amountMinor)).toString();
        }
      }
    }
  }
  next.allocations = next.allocations.filter(a => !idSet.has(a.docId) && !payIds.has(a.paymentId));
  next.cashMovements = next.cashMovements.filter(c => !payIds.has(c.paymentId));
  next.payments = next.payments.filter(p => !payIds.has(p.id));
  next.receivableMovements = next.receivableMovements.filter(r => !idSet.has(r.docId));
  next.payableMovements = next.payableMovements.filter(p => !idSet.has(p.docId));
  next.stockMovements = next.stockMovements.filter(m => !idSet.has(m.source));
  const combinedTdhpIds = new Set([...idSet, ...payIds]);
  removeTdhpVouchersByDocIds(next, combinedTdhpIds);
}

function enforceStockMandatory(mf, payload, cardObj) {
  // BrizzKids konfeksiyon ve tekstil hızlı girişinde fiyat, alternatif adı veya barkod zorunluluğu kaydı ASLA bloklamaz
  return;
}

function enforcePartyMandatory(mf, payload) {
  // BrizzKids cari kart açılışında telefon, şehir veya fiyat zorunluluğu kaydı ASLA bloklamaz
  return;
}

const CARD_COLLECTIONS = ['serviceCards', 'expenseCards', 'bankCards', 'cashCards', 'staffCards', 'packageCards', 'brandCards'];

function execute(st, cmd) {
  _execDepth += 1;
  try {
    return _executeInner(st, cmd);
  } finally {
    _execDepth -= 1;
  }
}

function _executeInner(st, cmd) {
  validateEnvelope(cmd);
  const previous = st.commands.find(x => x.id === cmd.id);
  if (previous) {
    assert(
      previous.type === cmd.type && previous.signature === JSON.stringify(cmd.data),
      'IDEMPOTENCY_CONFLICT',
      'Aynı işlem kimliği farklı içerikle tekrar gönderildi.'
    );
    return { state: st, duplicate: true };
  }
  assert(st.schemaVersion === SCHEMA_VERSION, 'SCHEMA', 'Veri şeması sürümü uyuşmuyor.');
  assert(st.revision === cmd.expectedRevision, 'CONFLICT', 'Veri başka bir işlemle güncellendi; ekranı yenileyin.');

  const next = ensureExtendedCollections(structuredClone(st));
  const d = cmd.data;

  if (cmd.type === 'meta.addChip') {
    const kind = plainString(d.kind, 20);
    const label = plainString(d.label, 40);
    if (kind === 'size') {
      if (!next.customSizes.includes(label)) next.customSizes.push(label);
    } else if (kind === 'attr') {
      if (!next.customAttrs.includes(label)) next.customAttrs.push(label);
    } else if (kind === 'color') {
      const hex = /^#[0-9a-fA-F]{6}$/.test(String(d.hex || '')) ? d.hex : '#2563eb';
      if (!next.customColors.some(c => c.name.toLocaleLowerCase('tr-TR') === label.toLocaleLowerCase('tr-TR'))) {
        next.customColors.push({ name: label, hex });
      }
    } else {
      throw new DomainError('CHIP_KIND', 'Bilinmeyen özellik türü.');
    }
  } else if (cmd.type === 'meta.markBackup') {
    next.lastBackupAt = cmd.at;
  } else if (cmd.type === 'defs.saveMandatory') {
    const cur = next.mandatoryFields || defaultMandatoryFields();
    for (const k of Object.keys(defaultMandatoryFields())) {
      if (d[k] !== undefined) cur[k] = Boolean(d[k]);
    }
    cur.stockSku = true;
    cur.stockName = true;
    next.mandatoryFields = cur;
  } else if (cmd.type === 'defs.saveUiConfig') {
    const cur = next.uiConfig || defaultUiConfig();
    const defU = defaultUiConfig();
    for (const k of Object.keys(defU)) {
      if (Array.isArray(d[k])) {
        cur[k] = [...new Set(d[k].map(x => plainString(String(x), 80)).filter(Boolean))].slice(0, 200);
      }
    }
    next.uiConfig = cur;
  } else if (cmd.type === 'stockBook.save') {
    const id = plainString(String(d.id || ''), 60);
    assert(uniqueId(id) && id !== 'main', 'ID', 'Çoğaltılan grup kimliği geçersiz.');
    const name = plainString(String(d.name || ''), 80);
    if (!Array.isArray(next.stockBooks)) next.stockBooks = defaultStockBooks();
    const existing = next.stockBooks.find(b => b.id === id);
    if (existing) {
      existing.name = name;
      existing.updatedAt = cmd.at;
    } else {
      next.stockBooks.push({ id, name, createdAt: cmd.at });
      if (d.cloneCards) {
        const srcBookId = String(d.copyFromBookId || 'main').trim();
        const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
        const srcProds = next.products.filter(p => pBookOf(p) === srcBookId);
        const suffixRaw = name.replace(/[^0-9A-Za-zÇĞİÖŞÜçğıöşü]/g, '').toLocaleUpperCase('tr-TR').slice(0, 6) || 'KPY';
        srcProds.forEach((sp, idx) => {
          const baseCode = sp.sku.replace(/-(?:İM|IM|[0-9]+)$/i, '');
          let candSku = `${baseCode}-${suffixRaw}`.slice(0, 40);
          let seq = 1;
          while (next.products.some(x => pBookOf(x) === id && x.sku === candSku)) {
            seq += 1;
            candSku = `${baseCode}-${suffixRaw}${seq}`.slice(0, 40);
          }
          const clonedId = `prd_bk_${cmd.id}_${idx + 1}`;
          const clonedCard = normalizeErpCard({
            ...(structuredClone(sp.card || {})),
            stockScope: 'imalat',
            stockBookId: id,
            clonedFromProductId: sp.id,
            defaultDepot: 'dikim',
            mainBarcode: makeDefaultBarcode(candSku)
          }, {}, candSku);
          next.products.push({
            ...structuredClone(sp),
            id: clonedId,
            sku: candSku,
            name: sp.name,
            card: clonedCard,
            createdAt: cmd.at
          });
        });
      }
    }
  } else if (cmd.type === 'stockBook.delete') {
    const id = plainString(String(d.id || ''), 60);
    assert(id && id !== 'main', 'ID', 'Ana stok sistemi silinemez.');
    if (!Array.isArray(next.stockBooks)) next.stockBooks = defaultStockBooks();
    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    const bookProds = next.products.filter(p => pBookOf(p) === id);
    if (bookProds.length && !d.forceCascade) {
      throw new DomainError('BOOK_NOT_EMPTY', 'Bu çoğaltılmış grupta kartlar var; kartlarla birlikte silmek için onaylayın.');
    }
    const prodIds = new Set(bookProds.map(p => p.id));
    if (prodIds.size) {
      const docIds = [
        ...next.lots.filter(l => prodIds.has(l.productId)).map(l => l.id),
        ...next.routes.filter(r => prodIds.has(r.productId)).map(r => r.id),
        ...next.dispatches.filter(x => prodIds.has(x.productId)).map(x => x.id),
        ...(next.workOrders || []).filter(w => prodIds.has(w.productId)).map(w => w.id),
        ...(next.invoices || []).filter(iv => prodIds.has(iv.productId)).map(iv => iv.id)
      ];
      purgeDocsAndPayments(next, docIds);
      next.stockMovements = next.stockMovements.filter(m => !prodIds.has(m.productId));
      next.lots = next.lots.filter(l => !prodIds.has(l.productId));
      next.routes = next.routes.filter(r => !prodIds.has(r.productId));
      next.dispatches = next.dispatches.filter(x => !prodIds.has(x.productId));
      next.workOrders = (next.workOrders || []).filter(w => !prodIds.has(w.productId));
      next.invoices = (next.invoices || []).filter(iv => !prodIds.has(iv.productId));
      next.products = next.products.filter(p => !prodIds.has(p.id));
    }
    next.stockBooks = next.stockBooks.filter(b => b.id !== id);
  } else if (cmd.type === 'defs.addGeneral') {
    const listKey = plainString(d.listKey, 30);
    assert(Array.isArray(next.generalDefs[listKey]), 'DEF_KEY', 'Geçersiz genel tanım grubu.');
    const val = plainString(d.value, 60);
    if (!next.generalDefs[listKey].includes(val)) next.generalDefs[listKey].push(val);
  } else if (cmd.type === 'defs.removeGeneral') {
    const listKey = plainString(d.listKey, 30);
    assert(Array.isArray(next.generalDefs[listKey]), 'DEF_KEY', 'Geçersiz genel tanım grubu.');
    const val = plainString(d.value, 60);
    next.generalDefs[listKey] = next.generalDefs[listKey].filter(x => x !== val);
  } else if (cmd.type === 'card.save') {
    const col = plainString(d.collection, 32);
    assert(CARD_COLLECTIONS.includes(col), 'CARD_COLLECTION', 'Geçersiz kart koleksiyonu.');
    assert(uniqueId(d.id), 'ID', 'Kart kimliği geçersiz.');
    const code = plainString(d.code, 40).toLocaleUpperCase('tr-TR');
    const name = plainString(d.name, 140);
    assert(!next[col].some(x => x.id !== d.id && x.code === code), 'DUPLICATE_CARD_CODE', `Bu kart kodu (${code}) zaten kayıtlı.`);
    const amountMinor = parseMoneyAllowZero(d.amount || '0');
    const record = {
      id: d.id,
      code,
      name,
      group: plainString(String(d.group || 'GENEL'), 60, true),
      unit: plainString(String(d.unit || 'ADET'), 24, true),
      vatRate: plainString(String(d.vatRate || '20'), 10, true),
      accCode: plainString(String(d.accCode || ''), 40, true),
      iban: plainString(String(d.iban || ''), 42, true),
      phone: plainString(String(d.phone || ''), 40, true),
      linkedSku: plainString(String(d.linkedSku || ''), 40, true),
      assortment: plainString(String(d.assortment || ''), 100, true),
      packCount: plainString(String(d.packCount || '1'), 16, true),
      currency: plainString(String(d.currency || 'TRY'), 10, true),
      posCommissionPct: plainString(String(d.posCommissionPct || '1,89'), 16, true),
      posBlockDays: plainString(String(d.posBlockDays || '1'), 12, true),
      creditLimitMinor: parseMoneyAllowZero(d.creditLimit || '0'),
      amountMinor,
      status: d.status === 'PASİF' ? 'PASİF' : 'AKTİF',
      note: plainString(String(d.note || ''), 240, true),
      updatedAt: cmd.at
    };
    const idx = next[col].findIndex(x => x.id === d.id);
    if (idx >= 0) next[col][idx] = record;
    else next[col].push(record);
  } else if (cmd.type === 'card.delete') {
    const col = plainString(d.collection, 32);
    assert(CARD_COLLECTIONS.includes(col), 'CARD_COLLECTION', 'Geçersiz kart koleksiyonu.');
    need(next, col, d.id);
    next[col] = next[col].filter(x => x.id !== d.id);
  } else if (cmd.type === 'party.create') {
    assert(uniqueId(d.id), 'ID', 'Cari kimliği geçersiz.');
    assert(!get(next, 'parties', d.id), 'DUPLICATE', 'Bu cari kimliği zaten kayıtlı.');
    enforcePartyMandatory(next.mandatoryFields, d);
    const name = plainString(d.name, 120);
    const role = plainString(d.role || 'musteri', 32);
    assert(PARTY_ROLES.includes(role), 'PARTY_ROLE', 'Geçersiz cari grubu.');
    const code = plainString(String(d.code || suggestNextCariCode(next)), 32).toLocaleUpperCase('tr-TR');
    const phone = plainString(String(d.phone || ''), 40, true);
    const email = plainString(String(d.email || ''), 80, true);
    const city = plainString(String(d.city || ''), 60, true);
    const priceGroup = d.priceGroup === 'BAYI_B2B' ? 'BAYI_B2B' : 'PERAKENDE_B2C';
    const notes = plainString(String(d.notes || ''), 500, true);
    const contactPerson = plainString(String(d.contactPerson || ''), 80, true);
    const taxOffice = plainString(String(d.taxOffice || ''), 60, true);
    const taxNo = plainString(String(d.taxNo || ''), 24, true);
    const creditLimitMinor = parseMoneyAllowZero(d.creditLimit || '0');
    const termDays = plainString(String(d.termDays || '30'), 10, true);
    const discountPct = plainString(String(d.discountPct || '0'), 10, true);
    const currency = plainString(String(d.currency || 'TRY'), 10, true);
    const defaultAcc = isPayablePartyRole(role) ? `320.01.${String(next.parties.length + 1).padStart(3, '0')}` : `120.01.${String(next.parties.length + 1).padStart(3, '0')}`;
    const accCode = plainString(String(d.accCode || defaultAcc), 36, true);
    const billingAddress = plainString(String(d.billingAddress || ''), 240, true);
    const shipAddress = plainString(String(d.shipAddress || ''), 240, true);
    const passive = d.passive === true || d.passive === 'true';
    const categoryGroup = plainString(String(d.categoryGroup || d.group || ''), 40, true);
    const defaultDepot = d.defaultDepot && STATIONS.includes(d.defaultDepot)
      ? d.defaultDepot
      : resolvePartyBoundDepot({ name, role, categoryGroup });
    const visitDate = plainString(String(d.visitDate || ''), 24, true);
    const dueDate = plainString(String(d.dueDate || ''), 24, true);
    const altName = plainString(String(d.altName || ''), 120, true);
    const customImage = typeof d.customImage === 'string' && d.customImage.startsWith('data:image/') && d.customImage.length < 350_000 ? d.customImage : '';
    const images = Array.isArray(d.images)
      ? d.images.filter(x => typeof x === 'string' && x.startsWith('data:image/') && x.length < 350_000).slice(0, 8)
      : (customImage ? [customImage] : []);
    next.parties.push({
      id: d.id, code, name, altName, role, phone, email, city, priceGroup, notes,
      contactPerson, taxOffice, taxNo, creditLimitMinor, termDays, discountPct,
      currency, accCode, billingAddress, shipAddress, passive, categoryGroup,
      defaultDepot,
      visitDate, dueDate,
      customImage: images[0] || customImage,
      images,
      createdAt: cmd.at
    });
  } else if (cmd.type === 'party.update') {
    const p = need(next, 'parties', d.id);
    if (d.name !== undefined) p.name = plainString(d.name, 120);
    if (d.altName !== undefined) p.altName = plainString(String(d.altName || ''), 120, true);
    const role = plainString(d.role || p.role, 32);
    assert(PARTY_ROLES.includes(role), 'PARTY_ROLE', 'Geçersiz cari grubu.');
    p.role = role;
    if (d.code !== undefined) p.code = plainString(String(d.code || p.code || 'CRI'), 32).toLocaleUpperCase('tr-TR');
    if (d.phone !== undefined) p.phone = plainString(String(d.phone || ''), 40, true);
    if (d.email !== undefined) p.email = plainString(String(d.email || ''), 80, true);
    if (d.city !== undefined) p.city = plainString(String(d.city || ''), 60, true);
    if (d.priceGroup !== undefined) p.priceGroup = d.priceGroup === 'BAYI_B2B' ? 'BAYI_B2B' : 'PERAKENDE_B2C';
    if (d.notes !== undefined) p.notes = plainString(String(d.notes || ''), 500, true);
    if (d.contactPerson !== undefined) p.contactPerson = plainString(String(d.contactPerson || ''), 80, true);
    if (d.taxOffice !== undefined) p.taxOffice = plainString(String(d.taxOffice || ''), 60, true);
    if (d.taxNo !== undefined) p.taxNo = plainString(String(d.taxNo || ''), 24, true);
    if (d.creditLimit !== undefined) p.creditLimitMinor = parseMoneyAllowZero(d.creditLimit);
    if (d.termDays !== undefined) p.termDays = plainString(String(d.termDays || '0'), 10, true);
    if (d.discountPct !== undefined) p.discountPct = plainString(String(d.discountPct || '0'), 10, true);
    if (d.currency !== undefined) p.currency = plainString(String(d.currency || 'TRY'), 10, true);
    if (d.accCode !== undefined) p.accCode = plainString(String(d.accCode || ''), 36, true);
    if (d.billingAddress !== undefined) p.billingAddress = plainString(String(d.billingAddress || ''), 240, true);
    if (d.shipAddress !== undefined) p.shipAddress = plainString(String(d.shipAddress || ''), 240, true);
    if (d.passive !== undefined) p.passive = (d.passive === true || d.passive === 'true');
    if (d.categoryGroup !== undefined || d.group !== undefined) p.categoryGroup = plainString(String(d.categoryGroup || d.group || ''), 40, true);
    if (d.defaultDepot !== undefined) {
      p.defaultDepot = d.defaultDepot && STATIONS.includes(d.defaultDepot)
        ? d.defaultDepot
        : resolvePartyBoundDepot({ name: p.name, role: p.role, categoryGroup: p.categoryGroup });
    } else if (!p.defaultDepot) {
      p.defaultDepot = resolvePartyBoundDepot({ name: p.name, role: p.role, categoryGroup: p.categoryGroup });
    }
    if (d.visitDate !== undefined) p.visitDate = plainString(String(d.visitDate || ''), 24, true);
    if (d.dueDate !== undefined) p.dueDate = plainString(String(d.dueDate || ''), 24, true);
    if (d.images !== undefined) {
      p.images = Array.isArray(d.images)
        ? d.images.filter(x => typeof x === 'string' && x.startsWith('data:image/') && x.length < 350_000).slice(0, 8)
        : [];
      p.customImage = p.images[0] || '';
    }
    if (d.customImage !== undefined && d.images === undefined) {
      p.customImage = String(d.customImage).startsWith('data:image/') && String(d.customImage).length < 350_000 ? d.customImage : (p.customImage || '');
      if (!p.images || !p.images.length) p.images = p.customImage ? [p.customImage] : [];
    }
    next.routes.filter(r => r.partyId === p.id).forEach(r => { r.partyName = p.name; });
    next.dispatches.filter(x => x.partyId === p.id).forEach(x => { x.partyName = p.name; x.partyRole = p.role; });
    (next.invoices || []).filter(iv => iv.partyId === p.id).forEach(iv => { iv.partyName = p.name; });
    (next.cheques || []).filter(cq => cq.partyId === p.id).forEach(cq => { cq.partyName = p.name; });
    (next.quotes || []).filter(q => q.partyId === p.id).forEach(q => { q.partyName = p.name; });
    (next.workOrders || []).filter(w => w.workshopPartyId === p.id).forEach(w => { w.workshopName = p.name; });
    (next.fireChecks || []).filter(f => f.partyId === p.id).forEach(f => { f.partyName = p.name; });
    (next.purchaseOrders || []).filter(po => po.partyId === p.id).forEach(po => { po.partyName = p.name; });
    (next.ecomOrders || []).filter(o => o.partyId === p.id).forEach(o => { o.partyName = p.name; });
  } else if (cmd.type === 'party.delete') {
    const p = need(next, 'parties', d.id);
    const usedRoutes = next.routes.filter(r => r.partyId === p.id);
    const usedDispatches = next.dispatches.filter(x => x.partyId === p.id);
    const usedFires = (next.fireChecks || []).filter(f => f.partyId === p.id);
    const usedInvs = (next.invoices || []).filter(iv => iv.partyId === p.id);
    const usedWOs = (next.workOrders || []).filter(w => w.workshopPartyId === p.id);
    const usedPOs = (next.purchaseOrders || []).filter(po => po.partyId === p.id);
    const used = usedDispatches.length > 0 || usedRoutes.length > 0 || usedFires.length > 0 || usedInvs.length > 0 || usedWOs.length > 0 || usedPOs.length > 0 || next.payments.some(py => py.partyId === p.id);
    if (used && !d.forceCascade) {
      throw new DomainError('PARTY_IN_USE', 'Bu cariye bağlı sevk, fatura, iş emri veya tahsilat belgeleri var; bağlı belgelerle birlikte silmek için onay kutusunu kullanın veya önce belgeleri iptal edin.');
    }
    if (used && d.forceCascade) {
      const docIds = [
        ...usedRoutes.map(x => x.id),
        ...usedDispatches.map(x => x.id),
        ...usedFires.map(x => x.id),
        ...usedInvs.map(x => x.id),
        ...usedWOs.map(w => w.id),
        ...usedPOs.map(po => po.id)
      ];
      purgeDocsAndPayments(next, docIds);
      const partyPayIds = new Set(next.payments.filter(py => py.partyId === p.id).map(py => py.id));
      if (partyPayIds.size > 0) {
        next.allocations = next.allocations.filter(a => !partyPayIds.has(a.paymentId));
        next.cashMovements = next.cashMovements.filter(c => !partyPayIds.has(c.paymentId));
        next.payments = next.payments.filter(py => !partyPayIds.has(py.id));
      }
      next.routes = next.routes.filter(r => r.partyId !== p.id);
      next.dispatches = next.dispatches.filter(x => x.partyId !== p.id);
      next.fireChecks = (next.fireChecks || []).filter(f => f.partyId !== p.id);
      next.invoices = (next.invoices || []).filter(iv => iv.partyId !== p.id);
      next.workOrders = (next.workOrders || []).filter(w => w.workshopPartyId !== p.id);
      next.purchaseOrders = (next.purchaseOrders || []).filter(po => po.partyId !== p.id);
      next.receivableMovements = (next.receivableMovements || []).filter(r => r.partyId !== p.id);
      next.payableMovements = (next.payableMovements || []).filter(py => py.partyId !== p.id);
    }
    next.crmNotes = (next.crmNotes || []).filter(n => n.partyId !== p.id);
    next.cheques = (next.cheques || []).filter(cq => cq.partyId !== p.id);
    next.quotes = (next.quotes || []).filter(q => q.partyId !== p.id);
    next.ecomOrders = (next.ecomOrders || []).filter(o => o.partyId !== p.id);
    next.parties = next.parties.filter(x => x.id !== p.id);
  } else if (cmd.type === 'product.create') {
    assert(uniqueId(d.id), 'ID', 'Ürün kimliği geçersiz.');
    const sku = plainString(d.sku, 40).toLocaleUpperCase('tr-TR');
    const name = plainString(d.name, 120);
    const card = normalizeErpCard(d.card || {}, {}, sku);
    const targetBookId = (card.stockBookId && card.stockBookId !== 'main') ? String(card.stockBookId) : (card.stockScope === 'imalat' ? 'book_imalat' : 'main');
    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    assert(!next.products.some(p => p.id === d.id || (p.sku === sku && pBookOf(p) === targetBookId)), 'DUPLICATE_SKU', `Bu stok kodu (${sku}) bu grupta zaten kayıtlı.`);
    enforceStockMandatory(next.mandatoryFields, d, card);
    const altName = plainString(String(d.altName || ''), 120, true);
    const category = plainString(String(d.category || card.groupCode || 'ÜST'), 50);
    const colorName = plainString(String(d.colorName || 'Standart'), 40);
    const colorHex = /^#[0-9a-fA-F]{6}$/.test(String(d.colorHex || '')) ? d.colorHex : '#f5f0e6';
    const unitPriceMinor = parseMoneyAllowZero(d.unitPrice || '0');
    const minStockMills = parseQtyAllowZero(d.minStock || '0');
    const visualKey = plainString(String(d.visualKey || (card.groupCode === 'ÜRETİM' ? 'fabric' : 'tshirt')), 24);
    const customImage = typeof d.customImage === 'string' && d.customImage.startsWith('data:image/') && d.customImage.length < 350_000 ? d.customImage : '';
    const images = Array.isArray(d.images)
      ? d.images.filter(x => typeof x === 'string' && x.startsWith('data:image/') && x.length < 350_000).slice(0, 8)
      : (customImage ? [customImage] : []);
    const effectiveCustomImage = images[0] || customImage;
    const attributes = Array.isArray(d.attributes)
      ? [...new Set(d.attributes.map(a => plainString(String(a), 40)).filter(Boolean))].slice(0, 16)
      : [];
    const sizes = Array.isArray(d.sizes) && d.sizes.length
      ? [...new Set(d.sizes.map(s => plainString(String(s), 32)).filter(Boolean))]
      : ['Standart'];
    const createdDateLabel = plainString(String(d.createdDateLabel || ''), 24, true);
    next.products.push({
      id: d.id,
      sku,
      name,
      altName,
      category,
      colorName,
      colorHex,
      attributes,
      sizes,
      unitPriceMinor,
      minStockMills,
      visualKey,
      customImage: effectiveCustomImage,
      images,
      card,
      createdDateLabel,
      createdAt: cmd.at
    });

    if (d.initialQty && BigInt(parseQtyAllowZero(d.initialQty)) > 0n) {
      const lotId = d.lotId && uniqueId(d.lotId) ? d.lotId : `lot_${cmd.id}`;
      const stTarget = d.station && STATIONS.includes(d.station) ? d.station : 'giris';
      const qMills = parseQuantity(d.initialQty);
      const firstSize = sizes[0] || 'Adet';
      next.lots.push({
        id: lotId,
        lotNo: plainString(String(d.lotNo || card.batchCode || `${card.lotPrefix || 'LOT'}-${100 + next.lots.length + 1}`), 50, true),
        productId: d.id,
        sku,
        productName: name,
        station: stTarget,
        lines: [{ size: firstSize, qtyMills: qMills }],
        totalQtyMills: qMills,
        rollNo: '',
        dyeLotNo: '',
        note: 'Kart Açılış Başlangıç Girişi',
        status: 'posted',
        at: cmd.at
      });
      next.stockMovements.push({
        id: `sm_init_${cmd.id}`,
        productId: d.id,
        station: stTarget,
        size: firstSize,
        qtyMills: qMills,
        source: lotId,
        kind: 'lot-in',
        at: cmd.at
      });
    }
  } else if (cmd.type === 'product.duplicate') {
    assert(uniqueId(d.id), 'ID', 'Yeni kart kimliği geçersiz.');
    assert(!next.products.some(p => p.id === d.id), 'DUPLICATE', 'Bu kart kimliği zaten kayıtlı.');
    const src = need(next, 'products', d.sourceProductId);
    const targetBookId = plainString(String(d.stockBookId || 'main'), 60, true) || 'main';
    const targetScope = targetBookId !== 'main' ? 'imalat' : (d.stockScope === 'imalat' ? 'imalat' : 'magaza');
    const targetStation = d.station && STATIONS.includes(d.station)
      ? d.station
      : (targetScope === 'imalat' ? 'dikim' : 'depo');
    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');

    let sku = d.sku ? plainString(String(d.sku), 40).toLocaleUpperCase('tr-TR') : '';
    if (!sku || (d.autoUniqueSku && next.products.some(p => pBookOf(p) === targetBookId && p.sku === sku))) {
      const baseCode = src.sku.replace(/-(?:KOPYA|KPY|İM|IM|[0-9]+)$/i, '');
      const tag = targetScope === 'imalat' ? 'İM' : 'KPY';
      let cand = `${baseCode}-${tag}`;
      let seq = 1;
      while (next.products.some(p => pBookOf(p) === targetBookId && p.sku === cand)) {
        seq += 1;
        cand = `${baseCode}-${tag}${seq}`;
      }
      sku = cand.slice(0, 40);
    }
    assert(!next.products.some(p => pBookOf(p) === targetBookId && p.sku === sku), 'DUPLICATE_SKU', `Bu stok/model kodu (${sku}) bu grupta zaten kayıtlı; farklı bir kod girin.`);

    const name = plainString(String(d.name || src.name), 120);
    const altName = d.altName !== undefined ? plainString(String(d.altName || ''), 120, true) : (src.altName || '');
    const clonedCard = normalizeErpCard({
      ...(structuredClone(src.card || {})),
      ...(d.card || {}),
      stockScope: targetScope,
      stockBookId: targetBookId === 'main' ? '' : targetBookId,
      defaultDepot: targetStation,
      clonedFromProductId: src.id,
      parentMagazaProductId: targetScope === 'imalat' && src.card?.stockScope !== 'imalat' ? src.id : (src.card?.parentMagazaProductId || ''),
      mainBarcode: makeDefaultBarcode(sku),
      batchOutputQty: d.initialQty && BigInt(parseQtyAllowZero(d.initialQty)) > 0n ? String(d.initialQty).trim() : ''
    }, {}, sku);

    const clonedProd = {
      ...structuredClone(src),
      id: d.id,
      sku,
      name,
      altName,
      card: clonedCard,
      createdAt: cmd.at
    };
    next.products.push(clonedProd);

    if (d.initialQty && BigInt(parseQtyAllowZero(d.initialQty)) > 0n) {
      const lotId = d.lotId && uniqueId(d.lotId) ? d.lotId : `lot_dup_${cmd.id}`;
      const qMills = parseQuantity(d.initialQty);
      const firstSize = (Array.isArray(clonedProd.sizes) && clonedProd.sizes[0]) || 'Adet';
      next.lots.push({
        id: lotId,
        lotNo: plainString(String(d.lotNo || clonedCard.batchCode || `ÇĞT-${100 + next.lots.length + 1}`), 50, true),
        productId: d.id,
        sku,
        productName: name,
        station: targetStation,
        lines: [{ size: firstSize, qtyMills: qMills }],
        totalQtyMills: qMills,
        rollNo: '',
        dyeLotNo: '',
        note: plainString(String(d.note || `${src.sku} Kartından Çoğaltma Başlangıç Girişi`), 160, true),
        status: 'posted',
        at: cmd.at
      });
      next.stockMovements.push({
        id: `sm_dup_${cmd.id}`,
        productId: d.id,
        station: targetStation,
        size: firstSize,
        qtyMills: qMills,
        source: lotId,
        kind: 'lot-in',
        at: cmd.at
      });
    }
  } else if (cmd.type === 'product.update') {
    const prod = need(next, 'products', d.id);
    const sku = plainString(d.sku || prod.sku, 40).toLocaleUpperCase('tr-TR');
    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    const mergedCardMeta = d.card ? { ...prod.card, ...d.card } : prod.card;
    const prodBook = pBookOf({ card: mergedCardMeta });
    assert(!next.products.some(x => x.id !== prod.id && pBookOf(x) === prodBook && x.sku === sku), 'DUPLICATE_SKU', 'Bu stok/model kodu bu gruptaki başka bir üründe kullanılıyor.');
    prod.sku = sku;
    prod.name = plainString(d.name || prod.name, 120);
    if (d.altName !== undefined) prod.altName = plainString(String(d.altName || ''), 120, true);
    if (d.category !== undefined) prod.category = plainString(String(d.category || prod.category), 50);
    if (d.colorName !== undefined) prod.colorName = plainString(String(d.colorName || prod.colorName), 40);
    if (d.colorHex && /^#[0-9a-fA-F]{6}$/.test(String(d.colorHex))) prod.colorHex = d.colorHex;
    if (d.unitPrice !== undefined) prod.unitPriceMinor = parseMoneyAllowZero(d.unitPrice);
    if (d.minStock !== undefined) prod.minStockMills = parseQtyAllowZero(d.minStock);
    if (d.visualKey && String(d.visualKey).trim()) prod.visualKey = plainString(String(d.visualKey), 24);
    if (Array.isArray(d.attributes)) prod.attributes = [...new Set(d.attributes.map(a => plainString(String(a), 40)).filter(Boolean))];
    if (d.images !== undefined) {
      prod.images = Array.isArray(d.images)
        ? d.images.filter(x => typeof x === 'string' && x.startsWith('data:image/') && x.length < 350_000).slice(0, 8)
        : [];
      if (prod.images.length > 0) prod.customImage = prod.images[0];
    }
    if (d.customImage !== undefined) {
      prod.customImage = String(d.customImage).startsWith('data:image/') && String(d.customImage).length < 350_000 ? d.customImage : prod.customImage;
      if (!prod.images || !prod.images.length) prod.images = prod.customImage ? [prod.customImage] : [];
    }
    prod.card = normalizeErpCard(d.card || {}, prod.card || {}, prod.sku);
    next.lots.filter(l => l.productId === prod.id).forEach(l => { l.sku = prod.sku; l.productName = prod.name; });
    next.routes.filter(r => r.productId === prod.id).forEach(r => { r.sku = prod.sku; r.productName = prod.name; });
    next.dispatches.filter(x => x.productId === prod.id).forEach(x => { x.sku = prod.sku; x.productName = prod.name; });
    (next.workOrders || []).filter(w => w.productId === prod.id).forEach(w => { w.sku = prod.sku; w.productName = prod.name; });
    (next.quotes || []).filter(q => q.productId === prod.id).forEach(q => { q.sku = prod.sku; q.productName = prod.name; });
    (next.boms || []).filter(b => b.productId === prod.id).forEach(b => { b.sku = prod.sku; b.name = prod.name; });
    (next.ecomOrders || []).filter(o => o.productId === prod.id).forEach(o => { o.sku = prod.sku; o.productName = prod.name; });
    (next.quarantineItems || []).filter(q => q.productId === prod.id).forEach(q => { q.sku = prod.sku; q.productName = prod.name; });
    (next.purchaseOrders || []).filter(po => po.productId === prod.id).forEach(po => { po.itemName = prod.name; po.materialName = prod.name; });
  } else if (cmd.type === 'product.delete') {
    const prod = need(next, 'products', d.id);
    const prodRoutes = next.routes.filter(r => r.productId === prod.id);
    const prodDispatches = next.dispatches.filter(x => x.productId === prod.id);
    const hasDocs = prodRoutes.some(r => r.status === 'posted') || prodDispatches.some(x => x.status === 'posted');
    if (hasDocs && !d.forceCascade) {
      throw new DomainError('PRODUCT_IN_USE', 'Bu modele ait aktif yönlendirme veya dağıtım fişi var; bağlı hareketlerle birlikte silmek için onaylayın veya önce fişleri iptal edin.');
    }
    const docIds = [
      ...next.lots.filter(l => l.productId === prod.id).map(l => l.id),
      ...prodRoutes.map(r => r.id),
      ...prodDispatches.map(x => x.id),
      ...(next.workOrders || []).filter(w => w.productId === prod.id).map(w => w.id),
      ...(next.quarantineItems || []).filter(q => q.productId === prod.id).map(q => q.id),
      ...(next.invoices || []).filter(iv => iv.productId === prod.id).map(iv => iv.id),
      ...(next.quotes || []).filter(q => q.productId === prod.id).map(q => q.id)
    ];
    purgeDocsAndPayments(next, docIds);
    next.stockMovements = next.stockMovements.filter(m => m.productId !== prod.id);
    next.lots = next.lots.filter(l => l.productId !== prod.id);
    next.routes = next.routes.filter(r => r.productId !== prod.id);
    next.dispatches = next.dispatches.filter(x => x.productId !== prod.id);
    next.workOrders = (next.workOrders || []).filter(w => w.productId !== prod.id);
    next.quarantineItems = (next.quarantineItems || []).filter(q => q.productId !== prod.id);
    next.invoices = (next.invoices || []).filter(iv => iv.productId !== prod.id);
    next.ecomOrders = (next.ecomOrders || []).filter(o => o.productId !== prod.id);
    next.quotes = (next.quotes || []).filter(q => q.productId !== prod.id);
    next.boms = (next.boms || []).filter(b => b.productId !== prod.id && b.sku !== prod.sku);
    next.purchaseOrders = (next.purchaseOrders || []).filter(po => po.productId !== prod.id);
    (next.stockOps || []).filter(op => op.productId === prod.id).forEach(op => { op.productId = ''; });
    next.products = next.products.filter(x => x.id !== prod.id);
  } else if (cmd.type === 'stock.entry') {
    assert(uniqueId(d.lotId), 'ID', 'Parti kimliği geçersiz.');
    assert(!get(next, 'lots', d.lotId), 'DUPLICATE', 'Bu parti zaten kaydedilmiş.');
    const lines = normalizeLines(d.lines);
    const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    const targetStation = d.station ? plainString(d.station, 20) : 'giris';
    assert(STATIONS.includes(targetStation), 'STATION', 'Geçersiz giriş istasyonu.');

    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    const targetBookId = (d.card?.stockBookId && d.card.stockBookId !== 'main') ? String(d.card.stockBookId) : (d.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    let product = d.productId ? get(next, 'products', d.productId) : null;
    if (!product && d.allowExistingSku && d.sku) {
      const lookupSku = String(d.sku).trim().toLocaleUpperCase('tr-TR');
      product = next.products.find(p => p.sku === lookupSku && pBookOf(p) === targetBookId) || null;
    }

    if (!product) {
      assert(uniqueId(d.newProductId), 'ID', 'Ürün kimliği geçersiz.');
      const sku = plainString(d.sku, 40).toLocaleUpperCase('tr-TR');
      const name = plainString(d.name, 120);
      const altName = plainString(String(d.altName || ''), 120, true);
      assert(!next.products.some(p => p.id === d.newProductId || (p.sku === sku && pBookOf(p) === targetBookId)), 'DUPLICATE_SKU', `Bu stok kodu (${sku}) bu grupta zaten kullanımda; üstten "İşlenen Kayıt / Açılmış Kart" seçin veya yeni kod verin.`);
      const normCard = normalizeErpCard({ ...(d.card || {}), defaultDepot: d.card?.defaultDepot || targetStation }, {}, sku);
      enforceStockMandatory(next.mandatoryFields, d, normCard);
      const category = plainString(String(d.category || 'Tişört / Üst'), 50);
      const colorName = plainString(String(d.colorName || 'Ekru'), 40);
      const colorHex = /^#[0-9a-fA-F]{6}$/.test(String(d.colorHex || '')) ? d.colorHex : '#f5f0e6';
      const unitPriceMinor = parseMoneyAllowZero(d.unitPrice || '0');
      const minStockMills = parseQtyAllowZero(d.minStock || '25');
      const visualKey = plainString(String(d.visualKey || 'tshirt'), 24);
      const customImage = typeof d.customImage === 'string' && d.customImage.startsWith('data:image/') && d.customImage.length < 350_000 ? d.customImage : '';
      const images = Array.isArray(d.images)
        ? d.images.filter(x => typeof x === 'string' && x.startsWith('data:image/') && x.length < 350_000).slice(0, 8)
        : (customImage ? [customImage] : []);
      const effectiveCustomImage = images[0] || customImage;
      const attributes = Array.isArray(d.attributes)
        ? [...new Set(d.attributes.map(a => plainString(String(a), 40)).filter(Boolean))].slice(0, 16)
        : [];
      const sizes = lines.map(l => l.size);
      product = {
        id: d.newProductId,
        sku,
        name,
        altName,
        category,
        colorName,
        colorHex,
        attributes,
        sizes,
        unitPriceMinor,
        minStockMills,
        visualKey,
        customImage: effectiveCustomImage,
        images,
        card: normCard,
        createdDateLabel: plainString(String(d.createdDateLabel || ''), 24, true),
        createdAt: cmd.at
      };
      next.products.push(product);
    } else {
      for (const l of lines) {
        if (!product.sizes.includes(l.size)) product.sizes.push(l.size);
      }
      if (d.altName !== undefined && String(d.altName).trim() !== '') {
        product.altName = plainString(String(d.altName), 120, true);
      }
      if (d.images !== undefined) {
        product.images = Array.isArray(d.images)
          ? d.images.filter(x => typeof x === 'string' && x.startsWith('data:image/') && x.length < 350_000).slice(0, 8)
          : [];
        if (product.images.length > 0) product.customImage = product.images[0];
      }
      if (d.customImage !== undefined) {
        product.customImage = String(d.customImage).startsWith('data:image/') && String(d.customImage).length < 350_000 ? d.customImage : product.customImage;
        if (!product.images || !product.images.length) product.images = product.customImage ? [product.customImage] : [];
      }
      if (Array.isArray(d.attributes)) {
        for (const rawA of d.attributes) {
          const a = plainString(String(rawA), 40, true);
          if (a && !product.attributes.includes(a)) product.attributes.push(a);
        }
      }
      if (d.unitPrice && String(d.unitPrice).trim() !== '') {
        const up = parseMoneyAllowZero(d.unitPrice);
        if (BigInt(up) > 0n) product.unitPriceMinor = up;
      }
      if (d.minStock !== undefined && String(d.minStock).trim() !== '') {
        product.minStockMills = parseQtyAllowZero(d.minStock);
      }
      if (d.card) {
        product.card = normalizeErpCard({ ...d.card, defaultDepot: d.card.defaultDepot || targetStation }, product.card || {}, product.sku);
      } else if (!product.card) {
        product.card = normalizeErpCard({ defaultDepot: targetStation }, {}, product.sku);
      } else {
        product.card.defaultDepot = targetStation;
      }
    }

    const note = plainString(String(d.note || ''), 160, true);
    const lotNo = plainString(String(d.lotNo || product.card?.batchCode || `${product.card?.lotPrefix || 'LOT'}-${100 + next.lots.length + 1}`), 50, true);
    if (d.replaceStationStock && d.productId) {
      const targetSizes = d.replaceAllStations ? product.sizes : lines.map(l => l.size);
      const targetStations = d.replaceAllStations ? STATIONS : [targetStation];
      for (const stKey of targetStations) {
        for (const sz of targetSizes) {
          const curSzMills = BigInt(sizeStationQty(next, product.id, stKey, sz));
          if (curSzMills !== 0n) {
            next.stockMovements.push({
              id: `sm_rst_${cmd.id}_${stKey}_${sz}`,
              productId: product.id,
              station: stKey,
              size: sz,
              qtyMills: (-curSzMills).toString(),
              source: d.lotId,
              kind: 'count-reset',
              at: cmd.at
            });
          }
        }
      }
    }
    next.lots.push({
      id: d.lotId,
      lotNo,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      station: targetStation,
      lines,
      totalQtyMills,
      rollNo: plainString(String(d.rollNo || product.card?.rollNo || ''), 40, true),
      dyeLotNo: plainString(String(d.dyeLotNo || product.card?.dyeLotNo || ''), 40, true),
      note,
      status: 'posted',
      at: cmd.at
    });

    lines.forEach((l, idx) => {
      next.stockMovements.push({
        id: `sm_${cmd.id}_${idx}`,
        productId: product.id,
        station: targetStation,
        size: l.size,
        qtyMills: l.qtyMills,
        source: d.lotId,
        kind: 'lot-in',
        at: cmd.at
      });
    });
  } else if (cmd.type === 'lot.update') {
    const lot = need(next, 'lots', d.lotId);
    assert(lot.status === 'posted', 'LOT_STATUS', 'İptal edilmiş parti düzenlenemez.');
    const lines = normalizeLines(d.lines);
    const station = d.station ? plainString(d.station, 20) : lot.station;
    assert(STATIONS.includes(station), 'STATION', 'Geçersiz istasyon.');
    const product = need(next, 'products', lot.productId);
    for (const l of lines) {
      if (!product.sizes.includes(l.size)) product.sizes.push(l.size);
    }
    next.stockMovements = next.stockMovements.filter(m => m.source !== lot.id);
    lot.station = station;
    lot.lines = lines;
    lot.totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    if (d.note !== undefined) lot.note = plainString(String(d.note || ''), 160, true);
    lines.forEach((l, idx) => {
      next.stockMovements.push({
        id: `smu_${cmd.id}_${idx}`,
        productId: lot.productId,
        station,
        size: l.size,
        qtyMills: l.qtyMills,
        source: lot.id,
        kind: 'lot-in',
        at: cmd.at
      });
    });
  } else if (cmd.type === 'lot.void') {
    const lot = need(next, 'lots', d.lotId);
    assert(lot.status === 'posted', 'LOT_STATUS', 'Bu stok girişi zaten iptal edilmiş.');
    for (const l of lot.lines) {
      const avail = BigInt(sizeStationQty(next, lot.productId, lot.station, l.size));
      assert(avail >= BigInt(l.qtyMills), 'LOT_IN_USE', `${l.size} bedeni sonraki istasyona sevk edildiği için doğrudan iptal edilemez.`);
    }
    lot.status = 'void';
    lot.voidedAt = cmd.at;
    lot.lines.forEach((l, idx) => {
      next.stockMovements.push({
        id: `smv_${cmd.id}_${idx}`,
        productId: lot.productId,
        station: lot.station,
        size: l.size,
        qtyMills: (-BigInt(l.qtyMills)).toString(),
        source: lot.id,
        kind: 'lot-void',
        at: cmd.at
      });
    });
  } else if (cmd.type === 'lot.delete') {
    const lot = need(next, 'lots', d.lotId);
    next.stockMovements = next.stockMovements.filter(m => m.source !== lot.id);
    next.lots = next.lots.filter(x => x.id !== lot.id);
  } else if (cmd.type === 'bom.save') {
    assert(uniqueId(d.id), 'ID', 'Reçete kimliği geçersiz.');
    const code = plainString(d.code, 40).toLocaleUpperCase('tr-TR');
    const name = plainString(d.name, 120);
    const season = plainString(String(d.season || '2026-YAZ'), 40);
    const fit = plainString(String(d.fit || 'REGULAR'), 40);
    const sizePreset = plainString(String(d.sizePreset || 'cocuk_2_8'), 30);
    const visualKey = plainString(String(d.visualKey || 'tshirt'), 24);
    const salePriceMinor = parseMoneyAllowZero(d.salePrice || '0');
    assert(!next.boms.some(b => b.id !== d.id && b.code === code), 'DUPLICATE_BOM', 'Bu reçete kodu zaten kayıtlı.');
    const calc = calcBomTotals(d.materials || [], d.operations || []);
    const prevBom = next.boms.find(b => b.id === d.id);
    const productId = d.productId !== undefined ? plainString(String(d.productId || ''), 60, true) : (prevBom?.productId || '');
    const sku = d.sku !== undefined ? plainString(String(d.sku || ''), 40, true).toLocaleUpperCase('tr-TR') : (prevBom?.sku || code);
    const record = {
      id: d.id,
      code,
      productId,
      sku,
      name,
      season,
      fit,
      sizePreset,
      visualKey,
      salePriceMinor,
      ...calc,
      updatedAt: cmd.at
    };
    const idx = next.boms.findIndex(b => b.id === d.id);
    if (idx >= 0) next.boms[idx] = record;
    else next.boms.push(record);
  } else if (cmd.type === 'bom.delete') {
    need(next, 'boms', d.id);
    next.boms = next.boms.filter(b => b.id !== d.id);
  } else if (cmd.type === 'bom.produce') {
    const bom = need(next, 'boms', d.bomId);
    assert(uniqueId(d.lotId), 'ID', 'Parti kimliği geçersiz.');
    const lines = normalizeLines(d.lines);
    const targetStation = d.station && STATIONS.includes(d.station) ? d.station : 'giris';
    const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    let product = next.products.find(p => p.sku === bom.code);
    if (!product) {
      const priceMinor = BigInt(bom.salePriceMinor || '0') > 0n ? bom.salePriceMinor : bom.totalUnitCostMinor;
      product = {
        id: d.newProductId || `prd_${cmd.id}`,
        sku: bom.code,
        name: bom.name,
        altName: `${bom.season} ${bom.fit}`,
        category: bom.visualKey === 'sweat' ? 'Sweatshirt' : 'Tişört / Üst',
        colorName: plainString(String(d.colorName || 'Ekru'), 40),
        colorHex: d.colorHex || '#f5f0e6',
        attributes: [bom.season, bom.fit, ...bom.materials.slice(0, 2).map(m => m.name)],
        sizes: lines.map(l => l.size),
        unitPriceMinor: priceMinor,
        minStockMills: '25000',
        visualKey: bom.visualKey || 'tshirt',
        customImage: '',
        card: normalizeErpCard({
          groupCode: 'ÜST',
          season: bom.season,
          costPrice: formatMoneyPlain(bom.totalUnitCostMinor),
          fabricType: bom.materials[0]?.name || '%100 Pamuk',
          fitType: bom.fit
        }, {}, bom.code),
        createdAt: cmd.at
      };
      next.products.push(product);
    } else {
      for (const l of lines) {
        if (!product.sizes.includes(l.size)) product.sizes.push(l.size);
      }
    }
    next.lots.push({
      id: d.lotId,
      lotNo: `BOM-${100 + next.lots.length + 1}`,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      station: targetStation,
      lines,
      totalQtyMills,
      note: `BOM İmalat Emri (${bom.code})`,
      status: 'posted',
      at: cmd.at
    });
    lines.forEach((l, idx) => {
      next.stockMovements.push({
        id: `sm_bom_${cmd.id}_${idx}`,
        productId: product.id,
        station: targetStation,
        size: l.size,
        qtyMills: l.qtyMills,
        source: d.lotId,
        kind: 'lot-in',
        at: cmd.at
      });
    });
    const bomTotalCost = (BigInt(totalQtyMills) * BigInt(bom.totalUnitCostMinor || '0')) / 1000n;
    if (bomTotalCost > 0n) {
      const semiCost = (BigInt(totalQtyMills) * BigInt(bom.materialCostMinor || bom.totalUnitCostMinor || '0')) / 1000n;
      const matCost = semiCost > 0n && semiCost <= bomTotalCost ? semiCost : bomTotalCost;
      const fabLines = [
        { accountCode: '151', debitMinor: bomTotalCost.toString(), creditMinor: '0' },
        { accountCode: '150', debitMinor: '0', creditMinor: matCost.toString() }
      ];
      if (bomTotalCost > matCost) {
        fabLines.push({ accountCode: '710', debitMinor: '0', creditMinor: (bomTotalCost - matCost).toString() });
      }
      postTdhpVoucher(next, {
        id: `yev_bom_fab_${cmd.id}`,
        date: cmd.at,
        docId: d.lotId,
        sourceType: 'URETIM_BOM',
        description: `BOM Üretim Sarfı (150→151): ${bom.code} (${formatQty(totalQtyMills)} Ad)`,
        lines: fabLines
      });
      postTdhpVoucher(next, {
        id: `yev_bom_fin_${cmd.id}`,
        date: cmd.at,
        docId: d.lotId,
        sourceType: 'MAMUL_DEVIR',
        description: `Mamul Depoya Devir (151→152): ${bom.code}`,
        lines: [
          { accountCode: '152', debitMinor: bomTotalCost.toString(), creditMinor: '0' },
          { accountCode: '151', debitMinor: '0', creditMinor: bomTotalCost.toString() }
        ]
      });
    }
  } else if (cmd.type === 'route.post') {
    assert(uniqueId(d.id), 'ID', 'Yönlendirme kimliği geçersiz.');
    assert(!get(next, 'routes', d.id), 'DUPLICATE', 'Bu yönlendirme fişi zaten kayıtlı.');
    const product = need(next, 'products', d.productId);
    const fromStation = plainString(d.fromStation, 20);
    const toStation = plainString(d.toStation, 20);
    assert(STATIONS.includes(fromStation) && STATIONS.includes(toStation), 'STATION', 'Geçersiz istasyon.');
    assert(fromStation !== toStation, 'SAME_STATION', 'Kaynak ve hedef istasyon aynı olamaz.');
    const allowedTargets = ALLOWED_STATION_TARGETS[fromStation] || [];
    assert(
      allowedTargets.includes(toStation),
      'INVALID_FLOW',
      `İş akışı kuralı: ${fromStation.toLocaleUpperCase('tr-TR')} istasyonundan geriye doğru ${toStation.toLocaleUpperCase('tr-TR')} istasyonuna geçiş yapılamaz.`
    );

    const lines = normalizeLines(d.lines);
    for (const l of lines) {
      const avail = BigInt(sizeStationQty(next, product.id, fromStation, l.size));
      assert(
        avail >= BigInt(l.qtyMills),
        'NO_STOCK',
        `${fromStation.toLocaleUpperCase('tr-TR')} istasyonunda ${l.size} bedeni için yeterli adet yok (Mevcut: ${formatQty(avail.toString())}).`
      );
      const reserved = BigInt(sizeReservedQty(next, product.id, fromStation, l.size));
      assert(
        avail - reserved >= BigInt(l.qtyMills),
        'RESERVED_STOCK',
        `${fromStation.toLocaleUpperCase('tr-TR')} istasyonunda ${l.size} bedeni için ${formatQty(reserved.toString())} adet e-ticaret siparişi rezervesinde (Serbest: ${formatQty((avail - reserved).toString())}).`
      );
      if (!product.sizes.includes(l.size)) product.sizes.push(l.size);
    }

    const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    let partyId = null;
    let partyName = 'İç Atölye';
    let unitFeeMinor = parseMoneyAllowZero(d.unitFee || '0');
    let totalFeeMinor = '0';

    if (d.partyId && String(d.partyId).trim() !== '') {
      const party = need(next, 'parties', d.partyId);
      partyId = party.id;
      partyName = party.name;
      if (BigInt(unitFeeMinor) > 0n) {
        totalFeeMinor = lineAmount(totalQtyMills, unitFeeMinor);
      }
    } else {
      unitFeeMinor = '0';
    }

    const note = plainString(String(d.note || ''), 140, true);
    next.routes.push({
      id: d.id,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      fromStation,
      toStation,
      lines,
      totalQtyMills,
      partyId,
      partyName,
      unitFeeMinor,
      totalFeeMinor,
      note,
      status: 'posted',
      at: cmd.at
    });

    lines.forEach((l, idx) => {
      next.stockMovements.push({
        id: `rout_${cmd.id}_${idx}`,
        productId: product.id,
        station: fromStation,
        size: l.size,
        qtyMills: (-BigInt(l.qtyMills)).toString(),
        source: d.id,
        kind: 'route-out',
        at: cmd.at
      });
      next.stockMovements.push({
        id: `rin_${cmd.id}_${idx}`,
        productId: product.id,
        station: toStation,
        size: l.size,
        qtyMills: l.qtyMills,
        source: d.id,
        kind: 'route-in',
        at: cmd.at
      });
    });

    if (partyId && BigInt(totalFeeMinor) > 0n) {
      next.payableMovements.push({
        id: `ap_${cmd.id}`,
        docId: d.id,
        partyId,
        amountMinor: totalFeeMinor,
        kind: 'route-fee',
        at: cmd.at
      });
    }
  } else if (cmd.type === 'route.update') {
    const r = need(next, 'routes', d.id);
    assert(r.status === 'posted', 'ROUTE_STATUS', 'İptal edilmiş yönlendirme düzenlenemez.');
    const paid = next.allocations.filter(a => a.docId === r.id && a.side === 'payable').reduce((s, a) => s + BigInt(a.amountMinor), 0n);
    const toStation = plainString(d.toStation || r.toStation, 20);
    assert(STATIONS.includes(toStation) && toStation !== r.fromStation, 'STATION', 'Hedef istasyon kaynakla aynı olamaz.');
    assert((ALLOWED_STATION_TARGETS[r.fromStation] || []).includes(toStation), 'INVALID_FLOW', 'Seçilen hedef istasyon üretim akış sırasına aykırı.');
    const lines = normalizeLines(d.lines);
    const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    let partyId = d.partyId ? String(d.partyId).trim() : null;
    let partyName = 'İç Atölye';
    let unitFeeMinor = parseMoneyAllowZero(d.unitFee ?? '0');
    let totalFeeMinor = '0';
    if (partyId) {
      const party = need(next, 'parties', partyId);
      partyName = party.name;
      if (BigInt(unitFeeMinor) > 0n) totalFeeMinor = lineAmount(totalQtyMills, unitFeeMinor);
    } else {
      unitFeeMinor = '0';
    }
    assert(BigInt(totalFeeMinor) >= paid, 'PAID_ROUTE', 'Yeni fason ücreti daha önce ödenmiş tutarın altına düşemez.');

    next.stockMovements = next.stockMovements.filter(m => m.source !== r.id);
    next.payableMovements = next.payableMovements.filter(p => p.docId !== r.id);

    r.toStation = toStation;
    r.lines = lines;
    r.totalQtyMills = totalQtyMills;
    r.partyId = partyId;
    r.partyName = partyName;
    r.unitFeeMinor = unitFeeMinor;
    r.totalFeeMinor = totalFeeMinor;
    if (d.note !== undefined) r.note = plainString(String(d.note || ''), 140, true);

    lines.forEach((l, idx) => {
      next.stockMovements.push({ id: `routu_${cmd.id}_${idx}`, productId: r.productId, station: r.fromStation, size: l.size, qtyMills: (-BigInt(l.qtyMills)).toString(), source: r.id, kind: 'route-out', at: cmd.at });
      next.stockMovements.push({ id: `rinu_${cmd.id}_${idx}`, productId: r.productId, station: toStation, size: l.size, qtyMills: l.qtyMills, source: r.id, kind: 'route-in', at: cmd.at });
    });
    if (partyId && BigInt(totalFeeMinor) > 0n) {
      next.payableMovements.push({ id: `apu_${cmd.id}`, docId: r.id, partyId, amountMinor: totalFeeMinor, kind: 'route-fee', at: cmd.at });
    }
  } else if (cmd.type === 'route.void') {
    const route = need(next, 'routes', d.routeId);
    assert(route.status === 'posted', 'ROUTE_STATUS', 'Bu yönlendirme zaten iptal edilmiş.');
    if (BigInt(route.totalFeeMinor) > 0n) {
      assert(BigInt(docPayableOutstanding(next, route.id)) === BigInt(route.totalFeeMinor), 'PAID_ROUTE', 'Ödemesi yapılmış fason yönlendirmesi iptal edilemez.');
    }
    for (const l of route.lines) {
      const availInTarget = BigInt(sizeStationQty(next, route.productId, route.toStation, l.size));
      assert(availInTarget >= BigInt(l.qtyMills), 'ROUTE_CONSUMED', `${route.toStation.toLocaleUpperCase('tr-TR')} istasyonundaki ${l.size} ürünleri bir sonraki aşamaya geçtiği için geri alınamaz.`);
    }
    route.status = 'void';
    route.voidedAt = cmd.at;
    route.lines.forEach((l, idx) => {
      next.stockMovements.push({ id: `rvo_${cmd.id}_${idx}`, productId: route.productId, station: route.toStation, size: l.size, qtyMills: (-BigInt(l.qtyMills)).toString(), source: route.id, kind: 'route-void-out', at: cmd.at });
      next.stockMovements.push({ id: `rvi_${cmd.id}_${idx}`, productId: route.productId, station: route.fromStation, size: l.size, qtyMills: l.qtyMills, source: route.id, kind: 'route-void-in', at: cmd.at });
    });
    if (route.partyId && BigInt(route.totalFeeMinor) > 0n) {
      next.payableMovements.push({ id: `apv_${cmd.id}`, docId: route.id, partyId: route.partyId, amountMinor: (-BigInt(route.totalFeeMinor)).toString(), kind: 'route-fee-void', at: cmd.at });
    }
  } else if (cmd.type === 'route.delete') {
    const r = need(next, 'routes', d.routeId);
    const relatedAllocations = (next.allocations || []).filter(a => a.docId === r.id);
    const payIds = new Set([
      ...(next.payments || []).filter(p => p.docId === r.id).map(p => p.id),
      ...relatedAllocations.map(a => a.paymentId)
    ]);
    if (payIds.size > 0) {
      next.payments = (next.payments || []).filter(p => !payIds.has(p.id));
      next.allocations = (next.allocations || []).filter(a => !payIds.has(a.paymentId) && a.docId !== r.id);
      next.cashMovements = (next.cashMovements || []).filter(c => !payIds.has(c.paymentId));
    }
    next.allocations = (next.allocations || []).filter(a => a.docId !== r.id);
    next.stockMovements = next.stockMovements.filter(m => m.source !== r.id);
    next.payableMovements = next.payableMovements.filter(p => p.docId !== r.id);
    next.routes = next.routes.filter(x => x.id !== r.id);
  } else if (cmd.type === 'fire.post') {
    assert(uniqueId(d.id), 'ID', 'Fire mutabakat kimliği geçersiz.');
    const party = need(next, 'parties', d.partyId);
    const givenKgMills = parseQuantity(d.givenKg);
    const unitGramMills = parseQuantity(d.unitGram);
    const goodQtyMills = parseQuantity(d.goodQty);
    const returnedKgMills = parseQtyAllowZero(d.returnedKg || '0');
    const tolerancePctMinor = parseMoneyAllowZero(d.tolerancePct || '5');
    const kgPriceMinor = parseMoney(d.kgPrice);

    const netUsedKgMills = (BigInt(goodQtyMills) * BigInt(unitGramMills)) / 1_000_000n;
    const allowedWithFireMills = (netUsedKgMills * (10000n + BigInt(tolerancePctMinor))) / 10000n;
    const accountedKgMills = allowedWithFireMills + BigInt(returnedKgMills);
    const diffMills = BigInt(givenKgMills) > accountedKgMills ? BigInt(givenKgMills) - accountedKgMills : 0n;
    const penaltyMinor = diffMills > 0n ? lineAmount(diffMills.toString(), kgPriceMinor) : '0';

    next.fireChecks.push({
      id: d.id,
      partyId: party.id,
      partyName: party.name,
      givenKgMills,
      unitGramMills,
      goodQtyMills,
      returnedKgMills,
      tolerancePctMinor,
      kgPriceMinor,
      excessKgMills: diffMills.toString(),
      penaltyMinor,
      at: cmd.at
    });

    if (BigInt(penaltyMinor) > 0n) {
      next.receivableMovements.push({
        id: `ar_fire_${cmd.id}`,
        docId: d.id,
        partyId: party.id,
        amountMinor: penaltyMinor,
        kind: 'fire-debit',
        at: cmd.at
      });
    }
  } else if (cmd.type === 'dispatch.post') {
    assert(uniqueId(d.id), 'ID', 'Dağıtım belgesi kimliği geçersiz.');
    assert(!get(next, 'dispatches', d.id), 'DUPLICATE', 'Bu dağıtım fişi zaten kayıtlı.');
    const party = need(next, 'parties', d.partyId);
    const product = need(next, 'products', d.productId);
    const fromStation = plainString(d.fromStation || resolvePartyBoundDepot(party) || 'depo', 20);
    assert(STATIONS.includes(fromStation), 'STATION', 'Geçersiz çıkış istasyonu.');

    const lines = normalizeLines(d.lines);
    for (const l of lines) {
      const avail = BigInt(sizeStationQty(next, product.id, fromStation, l.size));
      assert(
        avail >= BigInt(l.qtyMills),
        'NO_STOCK',
        `Seçilen istasyonda ${l.size} bedeni için yeterli stok yok (Mevcut: ${formatQty(avail.toString())}).`
      );
      if (!d.allowReservedOverride) {
        const reserved = BigInt(sizeReservedQty(next, product.id, fromStation, l.size));
        assert(
          avail - reserved >= BigInt(l.qtyMills),
          'RESERVED_STOCK',
          `${fromStation.toLocaleUpperCase('tr-TR')} deposunda ${l.size} bedeni için ${formatQty(reserved.toString())} adet e-ticaret siparişi rezervesinde (Serbest sevk edilebilir: ${formatQty((avail - reserved).toString())}).`
        );
      }
    }

    const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    const unitPriceMinor = parseMoneyAllowZero(d.unitPrice !== undefined ? d.unitPrice : '0');
    const amountMinor = BigInt(unitPriceMinor) > 0n ? lineAmount(totalQtyMills, unitPriceMinor) : '0';
    let ledgerSide = 'none';
    if (BigInt(amountMinor) > 0n) {
      ledgerSide = isPayablePartyRole(party.role) ? 'payable' : 'receivable';
    }
    const note = plainString(String(d.note || ''), 140, true);

    next.dispatches.push({
      id: d.id,
      partyId: party.id,
      partyName: party.name,
      partyRole: party.role,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      fromStation,
      lines,
      totalQtyMills,
      unitPriceMinor,
      amountMinor,
      ledgerSide,
      note,
      status: 'posted',
      at: cmd.at
    });

    lines.forEach((l, idx) => {
      next.stockMovements.push({
        id: `dsp_${cmd.id}_${idx}`,
        productId: product.id,
        station: fromStation,
        size: l.size,
        qtyMills: (-BigInt(l.qtyMills)).toString(),
        source: d.id,
        kind: 'dispatch-out',
        at: cmd.at
      });
    });

    if (ledgerSide === 'receivable') {
      next.receivableMovements.push({ id: `ar_${cmd.id}`, docId: d.id, partyId: party.id, amountMinor, kind: 'dispatch-ar', at: cmd.at });
    } else if (ledgerSide === 'payable') {
      next.payableMovements.push({ id: `ap_${cmd.id}`, docId: d.id, partyId: party.id, amountMinor, kind: 'dispatch-ap', at: cmd.at });
    }
  } else if (cmd.type === 'dispatch.update') {
    const dsp = need(next, 'dispatches', d.id);
    assert(dsp.status === 'posted', 'DISPATCH_STATUS', 'İptal edilmiş dağıtım düzenlenemez.');
    const paid = next.allocations.filter(a => a.docId === dsp.id).reduce((s, a) => s + BigInt(a.amountMinor), 0n);
    const lines = normalizeLines(d.lines);
    const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    const unitPriceMinor = parseMoneyAllowZero(d.unitPrice ?? '0');
    const amountMinor = BigInt(unitPriceMinor) > 0n ? lineAmount(totalQtyMills, unitPriceMinor) : '0';
    assert(BigInt(amountMinor) >= paid, 'PAID_DISPATCH', 'Yeni tutar tahsil edilmiş/ödenmiş miktarın altına düşemez.');

    next.stockMovements = next.stockMovements.filter(m => m.source !== dsp.id);
    next.receivableMovements = next.receivableMovements.filter(r => r.docId !== dsp.id);
    next.payableMovements = next.payableMovements.filter(p => p.docId !== dsp.id);

    for (const l of lines) {
      const avail = BigInt(sizeStationQty(next, dsp.productId, dsp.fromStation, l.size));
      assert(avail >= BigInt(l.qtyMills), 'NO_STOCK', `${dsp.fromStation.toUpperCase()} deposunda ${l.size} için yeterli stok yok.`);
      if (!d.allowReservedOverride) {
        const reserved = BigInt(sizeReservedQty(next, dsp.productId, dsp.fromStation, l.size));
        assert(avail - reserved >= BigInt(l.qtyMills), 'RESERVED_STOCK', `${dsp.fromStation.toUpperCase()} deposunda ${l.size} için e-ticaret rezerve stoğu aşılamaz.`);
      }
    }

    dsp.lines = lines;
    dsp.totalQtyMills = totalQtyMills;
    dsp.unitPriceMinor = unitPriceMinor;
    dsp.amountMinor = amountMinor;
    if (d.note !== undefined) dsp.note = plainString(String(d.note || ''), 140, true);
    const party = need(next, 'parties', dsp.partyId);
    dsp.ledgerSide = BigInt(amountMinor) > 0n ? (isPayablePartyRole(party.role) ? 'payable' : 'receivable') : 'none';

    lines.forEach((l, idx) => {
      next.stockMovements.push({ id: `dspu_${cmd.id}_${idx}`, productId: dsp.productId, station: dsp.fromStation, size: l.size, qtyMills: (-BigInt(l.qtyMills)).toString(), source: dsp.id, kind: 'dispatch-out', at: cmd.at });
    });
    if (dsp.ledgerSide === 'receivable') {
      next.receivableMovements.push({ id: `aru_${cmd.id}`, docId: dsp.id, partyId: dsp.partyId, amountMinor, kind: 'dispatch-ar', at: cmd.at });
    } else if (dsp.ledgerSide === 'payable') {
      next.payableMovements.push({ id: `apu_${cmd.id}`, docId: dsp.id, partyId: dsp.partyId, amountMinor, kind: 'dispatch-ap', at: cmd.at });
    }
  } else if (cmd.type === 'dispatch.void') {
    const dsp = need(next, 'dispatches', d.dispatchId);
    assert(dsp.status === 'posted', 'DISPATCH_STATUS', 'Bu dağıtım belgesi zaten iptal edilmiş.');
    if (dsp.ledgerSide === 'receivable') {
      assert(BigInt(docReceivableOutstanding(next, dsp.id)) === BigInt(dsp.amountMinor), 'PAID_DISPATCH', 'Tahsilatı alınmış dağıtım fişi iptal edilemez.');
    } else if (dsp.ledgerSide === 'payable') {
      assert(BigInt(docPayableOutstanding(next, dsp.id)) === BigInt(dsp.amountMinor), 'PAID_DISPATCH', 'Ödemesi yapılmış dağıtım fişi iptal edilemez.');
    }
    dsp.status = 'void';
    dsp.voidedAt = cmd.at;
    dsp.lines.forEach((l, idx) => {
      next.stockMovements.push({ id: `dspv_${cmd.id}_${idx}`, productId: dsp.productId, station: dsp.fromStation, size: l.size, qtyMills: l.qtyMills, source: dsp.id, kind: 'dispatch-void', at: cmd.at });
    });
    if (dsp.ledgerSide === 'receivable') {
      next.receivableMovements.push({ id: `arv_${cmd.id}`, docId: dsp.id, partyId: dsp.partyId, amountMinor: (-BigInt(dsp.amountMinor)).toString(), kind: 'dispatch-ar-void', at: cmd.at });
    } else if (dsp.ledgerSide === 'payable') {
      next.payableMovements.push({ id: `apv_${cmd.id}`, docId: dsp.id, partyId: dsp.partyId, amountMinor: (-BigInt(dsp.amountMinor)).toString(), kind: 'dispatch-ap-void', at: cmd.at });
    }
  } else if (cmd.type === 'dispatch.delete') {
    const dsp = need(next, 'dispatches', d.dispatchId);
    const relatedAllocations = (next.allocations || []).filter(a => a.docId === dsp.id);
    const payIds = new Set([
      ...(next.payments || []).filter(p => p.docId === dsp.id).map(p => p.id),
      ...relatedAllocations.map(a => a.paymentId)
    ]);
    const relatedPayments = (next.payments || []).filter(p => payIds.has(p.id));
    for (const py of relatedPayments) {
      if (py.method === 'BANK') {
        let bCard = (next.bankCards || []).find(b => b.name === py.bankName);
        if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
        if (bCard) {
          if (py.side === 'receivable') {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(py.amountMinor)).toString();
          } else {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(py.amountMinor)).toString();
          }
        }
      }
    }
    if (payIds.size > 0) {
      next.payments = (next.payments || []).filter(p => !payIds.has(p.id));
      next.allocations = (next.allocations || []).filter(a => !payIds.has(a.paymentId) && a.docId !== dsp.id);
      next.cashMovements = (next.cashMovements || []).filter(c => !payIds.has(c.paymentId));
    }
    next.allocations = (next.allocations || []).filter(a => a.docId !== dsp.id);
    next.stockMovements = next.stockMovements.filter(m => m.source !== dsp.id);
    next.receivableMovements = next.receivableMovements.filter(r => r.docId !== dsp.id);
    next.payableMovements = next.payableMovements.filter(p => p.docId !== dsp.id);
    next.dispatches = next.dispatches.filter(x => x.id !== dsp.id);
  } else if (cmd.type === 'ecom.saveChannel') {
    const ch = need(next, 'ecomChannels', d.id);
    if (d.syncMinutes !== undefined) ch.syncMinutes = Math.max(1, Math.min(1440, Number(d.syncMinutes) || 5));
    if (d.depot && STATIONS.includes(d.depot)) ch.depot = d.depot;
    if (d.priceList) ch.priceList = plainString(d.priceList, 30);
    if (d.commissionPct !== undefined) ch.commissionPct = plainString(String(d.commissionPct || '0'), 16, true);
    if (d.partyId !== undefined) ch.partyId = plainString(String(d.partyId || ''), 60, true);
    if (d.expenseCardId !== undefined) ch.expenseCardId = plainString(String(d.expenseCardId || ''), 60, true);
    if (d.active !== undefined) ch.active = Boolean(d.active);
  } else if (cmd.type === 'ecom.syncProducts') {
    const enabledProds = next.products.filter(p => (p.card?.ecomEnabled || 'EVET') === 'EVET' && (p.card?.groupCode || 'ÜST') !== 'ÜRETİM');
    enabledProds.forEach(p => {
      p.card = normalizeErpCard({ lastSyncedAt: cmd.at }, p.card || {}, p.sku);
    });
    next.ecomChannels.filter(c => c.active).forEach(c => {
      c.syncedCount = enabledProds.length;
      c.lastSyncAt = cmd.at;
    });
  } else if (cmd.type === 'ecom.orderCreate') {
    assert(uniqueId(d.id), 'ID', 'E-ticaret sipariş kimliği geçersiz.');
    assert(!get(next, 'ecomOrders', d.id), 'DUPLICATE', 'Bu sipariş zaten kayıtlı.');
    const ch = need(next, 'ecomChannels', d.channelId);
    const product = need(next, 'products', d.productId);
    const depot = d.depot && STATIONS.includes(d.depot) ? d.depot : (ch.depot || 'depo');
    const lines = normalizeLines(d.lines);
    const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
    for (const l of lines) {
      const phys = BigInt(sizeStationQty(next, product.id, depot, l.size));
      const alreadyRes = next.ecomOrders
        .filter(o => o.status === 'reserved' && o.productId === product.id && o.depot === depot)
        .reduce((acc, o) => {
          const hit = (o.lines || []).find(x => x.size === l.size);
          return acc + BigInt(hit?.qtyMills || '0');
        }, 0n);
      assert(phys - alreadyRes >= BigInt(l.qtyMills), 'NO_ONLINE_STOCK', `${depot.toUpperCase()} deposunda ${l.size} bedeni için yeterli serbest stok yok (Fiziki: ${formatQty(phys.toString())}, Rezerve: ${formatQty(alreadyRes.toString())}).`);
    }
    const unitPriceMinor = parseMoneyAllowZero(d.unitPrice || '0');
    const amountMinor = BigInt(unitPriceMinor) > 0n ? lineAmount(totalQtyMills, unitPriceMinor) : '0';
    next.ecomOrders.push({
      id: d.id,
      orderNo: plainString(String(d.orderNo || `WEB-${1001 + next.ecomOrders.length}`), 40),
      channelId: ch.id,
      channelName: ch.name,
      channelKind: ch.kind,
      partyId: plainString(String(d.partyId || ch.partyId || ''), 60, true),
      customerName: plainString(String(d.customerName || 'Online Müşteri'), 120),
      cargoFirm: plainString(String(d.cargoFirm || 'Trendyol Express'), 60, true),
      paymentType: plainString(String(d.paymentType || 'Sanal POS / Kredi Kartı'), 60, true),
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      depot,
      lines,
      totalQtyMills,
      unitPriceMinor,
      amountMinor,
      status: 'reserved',
      dispatchId: '',
      at: cmd.at
    });
  } else if (cmd.type === 'ecom.orderFulfill') {
    const ord = need(next, 'ecomOrders', d.orderId);
    assert(ord.status === 'reserved', 'ORDER_STATUS', 'Yalnızca rezerve durumdaki siparişler sevk edilebilir.');
    const product = need(next, 'products', ord.productId);
    let partyId = d.partyId || ord.partyId;
    if (!partyId) {
      let autoParty = next.parties.find(p => p.name.toLocaleLowerCase('tr-TR') === ord.customerName.toLocaleLowerCase('tr-TR'));
      if (!autoParty) {
        partyId = `par_${cmd.id}`;
        autoParty = { id: partyId, code: `WEB-${101 + next.parties.length}`, name: ord.customerName, role: 'musteri', phone: '', email: '', city: '', priceGroup: ord.channelKind === 'B2B' ? 'BAYI_B2B' : 'PERAKENDE_B2C', notes: `${ord.channelName} otomatik cari`, createdAt: cmd.at };
        next.parties.push(autoParty);
      } else {
        partyId = autoParty.id;
      }
    }
    const party = need(next, 'parties', partyId);
    for (const l of ord.lines) {
      const avail = BigInt(sizeStationQty(next, product.id, ord.depot, l.size));
      assert(avail >= BigInt(l.qtyMills), 'NO_STOCK', `${ord.depot.toUpperCase()} deposunda ${l.size} için stok yetersiz.`);
    }
    const dspId = d.dispatchId && uniqueId(d.dispatchId) ? d.dispatchId : `dsp_${cmd.id}`;
    const ledgerSide = BigInt(ord.amountMinor) > 0n ? 'receivable' : 'none';
    next.dispatches.push({
      id: dspId,
      partyId: party.id,
      partyName: party.name,
      partyRole: party.role,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      fromStation: ord.depot,
      lines: ord.lines,
      totalQtyMills: ord.totalQtyMills,
      unitPriceMinor: ord.unitPriceMinor,
      amountMinor: ord.amountMinor,
      ledgerSide,
      note: `[${ord.channelName}] Sipariş #${ord.orderNo} · ${ord.cargoFirm}`,
      status: 'posted',
      at: cmd.at
    });
    ord.lines.forEach((l, idx) => {
      next.stockMovements.push({
        id: `ec_dsp_${cmd.id}_${idx}`,
        productId: product.id,
        station: ord.depot,
        size: l.size,
        qtyMills: (-BigInt(l.qtyMills)).toString(),
        source: dspId,
        kind: 'dispatch-out',
        at: cmd.at
      });
    });
    if (ledgerSide === 'receivable') {
      next.receivableMovements.push({ id: `ar_ec_${cmd.id}`, docId: dspId, partyId: party.id, amountMinor: ord.amountMinor, kind: 'dispatch-ar', at: cmd.at });
    }
    ord.status = 'shipped';
    ord.dispatchId = dspId;
    ord.shippedAt = cmd.at;
  } else if (cmd.type === 'ecom.orderCancel') {
    const ord = need(next, 'ecomOrders', d.orderId);
    assert(ord.status === 'reserved', 'ORDER_STATUS', 'Sevk edilmiş veya zaten iptal edilmiş siparişin rezervi çözülemez.');
    ord.status = 'cancelled';
    ord.cancelledAt = cmd.at;
  } else if (cmd.type === 'quote.save') {
    assert(uniqueId(d.id), 'ID', 'Teklif kimliği geçersiz.');
    const product = need(next, 'products', d.productId);
    const party = d.partyId ? get(next, 'parties', d.partyId) : null;
    const qtyMills = parseQuantity(d.qty || '10');
    const unitPriceMinor = parseMoneyAllowZero(d.unitPrice || '0');
    const totalMinor = BigInt(unitPriceMinor) > 0n ? lineAmount(qtyMills, unitPriceMinor) : '0';
    const rec = {
      id: d.id,
      quoteNo: plainString(String(d.quoteNo || `TKL-${202601 + next.quotes.length}`), 32),
      partyId: party?.id || '',
      customerName: plainString(String(party?.name || d.customerName || 'Müşteri Adayı'), 120),
      customerEmail: plainString(String(d.customerEmail || party?.email || ''), 80, true),
      customerPhone: plainString(String(d.customerPhone || party?.phone || ''), 40, true),
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      qtyMills,
      unitPriceMinor,
      currency: plainString(String(d.currency || 'TRY'), 10),
      totalMinor,
      note: plainString(String(d.note || 'Resimli & Teknik Özellikli B2B/B2C Teklif'), 240, true),
      status: d.status === 'onaylandi' ? 'onaylandi' : d.status === 'reddedildi' ? 'reddedildi' : 'bekliyor',
      at: cmd.at
    };
    const idx = next.quotes.findIndex(q => q.id === d.id);
    if (idx >= 0) next.quotes[idx] = rec;
    else next.quotes.push(rec);
  } else if (cmd.type === 'quote.status') {
    const q = need(next, 'quotes', d.id);
    q.status = d.status === 'onaylandi' ? 'onaylandi' : d.status === 'reddedildi' ? 'reddedildi' : 'bekliyor';
  } else if (cmd.type === 'quote.delete') {
    need(next, 'quotes', d.id);
    next.quotes = next.quotes.filter(q => q.id !== d.id);
  } else if (cmd.type === 'payment.receive') {
    assert(uniqueId(d.id), 'ID', 'Tahsilat kimliği geçersiz.');
    assert(!get(next, 'payments', d.id), 'DUPLICATE', 'Bu tahsilat zaten kayıtlı.');
    let doc = get(next, 'dispatches', d.docId)
      || (next.fireChecks || []).find(f => f.id === d.docId)
      || (next.quarantineItems || []).find(q => q.id === d.docId && BigInt(q.penaltyMinor || '0') > 0n)
      || (next.invoices || []).find(iv => iv.id === d.docId);
    if (!doc) {
      const linkedInv = (next.invoices || []).find(iv => iv.id === d.docId && iv.dispatchId);
      if (linkedInv) doc = get(next, 'dispatches', linkedInv.dispatchId);
    }
    assert(!!doc, 'DOC_STATUS', 'Seçilen alacak belgesi bulunamadı.');

    // Alacak faturası ise alacak hareketinin ve ledgerSide varlığını garantiye al
    if (doc && !next.receivableMovements.some(r => r.docId === doc.id)) {
      const invGrand = doc.grandMinor || doc.grandTotalMinor || '0';
      if (BigInt(invGrand) > 0n) {
        next.receivableMovements.push({
          id: `ari_heal_${doc.id}`,
          docId: doc.id,
          partyId: doc.partyId,
          amountMinor: invGrand,
          kind: 'invoice-ar',
          at: cmd.at
        });
        doc.ledgerSide = 'receivable';
      }
    }

    const amountMinor = parseMoney(d.amount);
    const open = BigInt(docReceivableOutstanding(next, doc.id));
    assert(BigInt(amountMinor) <= open, 'OVERPAY', `Tahsilat tutarı açık alacağı (${formatMoney(open.toString())}) aşamaz.`);
    const destPartyId = d.targetPartyId || doc.partyId;
    const paymentMethod = d.method || (d.bankName ? 'BANK' : 'CASH');
    next.payments.push({
      id: d.id,
      docId: doc.id,
      partyId: destPartyId,
      side: 'receivable',
      amountMinor,
      method: paymentMethod,
      bankName: plainString(String(d.bankName || ''), 80, true),
      note: plainString(String(d.note || ''), 160, true),
      at: cmd.at
    });
    next.allocations.push({ id: `al_${cmd.id}`, paymentId: d.id, docId: doc.id, side: 'receivable', amountMinor });
    next.cashMovements.push({ id: `cash_${cmd.id}`, paymentId: d.id, amountMinor, kind: 'collect', at: cmd.at });
    if (paymentMethod === 'BANK') {
      const pBank = plainString(String(d.bankName || ''), 80, true);
      let bCard = (next.bankCards || []).find(b => b.name === pBank || (d.bankCardId && b.id === d.bankCardId));
      if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
      if (bCard) {
        bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(amountMinor)).toString();
      }
    }
    postTdhpVoucher(next, {
      id: `yev_pay_rec_${cmd.id}`,
      date: cmd.at,
      docId: d.id,
      sourceType: 'TAHSILAT',
      description: `Cari Tahsilat [${paymentMethod}]: ${d.note || d.docId}`,
      lines: [
        { accountCode: (paymentMethod === 'BANK' || paymentMethod === 'CARD') ? '102' : '100', debitMinor: amountMinor, creditMinor: '0' },
        { accountCode: '120', debitMinor: '0', creditMinor: amountMinor }
      ]
    });
  } else if (cmd.type === 'payment.pay') {
    assert(uniqueId(d.id), 'ID', 'Ödeme kimliği geçersiz.');
    assert(!get(next, 'payments', d.id), 'DUPLICATE', 'Bu ödeme zaten kayıtlı.');
    const doc = get(next, 'routes', d.docId)
      || get(next, 'dispatches', d.docId)
      || (next.workOrders || []).find(w => w.id === d.docId)
      || (next.purchaseOrders || []).find(po => po.id === d.docId)
      || (next.invoices || []).find(iv => iv.id === d.docId && iv.ledgerSide === 'payable');
    assert(!!doc && doc.status !== 'void', 'DOC_STATUS', 'Seçilen borç belgesi bulunamadı veya iptal edilmiş.');
    assert(!!doc.partyId, 'PARTY', 'Belgede cari kaydı yok.');
    const amountMinor = parseMoney(d.amount);
    const open = BigInt(docPayableOutstanding(next, doc.id));
    assert(open > 0n && BigInt(amountMinor) <= open, 'OVERPAY', `Ödeme tutarı kalan borcu (${formatMoney(open.toString())}) aşamaz.`);
    const paymentMethod = d.method || (d.bankName ? 'BANK' : 'CASH');
    next.payments.push({ id: d.id, docId: doc.id, partyId: doc.partyId, side: 'payable', amountMinor, method: paymentMethod, bankName: plainString(String(d.bankName || ''), 80, true), note: plainString(String(d.note || ''), 100, true), at: cmd.at });
    next.allocations.push({ id: `al_${cmd.id}`, paymentId: d.id, docId: doc.id, side: 'payable', amountMinor });
    next.cashMovements.push({ id: `cash_${cmd.id}`, paymentId: d.id, amountMinor: (-BigInt(amountMinor)).toString(), kind: 'payout', at: cmd.at });
    if (paymentMethod === 'BANK') {
      const pBank = plainString(String(d.bankName || ''), 80, true);
      let bCard = (next.bankCards || []).find(b => b.name === pBank || (d.bankCardId && b.id === d.bankCardId));
      if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
      if (bCard) {
        bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(amountMinor)).toString();
      }
    }
    postTdhpVoucher(next, {
      id: `yev_pay_out_${cmd.id}`,
      date: cmd.at,
      docId: d.id,
      sourceType: 'TEDİYE',
      description: `Cari / Fason Ödeme [${paymentMethod}]: ${d.note || d.docId}`,
      lines: [
        { accountCode: '320', debitMinor: amountMinor, creditMinor: '0' },
        { accountCode: (paymentMethod === 'BANK' || paymentMethod === 'CARD') ? '102' : '100', debitMinor: '0', creditMinor: amountMinor }
      ]
    });
  } else if (cmd.type === 'payment.delete') {
    const py = need(next, 'payments', d.id);
    if (py.method === 'BANK') {
      let bCard = (next.bankCards || []).find(b => b.name === py.bankName);
      if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
      if (bCard) {
        if (py.side === 'receivable') {
          bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(py.amountMinor)).toString();
        } else {
          bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(py.amountMinor)).toString();
        }
      }
    }
    next.allocations = next.allocations.filter(a => a.paymentId !== py.id);
    next.cashMovements = next.cashMovements.filter(c => c.paymentId !== py.id);
    next.payments = next.payments.filter(x => x.id !== py.id);
    removeTdhpVouchersByDocIds(next, new Set([py.id]));
  } else if (cmd.type === 'cash.entry') {
    assert(uniqueId(d.id), 'ID', 'Kasa işlem kimliği geçersiz.');
    const direction = d.direction === 'out' ? 'out' : 'in';
    const title = plainString(d.title, 120);
    const category = plainString(String(d.category || 'Genel'), 40);
    const amountMinor = parseMoney(d.amount);
    const signedMinor = direction === 'out' ? (-BigInt(amountMinor)).toString() : amountMinor;
    next.cashEntries.push({ id: d.id, direction, title, category, amountMinor, signedMinor, at: cmd.at });
    next.cashMovements.push({ id: `cm_${cmd.id}`, entryId: d.id, amountMinor: signedMinor, kind: direction === 'out' ? 'expense' : 'income', at: cmd.at });
    postTdhpVoucher(next, {
      id: `yev_cash_${cmd.id}`,
      date: cmd.at,
      docId: d.id,
      sourceType: direction === 'out' ? 'KASA_TEDIYE' : 'KASA_TAHSIL',
      description: `Kasa İşlemi: ${title}`,
      lines: direction === 'out'
        ? [
            { accountCode: '760', debitMinor: amountMinor, creditMinor: '0' },
            { accountCode: '100', debitMinor: '0', creditMinor: amountMinor }
          ]
        : [
            { accountCode: '100', debitMinor: amountMinor, creditMinor: '0' },
            { accountCode: '600', debitMinor: '0', creditMinor: amountMinor }
          ]
    });
  } else if (cmd.type === 'cash.delete') {
    const ce = need(next, 'cashEntries', d.id);
    next.cashMovements = next.cashMovements.filter(c => c.entryId !== ce.id);
    next.cashEntries = next.cashEntries.filter(x => x.id !== ce.id);
    removeTdhpVouchersByDocIds(next, new Set([ce.id]));
  } else if (cmd.type === 'alarm.save') {
    assert(uniqueId(d.id), 'ID', 'Alarm kimliği geçersiz.');
    const rec = {
      id: d.id,
      title: plainString(d.title, 120),
      category: plainString(String(d.category || 'Fason Teslimat'), 40),
      staff: plainString(String(d.staff || 'P01 • Yönetici'), 60),
      dueAt: plainString(String(d.dueAt || cmd.at), 40),
      note: plainString(String(d.note || ''), 200, true),
      status: d.status === 'tamam' ? 'tamam' : 'bekliyor',
      createdAt: cmd.at
    };
    const idx = next.alarms.findIndex(a => a.id === d.id);
    if (idx >= 0) next.alarms[idx] = rec;
    else next.alarms.push(rec);
  } else if (cmd.type === 'alarm.snooze') {
    const al = need(next, 'alarms', d.id);
    const base = Number.isNaN(Date.parse(al.dueAt)) ? Date.now() : Date.parse(al.dueAt);
    const targetMs = Math.max(Date.now(), base) + 10 * 60000;
    const localIso = new Date(targetMs - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    al.dueAt = localIso;
    al.status = 'bekliyor';
  } else if (cmd.type === 'alarm.done') {
    const al = need(next, 'alarms', d.id);
    al.status = al.status === 'tamam' ? 'bekliyor' : 'tamam';
  } else if (cmd.type === 'alarm.delete') {
    need(next, 'alarms', d.id);
    next.alarms = next.alarms.filter(a => a.id !== d.id);
  } else if (cmd.type === 'task.save') {
    assert(uniqueId(d.id), 'ID', 'Görev kimliği geçersiz.');
    const rec = {
      id: d.id,
      title: plainString(d.title, 120),
      staff: plainString(String(d.staff || 'P07 • Fason Takip'), 60),
      priority: d.priority === 'ACIL' ? 'ACIL' : 'NORMAL',
      dueAt: plainString(String(d.dueAt || cmd.at), 40),
      note: plainString(String(d.note || ''), 240, true),
      done: Boolean(d.done),
      createdAt: cmd.at
    };
    const idx = next.tasks.findIndex(t => t.id === d.id);
    if (idx >= 0) next.tasks[idx] = rec;
    else next.tasks.push(rec);
    if (d.linkAlarm && idx < 0) {
      next.alarms.push({
        id: `alm_${cmd.id}`,
        title: `[Görev] ${rec.title}`,
        category: 'Görev İkazı',
        staff: rec.staff,
        dueAt: rec.dueAt,
        note: rec.note,
        status: 'bekliyor',
        createdAt: cmd.at
      });
    }
  } else if (cmd.type === 'task.toggle') {
    const t = need(next, 'tasks', d.id);
    t.done = !t.done;
  } else if (cmd.type === 'task.delete') {
    need(next, 'tasks', d.id);
    next.tasks = next.tasks.filter(t => t.id !== d.id);
  } else if (cmd.type === 'stock.quickBulkUpdate') {
    const groupFilter = plainString(String(d.groupFilter || 'ALL'), 30, true);
    const mode = plainString(String(d.mode || 'PCT'), 24);
    const priceTarget = plainString(String(d.priceTarget || d.targetField || 'ALL_PRICES'), 30);
    const rawStr = plainString(String(d.value ?? d.val ?? '0').trim(), 24);
    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    const targetBookId = d.stockBookId ? String(d.stockBookId) : '';
    const matched = next.products.filter(p => (!targetBookId || pBookOf(p) === targetBookId) && (groupFilter === 'ALL' || groupFilter === 'TUMU' || (p.card?.groupCode || 'ÜST') === groupFilter));
    assert(matched.length > 0, 'NO_MATCH', 'Seçilen grupta güncellenecek stok kartı bulunamadı.');

    const isNeg = rawStr.startsWith('-');
    const cleanNumStr = isNeg ? rawStr.slice(1).trim() : rawStr.replace(/^\+/, '').trim();
    const applyPriceMath = (curMinorStr) => {
      const cur = BigInt(curMinorStr || '0');
      if (mode === 'FIXED_SALE' || mode === 'fixed_set') return parseMoneyAllowZero(cleanNumStr || '0');
      const pctBps = BigInt(parseMoneyAllowZero(cleanNumStr || '0')); // 10,00 -> 1000
      if (!isNeg && mode !== 'pct_dec') return ((cur * (10000n + pctBps) + 5000n) / 10000n).toString();
      const dec = (cur * (10000n > pctBps ? 10000n - pctBps : 0n) + 5000n) / 10000n;
      return dec.toString();
    };

    for (const p of matched) {
      if (!p.card) p.card = normalizeErpCard({}, {}, p.sku);
      if (mode === 'SET_VAT' || priceTarget === 'vatRate') {
        const vr = plainString(cleanNumStr || '10', 10);
        p.card.vatRate = vr;
        p.card.buyVatRate = vr;
      } else if (priceTarget === 'ALL_PRICES') {
        p.unitPriceMinor = applyPriceMath(p.unitPriceMinor);
        p.card.b2bPriceMinor = applyPriceMath(p.card.b2bPriceMinor || p.unitPriceMinor);
        p.card.retailPriceMinor = applyPriceMath(p.card.retailPriceMinor || p.unitPriceMinor);
        p.card.ecomPriceMinor = applyPriceMath(p.card.ecomPriceMinor || p.unitPriceMinor);
      } else if (priceTarget === 'SALE_ONLY' || priceTarget === 'unitPrice') {
        p.unitPriceMinor = applyPriceMath(p.unitPriceMinor);
      } else if (priceTarget === 'COST_ONLY' || priceTarget === 'costPrice') {
        p.card.costPriceMinor = applyPriceMath(p.card.costPriceMinor);
      } else if (priceTarget === 'b2bPrice') {
        p.card.b2bPriceMinor = applyPriceMath(p.card.b2bPriceMinor);
      } else if (priceTarget === 'retailPrice') {
        p.card.retailPriceMinor = applyPriceMath(p.card.retailPriceMinor);
      } else if (priceTarget === 'ecomPrice') {
        p.card.ecomPriceMinor = applyPriceMath(p.card.ecomPriceMinor);
      }
    }
    next.stockOps.push({
      id: `sop_${cmd.id}`,
      kind: 'HIZLI_FIYAT_DEGISIKLIGI',
      opKind: 'HIZLI_FIYAT_DEGISIKLIGI',
      affectedCount: matched.length,
      summary: `Grup: ${groupFilter} · Hedef: ${priceTarget} · İşlem: ${mode} (${rawStr}) · ${matched.length} Kart Güncellendi`,
      at: cmd.at
    });
  } else if (cmd.type === 'stock.countAdjust') {
    const opId = d.id && uniqueId(d.id) ? d.id : `sop_${cmd.id}`;
    const p = need(next, 'products', d.productId);
    const station = plainString(String(d.station || 'depo'), 20);
    assert(STATIONS.includes(station), 'STATION', 'Geçersiz depo/istasyon.');
    const size = plainString(String(d.size || p.sizes[0] || 'Adet'), 32);
    const opKind = plainString(String(d.opType || d.opKind || 'SAYIM_FAZLASI'), 30);
    const qtyMills = parseQuantity(d.qty);
    const note = plainString(String(d.note || 'Stok Sayım / Sair Fişi'), 160, true);
    if (!p.sizes.includes(size)) p.sizes.push(size);

    const isOut = opKind === 'SAYIM_EKSIGI' || opKind === 'FIRE_CIKIS' || opKind === 'SAIR_CIKIS';
    if (isOut) {
      const avail = BigInt(sizeStationQty(next, p.id, station, size));
      assert(avail >= BigInt(qtyMills), 'NO_STOCK', `${station.toUpperCase()} deposunda ${size} için yeterli stok yok (Mevcut: ${formatQty(avail.toString())}).`);
      const dspId = `adj_${cmd.id}`;
      next.stockMovements.push({
        id: `sma_${cmd.id}`,
        productId: p.id,
        station,
        size,
        qtyMills: (-BigInt(qtyMills)).toString(),
        source: dspId,
        kind: 'dispatch-out',
        at: cmd.at
      });
    } else {
      const lotId = `lot_${cmd.id}`;
      next.lots.push({
        id: lotId,
        lotNo: `SYM-${100 + next.lots.length + 1}`,
        productId: p.id,
        sku: p.sku,
        productName: p.name,
        station,
        lines: [{ size, qtyMills }],
        totalQtyMills: qtyMills,
        rollNo: '',
        dyeLotNo: '',
        note: `[${opKind}] ${note}`,
        status: 'posted',
        at: cmd.at
      });
      next.stockMovements.push({
        id: `sma_${cmd.id}`,
        productId: p.id,
        station,
        size,
        qtyMills,
        source: lotId,
        kind: 'lot-in',
        at: cmd.at
      });
    }
    next.stockOps.push({
      id: opId,
      kind: opKind,
      opKind,
      affectedCount: 1,
      productId: p.id,
      sku: p.sku,
      productName: p.name,
      station,
      size,
      qtyMills,
      summary: `${p.sku} · ${p.name} (${station.toUpperCase()} / ${size}) ${isOut ? '-' : '+'}${formatQty(qtyMills)} Ad · ${note}`,
      at: cmd.at
    });
    const unitCostVal = BigInt(p.card?.costPriceMinor || '0') > 0n
      ? BigInt(p.card.costPriceMinor)
      : BigInt(p.unitPriceMinor || '0');
    const adjValMinor = (BigInt(qtyMills) * unitCostVal + 500n) / 1000n;
    if (adjValMinor > 0n) {
      postTdhpVoucher(next, {
        id: `yev_sym_${cmd.id}`,
        date: cmd.at,
        docId: opId,
        sourceType: opKind,
        description: `Stok Sayım / Fire (${opKind}): ${p.sku} (${formatQty(qtyMills)} Ad)`,
        lines: isOut
          ? [
              { accountCode: '659', debitMinor: adjValMinor.toString(), creditMinor: '0' },
              { accountCode: '153', debitMinor: '0', creditMinor: adjValMinor.toString() }
            ]
          : [
              { accountCode: '153', debitMinor: adjValMinor.toString(), creditMinor: '0' },
              { accountCode: '649', debitMinor: '0', creditMinor: adjValMinor.toString() }
            ]
      });
    }
  } else if (cmd.type === 'stock.mergeCards') {
    const src = need(next, 'products', d.sourceProductId);
    const tgt = need(next, 'products', d.targetProductId);
    assert(src.id !== tgt.id, 'MERGE_SAME', 'Kaynak ve hedef stok kartı aynı olamaz.');
    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    assert(pBookOf(src) === pBookOf(tgt), 'MERGE_BOOK_MISMATCH', 'Farklı stok alanlarına ait kartlar birbirine birleştirilemez.');
    for (const sz of (src.sizes || [])) {
      if (!tgt.sizes.includes(sz)) tgt.sizes.push(sz);
    }
    next.stockMovements.filter(m => m.productId === src.id).forEach(m => { m.productId = tgt.id; });
    next.lots.filter(l => l.productId === src.id).forEach(l => { l.productId = tgt.id; l.sku = tgt.sku; l.productName = tgt.name; });
    next.routes.filter(r => r.productId === src.id).forEach(r => { r.productId = tgt.id; r.sku = tgt.sku; r.productName = tgt.name; });
    next.dispatches.filter(x => x.productId === src.id).forEach(x => { x.productId = tgt.id; x.sku = tgt.sku; x.productName = tgt.name; });
    (next.ecomOrders || []).filter(o => o.productId === src.id).forEach(o => { o.productId = tgt.id; o.sku = tgt.sku; o.productName = tgt.name; });
    (next.quotes || []).filter(q => q.productId === src.id).forEach(q => { q.productId = tgt.id; q.sku = tgt.sku; q.productName = tgt.name; });
    (next.invoices || []).filter(iv => iv.productId === src.id).forEach(iv => { iv.productId = tgt.id; iv.sku = tgt.sku; iv.productName = tgt.name; });
    next.products = next.products.filter(x => x.id !== src.id);
    next.stockOps.push({
      id: `mrg_${cmd.id}`,
      kind: 'STOK_BIRLESTIRME',
      opKind: 'STOK_BIRLESTIRME',
      affectedCount: 2,
      summary: `Mükerrer kart (${src.sku} · ${src.name}) tüm hareketleriyle (${tgt.sku} · ${tgt.name}) kartına birleştirildi.`,
      at: cmd.at
    });
  } else if (cmd.type === 'cheque.save') {
    assert(uniqueId(d.id), 'ID', 'Çek/Senet kimliği geçersiz.');
    const party = d.partyId ? get(next, 'parties', d.partyId) : null;
    const amountMinor = parseMoney(d.amount);
    const rawKind = String(d.kind || d.docType || 'MUSTERI_CEK');
    const kind = rawKind === 'KENDI_CEKIMIZ' ? 'KENDI_CEKIMIZ' : (rawKind.includes('SENET') || rawKind.includes('SENED') ? 'MUSTERI_SENET' : 'MUSTERI_CEK');
    const endorsed = plainString(String(d.endorsedTo || d.endorseTarget || ''), 100, true);
    const rec = {
      id: d.id,
      bordroNo: plainString(String(d.bordroNo || `BRD-${1001 + next.cheques.length}`), 32),
      kind,
      docType: kind === 'MUSTERI_SENET' ? 'MUSTERI_SENEDI' : (kind === 'KENDI_CEKIMIZ' ? 'KENDI_CEKIMIZ' : 'MUSTERI_CEKI'),
      serialNo: plainString(String(d.serialNo || `CHK-${9001 + next.cheques.length}`), 40),
      partyId: party?.id || '',
      partyName: plainString(String(party?.name || d.partyName || 'Ticari Cari'), 120),
      bankName: plainString(String(d.bankName || 'Garanti BBVA'), 80, true),
      dueDate: plainString(String(d.dueDate || '2026-12-15'), 24),
      amountMinor,
      currency: plainString(String(d.currency || 'TRY'), 10),
      status: plainString(String(d.status || 'PORTFÖYDE'), 32),
      endorsedTo: endorsed,
      endorseTarget: endorsed,
      note: plainString(String(d.note || ''), 180, true),
      at: cmd.at
    };
    const idx = next.cheques.findIndex(c => c.id === d.id);
    if (idx >= 0) next.cheques[idx] = rec;
    else next.cheques.push(rec);
  } else if (cmd.type === 'cheque.status') {
    const cq = need(next, 'cheques', d.id);
    const nextSt = plainString(d.status, 32);
    cq.status = nextSt;
    if (d.endorsedTo !== undefined || d.endorseTarget !== undefined) {
      const endTarget = plainString(String(d.endorsedTo ?? d.endorseTarget ?? ''), 100, true);
      cq.endorsedTo = endTarget;
      cq.endorseTarget = endTarget;
    }
    if (d.postToCash && !cq.cashEntryId && (nextSt === 'TAHSİL EDİLDİ' || nextSt === 'ÖDENDİ')) {
      const isOut = cq.kind === 'KENDI_CEKIMIZ' || cq.docType === 'KENDI_CEKIMIZ' || nextSt === 'ÖDENDİ';
      const ceId = `ce_cq_${cmd.id}`;
      const signedMinor = isOut ? (-BigInt(cq.amountMinor)).toString() : cq.amountMinor;
      next.cashEntries.push({
        id: ceId,
        direction: isOut ? 'out' : 'in',
        title: `${cq.bordroNo} · ${cq.partyName} (${nextSt})`,
        category: 'Çek/Senet',
        amountMinor: cq.amountMinor,
        signedMinor,
        at: cmd.at
      });
      next.cashMovements.push({ id: `cm_cq_${cmd.id}`, entryId: ceId, amountMinor: signedMinor, kind: isOut ? 'expense' : 'income', at: cmd.at });
      cq.cashEntryId = ceId;
    }
  } else if (cmd.type === 'cheque.delete') {
    const cq = need(next, 'cheques', d.id);
    if (cq.cashEntryId) {
      next.cashMovements = next.cashMovements.filter(c => c.entryId !== cq.cashEntryId);
      next.cashEntries = next.cashEntries.filter(x => x.id !== cq.cashEntryId);
    }
    next.cheques = next.cheques.filter(x => x.id !== cq.id);
  } else if (cmd.type === 'invoice.post') {
    assert(uniqueId(d.id), 'ID', 'Fatura kimliği geçersiz.');
    const rawDocKind = String(d.docKind || d.invType || 'SATIS_FATURA');
    const invType = ['SATIS_FATURA', 'ALIS_FATURA', 'IADE_FATURA'].includes(rawDocKind) ? rawDocKind : 'SATIS_FATURA';
    const profile = plainString(String(d.profile || d.eDocType || 'E-FATURA'), 36);
    const invNo = plainString(String(d.invoiceNo || d.invNo || `BRZ2026${String(100001 + next.invoices.length).slice(-6)}`), 32);
    let existingInv = get(next, 'invoices', d.id);
    if (!existingInv && (d.invoiceNo || d.invNo)) {
      const sameNoInv = (next.invoices || []).find(x =>
        (x.invoiceNo === invNo || x.invNo === invNo) &&
        (!d.partyId || x.partyId === d.partyId) &&
        (x.docKind || x.invType || 'SATIS_FATURA') === invType
      );
      if (sameNoInv) {
        existingInv = sameNoInv;
        d.id = sameNoInv.id;
      }
    }
    const prevCreatedAt = existingInv?.createdAt || existingInv?.at || null;
    if (existingInv) {
      const prevAllocations = (next.allocations || []).filter(a => a.docId === existingInv.id);
      const prevPayIds = new Set([
        `pay_inv_${existingInv.id}`,
        ...(next.payments || []).filter(p => p.docId === existingInv.id).map(p => p.id),
        ...prevAllocations.map(a => a.paymentId)
      ]);
      const prevPayments = (next.payments || []).filter(p => prevPayIds.has(p.id));
      for (const py of prevPayments) {
        if (py.method === 'BANK') {
          let bCard = (next.bankCards || []).find(b => b.name === py.bankName);
          if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
          if (bCard) {
            if (py.side === 'receivable') {
              bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(py.amountMinor)).toString();
            } else {
              bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(py.amountMinor)).toString();
            }
          }
        }
      }
      if (prevPayIds.size > 0) {
        next.payments = (next.payments || []).filter(p => !prevPayIds.has(p.id));
        next.allocations = (next.allocations || []).filter(a => !prevPayIds.has(a.paymentId) && a.docId !== existingInv.id);
        next.cashMovements = (next.cashMovements || []).filter(c => !prevPayIds.has(c.paymentId));
      }
      next.allocations = (next.allocations || []).filter(a => a.docId !== existingInv.id);
      next.stockMovements = (next.stockMovements || []).filter(m => m.source !== existingInv.id);
      next.lots = (next.lots || []).filter(l => l.id !== `lot_inv_${existingInv.id}` && !l.id.startsWith(`lot_auto_${existingInv.id}`) && !String(l.note || '').includes(`#${existingInv.invNo}`));
      next.receivableMovements = (next.receivableMovements || []).filter(r => r.docId !== existingInv.id);
      next.payableMovements = (next.payableMovements || []).filter(p => p.docId !== existingInv.id);
      next.workOrders = (next.workOrders || []).filter(w => w.id !== `wo_inv_${existingInv.id}`);
      next.invoices = next.invoices.filter(x => x.id !== existingInv.id);
      removeTdhpVouchersByDocIds(next, new Set([existingInv.id, ...prevPayIds]));
    }
    const ettn = plainString(String(d.ettn || `ETTN-${cmd.id.slice(-12).toUpperCase()}-2026`), 64);

    let party, prod, qtyMills, unitPriceMinor, dispatchLinked = false, station = 'depo', size = 'Adet';
    if (d.dispatchId) {
      const dsp = need(next, 'dispatches', d.dispatchId);
      party = need(next, 'parties', dsp.partyId);
      prod = need(next, 'products', dsp.productId);
      qtyMills = dsp.totalQtyMills;
      unitPriceMinor = BigInt(dsp.unitPriceMinor || '0') > 0n ? dsp.unitPriceMinor : prod.unitPriceMinor;
      station = dsp.fromStation;
      size = dsp.lines[0]?.size || 'Adet';
      dispatchLinked = true;
    } else {
      party = need(next, 'parties', d.partyId);
      const effProdId = d.productId || (Array.isArray(d.lines) && d.lines.find(l => l.productId)?.productId);
      prod = need(next, 'products', effProdId);
      if (!d.productId) d.productId = effProdId;
      const partyBoundSt = resolvePartyBoundDepot(party);
      station = d.station && STATIONS.includes(d.station)
        ? d.station
        : (partyBoundSt && STATIONS.includes(partyBoundSt) ? partyBoundSt : (invType === 'ALIS_FATURA' ? 'giris' : 'depo'));
      size = plainString(String(d.size || prod.sizes[0] || 'Adet'), 32);
      qtyMills = parseQuantity(d.qty || '10');
      unitPriceMinor = parseMoneyAllowZero(d.unitPrice || '0');
    }

    let netMinor = BigInt(lineAmount(qtyMills, unitPriceMinor));
    const vatPct = BigInt(Math.max(0, Math.min(100, Number(String(d.vatRate ?? prod.card?.vatRate ?? '10').replace(',', '.')) || 0)));
    let vatMinor = (netMinor * vatPct + 50n) / 100n;
    if (Array.isArray(d.lines) && d.lines.length > 0) {
      let sumNet = 0n;
      let sumVat = 0n;
      let sumQtyMills = 0n;
      for (const ln of d.lines) {
        const lQty = parseQuantity(ln.qty || '1');
        const lPrice = parseMoneyAllowZero(ln.unitPrice || '0');
        const lBase = BigInt(lineAmount(lQty, lPrice));
        const lDiscPct = BigInt(Math.max(0, Math.min(100, Math.round(Number(String(ln.discountPct ?? '0').replace(',', '.')) || 0))));
        const lDisc = (lBase * lDiscPct + 50n) / 100n;
        const lNet = lBase > lDisc ? (lBase - lDisc) : 0n;
        const rawLv = ln.vatRate !== undefined && ln.vatRate !== '' ? ln.vatRate : (d.vatRate !== undefined && d.vatRate !== '' ? d.vatRate : '10');
        const lVatPct = BigInt(Math.max(0, Math.min(100, Number(String(rawLv).replace(',', '.')) || 0)));
        const lVat = (lNet * lVatPct + 50n) / 100n;
        sumNet += lNet;
        sumVat += lVat;
        sumQtyMills += BigInt(lQty);
      }
      netMinor = sumNet;
      vatMinor = sumVat;
      qtyMills = sumQtyMills.toString();
    }
    const grandTotalMinor = (netMinor + vatMinor).toString();
    const withholding = plainString(String(d.withholding || 'Tevkifatsız (0/10)'), 48, true);

    let ledgerSide = 'none';
    const IMALAT_STATIONS = ['kesim', 'baski', 'dikim', 'nakis', 'utu'];
    const partyBoundDepot = resolvePartyBoundDepot(party);
    const isFasonSevk = !dispatchLinked && invType !== 'ALIS_FATURA' && invType !== 'IADE_FATURA' && (
      Boolean(d.fasonOutMode) ||
      IMALAT_STATIONS.includes(station) ||
      (
        (['fason_yaptirdigim', 'imalat_kesimhane', 'imalat_baski', 'imalat_dikimhane', 'imalat_nakis', 'imalat_paket'].includes(party.role) ||
         IMALAT_STATIONS.includes(partyBoundDepot)) &&
        invType === 'SATIS_FATURA'
      )
    );
    if (isFasonSevk) {
      const targetFasonStation = IMALAT_STATIONS.includes(station)
        ? station
        : (IMALAT_STATIONS.includes(partyBoundDepot) ? partyBoundDepot : 'dikim');

      // Mağaza (depo) stoğu ile İmalat/Fason stoğu birbirine ASLA karışmaz!
      // Eğer seçilen stok kartı Mağaza (depo) stoğuna sahipse ve imalat istasyonlarında stoğu yoksa:
      // Mağaza kartının stoğundan 1 adet bile düşülmez; bu model için ayrı bir İmalat Stok Kartı ([İMALAT]) otomatik açılır/kullanılır!
      const imalatPoolStations = ['giris', 'kesim', 'baski', 'dikim', 'nakis', 'utu'];
      const prodImalatMills = imalatPoolStations.reduce((acc, s) => acc + BigInt(productStationQty(next, prod.id, s)), 0n);
      const prodMagazaMills = BigInt(productStationQty(next, prod.id, 'depo'));
      if (prod.card?.stockScope === 'magaza' || (prodImalatMills === 0n && prodMagazaMills > 0n)) {
        const baseSku = prod.sku.replace(/-(?:İM|IM)$/i, '');
        const imalatSku = `${baseSku}-İM`;
        let imalatProd = next.products.find(p =>
          p.id !== prod.id && (
            p.card?.parentMagazaProductId === prod.id ||
            p.sku.toLocaleUpperCase('tr-TR') === imalatSku.toLocaleUpperCase('tr-TR') ||
            p.sku.toLocaleUpperCase('tr-TR') === `${baseSku}-IM`.toLocaleUpperCase('tr-TR')
          )
        );
        if (!imalatProd) {
          const baseImId = `prd_im_${prod.id.replace(/^prd_/, '')}`;
          const imId = next.products.some(p => p.id === baseImId) ? `${baseImId}_${next.products.length + 1}` : baseImId;
          const cleanName = prod.name.replace(/\s*\[(?:MAĞAZA|İMALAT|IMALAT)\]\s*/gi, '').trim();
          imalatProd = {
            ...structuredClone(prod),
            id: imId,
            sku: imalatSku,
            name: `${cleanName} [İMALAT]`,
            card: {
              ...(structuredClone(prod.card || {})),
              stockScope: 'imalat',
              stockBookId: prod.card?.stockBookId || 'book_imalat',
              defaultDepot: targetFasonStation,
              parentMagazaProductId: prod.id,
              batchOutputQty: formatQty(qtyMills)
            },
            createdAt: cmd.at
          };
          next.products.push(imalatProd);
        }
        prod = imalatProd;
      }

      const preferredSource = (STATIONS.includes(d.fromStation) && d.fromStation !== 'depo' && d.fromStation !== targetFasonStation) ? d.fromStation : '';
      const candidateSources = [
        ...(preferredSource ? [preferredSource] : []),
        ...['kesim', 'giris', 'dikim', 'baski', 'nakis', 'utu'].filter(s => s !== targetFasonStation && s !== preferredSource)
      ];
      let firstMovedSource = '';
      let remainingToEnsure = BigInt(qtyMills) - BigInt(productStationQty(next, prod.id, targetFasonStation));
      let moveSeq = 0;
      if (remainingToEnsure > 0n) {
        for (const candSt of candidateSources) {
          if (remainingToEnsure <= 0n) break;
          let stMoved = 0n;
          const sizesToCheck = [size, ...(prod.sizes || []).filter(sz => sz !== size)];
          for (const sz of sizesToCheck) {
            if (remainingToEnsure <= 0n) break;
            const availSz = BigInt(sizeStationQty(next, prod.id, candSt, sz));
            if (availSz <= 0n) continue;
            const take = availSz >= remainingToEnsure ? remainingToEnsure : availSz;
            moveSeq += 1;
            if (!firstMovedSource) firstMovedSource = candSt;
            next.stockMovements.push({
              id: `smi_fout_${cmd.id}_${moveSeq}`,
              productId: prod.id,
              station: candSt,
              size: sz,
              qtyMills: (-take).toString(),
              source: d.id,
              kind: 'route-out',
              at: cmd.at
            });
            next.stockMovements.push({
              id: `smi_fin_${cmd.id}_${moveSeq}`,
              productId: prod.id,
              station: targetFasonStation,
              size: sz,
              qtyMills: take.toString(),
              source: d.id,
              kind: 'route-in',
              at: cmd.at
            });
            remainingToEnsure -= take;
            stMoved += take;
          }
        }
      }
      const sourceStation = firstMovedSource || preferredSource;
      if (remainingToEnsure > 0n) {
        if (!prod.sizes.includes(size)) prod.sizes.push(size);
        next.lots.push({
          id: `lot_fason_${cmd.id}`,
          lotNo: `FSN-${invNo.slice(-5)}`,
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          station: targetFasonStation,
          lines: [{ size, qtyMills: remainingToEnsure.toString() }],
          totalQtyMills: remainingToEnsure.toString(),
          rollNo: '',
          dyeLotNo: '',
          note: `Fason Sevk #${invNo}`,
          status: 'posted',
          at: cmd.at
        });
        next.stockMovements.push({
          id: `smi_fauto_${cmd.id}`,
          productId: prod.id,
          station: targetFasonStation,
          size,
          qtyMills: remainingToEnsure.toString(),
          source: d.id,
          kind: 'lot-in',
          at: cmd.at
        });
      }
      station = targetFasonStation;
      const openWoExists = (next.workOrders || []).some(w => w.id === `wo_inv_${d.id}`);
      if (!openWoExists) {
        const woNo = `FSN-${invNo.replace(/[^0-9A-Z]/gi, '').slice(-6) || String(101 + next.workOrders.length)}`;
        const procLabels = {
          kesim: 'PR-01 · FASON KESİMHANE',
          baski: 'PR-03 · FASON BASKI',
          dikim: 'PR-02 · FASON DİKİMHANE',
          nakis: 'PR-04 · FASON NAKIŞ',
          utu:   'PR-05 · FASON ÜTÜ & PAKET'
        };
        const pStep = procLabels[targetFasonStation] || 'PR-02 · FASON İMALAT';
        next.workOrders.push({
          id: `wo_inv_${d.id}`,
          woNo,
          bomId: '',
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          colorName: prod.colorName || 'Ekru',
          size,
          lines: [{ size, qtyMills }],
          totalQtyMills: qtyMills,
          plannedQtyMills: qtyMills,
          partyId: party.id,
          partyName: party.name,
          workshopName: party.name,
          processStep: pStep,
          processName: pStep,
          fromStation: sourceStation || 'kesim',
          toStation: targetFasonStation,
          unitFeeMinor: unitPriceMinor,
          fabricKgMills: '0',
          rollNo: prod.card?.rollNo || 'TOP-101',
          dyeLotNo: prod.card?.dyeLotNo || 'KZN-2026',
          dueDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
          status: 'FASONDA_URETIMDE',
          goodQtyMills: '0',
          quarantineQtyMills: '0',
          wasteQtyMills: '0',
          earnedFeeMinor: Boolean(d.postDebtOnSend) ? grandTotalMinor : '0',
          accruedFeeMinor: Boolean(d.postDebtOnSend) ? grandTotalMinor : '0',
          note: d.note || `Fason Takip Fişi #${invNo}`,
          at: cmd.at
        });
      }
      if (Boolean(d.postDebtOnSend) && BigInt(grandTotalMinor) > 0n) {
        ledgerSide = 'payable';
        next.payableMovements.push({ id: `api_fsn_${cmd.id}`, docId: d.id, partyId: party.id, amountMinor: grandTotalMinor, kind: 'fason-wo-fee', at: cmd.at });
      } else if (invType === 'SATIS_FATURA' && BigInt(grandTotalMinor) > 0n) {
        ledgerSide = 'receivable';
        next.receivableMovements.push({ id: `ari_${cmd.id}`, docId: d.id, partyId: party.id, amountMinor: grandTotalMinor, kind: 'invoice-ar', at: cmd.at });
      }
    } else if (!dispatchLinked && BigInt(grandTotalMinor) > 0n) {
      if (invType === 'ALIS_FATURA') {
        ledgerSide = 'payable';
        if (!prod.sizes.includes(size)) prod.sizes.push(size);
        const isFasonWorkshopParty = ['fason_yaptirdigim', 'imalat_kesimhane', 'imalat_baski', 'imalat_dikimhane', 'imalat_nakis', 'imalat_paket'].includes(party.role) || ['kesim', 'baski', 'dikim', 'nakis', 'utu'].includes(resolvePartyBoundDepot(party));
        const isImalatCard = prod.card?.stockScope === 'imalat' || Boolean(prod.card?.stockBookId);
        const isImalatService = Boolean(d.isFasonService) || ((isFasonWorkshopParty || isImalatCard) && !d.forceAddStock && BigInt(productTotalQty(next, prod.id)) > 0n);
        if (isFasonWorkshopParty || isImalatCard) {
          const openWo = (next.workOrders || []).find(w =>
            w.productId === prod.id &&
            w.partyId === party.id &&
            w.status !== 'TAMAMLANDI'
          );
          if (openWo) {
            const prevGood = BigInt(openWo.goodQtyMills || '0');
            openWo.goodQtyMills = (prevGood + BigInt(qtyMills)).toString();
            const totalDone = BigInt(openWo.goodQtyMills) + BigInt(openWo.quarantineQtyMills || '0') + BigInt(openWo.wasteQtyMills || '0');
            openWo.status = totalDone >= BigInt(openWo.plannedQtyMills || openWo.totalQtyMills || '0') ? 'TAMAMLANDI' : 'FASONDA_URETIMDE';
            openWo.returnedAt = cmd.at;
          }
        }
        if (!isImalatService) {
          const linesToMove = (Array.isArray(d.lines) && d.lines.length > 0)
            ? d.lines.filter(l => l.productId)
            : [{ productId: prod.id, size, qty: d.qty || '10' }];
          const effectiveLines = linesToMove.length > 0 ? linesToMove : [{ productId: prod.id, size, qty: d.qty || '10' }];
          const lotId = `lot_inv_${cmd.id}`;
          next.lots.push({
            id: lotId,
            lotNo: `ALS-${invNo.slice(-5)}`,
            productId: prod.id,
            sku: prod.sku,
            productName: prod.name,
            station,
            lines: effectiveLines.map(el => ({ size: el.size || 'Adet', qtyMills: el.qtyMills ? String(el.qtyMills) : parseQuantity(el.qty || '1') })),
            totalQtyMills: qtyMills,
            rollNo: '',
            dyeLotNo: '',
            note: `Alış Faturası #${invNo}`,
            status: 'posted',
            at: cmd.at
          });
          for (let lIdx = 0; lIdx < effectiveLines.length; lIdx++) {
            const ln = effectiveLines[lIdx];
            const lProd = need(next, 'products', ln.productId || prod.id);
            const lSize = plainString(String(ln.size || lProd.sizes[0] || 'Adet'), 32);
            if (!lProd.sizes.includes(lSize)) lProd.sizes.push(lSize);
            const lQtyMills = ln.qtyMills ? String(ln.qtyMills) : parseQuantity(ln.qty || '1');
            const moveId = lIdx === 0 ? `smi_${cmd.id}` : `smi_${cmd.id}_${lIdx}`;
            next.stockMovements.push({ id: moveId, productId: lProd.id, station, size: lSize, qtyMills: lQtyMills, source: d.id, kind: 'lot-in', at: cmd.at });
          }
        }
        next.payableMovements.push({ id: `api_${cmd.id}`, docId: d.id, partyId: party.id, amountMinor: grandTotalMinor, kind: 'invoice-ap', at: cmd.at });
      } else if (invType === 'IADE_FATURA') {
        ledgerSide = 'payable';
        const linesToMove = (Array.isArray(d.lines) && d.lines.length > 0)
          ? d.lines.filter(l => l.productId)
          : [{ productId: prod.id, size, qty: d.qty || '10' }];
        const effectiveLines = linesToMove.length > 0 ? linesToMove : [{ productId: prod.id, size, qty: d.qty || '10' }];
        for (let lIdx = 0; lIdx < effectiveLines.length; lIdx++) {
          const ln = effectiveLines[lIdx];
          const lProd = need(next, 'products', ln.productId || prod.id);
          const lSize = plainString(String(ln.size || lProd.sizes[0] || 'Adet'), 32);
          if (!lProd.sizes.includes(lSize)) lProd.sizes.push(lSize);
          const lQtyMills = ln.qtyMills ? String(ln.qtyMills) : parseQuantity(ln.qty || '1');
          const moveId = lIdx === 0 ? `smi_${cmd.id}` : `smi_${cmd.id}_${lIdx}`;
          next.stockMovements.push({ id: moveId, productId: lProd.id, station, size: lSize, qtyMills: lQtyMills, source: d.id, kind: 'lot-in', at: cmd.at });
        }
        next.payableMovements.push({ id: `api_${cmd.id}`, docId: d.id, partyId: party.id, amountMinor: grandTotalMinor, kind: 'return-ap', at: cmd.at });
      } else {
        ledgerSide = 'receivable';
        const linesToMove = (Array.isArray(d.lines) && d.lines.length > 0)
          ? d.lines.filter(l => l.productId)
          : [{ productId: prod.id, size, qty: d.qty || '10' }];
        const effectiveLines = linesToMove.length > 0 ? linesToMove : [{ productId: prod.id, size, qty: d.qty || '10' }];

        for (let lIdx = 0; lIdx < effectiveLines.length; lIdx++) {
          const ln = effectiveLines[lIdx];
          const lProd = need(next, 'products', ln.productId || prod.id);
          const lSize = plainString(String(ln.size || lProd.sizes[0] || 'Adet'), 32);
          if (!lProd.sizes.includes(lSize)) lProd.sizes.push(lSize);
          const lQtyMills = ln.qtyMills ? String(ln.qtyMills) : parseQuantity(ln.qty || '1');
          const avail = BigInt(sizeStationQty(next, lProd.id, station, lSize));
          const allowNeg = d.allowNegativeStock !== undefined ? Boolean(d.allowNegativeStock) : true;
          if (!allowNeg && !d.allowNoStock) {
            assert(avail >= BigInt(lQtyMills), 'NO_STOCK', `${station.toUpperCase()} deposunda ${lSize} için yeterli stok yok (Mevcut: ${formatQty(avail.toString())}).`);
            const reserved = BigInt(sizeReservedQty(next, lProd.id, station, lSize));
            assert(avail - reserved >= BigInt(lQtyMills), 'RESERVED_STOCK', `${station.toUpperCase()} deposunda ${lSize} için ${formatQty(reserved.toString())} adet e-ticaret rezervesi var (Serbest: ${formatQty((avail - reserved).toString())}).`);
          }
          let remToDeduct = BigInt(lQtyMills);
          let deductSeq = 0;
          const allProdSizes = Array.from(new Set([
            lSize,
            ...(lProd.sizes || []),
            ...next.stockMovements.filter(m => m.productId === lProd.id).map(m => m.size)
          ].filter(Boolean)));
          const candStations = [station, ...['depo', 'utu', 'dikim', 'baski', 'nakis', 'kesim', 'giris'].filter(s => s !== station)];
          for (const cSt of candStations) {
            if (remToDeduct <= 0n) break;
            for (const cSz of allProdSizes) {
              if (remToDeduct <= 0n) break;
              const cAvail = BigInt(sizeStationQty(next, lProd.id, cSt, cSz));
              if (cAvail <= 0n) continue;
              const take = cAvail >= remToDeduct ? remToDeduct : cAvail;
              const mId = (lIdx === 0 && deductSeq === 0) ? `smi_${cmd.id}` : `smi_${cmd.id}_${lIdx}_${deductSeq}`;
              deductSeq += 1;
              next.stockMovements.push({
                id: mId,
                productId: lProd.id,
                station: cSt,
                size: cSz,
                qtyMills: (-take).toString(),
                source: d.id,
                kind: 'dispatch-out',
                at: cmd.at
              });
              remToDeduct -= take;
            }
          }
          if (remToDeduct > 0n) {
            const mId = (lIdx === 0 && deductSeq === 0) ? `smi_${cmd.id}` : `smi_${cmd.id}_${lIdx}_${deductSeq}`;
            next.stockMovements.push({
              id: mId,
              productId: lProd.id,
              station,
              size: lSize,
              qtyMills: (-remToDeduct).toString(),
              source: d.id,
              kind: 'dispatch-out',
              at: cmd.at
            });
          }
        }
        next.receivableMovements.push({ id: `ari_${cmd.id}`, docId: d.id, partyId: party.id, amountMinor: grandTotalMinor, kind: 'invoice-ar', at: cmd.at });
      }
    }

    next.invoices.push({
      id: d.id,
      invoiceNo: invNo,
      invNo,
      ettn,
      docKind: invType,
      invType,
      profile,
      eDocType: profile,
      scenario: profile === 'E-ARŞİV' ? 'EARSIVFATURA' : 'TİCARİFATURA',
      dispatchId: d.dispatchId || '',
      dispatchLinked,
      partyId: party.id,
      partyName: party.name,
      taxOffice: party.taxOffice || 'Merkez',
      taxNo: party.taxNo || '11111111111',
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      station,
      size,
      qtyMills,
      unitPriceMinor,
      vatRate: vatPct.toString(),
      netMinor: netMinor.toString(),
      vatMinor: vatMinor.toString(),
      grandMinor: grandTotalMinor,
      grandTotalMinor,
      withholding,
      ledgerSide,
      gibStatus: plainString(String(d.gibStatus || 'GİB ONAYLI / ZARFLANDI'), 40),
      accPosted: Boolean(d.accPosted ?? true),
      note: plainString(String(d.note || ''), 180, true),
      isApproved: Boolean(d.isApproved !== false),
      dueDate: d.dueDate ? plainString(String(d.dueDate), 24, true) : undefined,
      lines: Array.isArray(d.lines) ? d.lines : undefined,
      createdAt: prevCreatedAt || cmd.at,
      updatedAt: cmd.at,
      at: cmd.at
    });

    if (invType === 'SATIS_FATURA' && d.payMode && d.payMode !== 'OPEN') {
      const payAmtMinor = d.payAmountMinor ? String(d.payAmountMinor) : (d.payAmount ? parseMoneyAllowZero(d.payAmount) : grandTotalMinor);
      if (BigInt(payAmtMinor) > 0n) {
        const payId = d.paymentId || `pay_inv_${cmd.id}`;
        const pMethod = d.payMode || 'CASH';
        const pBank = plainString(String(d.bankName || ''), 80, true);
        const pNote = plainString(String(d.paymentNote || `${invNo} Satış Tahsilatı [${pMethod}]`), 160, true);
        next.payments.push({
          id: payId,
          docId: d.id,
          partyId: party.id,
          side: 'receivable',
          amountMinor: payAmtMinor,
          method: pMethod,
          bankName: pBank,
          note: pNote,
          at: cmd.at
        });
        next.allocations.push({
          id: `al_${cmd.id}_pay`,
          paymentId: payId,
          docId: d.id,
          side: 'receivable',
          amountMinor: payAmtMinor
        });
        next.cashMovements.push({
          id: `cash_${cmd.id}_pay`,
          paymentId: payId,
          amountMinor: payAmtMinor,
          kind: 'collect',
          at: cmd.at
        });
        if (pMethod === 'BANK') {
          let bCard = (next.bankCards || []).find(b => b.name === pBank || (d.bankCardId && b.id === d.bankCardId));
          if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
          if (bCard) {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(payAmtMinor)).toString();
          }
        }
      }
    } else if (invType === 'ALIS_FATURA' && d.payMode && d.payMode !== 'OPEN') {
      const payAmtMinor = d.payAmountMinor ? String(d.payAmountMinor) : (d.payAmount ? parseMoneyAllowZero(d.payAmount) : grandTotalMinor);
      if (BigInt(payAmtMinor) > 0n) {
        const payId = d.paymentId || `pay_inv_${cmd.id}`;
        const pMethod = d.payMode || 'CASH';
        const pBank = plainString(String(d.bankName || ''), 80, true);
        const pNote = plainString(String(d.paymentNote || `${invNo} Alış Ödemesi [${pMethod}]`), 160, true);
        next.payments.push({
          id: payId,
          docId: d.id,
          partyId: party.id,
          side: 'payable',
          amountMinor: payAmtMinor,
          method: pMethod,
          bankName: pBank,
          note: pNote,
          at: cmd.at
        });
        next.allocations.push({
          id: `al_${cmd.id}_pay`,
          paymentId: payId,
          docId: d.id,
          side: 'payable',
          amountMinor: payAmtMinor
        });
        next.cashMovements.push({
          id: `cash_${cmd.id}_pay`,
          paymentId: payId,
          amountMinor: (-BigInt(payAmtMinor)).toString(),
          kind: 'payout',
          at: cmd.at
        });
        if (pMethod === 'BANK') {
          let bCard = (next.bankCards || []).find(b => b.name === pBank || (d.bankCardId && b.id === d.bankCardId));
          if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
          if (bCard) {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(payAmtMinor)).toString();
          }
        }
      }
    }
    if (BigInt(grandTotalMinor) > 0n) {
      if (invType === 'ALIS_FATURA') {
        const alisLines = [];
        if (netMinor > 0n) alisLines.push({ accountCode: '153', debitMinor: netMinor.toString(), creditMinor: '0' });
        if (vatMinor > 0n) alisLines.push({ accountCode: '191', debitMinor: vatMinor.toString(), creditMinor: '0' });
        alisLines.push({ accountCode: '320', debitMinor: '0', creditMinor: grandTotalMinor });
        if (alisLines.length >= 2) {
          postTdhpVoucher(next, {
            id: `yev_inv_${cmd.id}`,
            date: cmd.at,
            docId: d.id,
            sourceType: 'ALIS_FATURA',
            description: `Alış Faturası #${invNo} · ${party.name}`,
            lines: alisLines
          });
        }
      } else if (invType === 'IADE_FATURA') {
        const iadeLines = [];
        if (netMinor > 0n) iadeLines.push({ accountCode: '610', debitMinor: netMinor.toString(), creditMinor: '0' });
        if (vatMinor > 0n) iadeLines.push({ accountCode: '191', debitMinor: vatMinor.toString(), creditMinor: '0' });
        iadeLines.push({ accountCode: '120', debitMinor: '0', creditMinor: grandTotalMinor });
        if (iadeLines.length >= 2) {
          postTdhpVoucher(next, {
            id: `yev_inv_${cmd.id}`,
            date: cmd.at,
            docId: d.id,
            sourceType: 'IADE_FATURA',
            description: `Satıştan İade Faturası #${invNo} · ${party.name}`,
            lines: iadeLines
          });
        }
      } else {
        const satisLines = [{ accountCode: '120', debitMinor: grandTotalMinor, creditMinor: '0' }];
        if (netMinor > 0n) satisLines.push({ accountCode: '600', debitMinor: '0', creditMinor: netMinor.toString() });
        if (vatMinor > 0n) satisLines.push({ accountCode: '391', debitMinor: '0', creditMinor: vatMinor.toString() });
        if (satisLines.length >= 2) {
          postTdhpVoucher(next, {
            id: `yev_inv_${cmd.id}`,
            date: cmd.at,
            docId: d.id,
            sourceType: 'SATIS_FATURA',
            description: `Satış Faturası #${invNo} · ${party.name}`,
            lines: satisLines
          });
        }
      }
      if ((invType === 'SATIS_FATURA' || invType === 'ALIS_FATURA') && d.payMode && d.payMode !== 'OPEN') {
        const pAmtStr = d.payAmountMinor ? String(d.payAmountMinor) : (d.payAmount ? parseMoneyAllowZero(d.payAmount) : grandTotalMinor);
        if (BigInt(pAmtStr) > 0n) {
          const pMethod = d.payMode || 'CASH';
          const accLiquid = (pMethod === 'BANK' || pMethod === 'CARD') ? '102' : '100';
          postTdhpVoucher(next, {
            id: `yev_invpay_${cmd.id}`,
            date: cmd.at,
            docId: d.id,
            sourceType: 'FATURA_KAPAMA',
            description: `Fatura #${invNo} Peşin ${invType === 'ALIS_FATURA' ? 'Ödeme' : 'Tahsilat'} [${pMethod}]`,
            lines: invType === 'ALIS_FATURA'
              ? [
                  { accountCode: '320', debitMinor: pAmtStr, creditMinor: '0' },
                  { accountCode: accLiquid, debitMinor: '0', creditMinor: pAmtStr }
                ]
              : [
                  { accountCode: accLiquid, debitMinor: pAmtStr, creditMinor: '0' },
                  { accountCode: '120', debitMinor: '0', creditMinor: pAmtStr }
                ]
          });
        }
      }
    }
  } else if (cmd.type === 'invoice.updateApproval') {
    const inv = need(next, 'invoices', d.id);
    inv.isApproved = Boolean(d.isApproved !== false);
  } else if (cmd.type === 'invoice.edonusum') {
    const inv = need(next, 'invoices', d.id);
    if (d.gibStatus !== undefined) inv.gibStatus = plainString(d.gibStatus, 40);
    if (d.accPosted !== undefined) inv.accPosted = Boolean(d.accPosted);
  } else if (cmd.type === 'invoice.delete') {
    const inv = need(next, 'invoices', d.id);
    const relatedAllocations = (next.allocations || []).filter(a => a.docId === inv.id);
    const autoPayIds = new Set([
      `pay_inv_${inv.id}`,
      ...(next.payments || []).filter(p => p.docId === inv.id).map(p => p.id),
      ...relatedAllocations.map(a => a.paymentId)
    ]);
    const relatedPayments = (next.payments || []).filter(p => autoPayIds.has(p.id));
    for (const py of relatedPayments) {
      if (py.method === 'BANK') {
        let bCard = (next.bankCards || []).find(b => b.name === py.bankName);
        if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
        if (bCard) {
          if (py.side === 'receivable') {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(py.amountMinor)).toString();
          } else {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(py.amountMinor)).toString();
          }
        }
      }
    }
    if (autoPayIds.size > 0) {
      next.payments = (next.payments || []).filter(p => !autoPayIds.has(p.id));
      next.allocations = (next.allocations || []).filter(a => !autoPayIds.has(a.paymentId) && a.docId !== inv.id);
      next.cashMovements = (next.cashMovements || []).filter(c => !autoPayIds.has(c.paymentId));
    }
    next.allocations = (next.allocations || []).filter(a => a.docId !== inv.id);
    next.stockMovements = next.stockMovements.filter(m => m.source !== inv.id);
    next.lots = next.lots.filter(l => l.id !== `lot_inv_${inv.id}` && !l.id.startsWith(`lot_auto_${inv.id}`) && !String(l.note || '').includes(`#${inv.invNo}`));
    next.receivableMovements = next.receivableMovements.filter(r => r.docId !== inv.id);
    next.payableMovements = next.payableMovements.filter(p => p.docId !== inv.id);
    next.workOrders = (next.workOrders || []).filter(w => w.id !== `wo_inv_${inv.id}`);
    next.invoices = next.invoices.filter(x => x.id !== inv.id);
    removeTdhpVouchersByDocIds(next, new Set([inv.id, ...autoPayIds]));
  } else if (cmd.type === 'crm.saveNote') {
    assert(uniqueId(d.id), 'ID', 'Görüşme kimliği geçersiz.');
    const party = need(next, 'parties', d.partyId);
    const subject = plainString(String(d.subject || d.topic || 'Sezon Sipariş & Koleksiyon Görüşmesi'), 140);
    const detail = plainString(String(d.detail ?? d.summary ?? ''), 300, true);
    const nextFollowUp = plainString(String(d.nextFollowUp || d.nextActionDate || ''), 32, true);
    const outcome = plainString(String(d.outcome || 'AÇIK TAKİP'), 40);
    const rec = {
      id: d.id,
      partyId: party.id,
      partyName: party.name,
      subject,
      topic: subject,
      channel: plainString(String(d.channel || 'Telefon / WhatsApp'), 40),
      staff: plainString(String(d.staff || 'P01 • Yönetici'), 60),
      nextFollowUp,
      nextActionDate: nextFollowUp,
      outcome,
      detail,
      summary: detail,
      at: cmd.at
    };
    next.crmNotes.push(rec);
    if (d.linkAlarm && rec.nextFollowUp) {
      next.alarms.push({
        id: `alm_crm_${cmd.id}`,
        title: `[CRM] ${party.name} — ${rec.subject}`,
        category: 'Cari Görüşme',
        staff: rec.staff,
        dueAt: rec.nextFollowUp,
        note: rec.detail || rec.outcome,
        status: 'bekliyor',
        createdAt: cmd.at
      });
    }
  } else if (cmd.type === 'crm.deleteNote') {
    need(next, 'crmNotes', d.id);
    next.crmNotes = next.crmNotes.filter(x => x.id !== d.id);
  } else if (cmd.type === 'user.save') {
    assert(uniqueId(d.id), 'ID', 'Kullanıcı kimliği geçersiz.');
    const code = plainString(String(d.username || d.code || `USR-0${next.erpUsers.length + 1}`), 28).toLocaleUpperCase('tr-TR');
    const role = plainString(String(d.role || d.roleName || 'DEPO & SEVKİYAT'), 48);
    const rec = {
      id: d.id,
      username: code,
      code,
      fullName: plainString(d.fullName, 80),
      role,
      roleName: role,
      branch: plainString(String(d.branch || 'Merkez Fabrika & Atölye'), 60),
      canSeeCost: d.canSeeCost !== undefined ? Boolean(d.canSeeCost) : (role.includes('YÖNETİCİ') || role.includes('MUHASEBE')),
      canDelete: d.canDelete !== undefined ? Boolean(d.canDelete) : role.includes('YÖNETİCİ'),
      perms: plainString(String(d.perms || 'Kartlar, Stok, Cari, Raporlar'), 200),
      active: d.active !== undefined ? Boolean(d.active) : true
    };
    const idx = next.erpUsers.findIndex(u => u.id === d.id);
    if (idx >= 0) next.erpUsers[idx] = rec;
    else next.erpUsers.push(rec);
  } else if (cmd.type === 'user.delete') {
    assert(next.erpUsers.length > 1, 'MIN_USER', 'Sistemde en az 1 yetkili kullanıcı kalmalıdır.');
    need(next, 'erpUsers', d.id);
    next.erpUsers = next.erpUsers.filter(u => u.id !== d.id);
  } else if (cmd.type === 'mrp.workOrderCreate') {
    assert(uniqueId(d.id), 'ID', 'İş emri kimliği geçersiz.');
    assert(!get(next, 'workOrders', d.id), 'DUPLICATE', 'Bu iş emri zaten kayıtlı.');
    const prod = need(next, 'products', d.productId);
    const party = d.partyId ? need(next, 'parties', d.partyId) : null;
    const processStep = plainString(String(d.processName || d.processStep || 'PR-02 · FASON DİKİM'), 64);
    const fromStation = plainString(String(d.fromStation || 'kesim'), 20);
    const toStation = STATIONS.includes(d.toStation) ? d.toStation : 'dikim';

    const rawLines = Array.isArray(d.lines) && d.lines.length
      ? d.lines
      : [{ size: d.size || prod.sizes[0] || '8-16 Yaş Seri', qty: d.qty }];
    const lineArr = [];
    let totalBig = 0n;
    for (const rl of rawLines) {
      const sz = plainString(String(rl.size || prod.sizes[0] || '8-16 Yaş Seri'), 32);
      const qm = parseQuantity(rl.qty);
      if (!prod.sizes.includes(sz)) prod.sizes.push(sz);
      lineArr.push({ size: sz, qtyMills: qm });
      totalBig += BigInt(qm);
    }
    const totalQtyMills = totalBig.toString();
    const unitFeeMinor = parseMoneyAllowZero(d.unitFee || '0');
    const fabricKgMills = parseQtyAllowZero(d.fabricGivenKg || d.fabricKg || '0');
    const spawnNewLot = Boolean(d.spawnNewLot);
    const woNo = plainString(String(d.woNo || `ISE-2026-${String(101 + next.workOrders.length)}`), 32);

    if (spawnNewLot) {
      const lotId = `lot_wo_${cmd.id}`;
      next.lots.push({
        id: lotId,
        lotNo: woNo,
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        station: toStation,
        lines: lineArr,
        totalQtyMills,
        rollNo: plainString(String(d.rollNo || prod.card?.rollNo || ''), 40, true),
        dyeLotNo: plainString(String(d.dyeLotNo || prod.card?.dyeLotNo || ''), 40, true),
        note: `[MRP İŞ EMRİ] ${processStep}`,
        status: 'posted',
        at: cmd.at
      });
      lineArr.forEach((ln, idx) => {
        next.stockMovements.push({
          id: `sm_wo_in_${cmd.id}_${idx}`,
          productId: prod.id,
          station: toStation,
          size: ln.size,
          qtyMills: ln.qtyMills,
          source: d.id,
          kind: 'lot-in',
          at: cmd.at
        });
      });
    } else if (STATIONS.includes(fromStation) && fromStation !== toStation) {
      lineArr.forEach((ln, idx) => {
        const avail = BigInt(sizeStationQty(next, prod.id, fromStation, ln.size));
        assert(avail >= BigInt(ln.qtyMills), 'NO_STOCK', `${STATION_LABELS[fromStation] || fromStation} deposunda ${ln.size} için yeterli yarı mamul yok (Mevcut: ${formatQty(avail.toString())}).`);
        next.stockMovements.push({
          id: `sm_wo_out_${cmd.id}_${idx}`,
          productId: prod.id,
          station: fromStation,
          size: ln.size,
          qtyMills: (-BigInt(ln.qtyMills)).toString(),
          source: d.id,
          kind: 'route-out',
          at: cmd.at
        });
        next.stockMovements.push({
          id: `sm_wo_in_${cmd.id}_${idx}`,
          productId: prod.id,
          station: toStation,
          size: ln.size,
          qtyMills: ln.qtyMills,
          source: d.id,
          kind: 'route-in',
          at: cmd.at
        });
      });
    }

    next.workOrders.push({
      id: d.id,
      woNo,
      bomId: plainString(String(d.bomId || ''), 60, true),
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      colorName: plainString(String(d.colorName || prod.colorName || 'Ekru'), 40),
      size: lineArr[0].size,
      lines: lineArr,
      totalQtyMills,
      plannedQtyMills: totalQtyMills,
      partyId: party?.id || '',
      partyName: party?.name || 'Merkez İç Atölye',
      workshopName: plainString(String(d.workshopName || party?.name || 'Merkez Kesim & Dikim'), 100),
      processStep,
      processName: processStep,
      fromStation: spawnNewLot ? 'HAMMADDE' : fromStation,
      toStation,
      unitFeeMinor,
      fabricKgMills,
      rollNo: plainString(String(d.rollNo || prod.card?.rollNo || 'TOP-101'), 40, true),
      dyeLotNo: plainString(String(d.dyeLotNo || prod.card?.dyeLotNo || 'KZN-2026'), 40, true),
      dueDate: plainString(String(d.dueDate || new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)), 24),
      status: 'FASONDA_URETIMDE',
      goodQtyMills: '0',
      quarantineQtyMills: '0',
      wasteQtyMills: '0',
      earnedFeeMinor: '0',
      accruedFeeMinor: '0',
      note: plainString(String(d.note || ''), 180, true),
      at: cmd.at
    });
  } else if (cmd.type === 'mrp.workOrderReturn') {
    const wo = need(next, 'workOrders', d.woId);
    assert(wo.status !== 'TAMAMLANDI', 'WO_DONE', 'Bu iş emri zaten tamamlanmış.');
    const prevHandled = BigInt(wo.goodQtyMills || '0') + BigInt(wo.quarantineQtyMills || '0') + BigInt(wo.wasteQtyMills || '0');
    const remWo = BigInt(wo.plannedQtyMills || wo.totalQtyMills) - prevHandled;
    const goodMills = BigInt(parseQtyAllowZero(d.goodQty ?? formatQty(remWo.toString())));
    const quarMills = BigInt(parseQtyAllowZero(d.quarantineQty || '0'));
    const wasteMills = BigInt(parseQtyAllowZero(d.wasteQty || '0'));
    const handledMills = goodMills + quarMills + wasteMills;
    assert(handledMills > 0n && handledMills <= remWo, 'WO_QTY', 'Dönen toplam (Sağlam + Karantina + Fire), kalan iş emri miktarını aşamaz ve sıfır olamaz.');

    const targetStation = STATIONS.includes(d.nextStation || d.targetStation) ? (d.nextStation || d.targetStation) : 'depo';
    const prod = need(next, 'products', wo.productId);
    const totalStationAvail = BigInt(productStationQty(next, prod.id, wo.toStation));
    assert(totalStationAvail >= handledMills, 'NO_STOCK', `${STATION_LABELS[wo.toStation] || wo.toStation} istasyonunda bu iş emrini kapatacak kadar ürün kalmamış.`);

    // Mevcut beden stoklarından sırayla düş ve sağlam olanları hedef istasyona aktar
    let toDeduct = handledMills;
    let toAddGood = goodMills;
    const candidateSizes = [...new Set([...(wo.lines || []).map(l => l.size), wo.size, ...prod.sizes])];
    let mvIdx = 0;
    for (const sz of candidateSizes) {
      if (toDeduct <= 0n) break;
      const szAvail = BigInt(sizeStationQty(next, prod.id, wo.toStation, sz));
      if (szAvail <= 0n) continue;
      const take = szAvail >= toDeduct ? toDeduct : szAvail;
      toDeduct -= take;
      const goodHere = toAddGood >= take ? take : toAddGood;
      toAddGood -= goodHere;

      if (wo.toStation !== targetStation) {
        next.stockMovements.push({
          id: `sm_wor_out_${cmd.id}_${mvIdx}`,
          productId: prod.id,
          station: wo.toStation,
          size: sz,
          qtyMills: (-take).toString(),
          source: wo.id,
          kind: 'route-out',
          at: cmd.at
        });
        if (goodHere > 0n) {
          next.stockMovements.push({
            id: `sm_wor_good_${cmd.id}_${mvIdx}`,
            productId: prod.id,
            station: targetStation,
            size: sz,
            qtyMills: goodHere.toString(),
            source: wo.id,
            kind: 'route-in',
            at: cmd.at
          });
        }
      } else {
        const lossHere = take - goodHere;
        if (lossHere > 0n) {
          next.stockMovements.push({
            id: `sm_wor_loss_${cmd.id}_${mvIdx}`,
            productId: prod.id,
            station: wo.toStation,
            size: sz,
            qtyMills: (-lossHere).toString(),
            source: wo.id,
            kind: 'dispatch-out',
            at: cmd.at
          });
        }
      }
      mvIdx += 1;
    }

    if (quarMills > 0n) {
      next.quarantineItems.push({
        id: d.quarantineId && uniqueId(d.quarantineId) ? d.quarantineId : `qrn_${cmd.id}`,
        woId: wo.id,
        woNo: wo.woNo,
        productId: wo.productId,
        sku: wo.sku,
        productName: wo.productName,
        size: plainString(String(d.size || wo.size || '8-16 Yaş Seri'), 32),
        partyId: wo.partyId,
        partyName: wo.partyName,
        qtyMills: quarMills.toString(),
        reason: plainString(String(d.quarantineReason || 'KR-01 · Fason Dikiş / Overlok Kaçığı'), 120),
        status: 'KARANTINADA',
        penaltyMinor: '0',
        resolvedNote: '',
        at: cmd.at
      });
    }

    const effFeeMinor = d.unitFee !== undefined ? parseMoneyAllowZero(d.unitFee) : wo.unitFeeMinor;
    wo.unitFeeMinor = effFeeMinor;
    const addEarnedMinor = wo.partyId && BigInt(effFeeMinor) > 0n && goodMills > 0n
      ? lineAmount(goodMills.toString(), effFeeMinor)
      : '0';

    if (BigInt(addEarnedMinor) > 0n) {
      next.payableMovements.push({
        id: `ap_wo_${cmd.id}`,
        docId: wo.id,
        partyId: wo.partyId,
        amountMinor: addEarnedMinor,
        kind: 'fason-wo-fee',
        at: cmd.at
      });
    }

    wo.goodQtyMills = (BigInt(wo.goodQtyMills || '0') + goodMills).toString();
    wo.quarantineQtyMills = (BigInt(wo.quarantineQtyMills || '0') + quarMills).toString();
    wo.wasteQtyMills = (BigInt(wo.wasteQtyMills || '0') + wasteMills).toString();
    const newEarned = (BigInt(wo.earnedFeeMinor || '0') + BigInt(addEarnedMinor)).toString();
    wo.earnedFeeMinor = newEarned;
    wo.accruedFeeMinor = newEarned;
    wo.targetStation = targetStation;
    const totalDone = BigInt(wo.goodQtyMills) + BigInt(wo.quarantineQtyMills) + BigInt(wo.wasteQtyMills);
    wo.status = totalDone >= BigInt(wo.plannedQtyMills) ? 'TAMAMLANDI' : 'FASONDA_URETIMDE';
    wo.returnedAt = cmd.at;
  } else if (cmd.type === 'fason.receiveToRoom') {
    const party = need(next, 'parties', d.partyId);
    let prod = need(next, 'products', d.productId);
    const IMALAT_STATIONS = ['kesim', 'baski', 'dikim', 'nakis', 'utu'];
    const partyBoundSt = resolvePartyBoundDepot(party);
    const sourceStation = (d.fromStation && IMALAT_STATIONS.includes(d.fromStation))
      ? d.fromStation
      : (IMALAT_STATIONS.includes(partyBoundSt) && partyBoundSt !== 'utu' ? partyBoundSt : 'dikim');
    const requestedRoomSt = d.toStation || d.roomStation;
    const targetRoomStation = (requestedRoomSt && IMALAT_STATIONS.includes(requestedRoomSt)) ? requestedRoomSt : 'utu';

    // Mağaza kartı seçildiyse bağlı İmalat stok kartını kullan veya otomatik oluştur (Mağaza stoğu asla karışmaz!)
    const imalatPoolStations = ['giris', 'kesim', 'baski', 'dikim', 'nakis', 'utu'];
    const prodImalatMills = imalatPoolStations.reduce((acc, s) => acc + BigInt(productStationQty(next, prod.id, s)), 0n);
    const prodMagazaMills = BigInt(productStationQty(next, prod.id, 'depo'));
    if (prod.card?.stockScope === 'magaza' || (prodImalatMills === 0n && prodMagazaMills > 0n)) {
      const baseSku = prod.sku.replace(/-(?:İM|IM)$/i, '');
      const imalatSku = `${baseSku}-İM`;
      let imalatProd = next.products.find(p =>
        p.id !== prod.id && (
          p.card?.parentMagazaProductId === prod.id ||
          p.sku.toLocaleUpperCase('tr-TR') === imalatSku.toLocaleUpperCase('tr-TR') ||
          p.sku.toLocaleUpperCase('tr-TR') === `${baseSku}-IM`.toLocaleUpperCase('tr-TR')
        )
      );
      if (!imalatProd) {
        const baseImId = `prd_im_${prod.id.replace(/^prd_/, '')}`;
        const imId = next.products.some(p => p.id === baseImId) ? `${baseImId}_${next.products.length + 1}` : baseImId;
        const cleanName = prod.name.replace(/\s*\[(?:MAĞAZA|İMALAT|IMALAT)\]\s*/gi, '').trim();
        imalatProd = {
          ...structuredClone(prod),
          id: imId,
          sku: imalatSku,
          name: `${cleanName} [İMALAT]`,
          card: {
            ...(structuredClone(prod.card || {})),
            stockScope: 'imalat',
            defaultDepot: sourceStation,
            parentMagazaProductId: prod.id
          },
          createdAt: cmd.at
        };
        next.products.push(imalatProd);
      }
      prod = imalatProd;
    }

    const qtyMills = parseQuantity(d.qty || '1');
    let openWo = (next.workOrders || []).find(w =>
      w.productId === prod.id &&
      w.partyId === party.id &&
      w.status !== 'TAMAMLANDI'
    );
    const rawFeeInput = d.unitPrice ?? d.unitFee;
    const parsedInputFee = rawFeeInput !== undefined && rawFeeInput !== '' ? parseMoneyAllowZero(rawFeeInput) : '0';
    const unitFeeMinor = BigInt(parsedInputFee) > 0n
      ? parsedInputFee
      : (openWo && BigInt(openWo.unitFeeMinor || '0') > 0n ? openWo.unitFeeMinor : parseMoneyAllowZero(prod.card?.fasonPriceMinor ?? '0'));
    const debtMinor = BigInt(unitFeeMinor) > 0n ? lineAmount(qtyMills, unitFeeMinor) : '0';
    let size = plainString(String(d.size || openWo?.size || prod.sizes?.[0] || 'Adet'), 32);
    if (!prod.sizes.includes(size)) prod.sizes.push(size);

    // 1. Gönderme Deposundaki (sourceStation) miktarı kontrol et; eksikse karşılama partisi aç, ardından 2. Gelen İşlem Odasına (targetRoomStation) aktar
    const availInSendDepot = BigInt(sizeStationQty(next, prod.id, sourceStation, size));
    if (availInSendDepot < BigInt(qtyMills)) {
      const altSize = (prod.sizes || []).find(sz => BigInt(sizeStationQty(next, prod.id, sourceStation, sz)) >= BigInt(qtyMills));
      if (altSize) {
        size = altSize;
      } else {
        const addNeed = BigInt(qtyMills) - availInSendDepot;
        next.lots.push({
          id: `lot_froom_${cmd.id}`,
          lotNo: `GND-${String(101 + next.lots.length)}`,
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          station: sourceStation,
          lines: [{ size, qtyMills: addNeed.toString() }],
          totalQtyMills: addNeed.toString(),
          rollNo: '',
          dyeLotNo: '',
          note: `1. Gönderme Deposu Fason Sevk Karşılama (${party.name})`,
          status: 'posted',
          at: cmd.at
        });
        next.stockMovements.push({
          id: `sm_fr_auto_${cmd.id}`,
          productId: prod.id,
          station: sourceStation,
          size,
          qtyMills: addNeed.toString(),
          source: `froom_${cmd.id}`,
          kind: 'lot-in',
          at: cmd.at
        });
      }
    }

    if (sourceStation !== targetRoomStation) {
      next.stockMovements.push({
        id: `sm_fr_out_${cmd.id}`,
        productId: prod.id,
        station: sourceStation,
        size,
        qtyMills: (-BigInt(qtyMills)).toString(),
        source: `froom_${cmd.id}`,
        kind: 'route-out',
        at: cmd.at
      });
      next.stockMovements.push({
        id: `sm_fr_in_${cmd.id}`,
        productId: prod.id,
        station: targetRoomStation,
        size,
        qtyMills: qtyMills.toString(),
        source: `froom_${cmd.id}`,
        kind: 'route-in',
        at: cmd.at
      });
    }

    // Açık iş emri varsa güncelle, yoksa 2. Gelen İşlem Odası & Borç kaydı olarak iş emri oluştur
    let docRefId = `wo_room_${cmd.id}`;
    let addDebtMinor = debtMinor;
    if (openWo) {
      docRefId = openWo.id;
      const prevGood = BigInt(openWo.goodQtyMills || '0');
      openWo.goodQtyMills = (prevGood + BigInt(qtyMills)).toString();
      if (BigInt(unitFeeMinor) > 0n) openWo.unitFeeMinor = unitFeeMinor;
      // Gelen işlem odasına işlenen kısım kadar işçilik borcumuzu payableMovements'a işle
      const existingAp = next.payableMovements
        .filter(p => p.docId === openWo.id || p.docId === openWo.id.replace(/^wo_inv_/, ''))
        .reduce((s, p) => s + BigInt(p.amountMinor), 0n);
      const targetTotalEarned = existingAp + BigInt(debtMinor);
      openWo.earnedFeeMinor = targetTotalEarned.toString();
      openWo.accruedFeeMinor = targetTotalEarned.toString();
      openWo.targetStation = targetRoomStation;
      const totalDone = BigInt(openWo.goodQtyMills) + BigInt(openWo.quarantineQtyMills || '0') + BigInt(openWo.wasteQtyMills || '0');
      openWo.status = totalDone >= BigInt(openWo.plannedQtyMills || openWo.totalQtyMills) ? 'TAMAMLANDI' : 'FASONDA_URETIMDE';
      openWo.returnedAt = cmd.at;
      addDebtMinor = debtMinor;
    } else {
      const woNo = `ODA-${String(101 + (next.workOrders || []).length)}`;
      next.workOrders.push({
        id: docRefId,
        woNo,
        bomId: '',
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        colorName: prod.colorName || 'Ekru',
        size,
        lines: [{ size, qtyMills }],
        totalQtyMills: qtyMills,
        plannedQtyMills: qtyMills,
        partyId: party.id,
        partyName: party.name,
        workshopName: party.name,
        processStep: '2. DEPO · GELEN İŞLEM & BORÇ ODASI',
        processName: '2. DEPO · GELEN İŞLEM & BORÇ ODASI',
        fromStation: sourceStation,
        toStation: targetRoomStation,
        targetStation: targetRoomStation,
        unitFeeMinor,
        fabricKgMills: '0',
        rollNo: prod.card?.rollNo || 'TOP-101',
        dyeLotNo: prod.card?.dyeLotNo || 'KZN-2026',
        dueDate: cmd.at.slice(0, 10),
        status: 'TAMAMLANDI',
        goodQtyMills: qtyMills,
        quarantineQtyMills: '0',
        wasteQtyMills: '0',
        earnedFeeMinor: debtMinor,
        accruedFeeMinor: debtMinor,
        note: plainString(String(d.note || '2. Depo: Gelen İşlem Odasına İşlendi & Borç Yansıtıldı'), 180, true),
        at: cmd.at,
        returnedAt: cmd.at
      });
    }

    if (BigInt(addDebtMinor) > 0n) {
      next.payableMovements.push({
        id: `ap_room_${cmd.id}`,
        docId: docRefId,
        partyId: party.id,
        amountMinor: addDebtMinor,
        kind: 'fason-wo-fee',
        at: cmd.at
      });
    }
  } else if (cmd.type === 'mrp.workOrderDelete') {
    const wo = need(next, 'workOrders', d.id);
    const relatedAllocations = (next.allocations || []).filter(a => a.docId === wo.id);
    const payIds = new Set([
      ...(next.payments || []).filter(p => p.docId === wo.id).map(p => p.id),
      ...relatedAllocations.map(a => a.paymentId)
    ]);
    const relatedPayments = (next.payments || []).filter(p => payIds.has(p.id));
    for (const py of relatedPayments) {
      if (py.method === 'BANK') {
        let bCard = (next.bankCards || []).find(b => b.name === py.bankName);
        if (!bCard && next.bankCards && next.bankCards.length > 0) bCard = next.bankCards[0];
        if (bCard) {
          if (py.side === 'receivable') {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') - BigInt(py.amountMinor)).toString();
          } else {
            bCard.amountMinor = (BigInt(bCard.amountMinor || '0') + BigInt(py.amountMinor)).toString();
          }
        }
      }
    }
    if (payIds.size > 0) {
      next.payments = (next.payments || []).filter(p => !payIds.has(p.id));
      next.allocations = (next.allocations || []).filter(a => !payIds.has(a.paymentId) && a.docId !== wo.id);
      next.cashMovements = (next.cashMovements || []).filter(c => !payIds.has(c.paymentId));
    }
    next.allocations = (next.allocations || []).filter(a => a.docId !== wo.id);
    next.stockMovements = next.stockMovements.filter(m => m.source !== wo.id);
    next.lots = next.lots.filter(l => l.lotNo !== wo.woNo);
    next.payableMovements = next.payableMovements.filter(p => p.docId !== wo.id);
    next.workOrders = next.workOrders.filter(x => x.id !== wo.id);
  } else if (cmd.type === 'mrp.quarantineResolve') {
    const qr = need(next, 'quarantineItems', d.id);
    assert(qr.status === 'KARANTINADA', 'QRN_STATUS', 'Bu karantina kaydı zaten sonuçlandırılmış.');
    const resMode = d.resolution === 'FASON_IADE_KESINTI' ? 'FASON_IADE_KESINTI' : 'TAMIR_EDILDI';
    if (resMode === 'TAMIR_EDILDI') {
      const tgt = STATIONS.includes(d.targetStation) ? d.targetStation : 'depo';
      const prod = get(next, 'products', qr.productId);
      const sz = qr.size || prod?.sizes?.[0] || '4-5 Yaş';
      if (prod && !prod.sizes.includes(sz)) prod.sizes.push(sz);
      next.stockMovements.push({
        id: `sm_qrn_${cmd.id}`,
        productId: qr.productId,
        station: tgt,
        size: sz,
        qtyMills: qr.qtyMills,
        source: qr.id,
        kind: 'lot-in',
        at: cmd.at
      });
      qr.status = 'TAMIR_EDILDI';
      qr.resolvedStation = tgt;
      qr.resolvedNote = `Tamir edildi → ${STATION_LABELS[tgt] || tgt}`;
    } else {
      const prod = get(next, 'products', qr.productId);
      const unitCostMinor = prod?.card?.costPriceMinor && BigInt(prod.card.costPriceMinor) > 0n ? prod.card.costPriceMinor : '15000';
      const autoPenalty = lineAmount(qr.qtyMills, unitCostMinor);
      const penaltyMinor = d.penaltyAmount ? parseMoneyAllowZero(d.penaltyAmount) : autoPenalty;
      if (qr.partyId && BigInt(penaltyMinor) > 0n) {
        next.receivableMovements.push({
          id: `ar_qrn_${cmd.id}`,
          docId: qr.id,
          partyId: qr.partyId,
          amountMinor: penaltyMinor,
          kind: 'quarantine-debit',
          at: cmd.at
        });
      }
      qr.penaltyMinor = penaltyMinor;
      qr.status = 'FASON_IADE_KESINTI';
      qr.resolvedNote = `Fason cariye ${formatMoney(penaltyMinor)} kesinti yansıtıldı`;
    }
    qr.resolvedAt = cmd.at;
  } else if (cmd.type === 'mrp.addDef') {
    const k = plainString(d.listKey, 40);
    assert(Array.isArray(next.mrpDefs[k]), 'MRP_LIST', 'Geçersiz MRP tanım grubu.');
    const val = plainString(d.value, 120);
    if (!next.mrpDefs[k].includes(val)) next.mrpDefs[k].push(val);
  } else if (cmd.type === 'mrp.removeDef') {
    const k = plainString(d.listKey, 40);
    assert(Array.isArray(next.mrpDefs[k]), 'MRP_LIST', 'Geçersiz MRP tanım grubu.');
    next.mrpDefs[k] = next.mrpDefs[k].filter(x => x !== d.value);
  } else if (cmd.type === 'po.create') {
    assert(uniqueId(d.id), 'ID', 'Verilen sipariş kimliği geçersiz.');
    assert(!get(next, 'purchaseOrders', d.id), 'DUPLICATE', 'Bu verilen sipariş zaten kayıtlı.');
    const party = need(next, 'parties', d.partyId);
    const prod = d.productId ? get(next, 'products', d.productId) : null;
    const qtyMills = parseQuantity(d.qty);
    const unitPriceMinor = parseMoneyAllowZero(d.unitPrice || '0');
    const totalMinor = BigInt(unitPriceMinor) > 0n ? lineAmount(qtyMills, unitPriceMinor) : '0';
    const matName = plainString(String(d.itemName || d.materialName || prod?.name || '3 İplik Şardonlu Kumaş'), 120);
    const srcRef = plainString(String(d.sourceOrderRef || d.sourceOrderNo || 'MRP-ANALİZ'), 60, true);
    next.purchaseOrders.push({
      id: d.id,
      poNo: plainString(String(d.poNo || `VSIP-2026-${String(301 + next.purchaseOrders.length)}`), 32),
      partyId: party.id,
      partyName: party.name,
      productId: prod?.id || '',
      itemName: matName,
      materialName: matName,
      unit: plainString(String(d.unit || prod?.card?.unit || 'KG'), 20),
      qtyMills,
      receivedQtyMills: '0',
      unitPriceMinor,
      totalMinor,
      billedMinor: '0',
      currency: plainString(String(d.currency || 'TRY'), 10),
      sourceOrderRef: srcRef,
      sourceOrderNo: srcRef,
      dueDate: plainString(String(d.dueDate || ''), 24, true),
      status: 'AÇIK SİPARİŞ',
      note: plainString(String(d.note || ''), 160, true),
      at: cmd.at
    });
  } else if (cmd.type === 'po.receive') {
    const po = need(next, 'purchaseOrders', d.id);
    const remMills = BigInt(po.qtyMills) - BigInt(po.receivedQtyMills || '0');
    assert(remMills > 0n, 'PO_CLOSED', 'Bu verilen siparişin tamamı zaten teslim alınmış.');
    const rawRec = d.qty || d.receiveQty;
    const recMills = rawRec ? BigInt(parseQuantity(rawRec)) : remMills;
    assert(recMills > 0n && recMills <= remMills, 'PO_QTY', `Teslim alınan miktar kalan siparişi (${formatQty(remMills.toString())} ${po.unit}) aşamaz.`);
    po.receivedQtyMills = (BigInt(po.receivedQtyMills || '0') + recMills).toString();
    const addBillMinor = BigInt(po.unitPriceMinor || '0') > 0n ? lineAmount(recMills.toString(), po.unitPriceMinor) : '0';
    po.billedMinor = (BigInt(po.billedMinor || '0') + BigInt(addBillMinor)).toString();
    po.status = BigInt(po.receivedQtyMills) >= BigInt(po.qtyMills) ? 'TAMAMLANDI' : 'KISMİ TESLİM ALINDI';
    po.receivedAt = cmd.at;

    if (po.productId) {
      const prod = get(next, 'products', po.productId);
      if (prod) {
        const sz = prod.sizes[0] || 'Adet';
        if (!prod.sizes.includes(sz)) prod.sizes.push(sz);
        next.stockMovements.push({
          id: `sm_po_${cmd.id}`,
          productId: prod.id,
          station: 'giris',
          size: sz,
          qtyMills: recMills.toString(),
          source: po.id,
          kind: 'lot-in',
          at: cmd.at
        });
      }
    }
    if (po.partyId && BigInt(addBillMinor) > 0n) {
      next.payableMovements.push({
        id: `ap_po_${cmd.id}`,
        docId: po.id,
        partyId: po.partyId,
        amountMinor: addBillMinor,
        kind: 'po-ap',
        at: cmd.at
      });
    }
  } else if (cmd.type === 'loan.create') {
    assert(uniqueId(d.id), 'ID', 'Kredi kimliği geçersiz.');
    const bank = d.bankCardId ? get(next, 'bankCards', d.bankCardId) : next.bankCards[0];
    const principalMinor = parseMoney(d.principal);
    const installmentCount = Math.max(1, Math.min(60, Number(d.installmentCount) || 12));
    const totalRepayBig = d.totalRepay
      ? BigInt(parseMoney(d.totalRepay))
      : (BigInt(principalMinor) * (10000n + BigInt(parseMoneyAllowZero(d.totalInterestPct || '18'))) + 5000n) / 10000n;
    const monthlyBig = (totalRepayBig + BigInt(installmentCount) - 1n) / BigInt(installmentCount);
    if (bank) {
      bank.amountMinor = (BigInt(bank.amountMinor || '0') + BigInt(principalMinor)).toString();
    }
    if (d.postToCash) {
      const ceId = `ce_ln_${cmd.id}`;
      next.cashEntries.push({
        id: ceId,
        direction: 'in',
        title: `Bankadan Ticari Kredi Çekimi (${bank?.name || 'Ticari Banka'})`,
        category: 'Banka Kredisi',
        amountMinor: principalMinor,
        signedMinor: principalMinor,
        at: cmd.at
      });
      next.cashMovements.push({ id: `cm_ln_${cmd.id}`, entryId: ceId, amountMinor: principalMinor, kind: 'income', at: cmd.at });
    }
    next.bankLoans.push({
      id: d.id,
      loanNo: plainString(String(d.loanNo || `KRD-2026-${String(11 + next.bankLoans.length)}`), 32),
      bankCardId: bank?.id || '',
      bankName: plainString(String(bank?.name || d.bankName || 'Garanti BBVA Ticari'), 100),
      loanName: plainString(String(d.note || d.loanName || 'Sezon Kumaş & Fason İşletme Kredisi'), 120),
      principalMinor,
      totalRepayMinor: totalRepayBig.toString(),
      remainingMinor: totalRepayBig.toString(),
      monthlyMinor: monthlyBig.toString(),
      installmentMinor: monthlyBig.toString(),
      installmentCount,
      paidCount: 0,
      paidInstallments: 0,
      status: 'AKTİF KREDİ',
      at: cmd.at
    });
  } else if (cmd.type === 'loan.payInstallment') {
    const ln = need(next, 'bankLoans', d.id);
    const remBig = BigInt(ln.remainingMinor || '0');
    assert(remBig > 0n && ln.paidCount < ln.installmentCount, 'LOAN_PAID', 'Bu kredinin tüm taksitleri zaten ödenmiş.');
    const payBig = remBig < BigInt(ln.monthlyMinor) ? remBig : BigInt(ln.monthlyMinor);
    ln.paidCount += 1;
    ln.paidInstallments = ln.paidCount;
    ln.remainingMinor = (remBig - payBig).toString();
    ln.status = BigInt(ln.remainingMinor) === 0n ? 'KAPANDI' : 'AKTİF KREDİ';
    const bank = ln.bankCardId ? get(next, 'bankCards', ln.bankCardId) : null;
    if (d.payFrom === 'KASA') {
      const ceId = `ce_lnp_${cmd.id}`;
      const signed = (-payBig).toString();
      next.cashEntries.push({
        id: ceId,
        direction: 'out',
        title: `${ln.loanNo} · ${ln.paidCount}/${ln.installmentCount}. Kredi Taksit Ödemesi`,
        category: 'Kredi Ödemesi',
        amountMinor: payBig.toString(),
        signedMinor: signed,
        at: cmd.at
      });
      next.cashMovements.push({ id: `cm_lnp_${cmd.id}`, entryId: ceId, amountMinor: signed, kind: 'expense', at: cmd.at });
    } else if (bank) {
      const curBank = BigInt(bank.amountMinor || '0');
      bank.amountMinor = (curBank > payBig ? curBank - payBig : 0n).toString();
    }
  } else if (cmd.type === 'stock.excelPriceImport') {
    const parsedRows = Array.isArray(d.rows) && d.rows.length
      ? d.rows
      : String(d.rawLines || '').trim().split(/\r?\n/).filter(Boolean).map(line => {
          const cols = line.split(/\t|;/).map(x => x.trim());
          return { sku: cols[0] || '', salePrice: cols[1] || '', costPrice: cols[2] || '', currency: cols[3] || 'TRY' };
        });
    assert(parsedRows.length > 0, 'EMPTY_EXCEL', 'Excel fiyat satırları boş olamaz.');
    let updatedCount = 0;
    const pBookOf = (p) => (p.card?.stockBookId && p.card.stockBookId !== 'main') ? String(p.card.stockBookId) : (p.card?.stockScope === 'imalat' ? 'book_imalat' : 'main');
    const targetBookId = d.stockBookId ? String(d.stockBookId) : '';
    for (const r of parsedRows) {
      const skuKey = String(r.sku || '').trim().toLocaleUpperCase('tr-TR');
      if (!skuKey) continue;
      const prod = next.products.find(p => (!targetBookId || pBookOf(p) === targetBookId) && p.sku.toLocaleUpperCase('tr-TR') === skuKey);
      if (!prod) continue;
      const saleStr = r.salePrice || formatMoneyPlain(prod.unitPriceMinor || '0');
      const costStr = r.costPrice || formatMoneyPlain(prod.card?.costPriceMinor || '0');
      const curStr = String(r.currency || prod.card?.currency || 'TRY').trim().toLocaleUpperCase('tr-TR');
      prod.unitPriceMinor = parseMoneyAllowZero(saleStr);
      prod.card = normalizeErpCard({
        costPrice: formatMoneyPlain(parseMoneyAllowZero(costStr)),
        currency: ['TRY', 'USD', 'EUR', 'GBP'].includes(curStr) ? curStr : 'TRY'
      }, prod.card || {}, prod.sku);
      updatedCount += 1;
    }
    assert(updatedCount > 0, 'NO_SKU_MATCH', 'Yapıştırılan satırlardaki stok kodları mevcut kartlarla eşleşmedi.');
    next.stockOps.push({
      id: `xlp_${cmd.id}`,
      kind: 'EXCEL_FIYAT_AKTARIM',
      opKind: 'EXCEL_FIYAT_AKTARIM',
      affectedCount: updatedCount,
      summary: `Excel'den Toplu Stok Alış/Satış & Döviz Güncelleme · ${updatedCount} Stok Kartı Güncellendi`,
      at: cmd.at
    });
  } else if (cmd.type === 'ecom.bulkImport') {
    const parsedRows = Array.isArray(d.rows) && d.rows.length
      ? d.rows
      : parseMarketplaceOrdersCsv(String(d.rawCsv || ''));
    assert(parsedRows.length > 0, 'EMPTY_IMPORT', 'İçe aktarılacak geçerli pazaryeri siparişi bulunamadı.');

    const findChannel = (rawCh) => {
      const k = String(rawCh || '').trim().toLocaleLowerCase('tr-TR');
      if (k.includes('trendyol') || k === 'pzr-ty' || k === 'ty') return get(next, 'ecomChannels', 'ch_ty') || next.ecomChannels[0];
      if (k.includes('hepsi') || k === 'pzr-hb' || k === 'hb') return get(next, 'ecomChannels', 'ch_hb') || next.ecomChannels[0];
      if (k.includes('n11')) return get(next, 'ecomChannels', 'ch_n11') || next.ecomChannels[0];
      if (k.includes('ptt')) return get(next, 'ecomChannels', 'ch_ptt') || next.ecomChannels[0];
      if (k.includes('pazarama')) return get(next, 'ecomChannels', 'ch_pzr') || next.ecomChannels[0];
      if (k.includes('b2b') || k.includes('bayi')) return get(next, 'ecomChannels', 'ch_b2b') || next.ecomChannels[0];
      if (k.includes('ihracat') || k.includes('exp')) return get(next, 'ecomChannels', 'ch_exp') || next.ecomChannels[0];
      return next.ecomChannels.find(c => c.id === rawCh || c.code.toLocaleLowerCase('tr-TR') === k) || get(next, 'ecomChannels', 'ch_b2c') || next.ecomChannels[0];
    };

    const resolveProductAndSize = (skuOrBarcode, rawSize) => {
      const token = String(skuOrBarcode || '').trim();
      const up = token.toLocaleUpperCase('tr-TR');
      for (const p of next.products) {
        if (p.sku.toLocaleUpperCase('tr-TR') === up || String(p.card?.mainBarcode || '').trim() === token) {
          return { prod: p, size: plainString(String(rawSize || p.sizes[0] || '4-5 Yaş'), 32) };
        }
        const extraHit = (p.card?.extraBarcodes || []).find(eb => String(eb.barcode || '').trim() === token);
        if (extraHit) {
          return { prod: p, size: plainString(String(rawSize || extraHit.size || p.sizes[0] || '4-5 Yaş'), 32) };
        }
      }
      return null;
    };

    const grouped = new Map();
    for (let idx = 0; idx < parsedRows.length; idx++) {
      const r = parsedRows[idx];
      const match = resolveProductAndSize(r.sku || r.barcode, r.size);
      assert(!!match, 'NO_SKU_MATCH', `Satır #${idx + 1}: "${r.sku || r.barcode || '?'}" stok kodu veya barkodu sistemdeki kartlarla eşleşmedi.`);
      const ch = findChannel(r.channel);
      const ordNo = plainString(String(r.orderNo || `PZR-${1001 + next.ecomOrders.length + idx}`), 40);
      const gKey = `${ordNo}::${match.prod.id}`;
      const qtyMills = parseQuantity(String(r.qty || '1'));
      const priceFallback = formatMoneyPlain(match.prod.card?.ecomPriceMinor || match.prod.card?.retailPriceMinor || match.prod.unitPriceMinor || '0');
      const unitPriceMinor = parseMoneyAllowZero(r.unitPrice || priceFallback);
      if (!grouped.has(gKey)) {
        grouped.set(gKey, {
          orderNo: ordNo,
          channel: ch,
          prod: match.prod,
          customerName: plainString(String(r.customerName || 'Pazaryeri Müşterisi'), 120),
          cargoFirm: plainString(String(r.cargoFirm || 'Trendyol Express'), 60, true),
          unitPriceMinor,
          linesMap: new Map()
        });
      }
      const bucket = grouped.get(gKey);
      bucket.linesMap.set(match.size, (bucket.linesMap.get(match.size) || 0n) + BigInt(qtyMills));
    }

    let importedCount = 0;
    let gIdx = 0;
    for (const grp of grouped.values()) {
      const alreadyExists = next.ecomOrders.some(
        o => o.orderNo === grp.orderNo && o.productId === grp.prod.id && o.status !== 'cancelled'
      );
      if (alreadyExists) continue;
      const depot = grp.channel?.depot && STATIONS.includes(grp.channel.depot) ? grp.channel.depot : 'depo';
      const lines = [...grp.linesMap.entries()].map(([size, qBig]) => ({ size, qtyMills: qBig.toString() }));
      const totalQtyMills = lines.reduce((s, l) => s + BigInt(l.qtyMills), 0n).toString();
      for (const l of lines) {
        const phys = BigInt(sizeStationQty(next, grp.prod.id, depot, l.size));
        const resNow = BigInt(sizeReservedQty(next, grp.prod.id, depot, l.size));
        assert(
          phys - resNow >= BigInt(l.qtyMills),
          'NO_ONLINE_STOCK',
          `Sipariş #${grp.orderNo}: ${depot.toLocaleUpperCase('tr-TR')} deposunda ${grp.prod.sku} / ${l.size} için yeterli serbest stok yok (Serbest: ${formatQty((phys - resNow).toString())}, İstenen: ${formatQty(l.qtyMills)}).`
        );
      }
      const amountMinor = BigInt(grp.unitPriceMinor) > 0n ? lineAmount(totalQtyMills, grp.unitPriceMinor) : '0';
      next.ecomOrders.push({
        id: `eco_${cmd.id}_${gIdx}`,
        orderNo: grp.orderNo,
        channelId: grp.channel.id,
        channelName: grp.channel.name,
        channelKind: grp.channel.kind,
        partyId: plainString(String(grp.channel.partyId || ''), 60, true),
        customerName: grp.customerName,
        cargoFirm: grp.cargoFirm,
        paymentType: 'Pazaryeri Sanal POS',
        productId: grp.prod.id,
        sku: grp.prod.sku,
        productName: grp.prod.name,
        depot,
        lines,
        totalQtyMills,
        unitPriceMinor: grp.unitPriceMinor,
        amountMinor,
        status: 'reserved',
        dispatchId: '',
        at: cmd.at
      });
      importedCount += 1;
      gIdx += 1;
    }
    assert(importedCount > 0, 'ALL_DUPLICATE_ORDERS', 'Dosyadaki tüm pazaryeri sipariş numaraları zaten sistemde kayıtlı.');
  } else if (cmd.type === 'product.togglePassive') {
    const prod = need(next, 'products', d.id);
    prod.passive = d.passive !== undefined ? Boolean(d.passive) : !Boolean(prod.passive);
  } else if (cmd.type === 'party.togglePassive') {
    const party = need(next, 'parties', d.id);
    party.passive = d.passive !== undefined ? Boolean(d.passive) : !Boolean(party.passive);
  } else if (cmd.type === 'invoice.toggleActive') {
    const inv = need(next, 'invoices', d.id);
    const nextPassive = d.passive !== undefined ? Boolean(d.passive) : !Boolean(inv.passive);
    inv.passive = nextPassive;
    inv.isApproved = !nextPassive;
  } else if (cmd.type === 'tdhp.manualVoucher') {
    assert(Array.isArray(d.lines) && d.lines.length >= 2, 'TDHP_LINES', 'Mahsup fişinde en az 2 satır (Borç ve Alacak) bulunmalıdır.');
    postTdhpVoucher(next, {
      id: (d.id && uniqueId(d.id)) ? d.id : `yev_man_${cmd.id}`,
      date: d.date || cmd.at,
      docId: d.docId || `man_${cmd.id}`,
      sourceType: plainString(String(d.sourceType || 'MAHSUP'), 32),
      description: plainString(String(d.description || 'Manuel Tekdüzen Mahsup Fişi'), 180),
      lines: d.lines
    });
  } else if (cmd.type === 'tdhp.fxReval') {
    const fxCurrency = plainString(String(d.currency || 'USD').toUpperCase(), 10);
    const amountMinor = parseMoney(d.amount || '0');
    const isGain = d.direction !== 'loss';
    const counterAccount = normalizeTdhpCode(d.counterAccount || '102');
    const fxDesc = plainString(String(d.description || `${fxCurrency} Kur Değerleme (${isGain ? '646 Kambiyo Kârı' : '656 Kambiyo Zararı'})`), 160);
    if (!Array.isArray(next.tdhpFxRevals)) next.tdhpFxRevals = [];
    const revalId = (d.id && uniqueId(d.id)) ? d.id : `fxr_${cmd.id}`;
    next.tdhpFxRevals.push({
      id: revalId,
      currency: fxCurrency,
      direction: isGain ? 'gain' : 'loss',
      counterAccount,
      amountMinor,
      description: fxDesc,
      at: d.date || cmd.at
    });
    postTdhpVoucher(next, {
      id: `yev_fx_${cmd.id}`,
      date: d.date || cmd.at,
      docId: revalId,
      sourceType: isGain ? 'KUR_KARI' : 'KUR_ZARARI',
      description: fxDesc,
      lines: isGain
        ? [
            { accountCode: counterAccount, debitMinor: amountMinor, creditMinor: '0' },
            { accountCode: '646', debitMinor: '0', creditMinor: amountMinor }
          ]
        : [
            { accountCode: '656', debitMinor: amountMinor, creditMinor: '0' },
            { accountCode: counterAccount, debitMinor: '0', creditMinor: amountMinor }
          ]
    });
  } else if (cmd.type === 'tdhp.payrollPost') {
    const staffName = plainString(String(d.staffName || 'Atölye Personeli'), 90);
    const period = plainString(String(d.period || new Date().toISOString().slice(0, 7)), 24);
    const grossMinor = parseMoney(d.grossAmount || '0');
    const taxMinor = BigInt(parseMoneyAllowZero(d.taxAmount || '0'));
    const netMinor = BigInt(grossMinor) - taxMinor;
    assert(netMinor > 0n, 'PAYROLL_NET', 'Kesintiler (360) brüt maaştan büyük veya eşit olamaz.');
    if (!Array.isArray(next.tdhpPayrolls)) next.tdhpPayrolls = [];
    const prId = (d.id && uniqueId(d.id)) ? d.id : `payr_${cmd.id}`;
    next.tdhpPayrolls.push({
      id: prId,
      staffName,
      period,
      workDays: Number(d.workDays || 30),
      grossMinor,
      taxMinor: taxMinor.toString(),
      netMinor: netMinor.toString(),
      note: plainString(String(d.note || ''), 120, true),
      at: cmd.at
    });
    const prLines = [
      { accountCode: '770', debitMinor: grossMinor, creditMinor: '0' },
      { accountCode: '335', debitMinor: '0', creditMinor: netMinor.toString() }
    ];
    if (taxMinor > 0n) {
      prLines.push({ accountCode: '360', debitMinor: '0', creditMinor: taxMinor.toString() });
    }
    postTdhpVoucher(next, {
      id: `yev_payr_${cmd.id}`,
      date: d.date || cmd.at,
      docId: prId,
      sourceType: 'BORDRO_PUANTAJ',
      description: `Personel Bordro Tahakkuku (${period}): ${staffName}`,
      lines: prLines
    });
  } else {
    throw new DomainError('UNKNOWN_CMD', 'Desteklenmeyen işlem türü: ' + cmd.type);
  }

  const stampMs = Date.parse(cmd.at) || Date.now();
  if (!next.deleted_ids || typeof next.deleted_ids !== 'object') next.deleted_ids = {};
  const delId = String(d?.id || d?.lotId || d?.routeId || d?.dispatchId || '');
  if (cmd.type.endsWith('.delete') && delId) {
    const colMap = {
      'product.delete': 'products',
      'party.delete': 'parties',
      'lot.delete': 'lots',
      'route.delete': 'routes',
      'dispatch.delete': 'dispatches',
      'invoice.delete': 'invoices',
      'payment.delete': 'payments',
      'cash.delete': 'cashEntries',
      'cheque.delete': 'cheques',
      'quote.delete': 'quotes',
      'bom.delete': 'boms',
      'alarm.delete': 'alarms',
      'task.delete': 'tasks',
      'user.delete': 'erpUsers',
      'mrp.workOrderDelete': 'workOrders',
      'card.delete': String(d?.collection || 'cards')
    };
    const delCol = colMap[cmd.type] || cmd.type.split('.')[0];
    next.deleted_ids[`${delCol}:${delId}`] = stampMs;
    next.deleted_ids[delId] = stampMs;
  } else if (delId && !cmd.type.endsWith('.delete')) {
    const touchCols = ['products', 'parties', 'lots', 'routes', 'dispatches', 'invoices', 'payments', 'cashEntries', 'cheques', 'quotes', 'boms', 'alarms', 'tasks', 'workOrders', 'purchaseOrders', 'bankLoans', 'ecomOrders', 'serviceCards', 'expenseCards', 'bankCards', 'cashCards', 'staffCards', 'packageCards', 'brandCards'];
    for (const tc of touchCols) {
      const rec = Array.isArray(next[tc]) ? next[tc].find(x => x && x.id === delId) : null;
      if (rec) {
        rec._u = stampMs;
        if (next.deleted_ids[`${tc}:${delId}`]) delete next.deleted_ids[`${tc}:${delId}`];
        if (next.deleted_ids[delId]) delete next.deleted_ids[delId];
      }
    }
  }

  next.userResetClean = false;
  next.revision += 1;
  next.audit.push({ id: `aud_${cmd.id}`, cmdId: cmd.id, type: cmd.type, at: cmd.at, revision: next.revision });
  next.commands.push({ id: cmd.id, type: cmd.type, signature: JSON.stringify(cmd.data), revision: next.revision });
  validateState(next);
  return { state: next, duplicate: false };
}

function validateState(st) {
  assert(st && st.schemaVersion === SCHEMA_VERSION, 'STATE_VERSION', 'Desteklenmeyen veri şeması.');
  assert(typeof st.instanceId === 'string' && st.instanceId.length > 0, 'INSTANCE', 'İşletme kimliği eksik.');
  assert(Number.isSafeInteger(st.revision) && st.revision >= 0, 'REVISION', 'Revizyon numarası bozuk.');

  const lists = [
    'customSizes', 'customAttrs', 'customColors', 'products', 'parties', 'lots',
    'routes', 'dispatches', 'stockMovements', 'receivableMovements', 'payableMovements',
    'payments', 'allocations', 'cashMovements', 'audit', 'commands'
  ];
  for (const name of lists) {
    assert(Array.isArray(st[name]), 'STATE_LIST', `Eksik koleksiyon: ${name}`);
  }
  assert(st.audit.length === st.commands.length && st.commands.length === st.revision, 'AUDIT', 'Komut ve denetim izi sayısı revizyonla uyuşmuyor.');

  const idLists = ['products', 'parties', 'lots', 'routes', 'dispatches', 'stockMovements', 'receivableMovements', 'payableMovements', 'payments', 'allocations', 'cashMovements', 'audit', 'commands'];
  for (const name of idLists) {
    const seen = new Set();
    for (const item of st[name]) {
      assert(item && typeof item.id === 'string' && !seen.has(item.id), 'DUPLICATE_ID', `Mükerrer veya bozuk kimlik: ${name}`);
      seen.add(item.id);
    }
  }

  const invoiceIds = new Set((st.invoices || []).map(i => i.id));
  const bucket = new Map();
  const invOutBucket = new Map();
  for (const m of st.stockMovements) {
    need(st, 'products', m.productId);
    assert(STATIONS.includes(m.station), 'STATION', 'Stok hareketinde geçersiz istasyon.');
    const key = `${m.productId}::${m.station}::${m.size}`;
    bucket.set(key, (bucket.get(key) || 0n) + BigInt(m.qtyMills));
    if (m.kind === 'dispatch-out' && invoiceIds.has(m.source) && BigInt(m.qtyMills) < 0n) {
      invOutBucket.set(key, (invOutBucket.get(key) || 0n) + (-BigInt(m.qtyMills)));
    }
  }
  for (const [key, val] of bucket.entries()) {
    const allowedInvNeg = invOutBucket.get(key) || 0n;
    assert(val + allowedInvNeg >= 0n, 'NEGATIVE_STOCK', `İşlem sonucu negatif stok oluşacağı için engellendi (${key.split('::').slice(1).join(' / ')}).`);
  }

  const arTotal = BigInt(totalReceivables(st));
  const arCollected = BigInt(totalCollected(st));
  const arOpen = BigInt(totalOpenReceivables(st));
  assert(arTotal - arCollected === arOpen && arOpen >= 0n, 'AR_RECONCILE', 'Alacak mutabakatı bozuk.');

  const apTotal = BigInt(totalPayables(st));
  const apPaid = BigInt(totalPaidOut(st));
  const apOpen = BigInt(totalOpenPayables(st));
  assert(apTotal - apPaid === apOpen && apOpen >= 0n, 'AP_RECONCILE', 'Borç mutabakatı bozuk.');

  const directCash = BigInt(netDirectCash(st));
  const expectedCash = arCollected - apPaid + directCash;
  assert(BigInt(netCash(st)) === expectedCash, 'CASH_RECONCILE', 'Kasa ve tahsilat/ödeme mutabakatı bozuk.');
  assert(st.payments.length === st.allocations.length, 'PAYMENT_LEDGER', 'Tahsilat/mahsup hareket sayısı uyuşmuyor.');

  if (Array.isArray(st.tdhpJournal)) {
    for (const v of st.tdhpJournal) {
      let vd = 0n;
      let vc = 0n;
      for (const ln of (v.lines || [])) {
        vd += BigInt(ln.debitMinor || '0');
        vc += BigInt(ln.creditMinor || '0');
      }
      assert(vd === vc && vd > 0n, 'TDHP_IMBALANCE', `Yevmiye fişi #${v.fisNo || v.id} denk değil (Borç=${vd}, Alacak=${vc}).`);
    }
  }

  return true;
}

function canonicalJson(st) {
  validateState(st);
  return JSON.stringify(st);
}

const ERP_DESTRUCTIVE_COMMANDS = new Set([
  'product.delete', 'lot.delete', 'lot.void', 'bom.delete', 'party.delete',
  'route.delete', 'route.void', 'dispatch.delete', 'dispatch.void',
  'payment.delete', 'cash.delete', 'invoice.delete', 'cheque.delete',
  'quote.delete', 'crm.deleteNote', 'mrp.workOrderDelete', 'mrp.removeDef',
  'defs.removeGeneral', 'card.delete', 'alarm.delete', 'task.delete',
  'stock.mergeCards', 'stockBook.delete', 'user.delete'
]);

const ERP_ADMIN_ONLY_COMMANDS = new Set([
  'user.save', 'user.delete', 'defs.saveMandatory', 'defs.saveUiConfig'
]);

const ERP_ROLE_ALLOWED_PREFIXES = {
  MUHASEBE: [
    'product.create', 'product.update', 'product.duplicate', 'product.togglePassive', 'stock.entry', 'stockBook.',
    'party.', 'dispatch.', 'invoice.', 'payment.', 'cash.', 'cheque.', 'tdhp.',
    'loan.', 'quote.', 'crm.', 'card.', 'po.', 'fire.post', 'fason.',
    'stock.excelPriceImport', 'stock.quickBulkUpdate', 'ecom.',
    'alarm.done', 'alarm.snooze', 'task.toggle', 'meta.markBackup'
  ],
  URETIM: [
    'product.create', 'product.update', 'product.duplicate', 'stock.entry', 'stock.countAdjust',
    'stockBook.', 'invoice.', 'meta.addChip', 'bom.', 'route.', 'fire.post', 'mrp.', 'fason.', 'po.',
    'party.create', 'alarm.', 'task.'
  ],
  DEPO: [
    'product.create', 'product.update', 'product.duplicate', 'stock.entry', 'stock.countAdjust',
    'stockBook.', 'meta.addChip', 'route.', 'dispatch.', 'party.create', 'po.receive',
    'ecom.orderFulfill', 'alarm.done', 'alarm.snooze', 'task.toggle'
  ],
  ETICARET: [
    'ecom.', 'quote.', 'dispatch.', 'party.create', 'party.update',
    'crm.saveNote', 'product.update', 'product.duplicate', 'alarm.done', 'alarm.snooze', 'task.toggle'
  ]
};

function classifyErpRoleKey(roleStr) {
  const r = String(roleStr || '').toLocaleUpperCase('tr-TR');
  if (r.includes('YÖNETİCİ') || r.includes('YONETICI') || r === 'ADMIN') return 'ADMIN';
  if (r.includes('MUHASEBE') || r.includes('FİNANS') || r.includes('FINANS')) return 'MUHASEBE';
  if (r.includes('ÜRETİM') || r.includes('URETIM') || r.includes('FASON')) return 'URETIM';
  if (r.includes('E-TİCARET') || r.includes('ETICARET')) return 'ETICARET';
  return 'DEPO';
}

function usernameToCloudEmail(username) {
  const trMap = {
    'İ': 'i', 'I': 'i', 'ı': 'i', 'Ş': 's', 'ş': 's',
    'Ğ': 'g', 'ğ': 'g', 'Ü': 'u', 'ü': 'u', 'Ö': 'o', 'ö': 'o', 'Ç': 'c', 'ç': 'c'
  };
  let ascii = '';
  for (const ch of String(username || '').trim()) {
    ascii += trMap[ch] !== undefined ? trMap[ch] : ch.toLowerCase();
  }
  const clean = ascii.replace(/[^a-z0-9._-]/g, '_').replace(/^_+|_+$/g, '');
  assert(clean.length >= 2 && clean.length <= 64, 'USERNAME', 'Geçerli bir kullanıcı kodu girin.');
  return `${clean}@brizzkids.local`;
}

function authorizeErpCommand(user, cmdType) {
  if (!user || !user.active) {
    const err = new Error('Oturum yetkisi geçersiz veya kullanıcı pasif.');
    err.statusCode = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  const roleKey = user.roleKey || classifyErpRoleKey(user.role);
  if (ERP_ADMIN_ONLY_COMMANDS.has(cmdType) && roleKey !== 'ADMIN') {
    const err = new Error('Bu işlem yalnızca Sistem Yöneticisi (Tam Yetki) rolüne açıktır.');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_ADMIN';
    throw err;
  }
  if (ERP_DESTRUCTIVE_COMMANDS.has(cmdType) && !user.canDelete && roleKey !== 'ADMIN') {
    const err = new Error(`"${user.username}" kullanıcısının kayıt silme / storno yetkisi bulunmuyor.`);
    err.statusCode = 403;
    err.code = 'FORBIDDEN_DELETE';
    throw err;
  }
  if (roleKey === 'ADMIN') return true;
  const allowed = ERP_ROLE_ALLOWED_PREFIXES[roleKey] || ERP_ROLE_ALLOWED_PREFIXES.DEPO;
  const match = allowed.some(prefix => prefix.endsWith('.') ? cmdType.startsWith(prefix) : cmdType === prefix);
  if (!match) {
    const err = new Error(`"${user.role}" rolü "${cmdType}" işlemini çalıştıramaz.`);
    err.statusCode = 403;
    err.code = 'FORBIDDEN_ROLE';
    throw err;
  }
  return true;
}

const COST_VAULT_REDACT_CMD_PREFIXES = [
  'product.', 'stock.entry', 'stock.countAdjust', 'stock.excelPriceImport', 'stock.quickBulkUpdate',
  'bom.', 'po.', 'mrp.', 'fason.', 'invoice.', 'tdhp.'
];

function extractCostVault(state) {
  const products = {};
  for (const p of (state?.products || [])) {
    if (p && p.id && p.card) {
      products[p.id] = {
        costPriceMinor: String(p.card.costPriceMinor || '0'),
        fasonPriceMinor: String(p.card.fasonPriceMinor || '0'),
        fifoCost: String(p.card.fifoCost || '0,00'),
        movingAvgCost: String(p.card.movingAvgCost || '0,00'),
        avgCost: String(p.card.avgCost || '0,00'),
        prodCost: String(p.card.prodCost || '0,00'),
        extraProdCost: String(p.card.extraProdCost || '0,00'),
        prodRowPrices: Array.isArray(p.card.prodRows) ? p.card.prodRows.map(r => String(r?.unitPrice || '')) : []
      };
    }
  }
  const boms = {};
  for (const b of (state?.boms || [])) {
    if (b && b.id) {
      boms[b.id] = {
        materialCostMinor: String(b.materialCostMinor || '0'),
        operationCostMinor: String(b.operationCostMinor || '0'),
        totalUnitCostMinor: String(b.totalUnitCostMinor || '0'),
        materials: (b.materials || []).map(m => ({
          unitPrice: String(m.unitPrice || '0,00'),
          unitPriceMinor: String(m.unitPriceMinor || '0'),
          costMinor: String(m.costMinor || '0')
        })),
        operations: (b.operations || []).map(op => ({
          fee: String(op.fee || '0,00'),
          feeMinor: String(op.feeMinor || '0')
        }))
      };
    }
  }
  const purchaseOrders = {};
  for (const po of (state?.purchaseOrders || [])) {
    if (po && po.id) {
      purchaseOrders[po.id] = {
        unitPriceMinor: String(po.unitPriceMinor || '0'),
        totalMinor: String(po.totalMinor || '0'),
        billedMinor: String(po.billedMinor || '0')
      };
    }
  }
  const workOrders = {};
  for (const wo of (state?.workOrders || [])) {
    if (wo && wo.id) {
      workOrders[wo.id] = {
        unitFeeMinor: String(wo.unitFeeMinor || '0'),
        earnedFeeMinor: String(wo.earnedFeeMinor || '0'),
        accruedFeeMinor: String(wo.accruedFeeMinor || '0')
      };
    }
  }
  const commands = {};
  for (const c of (state?.commands || [])) {
    if (c && c.id && c.signature && c.signature !== '[COST_VAULT_REDACTED]' && COST_VAULT_REDACT_CMD_PREFIXES.some(pf => String(c.type || '').startsWith(pf))) {
      commands[c.id] = String(c.signature);
    }
  }
  const tdhpJournal = Array.isArray(state?.tdhpJournal) ? structuredClone(state.tdhpJournal) : [];
  const tdhpPayrolls = Array.isArray(state?.tdhpPayrolls) ? structuredClone(state.tdhpPayrolls) : [];
  const tdhpFxRevals = Array.isArray(state?.tdhpFxRevals) ? structuredClone(state.tdhpFxRevals) : [];
  return { schemaVersion: 1, products, boms, purchaseOrders, workOrders, commands, tdhpJournal, tdhpPayrolls, tdhpFxRevals };
}

function stripCostsFromState(state) {
  const cloned = structuredClone(state);
  if (Array.isArray(cloned.products)) {
    for (const p of cloned.products) {
      if (p.card) {
        p.card.costPriceMinor = '0';
        p.card.fasonPriceMinor = '0';
        p.card.fifoCost = '0,00';
        p.card.movingAvgCost = '0,00';
        p.card.avgCost = '0,00';
        p.card.prodCost = '0,00';
        p.card.extraProdCost = '0,00';
        if (Array.isArray(p.card.prodRows)) {
          for (const r of p.card.prodRows) r.unitPrice = '';
        }
      }
    }
  }
  if (Array.isArray(cloned.boms)) {
    for (const b of cloned.boms) {
      b.materialCostMinor = '0';
      b.operationCostMinor = '0';
      b.totalUnitCostMinor = '0';
      if (Array.isArray(b.materials)) {
        for (const m of b.materials) {
          m.unitPrice = '0,00';
          m.unitPriceMinor = '0';
          m.costMinor = '0';
        }
      }
      if (Array.isArray(b.operations)) {
        for (const op of b.operations) {
          op.fee = '0,00';
          op.feeMinor = '0';
        }
      }
    }
  }
  if (Array.isArray(cloned.purchaseOrders)) {
    for (const po of cloned.purchaseOrders) {
      po.unitPriceMinor = '0';
      po.totalMinor = '0';
      po.billedMinor = '0';
    }
  }
  if (Array.isArray(cloned.workOrders)) {
    for (const wo of cloned.workOrders) {
      wo.unitFeeMinor = '0';
      wo.earnedFeeMinor = '0';
      wo.accruedFeeMinor = '0';
    }
  }
  if (Array.isArray(cloned.commands)) {
    for (const c of cloned.commands) {
      if (c && COST_VAULT_REDACT_CMD_PREFIXES.some(pf => String(c.type || '').startsWith(pf))) {
        c.signature = '[COST_VAULT_REDACTED]';
      }
    }
  }
  if (Array.isArray(cloned.tdhpJournal)) cloned.tdhpJournal = [];
  if (Array.isArray(cloned.tdhpPayrolls)) cloned.tdhpPayrolls = [];
  if (Array.isArray(cloned.tdhpFxRevals)) cloned.tdhpFxRevals = [];
  return cloned;
}

function mergeCostVaultIntoState(state, vault) {
  if (!vault || typeof vault !== 'object') return state;
  const cloned = structuredClone(state);
  const pMap = vault.products || {};
  for (const p of (cloned.products || [])) {
    const pv = pMap[p.id];
    if (pv && p.card) {
      p.card.costPriceMinor = String(pv.costPriceMinor ?? p.card.costPriceMinor ?? '0');
      p.card.fasonPriceMinor = String(pv.fasonPriceMinor ?? p.card.fasonPriceMinor ?? '0');
      p.card.fifoCost = String(pv.fifoCost ?? p.card.fifoCost ?? '0,00');
      p.card.movingAvgCost = String(pv.movingAvgCost ?? p.card.movingAvgCost ?? '0,00');
      p.card.avgCost = String(pv.avgCost ?? p.card.avgCost ?? '0,00');
      p.card.prodCost = String(pv.prodCost ?? p.card.prodCost ?? '0,00');
      p.card.extraProdCost = String(pv.extraProdCost ?? p.card.extraProdCost ?? '0,00');
      if (Array.isArray(p.card.prodRows) && Array.isArray(pv.prodRowPrices)) {
        p.card.prodRows.forEach((r, idx) => {
          if (pv.prodRowPrices[idx] !== undefined) r.unitPrice = String(pv.prodRowPrices[idx]);
        });
      }
    }
  }
  const bMap = vault.boms || {};
  for (const b of (cloned.boms || [])) {
    const bv = bMap[b.id];
    if (bv) {
      b.materialCostMinor = String(bv.materialCostMinor ?? b.materialCostMinor ?? '0');
      b.operationCostMinor = String(bv.operationCostMinor ?? b.operationCostMinor ?? '0');
      b.totalUnitCostMinor = String(bv.totalUnitCostMinor ?? b.totalUnitCostMinor ?? '0');
      if (Array.isArray(b.materials) && Array.isArray(bv.materials)) {
        b.materials.forEach((m, idx) => {
          if (bv.materials[idx]) {
            m.unitPrice = String(bv.materials[idx].unitPrice ?? m.unitPrice ?? '0,00');
            m.unitPriceMinor = String(bv.materials[idx].unitPriceMinor ?? m.unitPriceMinor ?? '0');
            m.costMinor = String(bv.materials[idx].costMinor ?? m.costMinor ?? '0');
          }
        });
      }
      if (Array.isArray(b.operations) && Array.isArray(bv.operations)) {
        b.operations.forEach((op, idx) => {
          if (bv.operations[idx]) {
            op.fee = String(bv.operations[idx].fee ?? op.fee ?? '0,00');
            op.feeMinor = String(bv.operations[idx].feeMinor ?? op.feeMinor ?? '0');
          }
        });
      }
    }
  }
  const poMap = vault.purchaseOrders || {};
  for (const po of (cloned.purchaseOrders || [])) {
    const pv = poMap[po.id];
    if (pv) {
      po.unitPriceMinor = String(pv.unitPriceMinor ?? po.unitPriceMinor ?? '0');
      po.totalMinor = String(pv.totalMinor ?? po.totalMinor ?? '0');
      po.billedMinor = String(pv.billedMinor ?? po.billedMinor ?? '0');
    }
  }
  const woMap = vault.workOrders || {};
  for (const wo of (cloned.workOrders || [])) {
    const wv = woMap[wo.id];
    if (wv) {
      wo.unitFeeMinor = String(wv.unitFeeMinor ?? wo.unitFeeMinor ?? '0');
      wo.earnedFeeMinor = String(wv.earnedFeeMinor ?? wo.earnedFeeMinor ?? '0');
      wo.accruedFeeMinor = String(wv.accruedFeeMinor ?? wo.accruedFeeMinor ?? '0');
    }
  }
  const cmdMap = vault.commands || {};
  for (const c of (cloned.commands || [])) {
    if (c && cmdMap[c.id]) {
      c.signature = String(cmdMap[c.id]);
    }
  }
  if (Array.isArray(vault.tdhpJournal)) cloned.tdhpJournal = structuredClone(vault.tdhpJournal);
  if (Array.isArray(vault.tdhpPayrolls)) cloned.tdhpPayrolls = structuredClone(vault.tdhpPayrolls);
  if (Array.isArray(vault.tdhpFxRevals)) cloned.tdhpFxRevals = structuredClone(vault.tdhpFxRevals);
  return cloned;
}

function splitStateIntoChunks(rawJson, maxChunkChars = 650000) {
  const str = String(rawJson || '');
  assert(str.length >= 2, 'EMPTY_STATE_JSON', 'Parçalanacak durum verisi boş olamaz.');
  const size = Math.max(1024, Math.min(700000, Number(maxChunkChars) || 650000));
  const chunks = [];
  for (let offset = 0, index = 0; offset < str.length; offset += size, index += 1) {
    assert(index < 50, 'CHUNK_OVERFLOW', 'Durum verisi izin verilen 50 bulut parçasını (32 MB) aşıyor.');
    chunks.push({ index, id: `chunk_${String(index).padStart(3, '0')}`, data: str.slice(offset, offset + size) });
  }
  return chunks;
}

function joinStateChunks(chunkDocs, expectedCount = 0) {
  assert(Array.isArray(chunkDocs) && chunkDocs.length > 0, 'MISSING_CHUNKS', 'Bulut veri parçaları eksik.');
  const sorted = [...chunkDocs].sort((a, b) => Number(a.index) - Number(b.index));
  const limit = expectedCount > 0 ? expectedCount : sorted.length;
  assert(sorted.length >= limit, 'INCOMPLETE_CHUNKS', `Bulut veri parçaları eksik (${sorted.length}/${limit}).`);
  let out = '';
  for (let i = 0; i < limit; i += 1) {
    const item = sorted[i];
    assert(item && Number(item.index) === i && typeof item.data === 'string', 'CORRUPT_CHUNK', `Bulut veri parçası bozuk veya sıra dışı (#${i}).`);
    out += item.data;
  }
  return out;
}

const CP857_MAP = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'ç': 0x87,
  'ı': 0x8D, 'Ä': 0x8E, 'ö': 0x94, 'İ': 0x98, 'Ö': 0x99, 'Ü': 0x9A,
  'Ş': 0x9E, 'ş': 0x9F, 'Ğ': 0xA6, 'ğ': 0xA7
};

function encodeCp857Text(text) {
  const normalized = String(text ?? '').replace(/₺/g, 'TL').replace(/[·•]/g, '-').replace(/→/g, '->');
  const bytes = [];
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (CP857_MAP[ch] !== undefined) {
      bytes.push(CP857_MAP[ch]);
    } else {
      const code = normalized.charCodeAt(i);
      bytes.push(code >= 0x20 && code <= 0x7E ? code : 0x20);
    }
  }
  return bytes;
}

function padEscRow(left, right, width = 48) {
  const l = String(left ?? '').replace(/₺/g, 'TL');
  const r = String(right ?? '').replace(/₺/g, 'TL');
  if (l.length + r.length + 1 >= width) {
    return `${l.slice(0, Math.max(1, width - r.length - 1))} ${r}`;
  }
  return l + ' '.repeat(width - l.length - r.length) + r;
}

function buildEscPos80mmBytes(rc) {
  assert(rc && typeof rc === 'object', 'RECEIPT_REQUIRED', 'ESC/POS çıktısı için geçerli fiş verisi gerekli.');
  const out = [];
  const pushBytes = (...arr) => { for (const b of arr) out.push(b & 0xFF); };
  const pushLine = (txt = '') => {
    for (const b of encodeCp857Text(txt)) out.push(b);
    out.push(0x0A);
  };
  const sep = '-'.repeat(48);

  // ESC @ (Init) + ESC t 18 (CP857 Turkish Code Page)
  pushBytes(0x1B, 0x40, 0x1B, 0x74, 0x12);
  // Center + Bold + Double Height/Width
  pushBytes(0x1B, 0x61, 0x01, 0x1B, 0x45, 0x01, 0x1D, 0x21, 0x11);
  pushLine('BRIZZ KIDS TEKSTIL');
  // Normal size, centered subtitle
  pushBytes(0x1D, 0x21, 0x00, 0x1B, 0x45, 0x00);
  pushLine(String(rc.title || '80MM SEVK VE DAGITIM FISI'));
  pushLine(sep);

  // Left align metadata
  pushBytes(0x1B, 0x61, 0x00);
  pushLine(padEscRow('Belge No:', `#${rc.docNo || '0001'}`));
  pushLine(padEscRow('Tarih:', String(rc.at || '')));
  pushLine(padEscRow('Cari:', String(rc.partyName || '')));
  pushLine(`${rc.sku || ''} - ${rc.productName || ''}`.slice(0, 48));
  if (rc.subInfo) pushLine(String(rc.subInfo).slice(0, 48));
  pushLine(sep);

  for (const ln of (rc.lines || [])) {
    pushLine(padEscRow(`${rc.sku || ''} / ${ln.size}`, `${formatQty(ln.qtyMills)} Ad`));
  }
  pushLine(sep);
  pushLine(padEscRow('TOPLAM MIKTAR:', `${formatQty(rc.totalQtyMills || '0')} Adet`));
  pushLine(padEscRow('BIRIM FIYAT:', `${formatMoneyPlain(rc.unitPriceMinor || '0')} TL`));
  pushBytes(0x1B, 0x45, 0x01);
  pushLine(padEscRow('FIS TUTARI:', `${formatMoneyPlain(rc.amountMinor || '0')} TL`));
  pushBytes(0x1B, 0x45, 0x00);
  if (rc.finalBalanceLabel) {
    pushLine(padEscRow(`${rc.finalBalanceLabel}:`, `${formatMoneyPlain(rc.finalBalanceMinor || '0')} TL`));
  }
  pushLine(sep);

  // Barcode CODE128 (GS h 64, GS w 2, GS k 73 len "{B...")
  const rawCode = String(`${rc.sku || 'BRZ'}-${String(rc.docNo || '01').slice(-6)}`).replace(/[^A-Z0-9-]/gi, '').slice(0, 20) || 'BRZ001';
  const code128Payload = `{B${rawCode}`;
  pushBytes(0x1B, 0x61, 0x01, 0x1D, 0x68, 0x40, 0x1D, 0x77, 0x02, 0x1D, 0x6B, 0x49, code128Payload.length);
  for (let i = 0; i < code128Payload.length; i++) out.push(code128Payload.charCodeAt(i) & 0x7F);
  out.push(0x0A);
  pushLine(rawCode);

  // Feed 4 lines & Partial Cut (GS V 66 0)
  pushBytes(0x1B, 0x64, 0x04, 0x1D, 0x56, 0x42, 0x00);
  return new Uint8Array(out);
}

function xmlEscape(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatUblMinor(minorStr) {
  const v = BigInt(minorStr || '0');
  const neg = v < 0n ? '-' : '';
  const a = v < 0n ? -v : v;
  return `${neg}${(a / 100n).toString()}.${(a % 100n).toString().padStart(2, '0')}`;
}

function formatUblQty(millsStr) {
  const v = BigInt(millsStr || '0');
  const neg = v < 0n ? '-' : '';
  const a = v < 0n ? -v : v;
  return `${neg}${(a / 1000n).toString()}.${(a % 1000n).toString().padStart(3, '0')}`;
}

function deterministicUuidFromSeed(seed) {
  const s = String(seed || '').trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s)) {
    return s.toLowerCase();
  }
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h[i & 3] = Math.imul(h[i & 3] ^ c, 0x01000193) >>> 0;
    h[(i + 1) & 3] = (h[(i + 1) & 3] + ((c * 2654435761) >>> 0)) >>> 0;
  }
  const hex = h.map(n => n.toString(16).padStart(8, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function buildGibUblInvoiceXml(st, invoiceId) {
  const inv = need(st, 'invoices', invoiceId);
  const party = get(st, 'parties', inv.partyId) || {};
  const uuid = deterministicUuidFromSeed(inv.ettn || inv.id);
  const dtIso = typeof inv.at === 'string' && inv.at.includes('T') ? inv.at : new Date().toISOString();
  const issueDate = dtIso.slice(0, 10);
  const issueTime = (dtIso.split('T')[1] || '12:00:00').slice(0, 8);
  const profileId = String(inv.profile || '').includes('ARŞİV') || String(inv.scenario || '').includes('EARSIV')
    ? 'EARSIVFATURA'
    : 'TICARIFATURA';
  const invoiceTypeCode = inv.docKind === 'IADE_FATURA' ? 'IADE' : 'SATIS';
  const rawTaxNo = String(inv.taxNo || party.taxNo || '11111111111').replace(/\D/g, '') || '11111111111';
  const customerSchemeId = rawTaxNo.length === 10 ? 'VKN' : 'TCKN';
  const netDec = formatUblMinor(inv.netMinor);
  const vatDec = formatUblMinor(inv.vatMinor);
  const grandDec = formatUblMinor(inv.grandMinor || inv.grandTotalMinor);
  const unitDec = formatUblMinor(inv.unitPriceMinor);
  const qtyDec = formatUblQty(inv.qtyMills);
  const vatPct = String(inv.vatRate || '10').replace(/[^0-9.]/g, '') || '10';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"',
    '         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"',
    '         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">',
    '  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>',
    '  <cbc:CustomizationID>TR1.2</cbc:CustomizationID>',
    `  <cbc:ProfileID>${xmlEscape(profileId)}</cbc:ProfileID>`,
    `  <cbc:ID>${xmlEscape(inv.invoiceNo || inv.invNo)}</cbc:ID>`,
    '  <cbc:CopyIndicator>false</cbc:CopyIndicator>',
    `  <cbc:UUID>${xmlEscape(uuid)}</cbc:UUID>`,
    `  <cbc:IssueDate>${xmlEscape(issueDate)}</cbc:IssueDate>`,
    `  <cbc:IssueTime>${xmlEscape(issueTime)}</cbc:IssueTime>`,
    `  <cbc:InvoiceTypeCode>${xmlEscape(invoiceTypeCode)}</cbc:InvoiceTypeCode>`,
    `  <cbc:Note>${xmlEscape(inv.note || 'Brizz Kids ERP Resmi UBL-TR 1.2 Elektronik Fatura Belgesi')}</cbc:Note>`,
    '  <cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode>',
    '  <cbc:LineCountNumeric>1</cbc:LineCountNumeric>',
    '  <cac:AccountingSupplierParty>',
    '    <cac:Party>',
    '      <cac:PartyIdentification><cbc:ID schemeID="VKN">1870492810</cbc:ID></cac:PartyIdentification>',
    `      <cac:PartyName><cbc:Name>${xmlEscape(st.company || 'Brizz Kids Çocuk Giyim San. ve Tic. Ltd. Şti.')}</cbc:Name></cac:PartyName>`,
    '      <cac:PostalAddress><cbc:CitySubdivisionName>Konak</cbc:CitySubdivisionName><cbc:CityName>İzmir</cbc:CityName><cac:Country><cbc:Name>Türkiye</cbc:Name></cac:Country></cac:PostalAddress>',
    '      <cac:PartyTaxScheme><cac:TaxScheme><cbc:Name>Konak</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme>',
    '    </cac:Party>',
    '  </cac:AccountingSupplierParty>',
    '  <cac:AccountingCustomerParty>',
    '    <cac:Party>',
    `      <cac:PartyIdentification><cbc:ID schemeID="${customerSchemeId}">${xmlEscape(rawTaxNo)}</cbc:ID></cac:PartyIdentification>`,
    `      <cac:PartyName><cbc:Name>${xmlEscape(inv.partyName || party.name || 'Alıcı Cari')}</cbc:Name></cac:PartyName>`,
    `      <cac:PostalAddress><cbc:CityName>${xmlEscape(party.city || 'İstanbul')}</cbc:CityName><cac:Country><cbc:Name>Türkiye</cbc:Name></cac:Country></cac:PostalAddress>`,
    `      <cac:PartyTaxScheme><cac:TaxScheme><cbc:Name>${xmlEscape(inv.taxOffice || party.taxOffice || 'Merkez')}</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme>`,
    '    </cac:Party>',
    '  </cac:AccountingCustomerParty>',
    '  <cac:TaxTotal>',
    `    <cbc:TaxAmount currencyID="TRY">${vatDec}</cbc:TaxAmount>`,
    '    <cac:TaxSubtotal>',
    `      <cbc:TaxableAmount currencyID="TRY">${netDec}</cbc:TaxableAmount>`,
    `      <cbc:TaxAmount currencyID="TRY">${vatDec}</cbc:TaxAmount>`,
    `      <cbc:Percent>${xmlEscape(vatPct)}</cbc:Percent>`,
    '      <cac:TaxCategory><cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>',
    '    </cac:TaxSubtotal>',
    '  </cac:TaxTotal>',
    '  <cac:LegalMonetaryTotal>',
    `    <cbc:LineExtensionAmount currencyID="TRY">${netDec}</cbc:LineExtensionAmount>`,
    `    <cbc:TaxExclusiveAmount currencyID="TRY">${netDec}</cbc:TaxExclusiveAmount>`,
    `    <cbc:TaxInclusiveAmount currencyID="TRY">${grandDec}</cbc:TaxInclusiveAmount>`,
    `    <cbc:PayableAmount currencyID="TRY">${grandDec}</cbc:PayableAmount>`,
    '  </cac:LegalMonetaryTotal>',
    '  <cac:InvoiceLine>',
    '    <cbc:ID>1</cbc:ID>',
    `    <cbc:InvoicedQuantity unitCode="C62">${qtyDec}</cbc:InvoicedQuantity>`,
    `    <cbc:LineExtensionAmount currencyID="TRY">${netDec}</cbc:LineExtensionAmount>`,
    '    <cac:TaxTotal>',
    `      <cbc:TaxAmount currencyID="TRY">${vatDec}</cbc:TaxAmount>`,
    '      <cac:TaxSubtotal>',
    `        <cbc:TaxableAmount currencyID="TRY">${netDec}</cbc:TaxableAmount>`,
    `        <cbc:TaxAmount currencyID="TRY">${vatDec}</cbc:TaxAmount>`,
    `        <cbc:Percent>${xmlEscape(vatPct)}</cbc:Percent>`,
    '        <cac:TaxCategory><cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>',
    '      </cac:TaxSubtotal>',
    '    </cac:TaxTotal>',
    '    <cac:Item>',
    `      <cbc:Name>${xmlEscape(`${inv.sku} - ${inv.productName}`)}</cbc:Name>`,
    `      <cac:SellersItemIdentification><cbc:ID>${xmlEscape(inv.sku)}</cbc:ID></cac:SellersItemIdentification>`,
    '    </cac:Item>',
    `    <cac:Price><cbc:PriceAmount currencyID="TRY">${unitDec}</cbc:PriceAmount></cac:Price>`,
    '  </cac:InvoiceLine>',
    '</Invoice>'
  ].join('\n');
}

function parseMarketplaceOrdersCsv(csvText) {
  const lines = String(csvText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];

  const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') ? ';' : ',');
  const splitRow = (row) => row.split(delim).map(cell => cell.trim().replace(/^"|"$/g, ''));
  const firstCols = splitRow(lines[0]).map(c => c.toLocaleLowerCase('tr-TR'));
  const hasHeader = firstCols.some(c =>
    c.includes('sipariş') || c.includes('siparis') || c.includes('order') ||
    c.includes('barkod') || c.includes('stok kodu') || c === 'sku'
  );

  let idxMap = { orderNo: 0, channel: 1, customerName: 2, sku: 3, size: 4, qty: 5, unitPrice: 6, cargoFirm: 7 };
  if (hasHeader) {
    const findCol = (preds, fb) => {
      const i = firstCols.findIndex(c => preds.some(p => c.includes(p)));
      return i >= 0 ? i : fb;
    };
    idxMap = {
      orderNo: findCol(['sipariş no', 'siparis no', 'sipariş', 'siparis', 'order', 'paket no'], 0),
      channel: findCol(['kanal', 'pazaryeri', 'platform', 'mağaza'], -1),
      customerName: findCol(['müşteri', 'musteri', 'alıcı', 'alici', 'customer'], 2),
      sku: findCol(['stok kodu', 'barkod', 'sku', 'model kodu', 'ürün kodu'], 3),
      size: findCol(['beden', 'yaş', 'yas', 'varyant', 'size'], 4),
      qty: findCol(['adet', 'miktar', 'qty', 'quantity'], 5),
      unitPrice: findCol(['birim fiyat', 'satış fiyat', 'tutar', 'price', 'fiyat'], 6),
      cargoFirm: findCol(['kargo', 'taşıyıcı', 'cargo'], -1)
    };
  }

  const startRow = hasHeader ? 1 : 0;
  const out = [];
  for (let i = startRow; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    const skuVal = cols[idxMap.sku] || '';
    if (!skuVal) continue;
    out.push({
      orderNo: cols[idxMap.orderNo] || `PZR-${1000 + i}`,
      channel: idxMap.channel >= 0 ? (cols[idxMap.channel] || 'Trendyol') : 'Trendyol',
      customerName: cols[idxMap.customerName] || 'Pazaryeri Müşterisi',
      sku: skuVal,
      size: cols[idxMap.size] || '',
      qty: cols[idxMap.qty] || '1',
      unitPrice: cols[idxMap.unitPrice] || '0',
      cargoFirm: idxMap.cargoFirm >= 0 ? (cols[idxMap.cargoFirm] || 'Trendyol Express') : 'Trendyol Express'
    });
  }
  return out;
}

export {
  SCHEMA_VERSION,
  STATIONS,
  STATION_LABELS,
  PARTY_ROLES,
  ROLE_TO_DEFAULT_DEPOT,
  GROUP_TO_DEFAULT_DEPOT,
  STATION_TO_PARTY_ROLE,
  inferImalatDepotFromText,
  resolvePartyBoundDepot,
  ALLOWED_STATION_TARGETS,
  DomainError,
  defaultGeneralDefs,
  defaultMrpDefs,
  defaultErpUsers,
  defaultMandatoryFields,
  defaultUiConfig,
  defaultStockBooks,
  defaultEcomChannels,
  ensureExtendedCollections,
  newState,
  execute,
  validateState,
  canonicalJson,
  suggestNextCariCode,
  bk3DepotSummary,
  sizeStationQty,
  productStationQty,
  productTotalQty,
  productEntryTotalQty,
  productExitTotalQty,
  partyOpenBalance,
  getPartyActivityMetrics,
  sizeReservedQty,
  productReservedQty,
  productOnlineAvailableQty,
  formatMoney,
  formatMoneyPlain,
  formatQty,
  parseMoney,
  parseMoneyAllowZero,
  parseQuantity,
  parseQtyAllowZero,
  classifyErpRoleKey,
  usernameToCloudEmail,
  authorizeErpCommand,
  extractCostVault,
  stripCostsFromState,
  mergeCostVaultIntoState,
  splitStateIntoChunks,
  joinStateChunks,
  buildEscPos80mmBytes,
  buildGibUblInvoiceXml,
  parseMarketplaceOrdersCsv,
  calcTextileBatchMetrics,
  docReceivableOutstanding,
  docPayableOutstanding,
  TDHP_ACCOUNTS,
  computeTdhpTrialBalance
};
