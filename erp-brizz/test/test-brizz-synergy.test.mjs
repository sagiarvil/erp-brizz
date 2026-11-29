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
  productTotalQty,
  partyOpenBalance,
  docReceivableOutstanding,
  partyStatementRows,
  TDHP_ACCOUNTS
} from '../core.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const INDEX_PATH = path.join(ROOT_DIR, 'index.html');
const STANDALONE_PATH = path.resolve(ROOT_DIR, '..', 'erp-brizz.html');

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

test('SY-03: index.html ve tek dosya erp-brizz.html tam senkron, BOM-suz ve UX kapılarına uyumlu', () => {
  const indexBuf = fs.readFileSync(INDEX_PATH);
  const standaloneBuf = fs.readFileSync(STANDALONE_PATH);
  assert.equal(indexBuf[0] === 0xEF && indexBuf[1] === 0xBB && indexBuf[2] === 0xBF, false);
  assert.equal(standaloneBuf[0] === 0xEF && standaloneBuf[1] === 0xBB && standaloneBuf[2] === 0xBF, false);
  assert.equal(Buffer.compare(indexBuf, standaloneBuf), 0, 'erp-brizz.html, erp-brizz/index.html ile birebir aynı olmalıdır.');

  const html = indexBuf.toString('utf8');
  assert.ok(html.includes('id="topNavBackBtn"'), 'Tek sarı Geri Dön tuşu mevcut olmalı');
  assert.equal(html.includes('erp-flow-back-btn'), false, 'Yinelenen geri tuşu kaldırılmış olmalı');
  assert.ok(html.includes('openCariDetailModal'), 'Ferah Cari Detay penceresi tanımlı olmalı');
  assert.ok(html.includes('tb-confirm-proof-banner'), 'Kolay Fatura stok düşüm kanıt bandı tanımlı olmalı');
  assert.ok(html.includes('seedStandaloneSampleWorkspaceIfEmpty'), 'Demo başlangıç verisi tanımlı olmalı');
  assert.ok(html.includes('40/40 ORACLE PASS'), '40 Canlı Oracle + EK-C 100/100 öz-denetim tanımlı olmalı');
});

test('SY-04: ERP-Brizz markalaması, canlı stok rakam eşleştirme ve 4 sekmeli Cari Detay doğrulaması', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  assert.ok(html.includes('ERP-BRIZZ ERP') || html.includes('ERP-Brizz Web ERP'), 'ERP-Brizz markalaması mevcut olmalı');
  assert.equal(html.includes('e-yaz Masaüstü'), false, 'Eski e-yaz yorumu kalmamalı');
  assert.equal(html.includes('title="E-Yaz Customization'), false, 'Eski E-Yaz kullanıcı etiketi kalmamalı');
  assert.ok(html.includes('id="entryLiveMatchStrip"'), 'Stok kartında anlık rakam/kod eşleştirme şeridi olmalı');
  assert.ok(html.includes('data-action="load-matched-stok"'), 'Eşleşen stok kartını tek tıkla yükleme aksiyonu olmalı');
  assert.ok(html.includes('data-action="switch-cari-modal-tab"'), 'Cari Detay penceresinde 4 sekmeli görünüm geçişi olmalı');
});

