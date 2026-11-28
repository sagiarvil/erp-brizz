import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import * as Core from '../core.mjs';
import { createBrizzServer } from '../server.mjs';
import {
  LIVE_HOSTING_URL,
  loadSavedCredentialMap,
  signInFirebaseAuthRest,
  firestoreRestGet,
  FIREBASE_PROJECT_ID
} from '../scripts/provision-cloud.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brizzkids-ci-'));
}

function listenEphemeral(server) {
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
    server.on('error', reject);
  });
}

test('CI-01: Çok parçalı (>1.4 MB, >=3 parça) bulut şardlama, Maliyet Kasası izolasyonu ve saf-JS SHA-256 uyumu', () => {
  let st = Core.newState('SHARD-TEST-2026', 'Brizz Kids Sharding Test');
  st = Core.execute(st, {
    id: 'cmd_sh_1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_sh_1',
      sku: '1029-COST',
      name: 'Üç İplik Şardonlu Eşofman Altı',
      unitPrice: '340,00',
      initialQty: '100',
      station: 'depo',
      card: {
        groupCode: 'ALT',
        unit: 'ADET',
        costPrice: '185,50',
        fasonPrice: '32,75',
        fifoCost: '185,50',
        avgCost: '184,00'
      }
    }
  }).state;

  st = Core.execute(st, {
    id: 'cmd_sh_2',
    type: 'bom.save',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'bom_sh_1',
      code: 'BOM-SH-1',
      name: 'Şardonlu Reçete',
      salePrice: '340,00',
      materials: [{ name: '3 İplik Kumaş', unit: 'Kg', netQty: '0,30', wastePct: '5', unitPrice: '290,00' }],
      operations: [{ name: 'Fason Dikim', place: 'DIS_FASON', fee: '32,75' }]
    }
  }).state;

  // Pad state with realistic CRM notes to exceed 1.4 MB (> 2x Firestore 650KB shard limit)
  st = Core.execute(st, {
    id: 'cmd_sh_par',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_sh_1', name: 'Büyük Bayi A.Ş.', role: 'musteri' }
  }).state;

  const padBlock = 'Koli Sevk ve Parti Kalite Kontrol Kaydı — İğne/İplik/Gramaj Doğrulandı. '.repeat(240);
  for (let i = 0; i < 85; i++) {
    st.crmNotes.push({
      id: `crm_pad_${i}`,
      partyId: 'par_sh_1',
      partyName: 'Büyük Bayi A.Ş.',
      subject: `Sezon Partisi #${i}`,
      channel: 'Ziyaret',
      nextFollowUp: '2026-12-01',
      outcome: 'ONAYLANDI',
      detail: padBlock,
      at: new Date().toISOString()
    });
  }

  const vault = Core.extractCostVault(st);
  const stripped = Core.stripCostsFromState(st);
  assert.equal(stripped.products[0].card.costPriceMinor, '0');
  assert.equal(stripped.products[0].card.fasonPriceMinor, '0');
  assert.equal(stripped.boms[0].totalUnitCostMinor, '0');
  assert.equal(stripped.boms[0].materials[0].costMinor, '0');
  assert.equal(stripped.boms[0].operations[0].feeMinor, '0');

  const rawStripped = Core.canonicalJson(stripped);
  assert.ok(rawStripped.length > 1400000, `Test verisi 1.4 MB üzerinde olmalı (Mevcut: ${rawStripped.length})`);

  const chunks = Core.splitStateIntoChunks(rawStripped, 650000);
  assert.ok(chunks.length >= 3, `En az 3 parçaya bölünmeli (Parça sayısı: ${chunks.length})`);
  for (const ch of chunks) {
    assert.ok(ch.data.length <= 650000, 'Her parça 650KB sınırının altında kalmalı');
  }

  const joinedRaw = Core.joinStateChunks([...chunks].reverse());
  assert.equal(joinedRaw, rawStripped);

  const merged = Core.mergeCostVaultIntoState(Core.ensureExtendedCollections(JSON.parse(joinedRaw)), vault);
  Core.validateState(merged);
  assert.equal(merged.products[0].card.costPriceMinor, '18550');
  assert.equal(merged.products[0].card.fasonPriceMinor, '3275');
  assert.equal(BigInt(merged.boms[0].totalUnitCostMinor) > 0n, true);
  assert.equal(Core.canonicalJson(merged), Core.canonicalJson(st));

  // Negative chunk tamper / gap check
  assert.throws(() => Core.joinStateChunks([chunks[0], chunks[2]]), (err) => err.code === 'CORRUPT_CHUNK');
  assert.throws(() => Core.joinStateChunks([chunks[0]], 3), (err) => err.code === 'INCOMPLETE_CHUNKS');

  // Verify pure-JS SHA-256 in storage.js matches Node crypto SHA-256 byte-for-byte
  const rootDir = path.resolve(import.meta.dirname, '..');
  const htmlText = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const coreText = fs.readFileSync(path.join(rootDir, 'core.mjs'), 'utf8');
  const standaloneCore = coreText.slice(0, coreText.indexOf('\nexport {')).trim();
  const storageSlice = htmlText.slice(htmlText.indexOf('/* MODULE storage.js */'), htmlText.indexOf('/* MODULE app.js */'));
  const sandbox = { globalThis: {}, TextEncoder, Uint8Array, AbortController, setTimeout, clearTimeout, fetch };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(`${standaloneCore}\n${storageSlice}`, sandbox);

  for (const sample of ['', 'abc', 'ESİLA_SU Şğüşıöçİ ₺128.450,95', rawStripped.slice(0, 120000)]) {
    const expectedHex = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
    const actualHex = sandbox.sha256PureHex(sample);
    assert.equal(actualHex, expectedHex, 'Saf-JS SHA-256 çıktısı RFC 6234 ile birebir eşleşmeli');
  }
});

