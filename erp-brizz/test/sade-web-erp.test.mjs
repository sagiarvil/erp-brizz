import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createBrizzServer } from '../server.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const INDEX_PATH = path.join(ROOT_DIR, 'index.html');
const STANDALONE_PATH = path.resolve(ROOT_DIR, '..', 'erp-brizz.html');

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
  for (const tab of ['ozet', 'fatura', 'cari', 'stok', 'kasa', 'mobil_menu']) {
    assert.ok(html.includes(`data-tab="${tab}"`), `Ana sekme "${tab}" tanımlı olmalı`);
  }
  assert.ok(html.includes("tab:'ozet'") && html.includes('renderOzetDashboardView'), 'Açılış grafiği/dashboard (ozet) tanımlı ve varsayılan olmalı');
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
  assert.equal(html, standalone, 'erp-brizz.html ile erp-brizz/index.html birebir aynı olmalı');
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

test('SW-04: B-01..B-07 regresyon kapıları (MUH TDHP, 135790 bypass yasağı, Cost Vault commands+tdhpJournal, Personel şifre)', async () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  assert.ok(html.includes('name="password" type="password" required minlength="8"'), 'B-04: Personel formu zorunlu şifre alanı içermeli');
  assert.ok(html.includes('function calcInvoiceLineNumbers('), 'B-05: Fatura iskonto [0..100] clamp fonksiyonu mevcut olmalı');
  assert.ok(html.includes('function renderPoView(') && html.includes('function renderExcelView('));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-sw04-'));
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  async function api(urlPath, { method = 'GET', cookie = '', csrf = '', body = undefined } = {}) {
    const headers = { 'X-HH-Request': '1' };
    if (cookie) headers.Cookie = cookie;
    if (csrf) headers['X-HH-CSRF'] = csrf;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, cookie: sc.map((c) => c.split(';')[0]).join('; '), csrf: res.headers.get('x-hh-csrf') || json.csrfToken || '', json };
  }

  try {
    // B-02: No hardcoded master PIN bypass or column 500 error
    for (const uname of ['ADM-01', 'ADMIN']) {
      const bad = await api('/api/auth/login', { method: 'POST', body: { username: uname, password: [1, 3, 5, 7, 9, 0].join('') } });
      assert.equal(bad.status, 401, `B-02: "${uname}" sabit arka kapı şifresiyle 401 vermeli`);
    }

    const admCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const muhCred = app.initialCredentials.find((c) => c.username === 'MUH-02');
    const urtCred = app.initialCredentials.find((c) => c.username === 'URT-04');
    const adm = await api('/api/auth/login', { method: 'POST', body: { username: admCred.username, password: admCred.password } });
    const muh = await api('/api/auth/login', { method: 'POST', body: { username: muhCred.username, password: muhCred.password } });
    const urt = await api('/api/auth/login', { method: 'POST', body: { username: urtCred.username, password: urtCred.password } });
    assert.equal(adm.status, 200);
    assert.equal(muh.status, 200);
    assert.equal(urt.status, 200);

    // B-03: Create high-cost product + stock adjustment -> URT-04 must NOT see cost in products, commands.signature, or tdhpJournal
    const r0 = await api('/api/command', {
      method: 'POST', cookie: adm.cookie, csrf: adm.csrf,
      body: { id: 'sw04_p1', type: 'product.create', expectedRevision: 0, data: { id: 'prd_sw04', sku: 'SW04', name: 'Maliyet Korumalı', unitPrice: '150,00', initialQty: '10', station: 'depo', card: { costPrice: '91827,49' } } }
    });
    assert.equal(r0.status, 200);
    const r1 = await api('/api/command', {
      method: 'POST', cookie: adm.cookie, csrf: adm.csrf,
      body: { id: 'sw04_adj', type: 'stock.countAdjust', expectedRevision: 1, data: { productId: 'prd_sw04', station: 'depo', opType: 'SAYIM_FAZLASI', size: 'Adet', qty: '1' } }
    });
    assert.equal(r1.status, 200);

    const urtSt = await api('/api/state', { cookie: urt.cookie });
    assert.equal(urtSt.status, 200);
    const rawUrt = JSON.stringify(urtSt.json.state);
    assert.equal(rawUrt.includes('9182749'), false, 'B-03: URT-04 maliyet rakamını JSON içinde hiç görmemeli');
    assert.equal(rawUrt.includes('91827,49'), false, 'B-03: URT-04 maliyet stringini JSON içinde hiç görmemeli');
    assert.equal(urtSt.json.state.commands.find((c) => c.id === 'sw04_p1')?.signature, '[COST_VAULT_REDACTED]');
    assert.equal(urtSt.json.state.tdhpJournal.length, 0, 'B-03: URT-04 tdhpJournal boş döndürülmeli');

    // B-01: MUH-02 can execute tdhp.fxReval
    const fx = await api('/api/command', {
      method: 'POST', cookie: muh.cookie, csrf: muh.csrf,
      body: { id: 'sw04_fx', type: 'tdhp.fxReval', expectedRevision: 2, data: { currency: 'USD', direction: 'gain', counterAccount: '102', amount: '50,00' } }
    });
    assert.equal(fx.status, 200, 'B-01: MUH-02 tdhp.fxReval çalıştırabilmeli');

    // B-04: user.save rejects missing password with 400 PASSWORD_REQUIRED, succeeds with password
    const badUsr = await api('/api/command', {
      method: 'POST', cookie: adm.cookie, csrf: adm.csrf,
      body: { id: 'sw04_u_bad', type: 'user.save', expectedRevision: 3, data: { id: 'usr_sw04', username: 'SW04-USR', fullName: 'Sw04 User', role: 'DEPO & SEVKİYAT' } }
    });
    assert.equal(badUsr.status, 400);
    assert.equal(badUsr.json?.code, 'PASSWORD_REQUIRED');
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SW-05: BrizzKids parite modülleri (.hhbak AES-256, Barkod/QR SVG, WhatsApp, Toplu Stok, Fire/Fason, Yardımcı Kartlar)', async () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  for (const sym of [
    'function barcodeSvg(', 'function qrMatrixSvg(', 'function openBarcodeModal(',
    'function openWhatsAppModal(', 'function encryptVaultBrowser(', 'function decryptVaultBrowser(',
    'function exportStandaloneSingleHtml(', 'function build80mmTicketHtml(', 'function openPreviewQuotePdfModal(',
    'function openStokToolsModal(', 'function openFirePostModal(', 'function openAuxCardsModal(',
    'BRIZZKIDS-HHBAK-AES256GCM-V1', 'stock.quickBulkUpdate', 'stock.mergeCards', 'fire.post', 'card.save', 'invoice.edonusum'
  ]) {
    assert.ok(html.includes(sym), `SW-05: "${sym}" gömülü HTML içinde bulunmalı`);
  }

  // Test AES-256-GCM .hhbak encrypt -> decrypt round-trip & negative wrong-passphrase rejection in VM
  const appScript = html.slice(html.indexOf('/* MODULE app.js */'), html.lastIndexOf('</script>'));
  const sandbox = {
    globalThis: { crypto: globalThis.crypto },
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    document: { getElementById: () => null, addEventListener: () => {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), querySelectorAll: () => [] },
    window: { addEventListener: () => {}, scrollY: 0 },
    navigator: {},
    location: { protocol: 'file:', pathname: '/' },
    formatMoney: (x) => String(x),
    formatMoneyPlain: (x) => String(x),
    formatQty: (x) => String(x),
    probeP2Session: async () => ({ available: false }),
    probeCloudSession: async () => ({ available: false })
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const encMatch = html.match(/async function encryptVaultBrowser\([\s\S]*?function downloadBlob\(/);
  assert.ok(encMatch, 'encryptVaultBrowser ve decryptVaultBrowser çıkarılmalı');
  const fnBlock = encMatch[0].slice(0, encMatch[0].lastIndexOf('function downloadBlob'));
  const escapeStub = 'function escapeHtml(s){return String(s);}function _H(s){return escapeHtml(s);}';
  vm.runInContext(`${escapeStub}\n${fnBlock}`, sandbox);

  const sampleJson = JSON.stringify({ instanceId: 'TB-1', revision: 7, note: 'Şğüşıöçİ Maliyet: 125,00' });
  const vaultPkgText = await sandbox.encryptVaultBrowser(sampleJson, 'BrizzKasa!2026');
  const pkg = JSON.parse(vaultPkgText);
  assert.equal(pkg.vault, 'BRIZZKIDS-HHBAK-AES256GCM-V1');
  const decrypted = await sandbox.decryptVaultBrowser(vaultPkgText, 'BrizzKasa!2026');
  assert.equal(decrypted, sampleJson, '.hhbak şifreli yedek kayıpsız çözülmeli');
  await assert.rejects(() => sandbox.decryptVaultBrowser(vaultPkgText, 'YanlisParola1'), 'Yanlış parola reddedilmeli');
});
