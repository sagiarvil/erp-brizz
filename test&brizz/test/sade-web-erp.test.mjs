import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const INDEX_PATH = path.join(ROOT_DIR, 'index.html');
const STANDALONE_PATH = path.resolve(ROOT_DIR, '..', 'test&brizz.html');

test('SW-01: Karmaşık eski menü yığını yok (<550 KB), 5 sade ana ekran ve tek sarı Geri Dön tuşu mevcut', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  const bytes = Buffer.byteLength(html, 'utf8');
  assert.ok(bytes < 550_000, `Sade Web+Mobil UI 550 KB altında olmalı (şu an ${bytes} byte)`);

  // Silinen karmaşık menü / metin yığını kalıntıları asla olmamalı
  assert.equal(html.includes('forpusAppsGrid'), false);
  assert.equal(html.includes('open-modules-customizer-modal'), false);
  assert.equal(html.includes('eyaz-col-resizer'), false);
  assert.equal(html.includes('erp-flow-back-btn'), false);

  // Tam 4 ana hızlı sekme + klasik menü çubuğu (Kartlar / İşlemler / Raporlar / Ayarlar / Hizmetler / Çıkış) + mobil ☰ Menü
  for (const tab of ['fatura', 'cari', 'stok', 'kasa', 'mobil_menu']) {
    assert.ok(html.includes(`data-tab="${tab}"`), `Ana sekme "${tab}" tanımlı olmalı`);
  }
  assert.ok(html.includes('id="classicMenuBar"'), 'Klasik E-Yaz üst menü çubuğu (#classicMenuBar) mevcut olmalı');
  for (const menu of ['kartlar', 'islemler', 'raporlar', 'ayarlar', 'hizmetler']) {
    assert.ok(html.includes(`data-menu="${menu}"`), `Üst menü grubu "${menu}" tanımlı olmalı`);
  }
  for (const fn of ['renderDefterlerView', 'renderCekView', 'renderTeklifView', 'renderIrsaliyeView', 'renderUretimView', 'renderBomView', 'renderPoView', 'renderEticaretView', 'renderKrediView', 'renderPersonelView', 'renderAyarlarView', 'renderYaziciView', 'openQuickFindModal']) {
    assert.ok(html.includes(fn), `Modüler sade ekran "${fn}" mevcut olmalı`);
  }
  assert.ok(html.includes('id="topNavBackBtn"'), 'Tek sarı Geri Dön tuşu mevcut olmalı');
  assert.ok(html.includes('id="authGate"'), 'Çok kullanıcılı giriş kapısı korunmalı');

  // Gömmeli script sözdizimi sağlam olmalı
  const m = html.match(/<script>([\s\S]*)<\/script>/i);
  assert.ok(m && m[1], 'index.html gömülü script içermeli');
  assert.doesNotThrow(() => new vm.Script(m[1], { filename: 'sade-index.js' }));

  // Kök klasördeki standalone dosya birebir eşit ve BOM-suz olmalı
  const standalone = fs.readFileSync(STANDALONE_PATH, 'utf8');
  assert.equal(html, standalone, 'test&brizz.html ile test&brizz/index.html birebir aynı olmalı');
});

test('SW-02: E-Yaz tarzı Cari (Borç/Alacak/Net/Ekstre), Stok (Giriş/Çıkış/Kalan) ve Canlı Fatura sözleşmesi', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');

  // Cari Hesaplar
  assert.ok(html.includes('data-action="open-cari-detail"'), 'Cari Ekstre modalı');
  assert.ok(html.includes('data-action="quick-pay-party"'), 'Cariden hızlı tahsilat');
  assert.ok(html.includes('data-action="quick-fatura-party"'), 'Cariden hızlı fatura');

  // Stok Giriş / Çıkış / Kalan
  assert.ok(html.includes('productEntryTotalQty'), 'Stok giriş toplamı hesaplanmalı');
  assert.ok(html.includes('productExitTotalQty'), 'Stok çıkış toplamı hesaplanmalı');
  assert.ok(html.includes('data-action="open-stok-move"'), '+ Giriş / - Çıkış modalı');
  assert.ok(html.includes('id="entryLiveMatchStrip"'), 'Anlık stok kod/rakam eşleşme şeridi');

  // Fatura Kesme -> Stok Düşümü + Cari + TDHP
  assert.ok(html.includes('id="fatLiveNet"') && html.includes('id="fatLiveVat"') && html.includes('id="fatLiveGrand"'));
  assert.ok(html.includes('id="fatProofBanner"') && html.includes('tb-confirm-proof-banner'));
  assert.ok(html.includes('computeTdhpTrialBalance'), 'Canlı TDHP mizan motoru bağlı olmalı');
  assert.ok(html.includes('buildGibUblInvoiceXml'), 'GİB UBL-TR XML çıktısı korunmalı');
});

test('SW-03: Maliyet Kasası (canUserSeeCost) UI koruması, mobil dock (<=768px) ve Apple Motion CSS', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  assert.ok(html.includes('function canUserSeeCost()'));
  assert.ok(html.includes("const showCost = canUserSeeCost();"));
  assert.ok(html.includes("@media (max-width: 768px)"));
  assert.ok(html.includes('grid-template-columns: repeat(5, 1fr)'));
  assert.ok(html.includes('table.responsive-tbl'));
  assert.ok(html.includes('min-height: 44px'));
  assert.ok(html.includes('fadeUpIn') && html.includes('.reveal-item'));
});