test('CI-02: Gerçek 80mm Xprinter ESC/POS ham termal bayt motoru (CP857 Türkçe + CODE128 + Otomatik Kesici)', () => {
  let st = Core.newState('ESCPOS-2026', 'Brizz Kids Termal Test');
  st = Core.execute(st, {
    id: 'ep_1',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ep_1',
      newProductId: 'prd_ep',
      sku: 'BRZ-777',
      name: 'Şardonlu Çocuk Eşofman İkili',
      unitPrice: '250,00',
      station: 'depo',
      lines: [{ size: '4-5 Yaş', qty: '40' }]
    }
  }).state;
  st = Core.execute(st, {
    id: 'ep_2',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_ep', name: 'İzmir Çocuk Giyim Mağazası', role: 'musteri', phone: '05321112233' }
  }).state;
  st = Core.execute(st, {
    id: 'ep_3',
    type: 'dispatch.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'dsp_ep_1',
      partyId: 'par_ep',
      productId: 'prd_ep',
      fromStation: 'depo',
      unitPrice: '250,00',
      lines: [{ size: '4-5 Yaş', qty: '10' }]
    }
  }).state;

  const d = st.dispatches.find((x) => x.id === 'dsp_ep_1');
  const receivableMinor = st.receivableMovements
    .filter((m) => m.partyId === 'par_ep')
    .reduce((s, m) => s + BigInt(m.amountMinor), 0n)
    .toString();
  const rc = {
    docNo: d.id.slice(-8).toUpperCase(),
    title: 'SATIŞ & DAĞITIM SEVK FİŞİ',
    partyName: d.partyName,
    at: d.at,
    sku: d.sku,
    productName: d.productName,
    subInfo: 'Çıkış: MAĞAZA(DEPO)',
    lines: d.lines,
    totalQtyMills: d.totalQtyMills,
    unitPriceMinor: d.unitPriceMinor,
    amountMinor: d.amountMinor,
    finalBalanceLabel: 'Cari Güncel Alacak',
    finalBalanceMinor: receivableMinor
  };
  const bytes = Core.buildEscPos80mmBytes(rc);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength > 220);

  // ESC @ (0x1B 0x40) initialize + ESC t 18 (0x1B 0x74 0x12) CP857 Turkish codepage
  assert.equal(bytes[0], 0x1b);
  assert.equal(bytes[1], 0x40);
  assert.equal(bytes[2], 0x1b);
  assert.equal(bytes[3], 0x74);
  assert.equal(bytes[4], 0x12);

  // CP857 Turkish byte presence: 'Ş' (0x9e) and 'İ' (0x98)
  assert.equal(bytes.includes(0x9e), true, 'CP857 Türkçe Ş (0x9E) baytı bulunmalı');
  assert.equal(bytes.includes(0x98), true, 'CP857 Türkçe İ (0x98) baytı bulunmalı');

  // Hardware CODE128 sequence GS k 73 (0x1D 0x6B 0x49)
  let hasCode128 = false;
  for (let i = 0; i < bytes.length - 3; i++) {
    if (bytes[i] === 0x1d && bytes[i + 1] === 0x6b && bytes[i + 2] === 0x49) {
      hasCode128 = true;
      break;
    }
  }
  assert.equal(hasCode128, true, 'Donanımsal GS k CODE128 barkod dizisi bulunmalı');

  // Partial paper cut at tail: GS V 66 0 (0x1D 0x56 0x42 0x00)
  const tail = Array.from(bytes.slice(-4));
  assert.deepEqual(tail, [0x1d, 0x56, 0x42, 0x00]);

  // Negative check
  assert.throws(() => Core.buildEscPos80mmBytes(null), (err) => err.code === 'RECEIPT_REQUIRED');
});