test('SY-05: Cari Ekstre Düzenle/Sil, payment.update, dispatch.update, fire.delete, po.delete ve Atomik Stok + Cari Geri Alımı', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  for (const tok of ['data-action="ekstre-edit"', 'data-action="ekstre-del"', 'data-action="ekstre-del-confirm"', 'payment.update', 'dispatch.update', 'fire.delete', 'po.delete', 'mrp.quarantineDelete']) {
    assert.ok(html.includes(tok), `Ekstre düzenle/sil sözleşmesi eksik: ${tok}`);
  }

  let st = newState('TEST-EKSTRE', 'Ekstre Rev Test');
  st = runCmd(st, 'card.save', { id: 'bnk_1', collection: 'bankCards', code: 'BNK1', name: 'Merkez Banka', amount: '10000,00' });
  st = runCmd(st, 'product.create', { id: 'p_ex', sku: 'EX-1', name: 'Ekstre Test Takım', sizes: ['Adet'], unitPrice: '210,00', initialQty: '100', station: 'depo', card: { costPrice: '120,00' } });
  st = runCmd(st, 'party.create', { id: 'c_ex', code: 'CRI-M1', name: 'Müşteri Ekstre', role: 'musteri' });
  st = runCmd(st, 'party.create', { id: 't_ex', code: 'CRI-T1', name: 'Tedarikçi Ekstre', role: 'tedarikci' });

  // 1. Satış Faturası + Kısmi Tahsilat + payment.update + invoice.delete (Stok, Cari, Banka ve TDHP geri dönmeli)
  st = runCmd(st, 'invoice.post', { id: 'inv_ex1', docKind: 'SATIS_FATURA', invoiceNo: 'FTR-EX1', partyId: 'c_ex', productId: 'p_ex', station: 'depo', qty: '10', unitPrice: '210,00', vatRate: '10' });
  assert.equal(productTotalQty(st, 'p_ex'), '90000');
  assert.equal(partyOpenBalance(st, 'c_ex').receivableMinor, '231000');

  const cashTotal = (s) => (s.cashMovements || []).reduce((a, c) => a + BigInt(c.amountMinor || '0'), 0n).toString();
  st = runCmd(st, 'payment.receive', { id: 'pay_ex1', docId: 'inv_ex1', partyId: 'c_ex', amount: '1000,00', method: 'CASH', note: 'İlk Tahsilat' });
  assert.equal(cashTotal(st), '100000');
  assert.equal(partyOpenBalance(st, 'c_ex').receivableMinor, '131000');
  const payRow = partyStatementRows(st, 'c_ex').find((r) => r.kind === 'payment' && r.rawId === 'pay_ex1');
  assert.ok(payRow && payRow.desc.includes('İlk Tahsilat'));

  st = runCmd(st, 'payment.update', { id: 'pay_ex1', amount: '500,00', method: 'BANK', bankName: 'Merkez Banka', note: 'Düzeltildi' });
  assert.equal(cashTotal(st), '50000');
  assert.equal(st.bankCards[0].amountMinor, '1050000');
  assert.equal(partyOpenBalance(st, 'c_ex').receivableMinor, '181000');
  assert.equal(computeTdhpTrialBalance(st).diffMinor, '0');

  st = runCmd(st, 'invoice.delete', { id: 'inv_ex1' });
  assert.equal(productTotalQty(st, 'p_ex'), '100000', 'Fatura silinince stok 100 adete geri dönmeli');
  assert.equal(partyOpenBalance(st, 'c_ex').receivableMinor, '0', 'Fatura silinince cari alacak sıfırlanmalı');
  assert.equal(cashTotal(st), '0', 'Fatura silinince kasa hareketi de geri alınmalı');
  assert.equal(st.bankCards[0].amountMinor, '1000000', 'Fatura+tahsilat silinince banka başa dönmeli');
  assert.equal(partyStatementRows(st, 'c_ex').length, 0);
  assert.equal(computeTdhpTrialBalance(st).diffMinor, '0');

  // 2. İrsaliye (dispatch.post -> dispatch.update -> dispatch.delete)
  st = runCmd(st, 'dispatch.post', { id: 'dsp_ex1', partyId: 'c_ex', productId: 'p_ex', fromStation: 'depo', toStation: 'kesim', unitPrice: '100,00', lines: [{ size: 'Adet', qty: '15' }], note: 'Sevk 1' });
  assert.equal(productTotalQty(st, 'p_ex'), '85000');
  assert.equal(partyOpenBalance(st, 'c_ex').receivableMinor, '150000');
  st = runCmd(st, 'dispatch.update', { id: 'dsp_ex1', unitPrice: '120,00', lines: [{ size: 'Adet', qty: '10' }], note: 'Sevk Düzenli' });
  assert.equal(productTotalQty(st, 'p_ex'), '90000');
  assert.equal(partyOpenBalance(st, 'c_ex').receivableMinor, '120000');
  st = runCmd(st, 'dispatch.delete', { id: 'dsp_ex1' });
  assert.equal(productTotalQty(st, 'p_ex'), '100000');
  assert.equal(partyOpenBalance(st, 'c_ex').receivableMinor, '0');

  // 3. Fason Fire (fire.post -> fire.delete)
  st = runCmd(st, 'fire.post', { id: 'fir_ex1', partyId: 't_ex', givenKg: '100', unitGram: '250', goodQty: '300', returnedKg: '0', tolerancePct: '5', kgPrice: '200,00' });
  assert.notEqual(partyOpenBalance(st, 't_ex').receivableMinor, '0');
  st = runCmd(st, 'fire.delete', { id: 'fir_ex1' });
  assert.equal(partyOpenBalance(st, 't_ex').receivableMinor, '0');
  assert.equal(partyStatementRows(st, 't_ex').length, 0);

  // 4. Satınalma Siparişi Teslim + Silme (po.create -> po.receive -> po.delete)
  st = runCmd(st, 'po.create', { id: 'po_ex1', partyId: 't_ex', productId: 'p_ex', qty: '25', unitPrice: '80,00' });
  st = runCmd(st, 'po.receive', { id: 'po_ex1' });
  assert.equal(productTotalQty(st, 'p_ex'), '125000', 'Sipariş tesliminde stok artmalı');
  assert.equal(partyOpenBalance(st, 't_ex').payableMinor, '200000', 'Sipariş tesliminde tedarikçi borcu yazılmalı');
  st = runCmd(st, 'po.delete', { id: 'po_ex1' });
  assert.equal(productTotalQty(st, 'p_ex'), '100000', 'Sipariş silinince teslim edilen stok geri düşmeli');
  assert.equal(partyOpenBalance(st, 't_ex').payableMinor, '0', 'Sipariş silinince tedarikçi borcu geri alınmalı');
  assert.equal(partyStatementRows(st, 't_ex').length, 0);
});

