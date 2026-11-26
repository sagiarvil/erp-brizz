import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createBrizzServer } from '../server.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brizzkids-p2-test-'));
}

function listenEphemeral(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function extractCookieHeader(res) {
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  return setCookies.map((c) => c.split(';')[0]).join('; ');
}

async function apiJson(baseUrl, urlPath, { method = 'GET', cookie = '', csrf = '', body = undefined, hhHeader = true } = {}) {
  const headers = {};
  if (hhHeader) headers['X-HH-Request'] = '1';
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers['X-HH-CSRF'] = csrf;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json();
  return {
    status: res.status,
    json,
    cookie: extractCookieHeader(res) || cookie,
    csrf: res.headers.get('x-hh-csrf') || csrf,
    headers: res.headers
  };
}

test('1. Statik Kalite Kapıları: BOM-suz saf UTF-8, sözdizimi ve sıfır demo/sıfırlama tuzağı', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const filesToCheck = [
    'index.html',
    'core.mjs',
    'server.mjs',
    'sw.js',
    'package.json',
    'firestore.rules',
    'firebase.json',
    'SURUM_MANIFESTI.json',
    'README.md'
  ];

  for (const rel of filesToCheck) {
    const full = path.join(rootDir, rel);
    assert.equal(fs.existsSync(full), true, `Eksik dosya: ${rel}`);
    const buf = fs.readFileSync(full);
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.equal(hasBom, false, `${rel} dosyasında UTF-8 BOM bulundu!`);
  }

  assert.equal(fs.existsSync(path.join(rootDir, 'DEMO_PERSONEL_GIRISLERI.txt')), false, 'DEMO_PERSONEL_GIRISLERI.txt kaldırılmış olmalı');

  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(scriptMatch, 'index.html içinde ana script bloğu bulunmalı');
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1], { filename: 'index.html' }));

  for (const banned of ['loadDemoShowcase', 'data-action="load-demo"', 'data-action="confirm-reset"', 'data-action="exec-reset"']) {
    assert.equal(html.includes(banned), false, `index.html içinde demo/reset izi kalmamalı: ${banned}`);
  }
  assert.equal(html.includes('id="authGate"'), true, 'Şifreli giriş ekranı (#authGate) mevcut olmalı');
  assert.equal(html.includes('new EventSource('), true, 'Gerçek zamanlı SSE istemcisi (EventSource) mevcut olmalı');

  const rules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.equal(/allow\s+read,\s*write:\s*if\s*true/.test(rules), false, 'firestore.rules içinde açık kural kalmamalı');
});