test('CI-03: Resmi GİB UBL-TR 1.2 (OASIS UBL 2.1) XML üretimi ve canlı server.mjs RBAC koruması', async () => {
  const tmpDir = makeTempDir();
  const credFile = path.join(tmpDir, 'GIRIS_BILGILERI.local.txt');
  const app = createBrizzServer({ dataDir: tmpDir, credentialsFile: credFile, backupIntervalMs: 0 });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const creds = loadSavedCredentialMap(tmpDir);
    const loginUser = async (username) => {
      const password = creds.get(username);
      assert.ok(password, `${username} parolası bulunmalı`);
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-HH-Request': '1' },
        body: JSON.stringify({ username, password })
      });
      assert.equal(res.status, 200);
      const cookie = (res.headers.getSetCookie?.() || [res.headers.get('set-cookie')]).filter(Boolean).map(c => c.split(';')[0]).join('; ');
      const csrf = res.headers.get('x-hh-csrf');
      return { cookie, csrf };
    };

    const admin = await loginUser('ESİLA_SU');
    const uretim = await loginUser('URT-04');
    const muhasebe = await loginUser('MUH-02');

    const sendCmd = async (sess, type, data, expectedRevision) => {
      const r = await fetch(`${baseUrl}/api/command`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-HH-Request': '1',
          'X-HH-CSRF': sess.csrf,
          Cookie: sess.cookie
        },
        body: JSON.stringify({ id: `cmd_${crypto.randomUUID()}`, type, data, expectedRevision, at: new Date().toISOString() })
      });
      const body = await r.json();
      assert.equal(r.status, 200, body.message);
      return body.state;
    };

    let st = await sendCmd(admin, 'party.create', {
      id: 'par_ubl_1',
      name: 'Anadolu Tekstil & Mağazacılık A.Ş.',
      role: 'musteri',
      taxNo: '1234567890',
      taxOffice: 'Konak'
    }, 0);
    st = await sendCmd(admin, 'stock.entry', {
      lotId: 'lot_ubl_1',
      newProductId: 'prd_ubl_1',
      sku: '7006-UBL',
      name: '3 İplik Kapüşonlu Takım',
      unitPrice: '220,00',
      station: 'depo',
      lines: [{ size: '4-5 Yaş', qty: '50' }]
    }, st.revision);
    st = await sendCmd(admin, 'invoice.post', {
      id: 'inv_ubl_1',
      docKind: 'SATIS_FATURA',
      profile: 'E-FATURA',
      partyId: 'par_ubl_1',
      productId: 'prd_ubl_1',
      station: 'depo',
      size: '4-5 Yaş',
      qty: '20',
      unitPrice: '220,00',
      vatRate: '10'
    }, st.revision);

    // Non-finance role (URT-04) must receive 403 Forbidden on UBL XML endpoint
    const forbiddenRes = await fetch(`${baseUrl}/api/invoices/ubl?id=inv_ubl_1`, {
      headers: { Cookie: uretim.cookie, 'X-HH-Request': '1' }
    });
    assert.equal(forbiddenRes.status, 403);

    // Muhasebe & Admin must receive valid UBL-TR 1.2 XML (20 * 220 = 4400.00 + 440.00 VAT = 4840.00 TRY)
    for (const sess of [admin, muhasebe]) {
      const okRes = await fetch(`${baseUrl}/api/invoices/ubl?id=inv_ubl_1`, {
        headers: { Cookie: sess.cookie, 'X-HH-Request': '1' }
      });
      assert.equal(okRes.status, 200);
      assert.ok((okRes.headers.get('content-type') || '').includes('application/xml'));
      const xml = await okRes.text();
      assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
      assert.ok(xml.includes('urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'));
      assert.ok(xml.includes('<cbc:UBLVersionID>2.1</cbc:UBLVersionID>'));
      assert.ok(xml.includes('<cbc:CustomizationID>TR1.2</cbc:CustomizationID>'));
      assert.ok(xml.includes('<cbc:ProfileID>TICARIFATURA</cbc:ProfileID>'));
      assert.ok(xml.includes('<cbc:TaxExclusiveAmount currencyID="TRY">4400.00</cbc:TaxExclusiveAmount>'));
      assert.ok(xml.includes('<cbc:TaxAmount currencyID="TRY">440.00</cbc:TaxAmount>'));
      assert.ok(xml.includes('<cbc:PayableAmount currencyID="TRY">4840.00</cbc:PayableAmount>'));
      assert.ok(xml.includes('Anadolu Tekstil &amp; Mağazacılık A.Ş.'));
    }

    // Missing invoice must return 404
    const missRes = await fetch(`${baseUrl}/api/invoices/ubl?id=inv_none`, {
      headers: { Cookie: admin.cookie, 'X-HH-Request': '1' }
    });
    assert.equal(missRes.status, 404);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CI-04: Pazaryeri (Trendyol / Hepsiburada / N11) CSV toplu sipariş aktarımı, otomatik rezerv ve oversell engeli', () => {
  let st = Core.newState('CSV-TEST-2026', 'Brizz Kids Pazaryeri Test');
  st = Core.execute(st, {
    id: 'csv_1',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_csv_1',
      newProductId: 'prd_csv_1',
      sku: '2057',
      name: 'Kız Çocuk Kadife Takım',
      unitPrice: '260,00',
      station: 'depo',
      lines: [
        { size: '4-5 Yaş', qty: '10' },
        { size: '5-6 Yaş', qty: '5' }
      ]
    }
  }).state;

  // 1. Oversell batch (TY-5001 wants 6 + HB-5002 wants 8 = 14 > 10 available in 4-5 Yaş) MUST roll back atomically!
  const oversellCsv = [
    'SiparisNo;Kanal;Musteri;Kargo;SKU;Beden;Miktar;BirimFiyat',
    'TY-5001;Trendyol;Ayşe Yılmaz;Trendyol Express;2057;4-5 Yaş;6;279,90',
    'HB-5002;Hepsiburada;Caner Demir;HepsiJet;2057;4-5 Yaş;8;289,90'
  ].join('\n');
  assert.throws(() => Core.execute(st, {
    id: 'csv_oversell',
    type: 'ecom.bulkImport',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { rawCsv: oversellCsv }
  }), (e) => e.code === 'NO_ONLINE_STOCK');
  assert.equal(st.ecomOrders.length, 0, 'Oversell reddedildiğinde hiçbir kısmi sipariş yazılmamalı');

  // 2. Valid multi-row CSV: TY-5001 has two size rows -> merges into 1 order; N11-5003 -> 1 order
  const validCsv = [
    'SiparisNo;Kanal;Musteri;Kargo;SKU;Beden;Miktar;BirimFiyat',
    'TY-5001;Trendyol;Ayşe Yılmaz;Trendyol Express;2057;4-5 Yaş;6;279,90',
    'TY-5001;Trendyol;Ayşe Yılmaz;Trendyol Express;2057;5-6 Yaş;2;279,90',
    'N11-5003;N11;Selin Kaya;Yurtiçi Kargo;2057;4-5 Yaş;3;269,90'
  ].join('\n');

  const parsed = Core.parseMarketplaceOrdersCsv(validCsv);
  assert.equal(parsed.length, 3, 'CSV ayrıştırıcı 3 satır döndürmeli');

  st = Core.execute(st, {
    id: 'csv_2',
    type: 'ecom.bulkImport',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { rows: parsed }
  }).state;

  assert.equal(st.ecomOrders.length, 2, 'Aynı sipariş numaralı (TY-5001) iki beden satırı tek siparişte birleşmeli');
  assert.deepEqual(st.ecomOrders.map(o => o.orderNo), ['TY-5001', 'N11-5003']);
  assert.equal(st.ecomOrders[0].lines.length, 2);
  // Physical depo total = 15 (15000 mills), reserved = (6+2+3)=11 (11000 mills), remaining online = 4 (4000 mills)
  assert.equal(Core.productReservedQty(st, 'prd_csv_1', 'depo'), '11000');
  assert.equal(Core.productOnlineAvailableQty(st, 'prd_csv_1', 'depo'), '4000');

  // 3. Re-importing exact same CSV rejects with ALL_DUPLICATE_ORDERS (zero duplicate reservations)
  assert.throws(() => Core.execute(st, {
    id: 'csv_dup',
    type: 'ecom.bulkImport',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { rawCsv: validCsv }
  }), (e) => e.code === 'ALL_DUPLICATE_ORDERS');

  // 4. Incremental CSV (existing TY-5001 + N11-5003 + new HB-5004 for 1 unit) skips existing and imports only HB-5004!
  const incrementalCsv = `${validCsv}\nHB-5004;Hepsiburada;Deniz Arslan;HepsiJet;2057;4-5 Yaş;1;289,90`;
  st = Core.execute(st, {
    id: 'csv_3',
    type: 'ecom.bulkImport',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { rawCsv: incrementalCsv }
  }).state;
  assert.equal(st.ecomOrders.length, 3);
  assert.equal(Core.productReservedQty(st, 'prd_csv_1', 'depo'), '12000');
  assert.equal(Core.productOnlineAvailableQty(st, 'prd_csv_1', 'depo'), '3000');

  // 5. Negative empty CSV checks
  assert.deepEqual(Core.parseMarketplaceOrdersCsv(''), []);
  assert.throws(() => Core.execute(st, {
    id: 'csv_empty',
    type: 'ecom.bulkImport',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { rawCsv: 'SiparisNo;Kanal;SKU;Beden;Miktar' }
  }), (e) => e.code === 'EMPTY_IMPORT');
});

