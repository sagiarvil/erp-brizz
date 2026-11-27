import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  newState,
  execute,
  validateState,
  computeTdhpTrialBalance,
  buildGibUblInvoiceXml,
  buildEscPos80mmBytes,
  parseMarketplaceOrdersCsv,
  TDHP_ACCOUNTS
} from '../core.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const INDEX_PATH = path.join(ROOT_DIR, 'index.html');
const STANDALONE_PATH = path.resolve(ROOT_DIR, '..', 'test&brizz.html');

const runCmd = (st, type, data) => {
  return execute(st, {
    id: `sy_${Math.random().toString(36).slice(2, 10)}`,
    type,
    data,
    at: '2026-11-26T12:00:00.000Z',
    expectedRevision: st.revision
  }).state;
};

test('SY-01: TDHP çift kayıtlı otomatik yevmiye ve sıfır fark Mizan (Satış/Alış/İade/Tahsilat/Sayım/Üretim/Kur/Bordro)', () => {
  let st = newState('TEST-BRIZZ-SY', 'Test-Brizz Demo');
  assert.ok(TDHP_ACCOUNTS['100'] && TDHP_ACCOUNTS['646'] && TDHP_ACCOUNTS['770']);

  st = runCmd(st, 'product.create', {
    id: 'prd_1',
    sku: '1029',
    name: 'Alt Üç İplik 8-16 Yaş',
    unitPrice: '210,00',
    costPrice: '130,00',
    initialQty: '50',
    station: 'depo'
  });
  st = runCmd(st, 'party.create', { id: 'par_cus', code: 'CRI-001', name: 'Müşteri A.Ş.', role: 'musteri' });
  st = runCmd(st, 'party.create', { id: 'par_sup', code: 'TED-001', name: 'Tedarik Ltd.', role: 'tedarikci' });

  // Alış faturası (153 + 191 / 320)
  st = runCmd(st, 'invoice.post', {
    id: 'inv_al_1',
    docKind: 'ALIS_FATURA',
    invoiceNo: 'ALS-01',
    partyId: 'par_sup',
    productId: 'prd_1',
    station: 'giris',
    qty: '10',
    unitPrice: '100,00',
    vatRate: '10'
  });
  let tb = computeTdhpTrialBalance(st);
  assert.equal(tb.balanced, true);
  assert.equal(tb.diffMinor, '0');

  // Satış faturası (120 / 600 + 391)
  st = runCmd(st, 'invoice.post', {
    id: 'inv_sat_1',
    docKind: 'SATIS_FATURA',
    invoiceNo: 'SAT-01',
    partyId: 'par_cus',
    productId: 'prd_1',
    station: 'depo',
    qty: '10',
    unitPrice: '210,00',
    vatRate: '10'
  });
  tb = computeTdhpTrialBalance(st);
  assert.equal(tb.balanced, true);
  assert.equal(tb.diffMinor, '0');

  // İade faturası (610 + 191 / 120)
  st = runCmd(st, 'invoice.post', {
    id: 'inv_iad_1',
    docKind: 'IADE_FATURA',
    invoiceNo: 'IAD-01',
    partyId: 'par_cus',
    productId: 'prd_1',
    station: 'depo',
    qty: '2',
    unitPrice: '210,00',
    vatRate: '10'
  });

  // Tahsilat & Tediye
  st = runCmd(st, 'payment.receive', { id: 'pay_r1', docId: 'inv_sat_1', amount: '1.000,00' });
  st = runCmd(st, 'payment.pay', { id: 'pay_p1', docId: 'inv_al_1', amount: '500,00' });

  // Sayım Fazlası & BOM Üretim
  st = runCmd(st, 'stock.countAdjust', { productId: 'prd_1', station: 'depo', opType: 'SAYIM_FAZLASI', size: 'Standart', qty: '5' });
  st = runCmd(st, 'bom.save', {
    id: 'bom_1',
    code: 'BOM-01',
    name: 'Test Reçete',
    materials: [{ name: 'Kumaş', unit: 'Kg', netQty: '1', wastePct: '0', unitPrice: '100,00' }],
    operations: [{ name: 'Dikim', place: 'DIS_FASON', fee: '20,00' }]
  });
  st = runCmd(st, 'bom.produce', { bomId: 'bom_1', lotId: 'lot_1', newProductId: 'prd_mam', lines: [{ size: '8-16 Yaş', qty: '10' }] });

  // Kur değerleme (646/656) & Personel Bordro (770/335/360)
  st = runCmd(st, 'tdhp.fxReval', { currency: 'USD', direction: 'gain', counterAccount: '102', amount: '150,00' });
  st = runCmd(st, 'tdhp.fxReval', { currency: 'EUR', direction: 'loss', counterAccount: '102', amount: '50,00' });
  st = runCmd(st, 'tdhp.payrollPost', { staffName: 'Test Personel', period: '2026-11', workDays: 30, grossAmount: '25.000,00', taxAmount: '4.500,00' });

  // Dengesiz mahsup reddedilmeli
  assert.throws(() => {
    runCmd(st, 'tdhp.manualVoucher', {
      lines: [
        { accountCode: '100', debitMinor: '10000', creditMinor: '0' },
        { accountCode: '102', debitMinor: '0', creditMinor: '9999' }
      ]
    });
  }, { code: 'TDHP_IMBALANCE' });

  // Fatura silinince ilgili TDHP yevmiyesi temizlenmeli ve Mizan hâlâ 0 fark kalmalı
  st = runCmd(st, 'invoice.delete', { id: 'inv_al_1' });
  assert.equal((st.tdhpJournal || []).some(v => v.docId === 'inv_al_1'), false);

  validateState(st);
  tb = computeTdhpTrialBalance(st);
  assert.equal(tb.balanced, true);
  assert.equal(tb.diffMinor, '0');
  assert.ok(tb.voucherCount >= 8);
});