test('2. SQLite WAL dayanıklılığı, şifreli giriş, CSRF, Brute-Force kilidi ve sunucu yeniden başlatma', async () => {
  const tmpDir = makeTempDir();
  let app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0 });
  let baseUrl = await listenEphemeral(app.server);

  try {
    // 2.1 Health & clean revision 0 check
    const health = await apiJson(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.walMode, 'wal');
    assert.equal(health.json.revision, 0);

    // 2.2 Served HTML injects P2 bootstrap and CSP headers
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.headers.get('content-security-policy')?.includes("default-src 'self'"));
    const servedHtml = await htmlRes.text();
    assert.equal(servedHtml.includes('id="bk-p2-bootstrap"'), true);

    // 2.3 Unauthenticated access blocked
    const sessAnon = await apiJson(baseUrl, '/api/auth/session');
    assert.equal(sessAnon.status, 200);
    assert.equal(sessAnon.json.authenticated, false);

    const unauthState = await apiJson(baseUrl, '/api/state');
    assert.equal(unauthState.status, 401);

    // 2.4 Brute-force lockout on MUH-02 after 5 bad attempts
    for (let i = 0; i < 5; i++) {
      const bad = await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: 'MUH-02', password: 'YanlisSifre123!' }
      });
      assert.equal(bad.status, 401);
    }
    const locked = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'MUH-02', password: 'YanlisSifre123!' }
    });
    assert.equal(locked.status, 429);
    assert.equal(locked.json.code, 'ACCOUNT_LOCKED');

    // 2.5 Valid login with ESİLA_SU from initialCredentials
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    assert.ok(adminCred, 'ESİLA_SU başlangıç kimlik bilgisi üretilmeli');

    const loginRes = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.cookie.includes('bk_sid='));
    assert.ok(loginRes.csrf.length >= 32);
    assert.equal(loginRes.headers.get('set-cookie')?.includes('HttpOnly'), true);
    assert.equal(loginRes.headers.get('set-cookie')?.includes('SameSite=Strict'), true);

    const authCookie = loginRes.cookie;
    let csrf = loginRes.csrf;

    // 2.6 Missing CSRF rejected on state-mutating POST
    const noCsrf = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: authCookie,
      csrf: '',
      body: { id: 'cmd_nocsrf', type: 'meta.markBackup', data: {}, expectedRevision: 0 }
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.json.code, 'CSRF_INVALID');

    // 2.7 Real ERP workflow commands (Stock -> Party -> 7-Station Route -> Dispatch -> Payment)
    const stockPayload = {
      lotId: 'lot_real_1',
      newProductId: 'prd_real_1',
      sku: 'BRZ-900',
      name: '3 İplik Kapüşonlu Çocuk Takım',
      unitPrice: '450,00',
      station: 'giris',
      card: { groupCode: 'TAKIM', unit: 'TAKIM', costPrice: '260,00', retailPrice: '590,00' },
      lines: [{ size: '4-5 Yaş', qty: '50' }, { size: '6-7 Yaş', qty: '50' }]
    };
    const c1 = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: authCookie,
      csrf,
      body: {
        id: 'cmd_stock_1',
        type: 'stock.entry',
        expectedRevision: 0,
        data: stockPayload
      }
    });
    assert.equal(c1.status, 200);
    assert.equal(c1.json.revision, 1);
    csrf = c1.csrf;

    // Exact idempotent retry check (network retry simulation)
    const c1Dup = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: authCookie,
      csrf,
      body: {
        id: 'cmd_stock_1',
        type: 'stock.entry',
        expectedRevision: 0,
        data: stockPayload
      }
    });
    assert.equal(c1Dup.status, 200);
    assert.equal(c1Dup.json.duplicate, true);
    assert.equal(c1Dup.json.revision, 1);

    // Tampered idempotency check (same cmd.id with altered payload rejected)
    const c1Tamper = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: authCookie,
      csrf,
      body: {
        id: 'cmd_stock_1',
        type: 'stock.entry',
        expectedRevision: 0,
        data: { ...stockPayload, unitPrice: '999,00' }
      }
    });
    assert.equal(c1Tamper.status, 400);
    assert.equal(c1Tamper.json.code, 'IDEMPOTENCY_CONFLICT');

    // Optimistic concurrency conflict check (stale expectedRevision)
    const conflictRes = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: authCookie,
      csrf,
      body: {
        id: 'cmd_stale_rev',
        type: 'party.create',
        expectedRevision: 0,
        data: { id: 'par_real_1', name: 'Ege Çocuk Giyim A.Ş.', role: 'musteri' }
      }
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.json.code, 'CONFLICT');

    // Create customer, route Giris -> Kesim -> Dikim -> Utu -> Depo, dispatch & collect cash
    let rev = 1;
    const steps = [
      ['party.create', { id: 'par_real_1', name: 'Ege Çocuk Giyim A.Ş.', role: 'musteri' }],
      ['route.post', { id: 'rt_r1', productId: 'prd_real_1', fromStation: 'giris', toStation: 'kesim', lines: [{ size: '4-5 Yaş', qty: '40' }] }],
      ['route.post', { id: 'rt_r2', productId: 'prd_real_1', fromStation: 'kesim', toStation: 'dikim', lines: [{ size: '4-5 Yaş', qty: '40' }] }],
      ['route.post', { id: 'rt_r3', productId: 'prd_real_1', fromStation: 'dikim', toStation: 'utu', lines: [{ size: '4-5 Yaş', qty: '40' }] }],
      ['route.post', { id: 'rt_r4', productId: 'prd_real_1', fromStation: 'utu', toStation: 'depo', lines: [{ size: '4-5 Yaş', qty: '40' }] }],
      ['dispatch.post', { id: 'dsp_r1', partyId: 'par_real_1', productId: 'prd_real_1', fromStation: 'depo', unitPrice: '450,00', lines: [{ size: '4-5 Yaş', qty: '20' }] }],
      ['payment.receive', { id: 'pay_r1', docId: 'dsp_r1', amount: '5.000,00' }]
    ];
    for (const [type, data] of steps) {
      const r = await apiJson(baseUrl, '/api/command', {
        method: 'POST',
        cookie: authCookie,
        csrf,
        body: { id: `cmd_${rev + 1}`, type, data, expectedRevision: rev }
      });
      assert.equal(r.status, 200, `${type} başarısız: ${JSON.stringify(r.json)}`);
      rev = r.json.revision;
    }
    assert.equal(rev, 8);

    const shaBeforeRestart = (await apiJson(baseUrl, '/api/state', { cookie: authCookie })).json.sha256;

    // 2.8 Close server & SQLite WAL completely, reopen on same disk folder, verify zero data loss!
    await app.close();
    app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
    baseUrl = await listenEphemeral(app.server);

    const stateAfterRestart = await apiJson(baseUrl, '/api/state', { cookie: authCookie });
    assert.equal(stateAfterRestart.status, 200);
    assert.equal(stateAfterRestart.json.revision, 8);
    assert.equal(stateAfterRestart.json.sha256, shaBeforeRestart);
    assert.equal(stateAfterRestart.json.state.products[0].sku, 'BRZ-900');
    assert.equal(stateAfterRestart.json.state.payments[0].amountMinor, '500000');
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. Gerçek Zamanlı Çoklu Cihaz SSE Senkronizasyonu + RBAC Maliyet Maskeleme + Sıcak Yedek/Geri Yükleme', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const adminLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    const adminCookie = adminLogin.cookie;
    const adminCsrf = adminLogin.csrf;

    // 3.1 Open live SSE stream as Terminal A while Terminal B posts a command
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, {
      headers: { Cookie: adminCookie },
      signal: sseAbort.signal
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';

    async function waitForSseEvent(eventName, timeoutMs = 4000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const idx = sseBuffer.indexOf(`event: ${eventName}\n`);
        if (idx !== -1) {
          const endIdx = sseBuffer.indexOf('\n\n', idx);
          if (endIdx !== -1) {
            const chunk = sseBuffer.slice(idx, endIdx);
            const dataLine = chunk.split('\n').find((l) => l.startsWith('data: '));
            return JSON.parse(dataLine.slice(6));
          }
        }
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
      }
      throw new Error(`SSE olayı zaman aşımına uğradı: ${eventName}`);
    }

    const helloEvt = await waitForSseEvent('hello');
    assert.equal(helloEvt.revision, 0);

    // Terminal B creates a product with costPrice = 180,00 TL
    const prodRes = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: adminCookie,
      csrf: adminCsrf,
      body: {
        id: 'cmd_sse_prod',
        type: 'product.create',
        expectedRevision: 0,
        data: {
          id: 'prd_rbac_1',
          sku: 'BRZ-777',
          name: 'Organik Bebek Tulumu',
          unitPrice: '340,00',
          card: { groupCode: 'ÜST', unit: 'ADET', costPrice: '180,00' }
        }
      }
    });
    assert.equal(prodRes.status, 200);

    // Terminal A receives state_updated over SSE immediately
    const updateEvt = await waitForSseEvent('state_updated');
    assert.equal(updateEvt.revision, 1);
    assert.equal(updateEvt.cmdType, 'product.create');
    sseAbort.abort();

    // 3.2 Create a new DEPO & SEVKİYAT user via user.save and verify plaintext password NEVER enters audit/snapshot
    const depoPwd = 'DepoGuvenli#2026';
    const usrSave = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: adminCookie,
      csrf: adminCsrf,
      body: {
        id: 'cmd_add_depo_usr',
        type: 'user.save',
        expectedRevision: 1,
        data: {
          id: 'usr_depo_test',
          username: 'DEPO_TERMINAL_1',
          fullName: 'Kemal Kaya (Depo)',
          password: depoPwd,
          role: 'DEPO & SEVKİYAT',
          branch: 'Merkez Fabrika & Mağaza',
          canSeeCost: false,
          canDelete: false
        }
      }
    });
    assert.equal(usrSave.status, 200);

    const rawSnapRow = app.db.prepare('SELECT state_json FROM erp_snapshots WHERE id = 1').get();
    const rawLogRow = app.db.prepare('SELECT payload_json FROM erp_command_log WHERE cmd_id = ?').get('cmd_add_depo_usr');
    assert.equal(rawSnapRow.state_json.includes(depoPwd), false, 'Düz metin parola snapshot içine sızmamalı');
    assert.equal(rawLogRow.payload_json.includes(depoPwd), false, 'Düz metin parola komut günlüğüne sızmamalı');

    // 3.3 Login as DEPO_TERMINAL_1 and verify RBAC restrictions + cost masking
    const depoLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'DEPO_TERMINAL_1', password: depoPwd }
    });
    assert.equal(depoLogin.status, 200);

    const depoState = await apiJson(baseUrl, '/api/state', { cookie: depoLogin.cookie });
    assert.equal(depoState.status, 200);
    assert.equal(depoState.json.state.products[0].card.costPriceMinor, '0', 'Yetkisiz rolde alış maliyeti maskelenmeli');
    assert.equal(depoState.json.state.products[0].unitPriceMinor, '34000', 'Satış fiyatı görünür kalmalı');

    // Depo user blocked from deleting products and posting cash entries
    const forbiddenDel = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: depoLogin.cookie,
      csrf: depoLogin.csrf,
      body: { id: 'cmd_bad_del', type: 'product.delete', expectedRevision: 2, data: { id: 'prd_rbac_1' } }
    });
    assert.equal(forbiddenDel.status, 403);

    const forbiddenCash = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: depoLogin.cookie,
      csrf: depoLogin.csrf,
      body: { id: 'cmd_bad_cash', type: 'cash.entry', expectedRevision: 2, data: { id: 'ce_1', direction: 'in', title: 'Test', amount: '100,00' } }
    });
    assert.equal(forbiddenCash.status, 403);

    // Depo user CAN enter stock lots
    const allowedLot = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: depoLogin.cookie,
      csrf: depoLogin.csrf,
      body: {
        id: 'cmd_depo_lot',
        type: 'stock.entry',
        expectedRevision: 2,
        data: {
          lotId: 'lot_depo_1',
          productId: 'prd_rbac_1',
          station: 'depo',
          lines: [{ size: '0-3 Ay', qty: '25' }]
        }
      }
    });
    assert.equal(allowedLot.status, 200);
    assert.equal(allowedLot.json.revision, 3);

    // 3.4 Online Hot SQLite Backup, SHA-256 verification, SQLite file integrity & Snapshot Restore
    const bkpCreate = await apiJson(baseUrl, '/api/backups/create', {
      method: 'POST',
      cookie: adminCookie,
      csrf: adminCsrf,
      body: {}
    });
    assert.equal(bkpCreate.status, 200);
    const bkpMeta = bkpCreate.json.backup;
    assert.ok(bkpMeta.id && bkpMeta.sha256);

    const dlRes = await fetch(`${baseUrl}/api/backups/download?id=${encodeURIComponent(bkpMeta.id)}`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(dlRes.status, 200);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    const dlSha = crypto.createHash('sha256').update(dlBuf).digest('hex');
    assert.equal(dlSha, bkpMeta.sha256, 'İndirilen .sqlite yedeğinin SHA-256 özeti birebir eşleşmeli');

    // Open downloaded backup with DatabaseSync to prove it is a 100% valid, uncorrupted SQLite database
    const verifyBkpPath = path.join(tmpDir, 'downloaded_verify.sqlite');
    fs.writeFileSync(verifyBkpPath, dlBuf);
    const verifyDb = new DatabaseSync(verifyBkpPath);
    const bkpSnap = verifyDb.prepare('SELECT revision FROM erp_snapshots WHERE id = 1').get();
    verifyDb.close();
    assert.equal(Number(bkpSnap.revision), 3);

    // Save snapshot at rev 3, add rev 4, then restore rev 3 snapshot and verify pre-restore safety backup!
    const snapRev3 = (await apiJson(baseUrl, '/api/state', { cookie: adminCookie })).json.state;
    const rev4Res = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: adminCookie,
      csrf: adminCsrf,
      body: { id: 'cmd_rev4', type: 'party.create', expectedRevision: 3, data: { id: 'par_temp', name: 'Geçici Cari', role: 'musteri' } }
    });
    assert.equal(rev4Res.json.revision, 4);

    const restoreRes = await apiJson(baseUrl, '/api/backups/restore', {
      method: 'POST',
      cookie: adminCookie,
      csrf: adminCsrf,
      body: { snapshot: snapRev3 }
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.json.revision, 3);
    assert.equal(restoreRes.json.state.parties.length, 0);

    const bkpList = await apiJson(baseUrl, '/api/backups', { cookie: adminCookie });
    assert.equal(bkpList.status, 200);
    assert.equal(bkpList.json.backups.some((b) => b.kind === 'pre-restore-safety'), true);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