test('CI-05: Canlı https://erp-brizz.web.app Hosting + Firebase Auth + erpbrizz_* Firestore Security Rules uçtan uca doğrulama', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const creds = loadSavedCredentialMap(rootDir);
  assert.ok(creds.size >= 5, 'Canlı kurumsal personel kimlik bilgileri hazır olmalı');

  // 1. Live HTTPS Hosting & Service Worker Headers + Sensitive File Leak Guard
  const [liveHtmlRes, liveSwRes, liveSecretRes, liveServerLeakRes] = await Promise.all([
    fetch(`${LIVE_HOSTING_URL}/`, { cache: 'no-store' }),
    fetch(`${LIVE_HOSTING_URL}/sw.js`, { cache: 'no-store' }),
    fetch(`${LIVE_HOSTING_URL}/GIRIS_BILGILERI.local.txt`, { cache: 'no-store' }),
    fetch(`${LIVE_HOSTING_URL}/server.mjs`, { cache: 'no-store' })
  ]);
  assert.equal(liveHtmlRes.status, 200, 'https://erp-brizz.web.app HTTP 200 dönmeli');
  assert.equal(liveSwRes.status, 200, 'https://erp-brizz.web.app/sw.js HTTP 200 dönmeli');
  assert.equal(liveSecretRes.status, 404, 'Yerel parola dosyası canlı CDN üzerinde kesinlikle 404 dönmeli');
  assert.equal(liveServerLeakRes.status, 404, 'Sunucu kaynak dosyası canlı CDN üzerinde kesinlikle 404 dönmeli');

  const swCache = liveSwRes.headers.get('cache-control') || '';
  assert.ok(swCache.includes('no-cache') && swCache.includes('no-store'), `Canlı /sw.js önbelleksiz olmalı: ${swCache}`);

  const liveCsp = liveHtmlRes.headers.get('content-security-policy') || '';
  assert.ok(liveCsp.includes('firestore.googleapis.com') || liveCsp.includes('googleapis.com'), 'Canlı CSP başlığı Cloud Firestore bağlantısına izin vermeli');

  const liveHtml = await liveHtmlRes.text();
  assert.equal(liveHtml.includes('id="authGate"'), true, 'Canlı sitede şifreli giriş kapısı (#authGate) aktif olmalı');
  assert.equal(liveHtml.includes(`projectId: '${FIREBASE_PROJECT_ID}'`), true, 'Canlı sitede Firebase bulut yapılandırması gömülü olmalı');
  assert.equal(liveHtml.includes("host === 'erp-brizz.web.app'"), true, 'Canlı sitede erp-brizz.web.app bulut modu etkin olmalı');
  assert.equal(liveHtml.includes("'erpbrizz_workspace'"), true, 'Canlı site erpbrizz_* koleksiyonlarına bağlı olmalı');
  assert.equal(liveHtml.includes('brizzkids_workspace'), false, 'Canlı sitede brizzkids_workspace referansı bulunmamalı');
  assert.equal(liveHtml.includes('loadDemoShowcase'), false, 'Canlı sitede demo kodu bulunmamalı');

  // 2. Unauthenticated Firestore requests MUST be denied (HTTP 403)
  const [anonMeta, anonVault, anonBackup] = await Promise.all([
    firestoreRestGet('erpbrizz_workspace/meta', ''),
    firestoreRestGet('erpbrizz_cost_vault/current', ''),
    firestoreRestGet('erpbrizz_cloud_backups/bkp_init_rev0', '')
  ]);
  assert.equal(anonMeta.status, 403, 'Oturumsuz çalışma alanı okuması 403 ile reddedilmeli');
  assert.equal(anonVault.status, 403, 'Oturumsuz maliyet kasası okuması 403 ile reddedilmeli');
  assert.equal(anonBackup.status, 403, 'Oturumsuz bulut yedek okuması 403 ile reddedilmeli');

  // 3. Non-Cost Production Role (URT-04) Live RBAC & Cost Confidentiality Check
  const urtAuth = await signInFirebaseAuthRest('URT-04', creds.get('URT-04'));
  assert.equal(urtAuth.ok, true, `URT-04 canlı Firebase Auth girişi başarılı olmalı (${urtAuth.error})`);

  const urtMeta = await firestoreRestGet('erpbrizz_workspace/meta', urtAuth.idToken);
  assert.equal(urtMeta.status, 200, 'Aktif personel (URT-04) çalışma alanı üst verisini okuyabilmeli');

  const urtVault = await firestoreRestGet('erpbrizz_cost_vault/current', urtAuth.idToken);
  assert.equal(urtVault.status, 403, 'Yetkisiz rol (URT-04) canlı Maliyet Kasasını (/erpbrizz_cost_vault) OKUYAMAMALI (403)');

  const urtBackup = await firestoreRestGet('erpbrizz_cloud_backups/bkp_init_rev0', urtAuth.idToken);
  assert.equal(urtBackup.status, 403, 'Yetkisiz rol (URT-04) bulut yedek listesini OKUYAMAMALI (403)');

  // Privilege escalation attempt by URT-04 on /erpbrizz_users/{uid} must be blocked (403)
  const escRes = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/erpbrizz_users/${urtAuth.uid}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${urtAuth.idToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      fields: {
        uid: { stringValue: urtAuth.uid },
        username: { stringValue: 'URT-04' },
        fullName: { stringValue: 'Escalation Test' },
        role: { stringValue: 'YÖNETİCİ (TAM YETKİ)' },
        roleKey: { stringValue: 'ADMIN' },
        branch: { stringValue: 'Merkez' },
        canSeeCost: { booleanValue: true },
        canDelete: { booleanValue: true },
        active: { booleanValue: true },
        updatedAt: { stringValue: new Date().toISOString() }
      }
    })
  });
  assert.equal(escRes.status, 403, 'Personelin kendi yetkisini ADMIN yapma girişimi Firestore kurallarınca 403 ile engellenmeli');

  // 4. Corporate Admin (ESİLA_SU) Full Read + Multi-Chunk SHA-256 + Cloned State Verification
  const admAuth = await signInFirebaseAuthRest('ESİLA_SU', creds.get('ESİLA_SU'));
  assert.equal(admAuth.ok, true, `ESİLA_SU canlı Firebase Auth girişi başarılı olmalı (${admAuth.error})`);

  const [admMeta, admVault, admBkpMeta, admBkpChunk0] = await Promise.all([
    firestoreRestGet('erpbrizz_workspace/meta', admAuth.idToken),
    firestoreRestGet('erpbrizz_cost_vault/current', admAuth.idToken),
    firestoreRestGet('erpbrizz_cloud_backups/bkp_init_rev0', admAuth.idToken),
    firestoreRestGet('erpbrizz_cloud_backups/bkp_init_rev0/chunks/chunk_000', admAuth.idToken)
  ]);

  assert.equal(admMeta.status, 200);
  assert.equal(admVault.status, 200, 'Yönetici (ESİLA_SU) Maliyet Kasasını okuyabilmeli (200)');
  assert.equal(admBkpMeta.status, 200, 'Yönetici (ESİLA_SU) canlı bulut yedeğini okuyabilmeli (200)');
  assert.equal(admBkpChunk0.status, 200);

  const chunkCount = Math.max(1, Number(admMeta.data.chunkCount || 1));
  const chunkSnaps = await Promise.all(
    Array.from({ length: chunkCount }, (_, i) => firestoreRestGet(`erpbrizz_workspace_chunks/chunk_${String(i).padStart(3, '0')}`, admAuth.idToken))
  );
  for (const ch of chunkSnaps) {
    assert.equal(ch.status, 200, 'Tüm erpbrizz_workspace_chunks parçaları okunabilmeli');
  }
  const joinedRaw = Core.joinStateChunks(chunkSnaps.map(c => c.data), chunkCount);
  const liveSha = crypto.createHash('sha256').update(joinedRaw, 'utf8').digest('hex');
  assert.equal(liveSha, admMeta.data.sha256, 'Canlı Firestore çalışma alanı SHA-256 özeti birebir doğrulandı');

  const vaultSha = crypto.createHash('sha256').update(admVault.data.vaultJson, 'utf8').digest('hex');
  assert.equal(vaultSha, admVault.data.sha256, 'Canlı Maliyet Kasası SHA-256 özeti birebir doğrulandı');

  let vaultObj = JSON.parse(admVault.data.vaultJson);
  if (vaultObj && vaultObj._sharded === 1) {
    const vCount = Math.max(1, Number(vaultObj.chunkCount || 1));
    const vPrefix = String(vaultObj.prefix || 'current_c');
    const vSnaps = await Promise.all(
      Array.from({ length: vCount }, (_, i) => firestoreRestGet(`erpbrizz_cost_vault/${vPrefix}${String(i).padStart(3, '0')}`, admAuth.idToken))
    );
    let fullVaultJson = '';
    for (const vs of vSnaps) {
      assert.equal(vs.status, 200, 'Tüm sharded erpbrizz_cost_vault parçaları okunabilmeli');
      const sSha = crypto.createHash('sha256').update(String(vs.data.vaultJson || ''), 'utf8').digest('hex');
      assert.equal(sSha, vs.data.sha256, 'Sharded Maliyet Kasası parça SHA-256 doğrulandı');
      fullVaultJson += String(vs.data.vaultJson || '');
    }
    const fullSha = crypto.createHash('sha256').update(fullVaultJson, 'utf8').digest('hex');
    assert.equal(fullSha, vaultObj.fullSha256, 'Birleşik Maliyet Kasası SHA-256 özeti doğrulandı');
    vaultObj = JSON.parse(fullVaultJson);
  }

  const bkpSha = crypto.createHash('sha256').update(admBkpChunk0.data.data, 'utf8').digest('hex');
  assert.equal(bkpSha, admBkpMeta.data.sha256, 'Canlı Bulut Yedeği SHA-256 özeti birebir doğrulandı');

  const mergedState = Core.mergeCostVaultIntoState(
    Core.ensureExtendedCollections(JSON.parse(joinedRaw)),
    vaultObj
  );
  Core.validateState(mergedState);
  assert.ok(Number(mergedState.revision) >= 829, 'Klonlanan canlı revizyon korunmuş olmalı');
  assert.ok(mergedState.products.length >= 4, 'Klonlanan stok kartları mevcut olmalı');
  assert.ok(mergedState.parties.length >= 7, 'Klonlanan müşteri/cari kartları mevcut olmalı');
  assert.ok(mergedState.invoices.length >= 4, 'Klonlanan faturalar mevcut olmalı');
  assert.ok(mergedState.erpUsers.length >= 6, 'Klonlanan personel kartları mevcut olmalı');
});