test('SY-02: Aktif/Pasif kilitleme + GİB UBL-TR XML + 80mm ESC/POS + Pazaryeri CSV', () => {
  let st = newState('TEST-BRIZZ-TOG', 'Test-Brizz');
  st = runCmd(st, 'product.create', { id: 'prd_t', sku: '2057', name: 'Sweat', unitPrice: '285,00', initialQty: '10', station: 'depo' });
  st = runCmd(st, 'party.create', { id: 'par_t', code: 'CRI-T', name: 'Bediye Abla', role: 'musteri' });
  st = runCmd(st, 'invoice.post', { id: 'inv_t', docKind: 'SATIS_FATURA', invoiceNo: 'BRZ20260001', partyId: 'par_t', productId: 'prd_t', station: 'depo', qty: '2', unitPrice: '285,00', vatRate: '10' });

  st = runCmd(st, 'product.togglePassive', { id: 'prd_t', passive: true });
  assert.equal(st.products[0].passive, true);
  st = runCmd(st, 'party.togglePassive', { id: 'par_t', passive: true });
  assert.equal(st.parties[0].passive, true);
  st = runCmd(st, 'invoice.toggleActive', { id: 'inv_t', passive: true });
  assert.equal(st.invoices[0].passive, true);
  assert.equal(st.invoices[0].isApproved, false);

  const xml = buildGibUblInvoiceXml(st, 'inv_t');
  assert.ok(xml.includes('<Invoice ') && xml.includes('BRZ20260001'));

  const esc = buildEscPos80mmBytes({ docNo: 'BRZ20260001', partyName: 'Bediye Abla', sku: '2057', productName: 'Sweat', totalQtyMills: '2000', unitPriceMinor: '28500', lines: [{ size: 'Adet', qtyMills: '2000' }] });
  assert.ok(esc instanceof Uint8Array && esc.length > 50);

  const csvRows = parseMarketplaceOrdersCsv('Sipariş No;Kanal;Müşteri;Stok Kodu;Beden;Adet;Birim Fiyat\nTY-1;Trendyol;Ali;2057;8-10 Yaş;3;285,00');
  assert.equal(csvRows.length, 1);
  assert.equal(csvRows[0].sku, '2057');
});

test('SY-03: index.html ve tek dosya test&brizz.html tam senkron, BOM-suz ve UX kapılarına uyumlu', () => {
  const indexBuf = fs.readFileSync(INDEX_PATH);
  const standaloneBuf = fs.readFileSync(STANDALONE_PATH);
  assert.equal(indexBuf[0] === 0xEF && indexBuf[1] === 0xBB && indexBuf[2] === 0xBF, false);
  assert.equal(standaloneBuf[0] === 0xEF && standaloneBuf[1] === 0xBB && standaloneBuf[2] === 0xBF, false);
  assert.equal(Buffer.compare(indexBuf, standaloneBuf), 0, 'test&brizz.html, test&brizz/index.html ile birebir aynı olmalıdır.');

  const html = indexBuf.toString('utf8');
  assert.ok(html.includes('id="topNavBackBtn"'), 'Tek sarı Geri Dön tuşu mevcut olmalı');
  assert.equal(html.includes('erp-flow-back-btn'), false, 'Yinelenen geri tuşu kaldırılmış olmalı');
  assert.ok(html.includes('openCariDetailModal'), 'Ferah Cari Detay penceresi tanımlı olmalı');
  assert.ok(html.includes('tb-confirm-proof-banner'), 'Kolay Fatura stok düşüm kanıt bandı tanımlı olmalı');
  assert.ok(html.includes('seedStandaloneSampleWorkspaceIfEmpty'), 'Demo başlangıç verisi tanımlı olmalı');
  assert.ok(html.includes('40/40 ORACLE PASS'), '40 Canlı Oracle + EK-C 100/100 öz-denetim tanımlı olmalı');
});

test('SY-04: Test&Brizz markalaması, canlı stok rakam eşleştirme ve 4 sekmeli Cari Detay doğrulaması', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  assert.ok(html.includes('TEST&amp;BRIZZ ERP') || html.includes('Test&amp;Brizz ERP'), 'Test&Brizz markalaması mevcut olmalı');
  assert.equal(html.includes('e-yaz Masaüstü'), false, 'Eski e-yaz yorumu kalmamalı');
  assert.equal(html.includes('title="E-Yaz Customization'), false, 'Eski E-Yaz kullanıcı etiketi kalmamalı');
  assert.ok(html.includes('id="entryLiveMatchStrip"'), 'Stok kartında anlık rakam/kod eşleştirme şeridi olmalı');
  assert.ok(html.includes('data-action="load-matched-stok"'), 'Eşleşen stok kartını tek tıkla yükleme aksiyonu olmalı');
  assert.ok(html.includes('data-action="switch-cari-modal-tab"'), 'Cari Detay penceresinde 4 sekmeli görünüm geçişi olmalı');
});