test('SY-06: Müşteri Fatura Kesimi (Kısmi Banka Tahsilatı + Stok Düşümü + Cari + FIFO Kapama & validateState)', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  for (const tok of ['id="fPayAmt"', 'id="fBankSel"', 'data-form="inv-collect-pay"', 'fatLivePayInfo', 'Otomatik (Açık Faturaları Sırayla Kapat)']) {
    assert.ok(html.includes(tok), `Fatura/tahsilat UI sözleşmesi eksik: ${tok}`);
  }

  let st = newState('TEST-FAT-PAY', 'Fatura Tahsilat Test');
  st = runCmd(st, 'card.save', { id: 'bnk_t', collection: 'bankCards', code: 'BNK1', name: 'Ziraat Bankası', amount: '5000,00' });
  st = runCmd(st, 'product.create', { id: 'p_f1', sku: 'SKU-F1', name: 'Eşofman Alt', sizes: ['Adet'], unitPrice: '210,00', initialQty: '100', station: 'depo', card: { costPrice: '110,00' } });
  st = runCmd(st, 'party.create', { id: 'c_f1', code: 'CRI-F1', name: 'Müşteri Akın', role: 'musteri' });

  // 1. Fazla ödeme girişi reddedilmeli (OVERPAY)
  assert.throws(
    () => runCmd(st, 'invoice.post', { id: 'inv_over', docKind: 'SATIS_FATURA', invoiceNo: 'FTR-OVR', partyId: 'c_f1', productId: 'p_f1', station: 'depo', qty: '10', unitPrice: '210,00', vatRate: '10', payMode: 'CASH', payAmount: '3000,00' }),
    (err) => err?.code === 'OVERPAY'
  );

  // 2. Fatura kesilirken Banka hesabına kısmi 1.000,00 TL tahsilat (Fatura toplam: 2.310,00 TL)
  st = runCmd(st, 'invoice.post', {
    id: 'inv_f1', docKind: 'SATIS_FATURA', invoiceNo: 'FTR-2026-80001',
    partyId: 'c_f1', productId: 'p_f1', station: 'depo',
    qty: '10', unitPrice: '210,00', vatRate: '10',
    payMode: 'BANK', payAmount: '1000,00', bankName: 'Ziraat Bankası'
  });
  assert.equal(productTotalQty(st, 'p_f1'), '90000', 'Stok 100 -> 90 düşmeli');
  assert.equal(st.bankCards[0].amountMinor, '600000', 'Banka bakiyesi +1.000 TL artmalı');
  assert.equal(docReceivableOutstanding(st, 'inv_f1'), '131000', 'Fatura kalanı 1.310 TL olmalı');
  assert.equal(partyOpenBalance(st, 'c_f1').receivableMinor, '131000', 'Cari bakiye 1.310 TL olmalı');
  assert.equal(validateState(st), true);

  // 3. İkinci açık fatura (5 x 210 + %10 KDV = 1.155,00 TL), toplam açık = 2.465,00 TL
  st = runCmd(st, 'invoice.post', {
    id: 'inv_f2', docKind: 'SATIS_FATURA', invoiceNo: 'FTR-2026-80002',
    partyId: 'c_f1', productId: 'p_f1', station: 'depo',
    qty: '5', unitPrice: '210,00', vatRate: '10', payMode: 'OPEN'
  });
  assert.equal(productTotalQty(st, 'p_f1'), '85000');
  assert.equal(partyOpenBalance(st, 'c_f1').receivableMinor, '246500');

  // 4. Cari tahsilatından (docId olmadan, FIFO) 2.000,00 TL ödeme al -> inv_f1 tam kapanmalı, inv_f2'den 690 TL düşmeli (kalan 465 TL)
  st = runCmd(st, 'payment.receive', { id: 'pay_fifo1', partyId: 'c_f1', amount: '2000,00', method: 'CASH', note: 'Cari Hesap Nakit' });
  assert.equal(docReceivableOutstanding(st, 'inv_f1'), '0', 'İlk fatura FIFO ile tamamen kapanmalı');
  assert.equal(docReceivableOutstanding(st, 'inv_f2'), '46500', 'İkinci faturada kalan 465,00 TL kalmalı');
  assert.equal(partyOpenBalance(st, 'c_f1').receivableMinor, '46500');
  assert.equal(st.payments.length, st.allocations.length, '1:1 tahsilat-mahsup değişmezi korunmalı');
  assert.equal(validateState(st), true);
  assert.equal(computeTdhpTrialBalance(st).diffMinor, '0');

  // 5. Kalan 465,00 TL'yi Fatura Öde (docId: inv_f2) ile kapat -> Cari 0,00 TL
  st = runCmd(st, 'payment.receive', { id: 'pay_end', docId: 'inv_f2', partyId: 'c_f1', amount: '465,00', method: 'CARD', note: 'Kart Kapanış' });
  assert.equal(docReceivableOutstanding(st, 'inv_f2'), '0');
  assert.equal(partyOpenBalance(st, 'c_f1').receivableMinor, '0');
  assert.equal(productTotalQty(st, 'p_f1'), '85000');
  assert.equal(validateState(st), true);
  assert.equal(computeTdhpTrialBalance(st).diffMinor, '0');
});