test('CI-06: Sıfır veri kaybı yedekleme güvenceleri ve eşzamanlı çoklu tarayıcı senkron sertleştirmesi', () => {
  const html = fs.readFileSync(path.resolve(import.meta.dirname, '../index.html'), 'utf8');

  // 1. Otomatik bulut yedeği yalnızca canCost (yönetici/muhasebe) işlemlerinde tetiklenmeli (maliyetsiz yarım yedek üretimi engellenmeli)
  assert.ok(html.includes('const autoDue=canCost&&'), 'Otomatik bulut yedeği canCost şartına bağlı olmalı');
  assert.ok(html.includes("createdAtIso.replace(/[-:.TZ]/g,'').slice(0,17)"), 'Yedek kimliği aynı saniyede çakışmaması için milisaniye içermeli');

  // 2. writeCloudCommand içinde lastBackupRevision yedek yazımı tamamlanmadan ileri atılmamalı
  assert.ok(html.includes('lastBackupRevision:prevBkpRev'), 'Ana işlem sırasında lastBackupRevision erken güncellenmemeli');
  assert.ok(html.includes("await writeCloudBackupSnapshot(sdk,'auto'"), 'Otomatik bulut yedeği arka planda sessiz yutulmamalı, beklenmeli');

  // 3. Geri yükleme öncesi mevcut verinin güvenlik yedeği fail-closed zorunlu olmalı ve eksik Cost Vault yedeği reddedilmeli
  assert.ok(html.includes("await createCloudBackupNow('pre_restore')"), 'Geri yükleme öncesi zorunlu pre_restore güvenlik yedeği alınmalı');
  assert.equal(html.includes('await createCloudBackupNow().catch(()=>{})'), false, 'Geri yükleme öncesi güvenlik yedeği hatası asla sessizce yutulmamalı');
  assert.ok(html.includes("data-action=\"restore-cloud-backup\""), 'Bulut yedek listesinde güvenli geri yükleme düğmesi bulunmalı');
  assert.ok(html.includes('if(!dl.hasCostVault)throw new Error'), 'Maliyet Kasası içermeyen yedek geri yüklenmeye karşı engellenmeli');
  assert.ok(html.includes("createCloudBackupNow('auto_catchup')"), 'Yönetici açılışında bekleyen otomatik yedek telafisi çalışmalı');

  // 4. Çoklu tarayıcı eşzamanlı senkronizasyonunda self-echo engeli, yazma odağı koruması ve bağlantı kopma uyarısı bulunmalı
  assert.ok(html.includes('function isUserTypingInContent()'), 'Aktif form girdisinde yazı yazarken odak koruma yardımcısı mevcut olmalı');
  assert.ok(html.includes('_pendingCloudUiRefresh=true'), 'Yazma sırasında gelen senkron güncellemesi odak bozmadan kuyruklanmalı');
  assert.ok(html.includes('Number(ev.revision)===Number(ui.state?.revision)'), 'Aynı revizyonda gereksiz çift senkron okuması atlanmalı');
  assert.ok(html.includes("Yeniden Bağlanıyor #"), 'Bulut dinleyici kopması üst senkron rozetinde gösterilmeli');
  assert.ok(html.includes('async function resolveCostVaultSnap(') && html.includes('async function prepareCostVaultWrites('), 'Maliyet Kasası Firestore 1MB sınırı için parçalı (sharded) okuma/yazma desteği mevcut olmalı');
});
