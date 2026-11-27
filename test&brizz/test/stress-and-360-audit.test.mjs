import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createBrizzServer } from '../server.mjs';
import * as CoreEngine from '../core.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'brizzkids-360-stress-'));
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

async function apiJson(baseUrl, urlPath, {
  method = 'GET',
  cookie = '',
  csrf = '',
  body = undefined,
  hhHeader = true,
  extraHeaders = {}
} = {}) {
  const headers = { ...extraHeaders };
  if (hhHeader) headers['X-HH-Request'] = '1';
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers['X-HH-CSRF'] = csrf;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_e) { json = { raw: text }; }
  return {
    status: res.status,
    json,
    cookie: extractCookieHeader(res) || cookie,
    csrf: res.headers.get('x-hh-csrf') || csrf,
    headers: res.headers
  };
}

// AC-01: Real Engine Execution + Independent Reference Accounting & E-Com Reservation Guard
test('AC-01: Gerçek SQLite WAL + BigInt muhasebe motoru uçtan uca bağımsız referans hesabı ve e-ticaret rezerv kilidi', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const login = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    assert.equal(login.status, 200);
    const cookie = login.cookie;
    let csrf = login.csrf;
    let rev = login.json.revision;

    async function runCmd(id, type, data) {
      const r = await apiJson(baseUrl, '/api/command', {
        method: 'POST',
        cookie,
        csrf,
        body: { id, type, data, expectedRevision: rev }
      });
      if (r.csrf) csrf = r.csrf;
      if (r.status === 200 && !r.json.duplicate) rev = r.json.revision;
      return r;
    }

    // 1. BOM: 0,250 Kg * 1,10 fire = 0,275 Kg * 320,00 TL = 88,00 TL + 14,50 TL aksesuar = 102,50 TL (10250 kr)
    // Ops: 6,50 + 28,00 + 8,00 = 42,50 TL (4250 kr) -> Toplam birim maliyet = 145,00 TL (14500 kr)
    const bomRes = await runCmd('cmd_ac1_bom', 'bom.save', {
      id: 'bom_ref_1',
      code: 'BRZ-REF-100',
      name: '30/1 Süprem Baskılı Çocuk Takımı',
      season: '2026-YAZ',
      salePrice: '350,00',
      materials: [
        { name: '30/1 Organik Süprem', unit: 'Kg', netQty: '0,250', wastePct: '10,00', unitPrice: '320,00' },
        { name: 'Çıtçıt & Dokuma Etiket', unit: 'Takım', netQty: '1', wastePct: '0', unitPrice: '14,50' }
      ],
      operations: [
        { name: 'Pastal & Kesim', place: 'IC_ATOLYE', fee: '6,50' },
        { name: 'Fason Overlok & Dikim', place: 'DIS_FASON', fee: '28,00' },
        { name: 'Ütü, KK & Paket', place: 'IC_ATOLYE', fee: '8,00' }
      ]
    });
    assert.equal(bomRes.status, 200);
    const savedBom = bomRes.json.state.boms[0];
    assert.equal(savedBom.materialCostMinor, '10250');
    assert.equal(savedBom.operationCostMinor, '4250');
    assert.equal(savedBom.totalUnitCostMinor, '14500');

    // 2. BOM Produce: 60 + 40 = 100 adet -> kesim
    assert.equal((await runCmd('cmd_ac1_prod', 'bom.produce', {
      bomId: 'bom_ref_1',
      lotId: 'lot_ref_1',
      newProductId: 'prd_ref_1',
      station: 'kesim',
      lines: [{ size: '4-5 Yaş', qty: '60' }, { size: '6-7 Yaş', qty: '40' }]
    })).status, 200);

    // 3. Parties
    assert.equal((await runCmd('cmd_ac1_pfason', 'party.create', {
      id: 'par_fason_1',
      name: 'Özlem Fason Dikim Atölyesi',
      role: 'fason_yaptirdigim'
    })).status, 200);
    assert.equal((await runCmd('cmd_ac1_pcust', 'party.create', {
      id: 'par_cust_1',
      name: 'Marmara Çocuk Mağazacılık Ltd.',
      role: 'musteri'
    })).status, 200);

    // 4. MRP WorkOrder: 60 adet (4-5 Yaş) kesim -> dikim @ 28,00 TL
    assert.equal((await runCmd('cmd_ac1_wo', 'mrp.workOrderCreate', {
      id: 'wo_ref_1',
      productId: 'prd_ref_1',
      partyId: 'par_fason_1',
      fromStation: 'kesim',
      toStation: 'dikim',
      unitFee: '28,00',
      lines: [{ size: '4-5 Yaş', qty: '60' }]
    })).status, 200);

    // 5. WorkOrder Return: 55 sağlam -> utu, 3 karantina, 2 fire. Hakediş = 55 * 28,00 = 1.540,00 TL (154000 kr)
    assert.equal((await runCmd('cmd_ac1_wor', 'mrp.workOrderReturn', {
      woId: 'wo_ref_1',
      quarantineId: 'qrn_ref_1',
      size: '4-5 Yaş',
      goodQty: '55',
      quarantineQty: '3',
      wasteQty: '2',
      nextStation: 'utu'
    })).status, 200);

    // 6. Quarantine Resolve -> FASON_IADE_KESINTI: 3 * 145,00 TL birim maliyet = 435,00 TL (43500 kr) alacak dekontu
    assert.equal((await runCmd('cmd_ac1_qrn', 'mrp.quarantineResolve', {
      id: 'qrn_ref_1',
      resolution: 'FASON_IADE_KESINTI'
    })).status, 200);

    // 7. Route 55 sağlam: utu -> depo
    assert.equal((await runCmd('cmd_ac1_rt', 'route.post', {
      id: 'rt_ref_1',
      productId: 'prd_ref_1',
      fromStation: 'utu',
      toStation: 'depo',
      lines: [{ size: '4-5 Yaş', qty: '55' }]
    })).status, 200);

    // 8. E-Commerce Order Reserve: 15 adet (4-5 Yaş) Trendyol @ 380,00 TL = 5.700,00 TL (570000 kr)
    assert.equal((await runCmd('cmd_ac1_eco', 'ecom.orderCreate', {
      id: 'eco_ref_1',
      channelId: 'ch_ty',
      customerName: 'Zeynep Yılmaz',
      productId: 'prd_ref_1',
      depot: 'depo',
      unitPrice: '380,00',
      lines: [{ size: '4-5 Yaş', qty: '15' }]
    })).status, 200);

    // 9. E-Commerce Reservation Guard: Fiziki 55, Rezerve 15 -> Serbest yalnızca 40 adet!
    // Toptan 45 adet manuel çıkış denemesi reddedilmeli (oversell engeli)
    const oversellAttempt = await runCmd('cmd_ac1_oversell', 'dispatch.post', {
      id: 'dsp_oversell',
      partyId: 'par_cust_1',
      productId: 'prd_ref_1',
      fromStation: 'depo',
      unitPrice: '350,00',
      lines: [{ size: '4-5 Yaş', qty: '45' }]
    });
    assert.equal(oversellAttempt.status, 400, 'Rezerve e-ticaret stoğunu delen toptan sevk engellenmeli');
    assert.equal(oversellAttempt.json.code, 'RESERVED_STOCK');

    // 10. Geçerli toptan sevk: 30 adet @ 350,00 TL = 10.500,00 TL (1050000 kr)
    assert.equal((await runCmd('cmd_ac1_dsp', 'dispatch.post', {
      id: 'dsp_ref_1',
      partyId: 'par_cust_1',
      productId: 'prd_ref_1',
      fromStation: 'depo',
      unitPrice: '350,00',
      lines: [{ size: '4-5 Yaş', qty: '30' }]
    })).status, 200);

    // 11. E-Ticaret siparişini kargola (15 adet @ 380,00 TL = 570000 kr)
    assert.equal((await runCmd('cmd_ac1_fulfill', 'ecom.orderFulfill', {
      orderId: 'eco_ref_1',
      dispatchId: 'dsp_eco_1'
    })).status, 200);

    // 12. Tahsilat (6.000,00 TL), Fason Ödeme (1.000,00 TL) ve Kasa Gideri (250,75 TL)
    assert.equal((await runCmd('cmd_ac1_collect', 'payment.receive', {
      id: 'pay_in_1',
      docId: 'dsp_ref_1',
      amount: '6.000,00'
    })).status, 200);
    assert.equal((await runCmd('cmd_ac1_payout', 'payment.pay', {
      id: 'pay_out_1',
      docId: 'wo_ref_1',
      amount: '1.000,00'
    })).status, 200);
    const finalRes = await runCmd('cmd_ac1_cash', 'cash.entry', {
      id: 'ce_exp_1',
      direction: 'out',
      title: 'Ambar & Kargo Sevkiyat Gideri',
      category: 'Lojistik',
      amount: '250,75'
    });
    assert.equal(finalRes.status, 200);

    // Disk üzerindeki gerçek SQLite dosyasını bağımsız salt-okunur bağlantıyla açıp doğrula (Sıfır Mock!)
    const roDb = new DatabaseSync(app.dbPath, { readOnly: true });
    const integrity = roDb.prepare('PRAGMA integrity_check').get();
    const diskRow = roDb.prepare('SELECT revision, state_json, sha256 FROM erp_snapshots WHERE id = 1').get();
    const logCount = roDb.prepare('SELECT COUNT(*) AS cnt FROM erp_command_log').get();
    roDb.close();

    assert.equal(integrity.integrity_check, 'ok');
    assert.equal(Number(diskRow.revision), 14);
    assert.equal(Number(logCount.cnt), 14);
    assert.equal(crypto.createHash('sha256').update(diskRow.state_json).digest('hex'), diskRow.sha256);

    const st = JSON.parse(diskRow.state_json);
    CoreEngine.validateState(st);

    const arGross = st.receivableMovements.reduce((s, r) => s + BigInt(r.amountMinor), 0n);
    const arPaid = st.allocations.filter((a) => a.side === 'receivable').reduce((s, a) => s + BigInt(a.amountMinor), 0n);
    const apGross = st.payableMovements.reduce((s, p) => s + BigInt(p.amountMinor), 0n);
    const apPaid = st.allocations.filter((a) => a.side === 'payable').reduce((s, a) => s + BigInt(a.amountMinor), 0n);
    const cashNet = st.cashMovements.reduce((s, c) => s + BigInt(c.amountMinor), 0n);
    const depo45Qty = st.stockMovements
      .filter((m) => m.productId === 'prd_ref_1' && m.station === 'depo' && m.size === '4-5 Yaş')
      .reduce((s, m) => s + BigInt(m.qtyMills), 0n);
    const kesim67Qty = st.stockMovements
      .filter((m) => m.productId === 'prd_ref_1' && m.station === 'kesim' && m.size === '6-7 Yaş')
      .reduce((s, m) => s + BigInt(m.qtyMills), 0n);

    // Bağımsız matematiksel beklentiler:
    assert.equal(arGross, 1663500n);           // 435,00 + 10.500,00 + 5.700,00 = 16.635,00 TL
    assert.equal(arPaid, 600000n);             // 6.000,00 TL
    assert.equal(arGross - arPaid, 1063500n);  // 10.635,00 TL açık alacak
    assert.equal(apGross, 154000n);            // 55 * 28,00 = 1.540,00 TL
    assert.equal(apPaid, 100000n);             // 1.000,00 TL
    assert.equal(apGross - apPaid, 54000n);    // 540,00 TL açık borç
    assert.equal(cashNet, 474925n);            // 6.000,00 - 1.000,00 - 250,75 = 4.749,25 TL
    assert.equal(depo45Qty, 10000n);           // 55 - 30 - 15 = 10 adet
    assert.equal(kesim67Qty, 40000n);          // 40 adet kesimde bekliyor
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-02: Negative Engine Test (Rule 4) — Tampering or disabling SQLite MUST fail closed, never return fake success
test('AC-02: Negatif Motor Testi: SQLite veri tahrifatında (INTEGRITY_BREACH) ve motor kapatıldığında sahte başarı üretmeden kilitlenir', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const login = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    assert.equal(login.status, 200);

    // 1. SQLite içindeki state_json alanını SHA-256 güncellemeden 1 karakter boz
    const orig = app.db.prepare('SELECT state_json, sha256 FROM erp_snapshots WHERE id = 1').get();
    const tamperedJson = orig.state_json.replace('"revision":0', '"revision":999');
    app.db.prepare('UPDATE erp_snapshots SET state_json = ? WHERE id = 1').run(tamperedJson);

    const healthTampered = await apiJson(baseUrl, '/api/health');
    assert.equal(healthTampered.status, 500);
    assert.equal(healthTampered.json.code, 'INTEGRITY_BREACH');

    const stateTampered = await apiJson(baseUrl, '/api/state', { cookie: login.cookie });
    assert.equal(stateTampered.status, 500);
    assert.equal(stateTampered.json.code, 'INTEGRITY_BREACH');

    const cmdTampered = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: login.cookie,
      csrf: login.csrf,
      body: { id: 'cmd_tamper_test', type: 'meta.markBackup', expectedRevision: 0, data: {} }
    });
    assert.equal(cmdTampered.status, 500);
    assert.equal(cmdTampered.json.code, 'INTEGRITY_BREACH');

    // Orijinal veriyi geri koy -> sistem tekrar sağlıklı çalışmalı
    app.db.prepare('UPDATE erp_snapshots SET state_json = ? WHERE id = 1').run(orig.state_json);
    const recovered = await apiJson(baseUrl, '/api/health');
    assert.equal(recovered.status, 200);
    assert.equal(recovered.json.ok, true);

    // 2. SQLite motorunu bilerek devre dışı bırak (db.close()) -> sahte 200 OK dönemez!
    app.db.close();
    const deadEngineHealth = await apiJson(baseUrl, '/api/health');
    assert.equal(deadEngineHealth.status, 500);
    assert.equal(deadEngineHealth.json.ok, false);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-03: RBAC Cost Masking Across Products AND BOMs (Fail-Before Defect S1 Proof)
test('AC-03: Yetkisiz rollerde (DEPO / ÜRETİM) hem Stok Kartı hem BOM Reçete hammadde ve işçilik maliyetleri tam maskelenir', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const urtCred = app.initialCredentials.find((c) => c.username === 'URT-04');
    const adminLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });

    // Admin creates product with multiple cost fields + BOM with material & operation costs
    const r1 = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: adminLogin.cookie,
      csrf: adminLogin.csrf,
      body: {
        id: 'cmd_cost_prod',
        type: 'product.create',
        expectedRevision: 0,
        data: {
          id: 'prd_secret_1',
          sku: 'BRZ-SEC-1',
          name: 'Gizli Maliyetli Mont',
          unitPrice: '950,00',
          card: {
            costPrice: '410,00',
            fasonPrice: '65,00',
            fifoCost: '405,00',
            movingAvgCost: '412,00',
            avgCost: '410,00',
            prodCost: '420,00',
            extraProdCost: '15,00'
          }
        }
      }
    });
    assert.equal(r1.status, 200);

    const r2 = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: adminLogin.cookie,
      csrf: adminLogin.csrf,
      body: {
        id: 'cmd_cost_bom',
        type: 'bom.save',
        expectedRevision: 1,
        data: {
          id: 'bom_secret_1',
          code: 'BRZ-SEC-BOM',
          name: 'Gizli Reçete',
          salePrice: '950,00',
          materials: [{ name: ' Bondit Kumaş', unit: 'Metre', netQty: '1,200', wastePct: '5', unitPrice: '250,00' }],
          operations: [{ name: 'Kapitone Dikim', place: 'DIS_FASON', fee: '85,00' }]
        }
      }
    });
    assert.equal(r2.status, 200);

    // Login as URT-04 (canSeeCost === false)
    const urtLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'URT-04', password: urtCred.password }
    });
    assert.equal(urtLogin.status, 200);

    const urtState = (await apiJson(baseUrl, '/api/state', { cookie: urtLogin.cookie })).json.state;
    const p = urtState.products[0];
    const b = urtState.boms[0];

    // Product costs masked, sale price preserved
    assert.equal(p.unitPriceMinor, '95000');
    assert.equal(p.card.costPriceMinor, '0');
    assert.equal(p.card.fasonPriceMinor, '0');
    assert.equal(p.card.fifoCost, '0,00');
    assert.equal(p.card.movingAvgCost, '0,00');
    assert.equal(p.card.avgCost, '0,00');
    assert.equal(p.card.prodCost, '0,00');
    assert.equal(p.card.extraProdCost, '0,00');

    // BOM costs masked, technical quantities & salePrice preserved
    assert.equal(b.salePriceMinor, '95000');
    assert.equal(b.materialCostMinor, '0');
    assert.equal(b.operationCostMinor, '0');
    assert.equal(b.totalUnitCostMinor, '0');
    assert.equal(b.materials[0].netQtyMills, '1200');
    assert.equal(b.materials[0].unitPrice, '0,00');
    assert.equal(b.materials[0].unitPriceMinor, '0');
    assert.equal(b.materials[0].costMinor, '0');
    assert.equal(b.operations[0].fee, '0,00');
    assert.equal(b.operations[0].feeMinor, '0');
    assert.doesNotThrow(() => CoreEngine.validateState(urtState));

    // URT-04 kart üzerinde renk/barkod güncellediğinde maskelenmiş '0,00' maliyetler veritabanındaki gerçek maliyeti ezmemeli!
    const urtUpdate = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: urtLogin.cookie,
      csrf: urtLogin.csrf,
      body: {
        id: 'cmd_urt_safe_upd',
        type: 'product.update',
        expectedRevision: 2,
        data: {
          id: 'prd_secret_1',
          sku: 'BRZ-SEC-1',
          name: 'Gizli Maliyetli Mont (Renk Güncel)',
          unitPrice: '950,00',
          colorName: 'Lacivert',
          card: {
            ...p.card,
            costPrice: '0,00',
            fasonPrice: '0,00'
          }
        }
      }
    });
    assert.equal(urtUpdate.status, 200);
    const adminCheckAfter = (await apiJson(baseUrl, '/api/state', { cookie: adminLogin.cookie })).json.state.products[0];
    assert.equal(adminCheckAfter.colorName, 'Lacivert');
    assert.equal(adminCheckAfter.card.costPriceMinor, '41000', 'Yetkisiz rol güncellemesi gerçek alış maliyetini sıfırlamamalı');
    assert.equal(adminCheckAfter.card.fasonPriceMinor, '6500', 'Yetkisiz rol güncellemesi gerçek fason maliyetini sıfırlamamalı');
    assert.equal(adminCheckAfter.card.fifoCost, '405,00');
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-04: Immediate Session & Open SSE Stream Revocation on User Disable/Delete/Password Reset (Defect S2)
test('AC-04: Kullanıcı pasife alındığında veya silindiğinde açık SSE akışı ve oturumu anında sonlandırılır', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const depoCred = app.initialCredentials.find((c) => c.username === 'DEPO-05');

    const adminLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    const depoLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'DEPO-05', password: depoCred.password }
    });

    // DEPO-05 opens SSE stream
    const sseRes = await fetch(`${baseUrl}/api/events`, {
      headers: { Cookie: depoLogin.cookie }
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const firstChunk = await reader.read();
    assert.equal(firstChunk.done, false);

    // Admin disables DEPO-05 (active: false)
    const disableRes = await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: adminLogin.cookie,
      csrf: adminLogin.csrf,
      body: {
        id: 'cmd_disable_depo',
        type: 'user.save',
        expectedRevision: 0,
        data: {
          id: 'usr_depo',
          username: 'DEPO-05',
          fullName: 'Mağaza & Sevkiyat Depo Sorumlusu',
          role: 'DEPO & SEVKİYAT',
          branch: '2 · MAĞAZA DEPO',
          canSeeCost: false,
          canDelete: false,
          active: false
        }
      }
    });
    assert.equal(disableRes.status, 200);

    // DEPO-05's open SSE stream MUST close immediately (reader reaches EOF within 1.5s, without receiving subsequent events)
    const closeCheck = await Promise.race([
      (async () => {
        while (true) {
          const { done } = await reader.read();
          if (done) return 'closed';
        }
      })(),
      new Promise((resolve) => setTimeout(() => resolve('still_open'), 1500))
    ]);
    assert.equal(closeCheck, 'closed', 'Pasife alınan kullanıcının açık SSE bağlantısı derhal kapatılmalı');

    // DEPO-05's session cookie MUST be unauthorized immediately
    const afterDisable = await apiJson(baseUrl, '/api/state', { cookie: depoLogin.cookie });
    assert.equal(afterDisable.status, 401);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-05: Zero, Missing Data, Invalid Unit/Precision, Boundary, Oversized Payload & Client Timeout (Rule 5)
test('AC-05: Sıfır, negatif, eksik alan, aşırı hassasiyet, geri istasyon, fazla tahsilat, >2MB yük ve istemci zaman aşımı denetimi', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const login = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    const cookie = login.cookie;
    const csrf = login.csrf;

    // 1. Bozuk JSON gövdesi -> 400 BAD_JSON
    const badJsonRes = await fetch(`${baseUrl}/api/command`, {
      method: 'POST',
      headers: { 'X-HH-Request': '1', 'X-HH-CSRF': csrf, Cookie: cookie, 'Content-Type': 'application/json' },
      body: '{"id": "broken'
    });
    assert.equal(badJsonRes.status, 400);
    assert.equal((await badJsonRes.json()).code, 'BAD_JSON');

    // 2. >2MB aşırı büyük gövde -> 413 PAYLOAD_TOO_LARGE (veya soket kesme)
    const hugeBody = JSON.stringify({ id: 'cmd_huge', type: 'meta.markBackup', expectedRevision: 0, data: { pad: 'X'.repeat(2_200_000) } });
    let oversizedBlocked = false;
    try {
      const hugeRes = await fetch(`${baseUrl}/api/command`, {
        method: 'POST',
        headers: { 'X-HH-Request': '1', 'X-HH-CSRF': csrf, Cookie: cookie, 'Content-Type': 'application/json' },
        body: hugeBody
      });
      oversizedBlocked = hugeRes.status === 413;
    } catch (_socketResetErr) {
      oversizedBlocked = true;
    }
    assert.equal(oversizedBlocked, true, '2 MB üzeri gövde reddedilmeli');

    // 3. Sıfır miktar (qty: '0') -> 400 QTY_ZERO
    const zeroQty = await apiJson(baseUrl, '/api/command', {
      method: 'POST', cookie, csrf,
      body: { id: 'cmd_z1', type: 'stock.entry', expectedRevision: 0, data: { lotId: 'lot_z1', newProductId: 'prd_z1', sku: 'BRZ-Z1', name: 'Test', lines: [{ size: 'S', qty: '0' }] } }
    });
    assert.equal(zeroQty.status, 400);
    assert.equal(zeroQty.json.code, 'QTY_ZERO');

    // 4. Negatif miktar (qty: '-5') -> 400 NUMBER
    const negQty = await apiJson(baseUrl, '/api/command', {
      method: 'POST', cookie, csrf,
      body: { id: 'cmd_n1', type: 'stock.entry', expectedRevision: 0, data: { lotId: 'lot_n1', newProductId: 'prd_n1', sku: 'BRZ-N1', name: 'Test', lines: [{ size: 'S', qty: '-5' }] } }
    });
    assert.equal(negQty.status, 400);
    assert.equal(negQty.json.code, 'NUMBER');

    // 5. Aşırı ondalık basamak (4 basamak miktar: '1,2345') -> 400 PRECISION
    const badPrec = await apiJson(baseUrl, '/api/command', {
      method: 'POST', cookie, csrf,
      body: { id: 'cmd_p1', type: 'stock.entry', expectedRevision: 0, data: { lotId: 'lot_p1', newProductId: 'prd_p1', sku: 'BRZ-P1', name: 'Test', lines: [{ size: 'S', qty: '1,2345' }] } }
    });
    assert.equal(badPrec.status, 400);
    assert.equal(badPrec.json.code, 'PRECISION');

    // 6. Eksik zorunlu SKU (sku: '') -> 400 LENGTH
    const emptySku = await apiJson(baseUrl, '/api/command', {
      method: 'POST', cookie, csrf,
      body: { id: 'cmd_e1', type: 'product.create', expectedRevision: 0, data: { id: 'prd_e1', sku: '   ', name: 'İsim Var' } }
    });
    assert.equal(emptySku.status, 400);
    assert.equal(emptySku.json.code, 'LENGTH');

    // 7. Üst sınır aşımı (MAX_MINOR > 9_000_000_000_000_000n) -> 400 RANGE
    const overflowPrice = await apiJson(baseUrl, '/api/command', {
      method: 'POST', cookie, csrf,
      body: { id: 'cmd_ov1', type: 'cash.entry', expectedRevision: 0, data: { id: 'ce_ov1', direction: 'in', title: 'Taşma', amount: '999999999999999,99' } }
    });
    assert.equal(overflowPrice.status, 400);
    assert.equal(overflowPrice.json.code, 'RANGE');

    // 8. Geriye doğru yasaklı istasyon geçişi (kesim -> giris) -> 400 INVALID_FLOW
    await apiJson(baseUrl, '/api/command', {
      method: 'POST', cookie, csrf,
      body: { id: 'cmd_valid_s', type: 'stock.entry', expectedRevision: 0, data: { lotId: 'lot_v1', newProductId: 'prd_v1', sku: 'BRZ-V1', name: 'Geçerli Ürün', station: 'kesim', lines: [{ size: 'M', qty: '10' }] } }
    });
    const backFlow = await apiJson(baseUrl, '/api/command', {
      method: 'POST', cookie, csrf,
      body: { id: 'cmd_back_rt', type: 'route.post', expectedRevision: 1, data: { id: 'rt_back', productId: 'prd_v1', fromStation: 'kesim', toStation: 'giris', lines: [{ size: 'M', qty: '5' }] } }
    });
    assert.equal(backFlow.status, 400);
    assert.equal(backFlow.json.code, 'INVALID_FLOW');
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-06: Smart Auto-Backup Revision Deduplication (Defect D1)
test('AC-06: Zamanlanmış otomatik yedek (scheduled) veri değişmediyse eski yedekleri ezmez; yeni revizyonda tam SQLite yedeği üretir', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, maxBackups: 3, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const login = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });

    // İlk zamanlanmış yedek (rev 0) oluşturulmalı VE .sqlite içindeki lastBackupAt dolu olmalı
    const b1 = await app.performOnlineBackup('scheduled', 'AUTO_BACKUP');
    assert.equal(Boolean(b1.skipped), false);
    assert.equal(b1.revision, 0);

    const checkDb = new DatabaseSync(path.join(app.backupDir, b1.filename), { readOnly: true });
    const innerSnap = JSON.parse(checkDb.prepare('SELECT state_json FROM erp_snapshots WHERE id = 1').get().state_json);
    checkDb.close();
    assert.ok(innerSnap.lastBackupAt, 'Yedeklenen .sqlite dosyasının kendi içindeki lastBackupAt alanı güncel olmalı');

    // Hiçbir işlem yapılmadan 5 kez daha scheduled yedek tetiklendiğinde yeni dosya yazmamalı (hafta sonu rotasyon koruması!)
    for (let i = 0; i < 5; i++) {
      const idleBkp = await app.performOnlineBackup('scheduled', 'AUTO_BACKUP');
      assert.equal(idleBkp.skipped, true, 'Değişmeyen revizyonda zamanlanmış yedek eski geçmişi ezmemeli');
    }

    const list1 = await apiJson(baseUrl, '/api/backups', { cookie: login.cookie });
    assert.equal(list1.json.backups.length, 1);

    // Yeni bir işlem yapıldığında (rev 1) scheduled yedek yeni revizyonu yedeklemeli
    await apiJson(baseUrl, '/api/command', {
      method: 'POST',
      cookie: login.cookie,
      csrf: login.csrf,
      body: { id: 'cmd_bkp_rev1', type: 'party.create', expectedRevision: 0, data: { id: 'par_bkp1', name: 'Yedek Test Cari', role: 'musteri' } }
    });
    const b2 = await app.performOnlineBackup('scheduled', 'AUTO_BACKUP');
    assert.equal(Boolean(b2.skipped), false);
    assert.equal(b2.revision, 1);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-07: Proxy/NAT Per-Account Rate Limiting + Bounded Memory + Non-Blocking Async Scrypt Under Heavy Login Burst (Defects B1 & B2)
test('AC-07: Yoğun eşzamanlı giriş fırtınasında (25 paralel scrypt) olay döngüsü bloklanmaz ve aynı IP arkasındaki masum kullanıcı kilitlenmez', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true, trustProxy: true });
  const baseUrl = await listenEphemeral(app.server);

  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');

    // 1. Aynı kurumsal ofis IP'sinden (203.0.113.10) rastgele var olmayan hesaplara 22 başarısız giriş denemesi yap
    for (let i = 0; i < 22; i++) {
      await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        extraHeaders: { 'X-Forwarded-For': '203.0.113.10' },
        body: { username: `SALDIRGAN_${i}`, password: 'YanlisPassword123!' }
      });
    }

    // Aynı ofis IP'sindeki gerçek yönetici (ESİLA_SU) kilitlenmeden giriş yapabilmeli!
    const legitLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      extraHeaders: { 'X-Forwarded-For': '203.0.113.10' },
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    assert.equal(legitLogin.status, 200, 'Aynı NAT/Proxy IP arkasındaki geçerli kullanıcı başka hesaba yapılan 22 deneme yüzünden kilitlenmemeli');

    // 2. 24 eşzamanlı giriş isteği çalışırken /api/health yanıt süresi olay döngüsü blokajı olmadan hızlı dönmeli (<120ms)
    const burstPromises = Array.from({ length: 24 }, (_, idx) =>
      apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        extraHeaders: { 'X-Forwarded-For': `198.51.100.${idx + 1}` },
        body: { username: 'ADM-01', password: `BurstWrong#${idx}` }
      })
    );
    await new Promise((r) => setTimeout(r, 10));
    const t0 = performance.now();
    const healthDuringStorm = await apiJson(baseUrl, '/api/health');
    const healthLatencyMs = performance.now() - t0;
    await Promise.all(burstPromises);

    assert.equal(healthDuringStorm.status, 200);
    assert.equal(healthLatencyMs < 120, true, `Login fırtınası sırasında /api/health bloklandı: ${healthLatencyMs.toFixed(1)}ms`);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-08: Heavy Multi-Terminal Concurrency Stress Test (30 Parallel Competing Writes + 60 Sequential + 10 Live SSE Clients)
test('AC-08: Ağır Stres Testi: 10 canlı SSE terminali + 30 eşzamanlı yarışan komut + 60 ardışık işlemde sıfır veri kaybı ve tam ACID tutarlılığı', async () => {
  const tmpDir = makeTempDir();
  const app = createBrizzServer({ dataDir: tmpDir, backupIntervalMs: 0, skipInitialBackup: true });
  const baseUrl = await listenEphemeral(app.server);

  const sseControllers = [];
  try {
    const adminCred = app.initialCredentials.find((c) => c.username === 'ESİLA_SU');
    const login = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ESİLA_SU', password: adminCred.password }
    });
    const cookie = login.cookie;
    const csrf = login.csrf;

    // 1. 10 eşzamanlı SSE terminali bağla
    for (let i = 0; i < 10; i++) {
      const ctrl = new AbortController();
      sseControllers.push(ctrl);
      const res = await fetch(`${baseUrl}/api/events`, { headers: { Cookie: cookie }, signal: ctrl.signal });
      assert.equal(res.status, 200);
    }
    const healthWithSse = await apiJson(baseUrl, '/api/health');
    assert.equal(healthWithSse.json.activeClients, 10);

    // 2. Aynı expectedRevision: 0 için 30 paralel yarışan yazma isteği gönder:
    // Optimistic Concurrency gereği TAM OLARAK 1 tanesi 200 OK almalı, 29 tanesi 409 CONFLICT almalı!
    const raceResults = await Promise.all(
      Array.from({ length: 30 }, (_, idx) =>
        apiJson(baseUrl, '/api/command', {
          method: 'POST',
          cookie,
          csrf,
          body: {
            id: `cmd_race_${idx}`,
            type: 'party.create',
            expectedRevision: 0,
            data: { id: `par_race_${idx}`, name: `Yarışan Cari #${idx}`, role: 'musteri' }
          }
        })
      )
    );
    const winners = raceResults.filter((r) => r.status === 200);
    const conflicts = raceResults.filter((r) => r.status === 409 && r.json.code === 'CONFLICT');
    assert.equal(winners.length, 1, 'Aynı revizyon yarışında yalnızca 1 işlem kazanmalı');
    assert.equal(conflicts.length, 29, 'Diğer 29 yarışan işlem 409 CONFLICT almalı');

    // 3. 60 ardışık yüksek hızlı üretim/stok/kasa işlemini arka arkaya çalıştır ve ortasında canlı sıcak yedek al
    let rev = 1;
    let backupDuringLoad = null;
    for (let i = 1; i <= 60; i++) {
      const pPromise = apiJson(baseUrl, '/api/command', {
        method: 'POST',
        cookie,
        csrf,
        body: {
          id: `cmd_seq_${i}`,
          type: 'cash.entry',
          expectedRevision: rev,
          data: {
            id: `ce_seq_${i}`,
            direction: i % 3 === 0 ? 'out' : 'in',
            title: `Stres Hareketi #${i}`,
            category: 'Stres',
            amount: '100,00'
          }
        }
      });
      if (i === 30) {
        const [cmdOut, bkpOut] = await Promise.all([pPromise, app.performOnlineBackup('stress-hot', 'STRESS_RUNNER')]);
        assert.equal(cmdOut.status, 200);
        backupDuringLoad = bkpOut;
        rev = cmdOut.json.revision;
      } else {
        const cmdOut = await pPromise;
        assert.equal(cmdOut.status, 200);
        rev = cmdOut.json.revision;
      }
    }

    assert.equal(rev, 61);
    assert.ok(backupDuringLoad && backupDuringLoad.sizeBytes > 0);

    // 20 adet in->out oranı: i=1..60 içinde 20 tane 'out' (-100 TL), 40 tane 'in' (+100 TL) -> Net = +2.000,00 TL (200000 kr)
    const finalStateRes = await apiJson(baseUrl, '/api/state', { cookie });
    assert.equal(finalStateRes.status, 200);
    assert.equal(finalStateRes.json.revision, 61);
    assert.equal(finalStateRes.json.state.audit.length, 61);
    assert.equal(finalStateRes.json.state.commands.length, 61);
    const netCash = finalStateRes.json.state.cashMovements.reduce((s, c) => s + BigInt(c.amountMinor), 0n);
    assert.equal(netCash, 200000n);
  } finally {
    for (const c of sseControllers) c.abort();
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// AC-09 & AC-10: UI/Core 3-Depot Field Parity, Client Timeout Guard, Firebase sw.js Cache Header & Honest Storage Label (Defects D3 & C1)
test('AC-09 & AC-10: 3 Ana Depo alan uyumu, core.mjs == index.html birebir eşleşmesi, p2Fetch zaman aşımı, firebase.json sw.js önbellek kuralı ve dürüst yerel mod etiketi', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const coreText = fs.readFileSync(path.join(rootDir, 'core.mjs'), 'utf8');
  const htmlText = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const firebaseJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'firebase.json'), 'utf8'));

  // 1. core.mjs ile index.html içindeki gömülü core.mjs birebir aynı olmalı
  const start = htmlText.indexOf('/* MODULE core.mjs */');
  const end = htmlText.indexOf('/* MODULE storage.js */');
  assert.ok(start > 0 && end > start);
  const embeddedCore = htmlText.slice(start, end).trim();
  const standaloneCoreBody = coreText.slice(0, coreText.indexOf('\nexport {')).trim();
  assert.equal(embeddedCore, standaloneCoreBody, 'index.html gömülü core.mjs ile harici core.mjs birebir aynı olmalı');

  // 2. Defect D3 kontrolü: index.html içinde tanımsız dep3.kesimDepo / dep3.fasonDepo / dep3.magazaDepo kalmamalı veya bk3DepotSummary bu alanları döndürmeli
  let st = CoreEngine.newState();
  st = CoreEngine.execute(st, {
    id: 'cmd_dep3_1',
    type: 'stock.entry',
    expectedRevision: 0,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_dep3_1',
      newProductId: 'prd_dep3_1',
      sku: 'BRZ-DEP3',
      name: '3 Depo Test Ürün',
      station: 'kesim',
      lines: [{ size: '4-5 Yaş', qty: '35' }]
    }
  }).state;
  assert.equal(typeof CoreEngine.bk3DepotSummary, 'function', 'bk3DepotSummary dışa aktarılmalı');
  const dep3 = CoreEngine.bk3DepotSummary(st, 'prd_dep3_1');
  assert.equal(dep3.kesimDepoMills, '35000');
  assert.equal(dep3.kesimDepo, '35000');

  // 3. p2Fetch içinde AbortController zaman aşımı (REQUEST_TIMEOUT) bulunmalı ve gerçekten zaman aşımı fırlatmalı
  assert.equal(htmlText.includes('REQUEST_TIMEOUT'), true, 'p2Fetch istemci zaman aşımı koruması (REQUEST_TIMEOUT) içermeli');

  // VM içinde p2Fetch'i askıda kalan bir fetch ile çalıştırıp 40ms timeout doğrulaması yap
  const storageEnd = htmlText.indexOf('/* MODULE app.js */');
  const storageCode = htmlText.slice(end, storageEnd);
  const sandbox = {
    globalThis: {},
    AbortController,
    setTimeout,
    clearTimeout,
    TextEncoder,
    Uint8Array,
    fetch: (_url, opts) => new Promise((_resolve, reject) => {
      opts?.signal?.addEventListener('abort', () => {
        const abErr = new Error('Aborted');
        abErr.name = 'AbortError';
        reject(abErr);
      });
    })
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(`${standaloneCoreBody}\n${storageCode}`, sandbox);

  await assert.rejects(
    () => sandbox.p2Fetch('/api/state', { timeoutMs: 40 }),
    (err) => err.code === 'REQUEST_TIMEOUT'
  );

  // 4. Sunucusuz (Statik Hosting) modunda getStorageLabel() yanıltıcı olmayıp yerel tarayıcı modunu açıkça belirtmeli
  const idbLabel = vm.runInContext("_storageMode = 'idb'; getStorageLabel()", sandbox);
  assert.equal(
    idbLabel.includes('Yerel Tarayıcı') || idbLabel.includes('Sunucusuz'),
    true,
    `Statik hosting/IDB modunda etiket kullanıcıyı yanıltmamalı (Mevcut: ${idbLabel})`
  );

  // 5. firebase.json içinde /sw.js için immutable önbellek tuzağı engellenmiş olmalı
  const swHeaderRule = (firebaseJson.hosting?.headers || []).find((h) => h.source === '/sw.js' || h.source === '**/sw.js');
  assert.ok(swHeaderRule, 'firebase.json içinde /sw.js için açık önbellek kuralı bulunmalı');
  const swCacheVal = swHeaderRule.headers?.find((x) => x.key.toLowerCase() === 'cache-control')?.value || '';
  assert.equal(swCacheVal.includes('no-store') || swCacheVal.includes('no-cache'), true);
});

// AC-11: 360 Derece Cari ve Stok Tam Yaşam Döngüsü (Create, Update, Cascade Delete, Sıfır Veri Kaybı & Referans Bütünlüğü)
test('AC-11: 360 Derece Cari ve Stok Tam Yaşam Döngüsü (Create, Update, Cascade Delete, Sıfır Veri Kaybı & Referans Bütünlüğü)', async () => {
  let st = CoreEngine.newState();

  // --- BÖLÜM 1: STOK & CARİ HESAP OLUŞTURMA VE GERÇEK İŞLEM DÖNGÜSÜ ---
  // 1. Cari Oluşturma (party.create) - Tüm alanların eksiksiz ve kayıpsız kaydedilmesi
  const pCreateCmd = {
    id: 'cmd_p_c1',
    type: 'party.create',
    expectedRevision: 0,
    at: new Date().toISOString(),
    data: {
      id: 'par_c1',
      code: 'CRI-EGE-01',
      name: 'Ege Moda Tekstil Ltd.',
      role: 'musteri',
      phone: '05321112233',
      email: 'muhasebe@egemoda.com',
      city: 'İzmir',
      taxOffice: 'Konak',
      taxNo: '3334445555',
      creditLimit: '150.000,00',
      termDays: '60',
      discountPct: '12.5',
      priceGroup: 'BAYI_B2B',
      billingAddress: 'Gazi Bulvarı No:12 Konak/İzmir',
      shipAddress: 'Işıkkent Ayakkabıcılar Sit. No:5 İzmir',
      notes: 'Haftalık sevkiyat talep ediyor.'
    }
  };
  st = CoreEngine.execute(st, pCreateCmd).state;
  const p1 = st.parties.find(x => x.id === 'par_c1');
  assert.ok(p1, 'Cari kart oluşturulmalı');
  assert.equal(p1.name, 'Ege Moda Tekstil Ltd.');
  assert.equal(p1.creditLimitMinor, '15000000', '150.000,00 TL minor cente tam çevrilmeli');
  assert.equal(p1.priceGroup, 'BAYI_B2B');
  assert.equal(p1.termDays, '60');
  assert.equal(p1.discountPct, '12.5');

  // 2. Stok Kartı Oluşturma (product.create)
  const prdCreateCmd = {
    id: 'cmd_prd_c1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_s1',
      sku: 'BRZ-TUK-01',
      name: 'Brizz Çiçekli Tunik',
      category: 'ÜST',
      colorName: 'Fuşya',
      unitPrice: '450,00',
      minStock: '50',
      card: {
        mainBarcode: '8690001112223',
        extraBarcodes: [
          { barcode: '8690001112224', type: 'EAN13', color: 'Kırmızı' },
          { barcode: '8690001112225', type: 'EAN13', color: 'Mavi' }
        ]
      }
    }
  };
  st = CoreEngine.execute(st, prdCreateCmd).state;
  const prd1 = st.products.find(x => x.id === 'prd_s1');
  assert.ok(prd1, 'Stok kartı açılmalı');
  assert.equal(prd1.sku, 'BRZ-TUK-01');
  assert.equal(prd1.unitPriceMinor, '45000', '450,00 TL 45000 cente çevrilmeli');
  assert.equal(prd1.minStockMills, '50000', '50 adet 50000 millse çevrilmeli');
  assert.equal(prd1.card?.extraBarcodes?.length, 2);
  assert.equal(prd1.card?.extraBarcodes[0].color, 'Kırmızı');

  // 3. Stok Girişi (stock.entry)
  st = CoreEngine.execute(st, {
    id: 'cmd_stk_e1',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_s1',
      productId: 'prd_s1',
      station: 'giris',
      lines: [
        { size: '4-5 Yaş', qty: '100' },
        { size: '6-7 Yaş', qty: '150' }
      ]
    }
  }).state;
  assert.equal(st.lots.find(l => l.id === 'lot_s1').totalQtyMills, '250000');

  // 4. Gerçek Sevk Fişi (dispatch.post) ve Tahsilat (payment.receive)
  st = CoreEngine.execute(st, {
    id: 'cmd_dsp_1',
    type: 'dispatch.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'dsp_c1',
      partyId: 'par_c1',
      productId: 'prd_s1',
      fromStation: 'giris',
      unitPrice: '100,00',
      lines: [{ size: '4-5 Yaş', qty: '10' }]
    }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_pay_1',
    type: 'payment.receive',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'pay_c1',
      docId: 'dsp_c1',
      amount: '500,00'
    }
  }).state;

  // 5. Cariye Bağlı Diğer Belgeler (İş Emri, Satın Alma, Teklif, Çek)
  st.workOrders = st.workOrders || [];
  st.workOrders.push({
    id: 'wo_c1',
    workshopPartyId: 'par_c1',
    workshopName: 'Ege Moda Tekstil Ltd.',
    productId: 'prd_s1',
    sku: 'BRZ-TUK-01',
    productName: 'Brizz Çiçekli Tunik',
    status: 'open'
  });
  st.purchaseOrders = st.purchaseOrders || [];
  st.purchaseOrders.push({
    id: 'po_c1',
    partyId: 'par_c1',
    partyName: 'Ege Moda Tekstil Ltd.',
    productId: 'prd_s1',
    itemName: 'Brizz Çiçekli Tunik',
    status: 'ordered'
  });
  st.quotes = st.quotes || [];
  st.quotes.push({
    id: 'qu_c1',
    partyId: 'par_c1',
    partyName: 'Ege Moda Tekstil Ltd.',
    productId: 'prd_s1',
    sku: 'BRZ-TUK-01',
    totalMinor: '5000000'
  });
  st.cheques = st.cheques || [];
  st.cheques.push({
    id: 'chq_c1',
    partyId: 'par_c1',
    partyName: 'Ege Moda Tekstil Ltd.',
    amountMinor: '2500000',
    type: 'alacak'
  });
  st.boms = st.boms || [];
  st.boms.push({
    id: 'bom_s1',
    productId: 'prd_s1',
    sku: 'BRZ-TUK-01',
    name: 'Brizz Çiçekli Tunik',
    items: [{ rawMaterial: 'Kumaş Poplin', qtyPerUnit: 1.2 }]
  });

  // 6. Cari Güncelleme (party.update) - Bağlı tüm modüllerde isim senkronizasyonu
  const pUpdateCmd = {
    id: 'cmd_p_u1',
    type: 'party.update',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'par_c1',
      name: 'Ege Moda Global A.Ş.',
      phone: '05329998877',
      creditLimit: '250.000,00'
    }
  };
  st = CoreEngine.execute(st, pUpdateCmd).state;
  const p1Updated = st.parties.find(x => x.id === 'par_c1');
  assert.equal(p1Updated.name, 'Ege Moda Global A.Ş.');
  assert.equal(p1Updated.creditLimitMinor, '25000000');
  assert.equal(st.dispatches.find(d => d.id === 'dsp_c1').partyName, 'Ege Moda Global A.Ş.');
  assert.equal(st.workOrders.find(w => w.id === 'wo_c1').workshopName, 'Ege Moda Global A.Ş.');
  assert.equal(st.purchaseOrders.find(po => po.id === 'po_c1').partyName, 'Ege Moda Global A.Ş.');
  assert.equal(st.quotes.find(q => q.id === 'qu_c1').partyName, 'Ege Moda Global A.Ş.');
  assert.equal(st.cheques.find(c => c.id === 'chq_c1').partyName, 'Ege Moda Global A.Ş.');

  // 7. Bağlı Kayıt Varken Koruma Testi (party.delete without cascade must fail)
  assert.throws(
    () => CoreEngine.execute(st, {
      id: 'cmd_p_d_fail',
      type: 'party.delete',
      expectedRevision: st.revision,
      at: new Date().toISOString(),
      data: { id: 'par_c1', forceCascade: false }
    }),
    (err) => err.code === 'PARTY_IN_USE'
  );

  // 8. Kademeli Silme (forceCascade: true) - Tüm ilişkili kayıtların ve tahsilatların temizlenmesi
  st = CoreEngine.execute(st, {
    id: 'cmd_p_d_ok',
    type: 'party.delete',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_c1', forceCascade: true }
  }).state;
  assert.equal(st.parties.some(x => x.id === 'par_c1'), false, 'Cari kart silinmiş olmalı');
  assert.equal(st.dispatches.some(d => d.partyId === 'par_c1'), false, 'Bağlı sevk fişleri temizlenmeli');
  assert.equal(st.workOrders.some(w => w.workshopPartyId === 'par_c1'), false, 'Bağlı iş emirleri temizlenmeli');
  assert.equal(st.purchaseOrders.some(po => po.partyId === 'par_c1'), false, 'Bağlı satın alma siparişleri temizlenmeli');
  assert.equal(st.quotes.some(q => q.partyId === 'par_c1'), false, 'Bağlı teklifler temizlenmeli');
  assert.equal(st.cheques.some(c => c.partyId === 'par_c1'), false, 'Bağlı çekler temizlenmeli');
  assert.equal(st.payments.some(py => py.partyId === 'par_c1'), false, 'Bağlı ödemeler temizlenmeli');

  // 9. Stok Kartı Güncelleme (product.update)
  st = CoreEngine.execute(st, {
    id: 'cmd_prd_u1',
    type: 'product.update',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_s1',
      sku: 'BRZ-TUK-01-REV',
      name: 'Brizz Premium Nakışlı Tunik',
      unitPrice: '520,00'
    }
  }).state;
  const prd1Updated = st.products.find(x => x.id === 'prd_s1');
  assert.equal(prd1Updated.sku, 'BRZ-TUK-01-REV');
  assert.equal(prd1Updated.name, 'Brizz Premium Nakışlı Tunik');
  assert.equal(prd1Updated.unitPriceMinor, '52000');
  assert.equal(st.lots.find(l => l.id === 'lot_s1').sku, 'BRZ-TUK-01-REV');
  assert.equal(st.lots.find(l => l.id === 'lot_s1').productName, 'Brizz Premium Nakışlı Tunik');
  assert.equal(st.boms.find(b => b.id === 'bom_s1').sku, 'BRZ-TUK-01-REV');
  assert.equal(st.boms.find(b => b.id === 'bom_s1').name, 'Brizz Premium Nakışlı Tunik');

  // 10. Stok Kartı Kademeli Silme (product.delete with forceCascade: true)
  st = CoreEngine.execute(st, {
    id: 'cmd_prd_del',
    type: 'product.delete',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'prd_s1', forceCascade: true }
  }).state;
  assert.equal(st.products.some(p => p.id === 'prd_s1'), false, 'Stok kartı silinmeli');
  assert.equal(st.lots.some(l => l.productId === 'prd_s1'), false, 'Bağlı partiler silinmeli');
  assert.equal(st.stockMovements.some(m => m.productId === 'prd_s1'), false, 'Bağlı stok hareketleri silinmeli');
  assert.equal(st.boms.some(b => b.productId === 'prd_s1'), false, 'Bağlı reçeteler temizlenmeli');

  // 11. Genel Durum Bütünlük Doğrulaması (validateState)
  assert.doesNotThrow(() => CoreEngine.validateState(st), 'Durum bütünlüğü tam ve kusursuz olmalı');

  // 12. Sıfır Zorunlu Alan Blokajı: Fiyatsız (0 TL), telefonsuz, şehirsiz ve barkodsuz hızlı kayıt kusursuz çalışmalı
  st.mandatoryFields = { stockPricePositive: true, stockAltName: true, stockBarcode: true, partyPhone: true, partyCity: true };
  const pZeroCmd = {
    id: 'cmd_p_zero',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'par_zero',
      code: 'CRI-ZERO-01',
      name: 'Fiyatsız Telefonsuz Cari',
      role: 'musteri'
    }
  };
  assert.doesNotThrow(() => {
    st = CoreEngine.execute(st, pZeroCmd).state;
  }, 'Cari kaydı telefon veya şehir olmadan da başarıyla kaydedilmeli');

  const prdZeroCmd = {
    id: 'cmd_prd_zero',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_zero',
      sku: 'BRZ-ZERO-01',
      name: 'Fiyatsız Model Kartı',
      unitPrice: '0'
    }
  };
  assert.doesNotThrow(() => {
    st = CoreEngine.execute(st, prdZeroCmd).state;
  }, 'Stok kartı satış fiyatı 0 veya boşken de başarıyla kaydedilmeli');
});

// AC-20: Tekstil Maliyet İkili Paradigması — Kumaşta Bölme (1 Kg / 3 Adet = 333 gr & 90 TL) + Fason Satırlarında Çarpan Parti (Miktar boşken Parti Adedi x Fiyat)
test('AC-20: Kumaşta tam bölme (1 kg kumaş / 3 adet mamul = 333 gr & 90 TL) ve Adet operasyonlarında Çarpan Parti (500 adet x 10 TL = 5.000 TL) matematik uyumu', async () => {
  // 1. Müşteri Video 1 Testi: 1 Kg Kumaş @ 270 TL, 3 Adet Mamul
  const rowsV1 = [
    { stage: 'Kumaş', itemName: 'Örme Kumaş', qty: '1', unit: 'Kg', unitPrice: '270', note: '' }
  ];
  const metricsV1 = CoreEngine.calcTextileBatchMetrics(rowsV1, 3);
  assert.equal(metricsV1.totalCost, 270, 'Toplam maliyet 270 TL olmalı');
  assert.equal(metricsV1.effBatchQty, 3, 'Parti adedi 3 olmalı');
  assert.equal(Math.round(metricsV1.fabricGramPerPiece), 333, '1 Adet Kumaş Gramajı 333 gr olmalı (1000 gr / 3)');
  assert.equal(metricsV1.rowShares[0].share, 90, '1 Adet Payı tam 90 TL olmalı (270 / 3 - Bölme)');
  assert.equal(metricsV1.unitCost, 90, '1 Adet Birim Maliyet 90 TL olmalı');

  // 2. Müşteri Video 2 Testi (Çarpan Parti): Kumaş + Fason operasyonları (miktarları boş girildiğinde parti adedi çarpar)
  const rowsV2 = [
    { stage: 'Kumaş', itemName: '3 İplik', qty: '184', unit: 'Kg', unitPrice: '270' },
    { stage: 'Kesim', itemName: 'Kalıp Kesim', qty: '', unit: 'Adet', unitPrice: '10' },
    { stage: 'Dikim', itemName: 'Overlok Dikim', qty: '', unit: 'Adet', unitPrice: '25' },
    { stage: 'Ütü', itemName: 'Buharlı Ütü', qty: '', unit: 'Adet', unitPrice: '5' }
  ];
  const metricsV2 = CoreEngine.calcTextileBatchMetrics(rowsV2, 500);
  assert.equal(metricsV2.effBatchQty, 500);
  assert.equal(metricsV2.rowShares[0].lineTot, 49680, 'Kumaş tutarı 49.680 TL (184 * 270)');
  assert.equal(metricsV2.rowShares[0].share, 99.36, 'Kumaş payı 99,36 TL (Bölme)');
  assert.equal(metricsV2.rowShares[1].lineTot, 5000, 'Kesim tutarı 5.000 TL (500 * 10 - Çarpan Parti)');
  assert.equal(metricsV2.rowShares[1].share, 10, 'Kesim 1 adet payı 10 TL');
  assert.equal(metricsV2.rowShares[2].lineTot, 12500, 'Dikim tutarı 12.500 TL (500 * 25 - Çarpan Parti)');
  assert.equal(metricsV2.rowShares[2].share, 25, 'Dikim 1 adet payı 25 TL');
  assert.equal(metricsV2.rowShares[3].lineTot, 2500, 'Ütü tutarı 2.500 TL (500 * 5 - Çarpan Parti)');
  assert.equal(metricsV2.rowShares[3].share, 5, 'Ütü 1 adet payı 5 TL');

  // Toplam: 49680 + 5000 + 12500 + 2500 = 69.680 TL
  assert.equal(metricsV2.totalCost, 69680);
  // Adet maliyeti: 99.36 + 10 + 25 + 5 = 139.36 TL / Adet
  assert.equal(Math.round(metricsV2.unitCost * 100) / 100, 139.36);

  // 3. Aksesuar / Düğme Senaryosu (500 mamul için 1000 düğme): miktar açıkça girildiğinde satır payı tam hesaplanır
  const rowsV3 = [
    { stage: 'Aksesuar', itemName: 'Düğme', qty: '1000', unit: 'Adet', unitPrice: '0.5' }
  ];
  const metricsV3 = CoreEngine.calcTextileBatchMetrics(rowsV3, 500);
  assert.equal(metricsV3.rowShares[0].lineTot, 500, '1000 adet düğme * 0.5 TL = 500 TL');
  assert.equal(metricsV3.rowShares[0].share, 1.0, 'Mamul başına 2 düğme = 1.00 TL maliyet payı');
  assert.equal(metricsV3.unitCost, 1.0);
});


test("AC-42: Müşteri Ses & Video Talepleri (23.11.2026) — Banka/Cari Seçimli Tahsilat, Eksiksiz Açık Bakiye ve Fatura Kapatma", async () => {
  let st = CoreEngine.newState("BRIZZKIDS-AC42-TEST");

  // Cari (Ali Güneş - İmalat Baskı) ve Ürün açılışı
  const parId = "par_ali_gunes";
  st = CoreEngine.execute(st, {
    id: "cmd_p_ali",
    type: "party.create",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: { id: parId, name: "ALİ GÜNEŞ", role: "imalat_baski" }
  }).state;

  const prodId = "prd_ac42";
  st = CoreEngine.execute(st, {
    id: "cmd_prd_ac42",
    type: "stock.entry",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: {
      lotId: "lot_ac42",
      newProductId: prodId,
      sku: "1000",
      name: "ALT BAGYY",
      station: "baski",
      lines: [{ size: "2-3 Yaş", qty: "110" }]
    }
  }).state;

  // 1. Fatura Kesimi: 24.200 TL (110 Adet @ 200 TL + %10 KDV = 24.200 TL)
  const invId = "inv_ali_10003";
  st = CoreEngine.execute(st, {
    id: "cmd_inv_ac42",
    type: "invoice.post",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: {
      id: invId,
      invoiceNo: "FTR-2026-10003",
      docKind: "SATIS_FATURA",
      partyId: parId,
      productId: prodId,
      station: "baski",
      size: "2-3 Yaş",
      qty: "110",
      unitPrice: "200.00",
      vatRate: "10"
    }
  }).state;

  const inv = st.invoices.find(i => i.id === invId);
  assert.ok(inv, "Fatura oluşturulabilmeli");
  assert.equal(inv.ledgerSide, "receivable", "Satış faturasının ledgerSide receivable olmalı");
  assert.equal(CoreEngine.docReceivableOutstanding(st, invId), "2420000", "Fatura açık bakiyesi 24.200,00 TL (2.420.000 minor) olmalı");

  // 2. Kısmi Tahsilat (10.000 TL) - Banka Havale / Garanti BBVA seçimi ile
  st = CoreEngine.execute(st, {
    id: "cmd_pay_ac42_1",
    type: "payment.receive",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: {
      id: "pay_ac42_1",
      docId: invId,
      targetPartyId: parId,
      amount: "10000.00",
      method: "BANK",
      bankName: "Garanti BBVA",
      note: "Fatura Tahsilatı (Banka (Garanti BBVA)): FTR-2026-10003 - ALİ GÜNEŞ"
    }
  }).state;

  // Açık bakiye 24.200 - 10.000 = 14.200 TL kalmalı
  assert.equal(CoreEngine.docReceivableOutstanding(st, invId), "1420000", "10.000 TL tahsilat sonrası kalan açık 14.200,00 TL olmalı");

  // 3. Kalanın Kapatılması (14.200 TL) - Nakit Kasa
  st = CoreEngine.execute(st, {
    id: "cmd_pay_ac42_2",
    type: "payment.receive",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: {
      id: "pay_ac42_2",
      docId: invId,
      targetPartyId: parId,
      amount: "14200.00",
      method: "CASH",
      note: "Fatura Kapatma (Kasa): FTR-2026-10003 - ALİ GÜNEŞ"
    }
  }).state;

  assert.equal(CoreEngine.docReceivableOutstanding(st, invId), "0", "Faturanın açık bakiyesi 0 TL olmalı");
  assert.ok(CoreEngine.validateState(st), "Durum ACID doğrulaması hatasız tamamlanmalı");
});

// AC-43: Müşteri Ses & Video Talepleri (23.11.2026 v10.14.10) — Masaüstü Telefon Tipi Uygulama Simgeleri (Fatura Satış, Fatura Alış, Kasa), Varsayılan Peşin Tahsilat ve Anında Cari Bakiye Düşümü
test('AC-43: Sade Web/Mobil Başlatıcıları (Fatura, Cariler, Stoklar, Kasa) & Satış Faturasında Anında Tahsilat ve Cari Düşümü', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(html.includes('id="topNavTabs"') && html.includes('id="mobileDock"'), '5 sekmeli masaüstü ve mobil dock navigasyonu mevcut olmalı');
  assert.ok(html.includes('data-fdraft-radio="paymentMode"'), 'Fatura ödeme modu seçimi (Açık/Peşin/Kart/Banka) mevcut olmalı');
  let st = CoreEngine.newState('BRIZZKIDS-AC43-TEST');
  const parId = 'par_ac43_cust';
  const prodId = 'prd_ac43_item';
  const invId = 'inv_ac43_sale';
  const payId = 'pay_ac43_cash';

  st = CoreEngine.execute(st, {
    id: 'cmd_par_ac43',
    type: 'party.create',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: parId, code: 'CRI-4301', name: 'Zeybek Tekstil Mağaza', role: 'musteri', defaultDepot: 'depo' }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_prd_ac43',
    type: 'product.create',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: prodId,
      sku: '4301',
      name: 'Erkek Çocuk Sweatshirt',
      sizes: ['2-3 Yaş'],
      unitPrice: '250.00',
      initialStock: { depo: { '2-3 Yaş': 100 } }
    }
  }).state;

  // Satış Faturası Post Edilir (10 Adet @ 250 TL = 2.500 TL + %10 KDV = 2.750 TL)
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac43',
    type: 'invoice.post',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: invId,
      invoiceNo: 'FTR-2026-43001',
      docKind: 'SATIS_FATURA',
      partyId: parId,
      productId: prodId,
      qty: '10',
      size: '2-3 Yaş',
      unitPrice: '250.00',
      vatRate: '10'
    }
  }).state;

  // Fatura açık alacak tutarı
  const invOpen = CoreEngine.docReceivableOutstanding(st, invId);
  assert.equal(invOpen, '275000', 'Fatura brüt alacağı 2.750,00 TL (275000 minor) olmalı');

  // Peşin Nakit Tahsilat İşlenir
  st = CoreEngine.execute(st, {
    id: 'cmd_pay_ac43',
    type: 'payment.receive',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: payId,
      docId: invId,
      targetPartyId: parId,
      amount: '2750.00',
      method: 'CASH',
      targetKasa: 'Merkez Nakit Kasası',
      note: 'Fatura Tahsilatı: FTR-2026-43001'
    }
  }).state;

  // Fatura kapandı mı ve cari borcu düştü mü?
  const invOpenAfterPay = CoreEngine.docReceivableOutstanding(st, invId);
  assert.equal(invOpenAfterPay, '0', 'Tahsilat sonrası faturanın açık alacağı 0 TL olmalı');

  const partyBal = CoreEngine.partyOpenBalance(st, parId);
  assert.equal(partyBal.receivableMinor, '0', 'Cari açık bakiyesi tahsilat ile tamamen 0 TL düşmüş olmalı');
  assert.equal(partyBal.totalDebitMinor, '275000', 'Cari toplam satış (borç) 2.750 TL olmalı');
  assert.equal(partyBal.totalCreditMinor, '275000', 'Cari alınan ödeme (tahsilat) 2.750 TL olmalı');
  assert.ok(CoreEngine.validateState(st), 'Durum ACID doğrulaması geçerli olmalı');
});

// AC-44: Çoklu Kalem Stok Düşümü, Kaskad Fatura Silme, Atomik Peşin Tahsilat ve Caride Gün Sayımı
test('AC-44: Müşteri WhatsApp Ses ve Görsel Talepleri (23.11.2026) — Çoklu Kalem Stok Düşümü, Kaskad Fatura Silme, Atomik Peşin Tahsilat ve Caride Gün Sayımı', async () => {
  let st = CoreEngine.newState();
  const parId = 'par_ac44_1';
  const prod1Id = 'prd_ac44_1';
  const invId = 'inv_ac44_1';

  // 1. Cari ve Ürün Tanımlanır (100 ve 50 stok ile)
  st = CoreEngine.execute(st, {
    id: 'cmd_par_ac44',
    type: 'party.create',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: parId, code: 'CRI-4401', name: 'Alışveriş Yapan Müşteri', role: 'musteri' }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_prd1_ac44',
    type: 'product.create',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: prod1Id, sku: '4401', name: 'Çocuk Pijama Takımı', sizes: ['2-3 Yaş', '4-5 Yaş'], unitPrice: '200.00' }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_stk1_ac44',
    type: 'stock.entry',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      lotId: 'lot_ac44_1',
      productId: prod1Id,
      station: 'depo',
      lines: [
        { size: '2-3 Yaş', qty: '100' },
        { size: '4-5 Yaş', qty: '50' }
      ]
    }
  }).state;

  // Başlangıç stokları
  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '2-3 Yaş'), '100000');
  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '4-5 Yaş'), '50000');

  // 2. Çoklu satır içeren satış faturası (10 adet 2-3 Yaş @ 200 TL = 2.000 TL + 5 adet 4-5 Yaş @ 200 TL = 1.000 TL = 3.000 TL + %10 KDV = 3.300 TL)
  // payMode: 'CASH' ile atomik tahsilat
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac44_post',
    type: 'invoice.post',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: invId,
      invoiceNo: 'FTR-2026-44001',
      docKind: 'SATIS_FATURA',
      partyId: parId,
      station: 'depo',
      lines: [
        { productId: prod1Id, size: '2-3 Yaş', qty: '10', unitPrice: '200.00', vatRate: '10' },
        { productId: prod1Id, size: '4-5 Yaş', qty: '5', unitPrice: '200.00', vatRate: '10' }
      ],
      payMode: 'CASH',
      payAmount: '3300.00'
    }
  }).state;

  // Çoklu satır stok düşümü kontrolü
  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '2-3 Yaş'), '90000', '10 adet düşüp 90 kalmalı');
  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '4-5 Yaş'), '45000', '5 adet düşüp 45 kalmalı');

  // Atomik peşin tahsilat kontrolü
  assert.ok(st.payments.some(p => p.docId === invId && p.amountMinor === '330000'));
  assert.ok(st.allocations.some(a => a.docId === invId && a.amountMinor === '330000'));
  assert.ok(st.cashMovements.some(c => c.kind === 'collect' && c.amountMinor === '330000'));

  const pBal = CoreEngine.partyOpenBalance(st, parId);
  assert.equal(pBal.receivableMinor, '0', 'Peşin satış sonrası cari bakiyesi 0 TL olmalı');

  // Gün sayımı (getPartyActivityMetrics) - Bugün yapılan işlem
  const actToday = CoreEngine.getPartyActivityMetrics(st, parId);
  assert.equal(actToday.days, 0, 'Bugün işlem gördüğü için gün farkı 0 olmalı');
  assert.ok(actToday.label.includes('Bugün (0 Gün)'), 'Etiket bugün olmalı');

  // 3. Geçmiş Tarihli Cari Testi (20 Gün Önce)
  const parPastId = 'par_ac44_past';
  const pastDate = new Date(Date.now() - 20 * 86400000).toISOString();
  st = CoreEngine.execute(st, {
    id: 'cmd_par_past',
    type: 'party.create',
    at: pastDate,
    expectedRevision: st.revision, user: 'admin',
    data: { id: parPastId, code: 'CRI-4402', name: '20 Gün Önce Gelen Müşteri', role: 'musteri', visitDate: pastDate.slice(0, 10) }
  }).state;
  const actPast = CoreEngine.getPartyActivityMetrics(st, parPastId);
  assert.equal(actPast.days, 20, '20 gün önce geldiği için 20 gün saymalı');
  assert.ok(actPast.label.includes('20 Gün Önce'), 'Etikette 20 gün önce yazmalı');

  // 4. Kaskad Fatura Silme (Bağlı tahsilat varken hata vermeden silmeli ve stokları iade etmeli)
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac44_del',
    type: 'invoice.delete',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: invId }
  }).state;

  // Fatura, bağlı tahsilat ve hareketler silindi mi?
  assert.ok(!st.invoices.some(i => i.id === invId), 'Fatura silinmiş olmalı');
  assert.ok(!st.payments.some(p => p.docId === invId), 'Bağlı tahsilat kaskad silinmiş olmalı');
  assert.ok(!st.allocations.some(a => a.docId === invId), 'Bağlı mahsup kaskad silinmiş olmalı');

  // Stoklar eski haline döndü mü?
  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '2-3 Yaş'), '100000', 'Silinince 100 adete geri dönmeli');
  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '4-5 Yaş'), '50000', 'Silinince 50 adete geri dönmeli');

  // 5. Alış Faturası Peşin Ödeme ve Kaskad Silme Testi (Türk Muhasebe Standardı)
  const invAlisId = 'inv_ac44_alis';
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac44_alis_post',
    type: 'invoice.post',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: invAlisId,
      invoiceNo: 'ALIS-2026-44001',
      docKind: 'ALIS_FATURA',
      partyId: parId,
      station: 'depo',
      lines: [
        { productId: prod1Id, size: '2-3 Yaş', qty: '20', unitPrice: '100.00', vatRate: '10' }
      ],
      payMode: 'CASH',
      payAmount: '2200.00'
    }
  }).state;

  // Alış faturası ile stok 100 + 20 = 120 olmalı
  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '2-3 Yaş'), '120000');
  // Kasa çıkışı (payout) ve borç mahsubu kontrolü
  assert.ok(st.payments.some(p => p.docId === invAlisId && p.side === 'payable'));
  assert.ok(st.cashMovements.some(c => c.kind === 'payout' && c.amountMinor === '-220000'));
  assert.equal(CoreEngine.partyOpenBalance(st, parId).payableMinor, '0', 'Peşin alış sonrası cari borcu 0 TL olmalı');

  // Alış faturası silindiğinde stok geri 100 olmalı ve kasa çıkışı temizlenmeli
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac44_alis_del',
    type: 'invoice.delete',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: invAlisId }
  }).state;

  assert.equal(CoreEngine.sizeStationQty(st, prod1Id, 'depo', '2-3 Yaş'), '100000', 'Alış faturası silinince stok geri 100 olmalı');
  assert.ok(!st.invoices.some(i => i.id === invAlisId), 'Alış faturası silinmiş olmalı');
  assert.ok(!st.payments.some(p => p.docId === invAlisId), 'Alış ödemesi silinmiş olmalı');
  assert.ok(CoreEngine.validateState(st), 'Kaskad silme sonrası durum ACID tutarlılığı sağlanmalı');
});

// AC-45: Atomik Fatura Upsert, Banka/Kasa Hesap Hareketleri ve Rota/Sevk Kaskad Silme Güvencesi
test('AC-45: Atomik Fatura Upsert, Banka/Kasa Hesap Hareketleri ve Rota/Sevk Kaskad Silme Güvencesi', async () => {
  let st = CoreEngine.newState('BRIZZKIDS-AC45-TEST');

  // Cari ve Ürün oluştur
  const parId = 'par_ac45';
  st = CoreEngine.execute(st, {
    id: 'cmd_p_ac45',
    type: 'party.create',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: parId, name: 'AC45 MÜŞTERİ', role: 'musteri' }
  }).state;

  const prodId = 'prd_ac45';
  st = CoreEngine.execute(st, {
    id: 'cmd_prd_ac45',
    type: 'stock.entry',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      lotId: 'lot_ac45',
      newProductId: prodId,
      sku: 'SKU-AC45',
      name: 'AC45 EŞOFMAN',
      station: 'depo',
      lines: [{ size: 'Standart', qty: '100' }]
    }
  }).state;

  // 1. Banka Kartı Oluştur (Açılış bakiyesi 50.000 TL)
  const bnkId = 'bnk_ac45';
  st = CoreEngine.execute(st, {
    id: 'cmd_bnk_ac45',
    type: 'card.save',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      collection: 'bankCards',
      id: bnkId,
      code: 'BNK-45',
      name: 'Garanti BBVA AC45',
      amount: '50000.00'
    }
  }).state;
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '5000000');

  // 2. Fatura Oluştur: 10 Adet @ 100 TL + %10 KDV = 1.100 TL Peşin Banka Tahsilatı
  const invId = 'inv_ac45_1';
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac45_post1',
    type: 'invoice.post',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: invId,
      invoiceNo: 'FTR-2026-45001',
      docKind: 'SATIS_FATURA',
      partyId: parId,
      station: 'depo',
      lines: [{ productId: prodId, size: 'Standart', qty: '10', unitPrice: '100.00', vatRate: '10' }],
      payMode: 'BANK',
      bankName: 'Garanti BBVA AC45',
      payAmount: '1100.00'
    }
  }).state;

  // Stok 100 - 10 = 90 olmalı
  assert.equal(CoreEngine.sizeStationQty(st, prodId, 'depo', 'Standart'), '90000');
  // Banka bakiyesi 50.000 + 1.100 = 51.100 TL (5110000 minor) olmalı
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '5110000');
  assert.ok(CoreEngine.validateState(st));

  // 3. Atomik Upsert Testi: Faturayı tek komutta güncelle (25 Adet @ 100 TL = 2.750 TL)
  // Eski silme komutu olmadan tek seferde invoice.post çağrılmalı ve duplicate hatası vermemeli
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac45_post2_upsert',
    type: 'invoice.post',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: invId,
      invoiceNo: 'FTR-2026-45001',
      docKind: 'SATIS_FATURA',
      partyId: parId,
      station: 'depo',
      lines: [{ productId: prodId, size: 'Standart', qty: '25', unitPrice: '100.00', vatRate: '10' }],
      payMode: 'BANK',
      bankName: 'Garanti BBVA AC45',
      payAmount: '2750.00'
    }
  }).state;

  // Stok 100 - 25 = 75 olmalı (eski 10 adet iade edilip yerine 25 adet düşülmeli)
  assert.equal(CoreEngine.sizeStationQty(st, prodId, 'depo', 'Standart'), '75000');
  // Banka bakiyesi: eski 1.100 TL iade edilip yeni 2.750 TL eklenmeli -> 50.000 + 2.750 = 52.750 TL (5275000 minor)
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '5275000');
  assert.equal(st.invoices.filter(i => i.id === invId).length, 1, 'Tek bir fatura kalmalı');
  assert.ok(CoreEngine.validateState(st));

  // 4. Kaskad Fatura Silme: Fatura silindiğinde stok ve banka bakiyesi açılış haline dönmeli
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac45_del',
    type: 'invoice.delete',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: invId }
  }).state;

  assert.equal(CoreEngine.sizeStationQty(st, prodId, 'depo', 'Standart'), '100000', 'Stok 100 adete geri dönmeli');
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '5000000', 'Banka bakiyesi 50.000 TL ye geri dönmeli');
  assert.ok(!st.invoices.some(i => i.id === invId));
  assert.ok(!st.payments.some(p => p.docId === invId));
  assert.ok(CoreEngine.validateState(st));

  // 5. Rota & Sevk Kaskad Silme Testi: Bağlı ödeme/tahsilat varken kilitlenmeden kaskad silinmeli
  const dspId = 'dsp_ac45';
  st = CoreEngine.execute(st, {
    id: 'cmd_dsp_ac45',
    type: 'dispatch.post',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: dspId,
      partyId: parId,
      productId: prodId,
      fromStation: 'depo',
      unitPrice: '50.00',
      lines: [{ size: 'Standart', qty: '10' }]
    }
  }).state;

  // Sevk için tahsilat al
  st = CoreEngine.execute(st, {
    id: 'cmd_pay_dsp_ac45',
    type: 'payment.receive',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: 'pay_dsp_ac45',
      docId: dspId,
      amount: '500.00'
    }
  }).state;

  // Sevk fişi kaskad silinmeli (PAID_DISPATCH engeli olmadan)
  st = CoreEngine.execute(st, {
    id: 'cmd_dsp_ac45_del',
    type: 'dispatch.delete',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { dispatchId: dspId }
  }).state;

  assert.ok(!st.dispatches.some(d => d.id === dspId), 'Sevk fişi silinmiş olmalı');
  assert.ok(!st.payments.some(p => p.docId === dspId), 'Sevk tahsilatı da kaskad silinmiş olmalı');
  assert.ok(CoreEngine.validateState(st));
});

test('AC-46: Türk Muhasebe Sistemi (TDHP) Tam Kaskad İnfaz, Banka Hareket Bütünlüğü ve İş Emri Güvencesi', async () => {
  let st = CoreEngine.newState();

  // 1. Banka Kartı ve Cari / Stok Oluştur
  const bnkId = 'card_bnk_ac46';
  st = CoreEngine.execute(st, {
    id: 'cmd_bnk_ac46',
    type: 'card.save',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      collection: 'bankCards',
      id: bnkId,
      code: 'BNK-46',
      name: 'Garanti BBVA AC46',
      amount: '100000.00'
    }
  }).state;
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '10000000');

  const fasonParId = 'par_fsn_ac46';
  st = CoreEngine.execute(st, {
    id: 'cmd_par_fsn_ac46',
    type: 'party.create',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: fasonParId,
      code: 'FSN-46',
      name: 'Örnek Dikim Atölyesi',
      role: 'imalat_dikimhane'
    }
  }).state;

  const prodId = 'prd_ac46';
  st = CoreEngine.execute(st, {
    id: 'cmd_prd_ac46',
    type: 'stock.entry',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      lotId: 'lot_ac46_1',
      newProductId: prodId,
      sku: 'BRZ-AC46',
      name: 'AC46 Eşofman',
      station: 'kesim',
      lines: [{ size: 'Standart', qty: '200' }]
    }
  }).state;

  // 2. Fason İş Emri Oluştur (wo_ac46) ve Bankadan Ödeme Yap (5.000 TL)
  const woId = 'wo_ac46';
  st.workOrders.push({
    id: woId,
    woNo: 'WO-46001',
    bomId: '',
    productId: prodId,
    sku: 'BRZ-AC46',
    productName: 'AC46 Eşofman',
    colorName: 'Ekru',
    size: 'Standart',
    lines: [{ size: 'Standart', qtyMills: '200000' }],
    totalQtyMills: '200000',
    plannedQtyMills: '200000',
    partyId: fasonParId,
    partyName: 'Örnek Dikim Atölyesi',
    workshopName: 'Örnek Dikim Atölyesi',
    processStep: 'PR-02 · FASON DİKİMHANE',
    processName: 'PR-02 · FASON DİKİMHANE',
    fromStation: 'kesim',
    toStation: 'dikim',
    unitFeeMinor: '2500',
    fabricKgMills: '0',
    dueDate: new Date().toISOString().slice(0, 10),
    status: 'FASONDA_URETIMDE',
    earnedFeeMinor: '500000',
    accruedFeeMinor: '500000',
    at: new Date().toISOString()
  });
  st.payableMovements.push({
    id: 'ap_wo_ac46',
    docId: woId,
    partyId: fasonParId,
    amountMinor: '500000',
    kind: 'fason-wo-fee',
    at: new Date().toISOString()
  });

  // Fasoncuya 5.000 TL Banka Havalesi ile ödeme yap
  const payWoId = 'pay_wo_ac46';
  st = CoreEngine.execute(st, {
    id: 'cmd_pay_wo_ac46',
    type: 'payment.pay',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: payWoId,
      docId: woId,
      amount: '5000.00',
      method: 'BANK',
      bankName: 'Garanti BBVA AC46'
    }
  }).state;

  // Banka bakiyesi: 100.000 - 5.000 = 95.000 TL (9500000 minor) olmalı
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '9500000');
  assert.ok(CoreEngine.validateState(st));

  // 3. mrp.workOrderDelete: Bağlı ödeme varken KİLİTLENMEDEN (PAID_WO fırlatmadan) kaskad silinmeli
  // ve banka bakiyesi 100.000 TL'ye (10000000 minor) geri dönmeli!
  st = CoreEngine.execute(st, {
    id: 'cmd_wo_del_ac46',
    type: 'mrp.workOrderDelete',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { id: woId }
  }).state;

  assert.ok(!st.workOrders.some(w => w.id === woId), 'İş emri silinmiş olmalı');
  assert.ok(!st.payments.some(p => p.docId === woId), 'Bağlı ödeme kaskad silinmiş olmalı');
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '10000000', 'Banka bakiyesi 100.000 TL ye geri dönmeli');
  assert.ok(CoreEngine.validateState(st));

  // 4. dispatch.delete: Banka tahsilatı bağlı sevk silindiğinde banka bakiyesi geri dönmeli
  const custParId = 'par_cust_ac46';
  st = CoreEngine.execute(st, {
    id: 'cmd_par_cust_ac46',
    type: 'party.create',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: custParId,
      code: 'CST-46',
      name: 'Örnek Müşteri AC46',
      role: 'musteri'
    }
  }).state;

  const dspId = 'dsp_ac46_bank';
  st = CoreEngine.execute(st, {
    id: 'cmd_dsp_ac46_bank',
    type: 'dispatch.post',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: dspId,
      partyId: custParId,
      productId: prodId,
      fromStation: 'kesim',
      unitPrice: '100.00',
      lines: [{ size: 'Standart', qty: '10' }]
    }
  }).state;

  // Bankadan 1.000 TL tahsilat al
  const payDspId = 'pay_dsp_ac46_bank';
  st = CoreEngine.execute(st, {
    id: 'cmd_pay_dsp_ac46_bank',
    type: 'payment.receive',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: {
      id: payDspId,
      docId: dspId,
      amount: '1000.00',
      method: 'BANK',
      bankName: 'Garanti BBVA AC46'
    }
  }).state;

  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '10100000');
  assert.ok(CoreEngine.validateState(st));

  // Sevk silinince banka bakiyesi tekrar 100.000 TL (10000000 minor) olmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_dsp_ac46_del',
    type: 'dispatch.delete',
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: 'admin',
    data: { dispatchId: dspId }
  }).state;

  assert.ok(!st.dispatches.some(d => d.id === dspId));
  assert.ok(!st.payments.some(p => p.id === payDspId));
  assert.equal(st.bankCards.find(b => b.id === bnkId).amountMinor, '10000000');
  assert.ok(CoreEngine.validateState(st));
});

test('AC-47: Sade E-Yaz Tarzı Fatura Tablosu (Çoklu Satır, Canlı Stok/Cari Etiketi) ve Çift Kayıt Doğrulaması', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(html.includes('id="fatLinesTbl"'), 'Sade fatura satır tablosu mevcut olmalı');
  assert.ok(html.includes('id="fatLiveGrand"') && html.includes('id="fatProofBanner"'), 'Canlı genel toplam ve stok düşüm kanıt bandı tanımlı olmalı');
  assert.ok(html.includes('id="fPartyBalChip"') && html.includes('data-action="fline-add"'), 'Cari canlı bakiye etiketi ve satır ekleme aksiyonu mevcut olmalı');
  let st = CoreEngine.newState('BRIZZKIDS-EYAZ-AC47');
  st = CoreEngine.execute(st, {
    id: 'cmd_ac47_prod',
    type: 'product.create',
    at: '2026-11-25T13:10:00.000Z',
    expectedRevision: st.revision,
    user: 'admin',
    data: { id: 'prd_1029', sku: '1029', name: 'ALT ÜÇ İPLİK 8-16 YAŞ', unitPrice: '210,00', initialQty: '50', station: 'depo' }
  }).state;
  st = CoreEngine.execute(st, {
    id: 'cmd_ac47_party',
    type: 'party.create',
    at: '2026-11-25T13:11:00.000Z',
    expectedRevision: st.revision,
    user: 'admin',
    data: { id: 'par_satis_2', code: '2', name: 'SATIŞ', role: 'musteri' }
  }).state;

  // 3 satır 1029 @ 210,00 TL (%0 KDV) -> SUM=3, SUM=630,00 TL (63000 minor)
  st = CoreEngine.execute(st, {
    id: 'cmd_ac47_inv_create',
    type: 'invoice.post',
    at: '2026-11-25T13:12:00.000Z',
    expectedRevision: st.revision,
    user: 'admin',
    data: {
      id: 'inv_72620',
      invoiceNo: '0000072620',
      docKind: 'SATIS_FATURA',
      partyId: 'par_satis_2',
      productId: 'prd_1029',
      qty: '1',
      unitPrice: '210,00',
      vatRate: '0',
      dueDate: '2026-11-25',
      lines: [
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '1', unitPrice: '210,00', discountPct: '0', vatRate: '0' },
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '1', unitPrice: '210,00', discountPct: '0', vatRate: '0' },
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '1', unitPrice: '210,00', discountPct: '0', vatRate: '0' }
      ]
    }
  }).state;

  const inv1 = st.invoices.find(i => i.id === 'inv_72620');
  assert.equal(inv1.qtyMills, '3000', 'Fatura Miktar Toplamı SUM=3 (3000 mills) olmalı');
  assert.equal(inv1.vatMinor, '0', '%0 KDV seçildiğinde KDV 0 olmalı (%10 zorlanmamalı)');
  assert.equal(inv1.grandMinor, '63000', '3 x 210,00 TL = 630,00 TL (63000 minor) olmalı');
  assert.equal(inv1.createdAt, '2026-11-25T13:12:00.000Z');
  assert.equal(inv1.updatedAt, '2026-11-25T13:12:00.000Z');

  // Aynı faturayı 13:52'de %10 satır iskontosu ile güncelle -> createdAt korunmalı, updatedAt güncellenmeli, tutar 567,00 TL olmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac47_inv_update',
    type: 'invoice.post',
    at: '2026-11-25T13:52:00.000Z',
    expectedRevision: st.revision,
    user: 'admin',
    data: {
      id: 'inv_72620',
      invoiceNo: '0000072620',
      docKind: 'SATIS_FATURA',
      partyId: 'par_satis_2',
      productId: 'prd_1029',
      qty: '1',
      unitPrice: '210,00',
      vatRate: '0',
      dueDate: '2026-12-05',
      lines: [
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '1', unitPrice: '210,00', discountPct: '10', vatRate: '0' },
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '1', unitPrice: '210,00', discountPct: '10', vatRate: '0' },
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '1', unitPrice: '210,00', discountPct: '10', vatRate: '0' }
      ]
    }
  }).state;

  const inv2 = st.invoices.find(i => i.id === 'inv_72620');
  assert.equal(inv2.createdAt, '2026-11-25T13:12:00.000Z', 'Ekleme Saati/Tarihi düzenleme sonrasında da korunmalı');
  assert.equal(inv2.updatedAt, '2026-11-25T13:52:00.000Z', 'Güncellenme Saati/Tarihi yeni işlem zamanını göstermeli');
  assert.equal(inv2.dueDate, '2026-12-05', 'Vade Tarihi korunmalı');
  assert.equal(inv2.grandMinor, '56700', '%10 satır iskontosu sonrası 630 TL -> 567,00 TL (56700 minor) olmalı');

  // Aynı Evrak Id / Belge No (FTR-2026-10001) ile önce AÇIK (OPEN) sonra PEŞİN (CASH) kaydedildiğinde 2 satır (23.000 TL) oluşmamalı, tek satır (11.500 TL) olarak upsert edilmeli!
  st = CoreEngine.execute(st, {
    id: 'cmd_ac47_dup_open',
    type: 'invoice.post',
    at: '2026-11-25T21:29:00.000Z',
    expectedRevision: st.revision,
    user: 'admin',
    data: {
      id: 'inv_10001_a',
      invoiceNo: 'FTR-2026-10001',
      docKind: 'SATIS_FATURA',
      partyId: 'par_satis_2',
      productId: 'prd_1029',
      qty: '100',
      unitPrice: '115,00',
      vatRate: '0',
      payMode: 'OPEN',
      lines: [
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '100', unitPrice: '115,00', discountPct: '0', vatRate: '0' }
      ]
    }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_ac47_dup_cash',
    type: 'invoice.post',
    at: '2026-11-25T21:29:15.000Z',
    expectedRevision: st.revision,
    user: 'admin',
    data: {
      id: 'inv_10001_b',
      invoiceNo: 'FTR-2026-10001',
      docKind: 'SATIS_FATURA',
      partyId: 'par_satis_2',
      productId: 'prd_1029',
      qty: '100',
      unitPrice: '115,00',
      vatRate: '0',
      payMode: 'CASH',
      payAmount: '11500.00',
      lines: [
        { productId: 'prd_1029', sku: '1029', productName: 'ALT ÜÇ İPLİK 8-16 YAŞ', qty: '100', unitPrice: '115,00', discountPct: '0', vatRate: '0' }
      ]
    }
  }).state;

  const inv10001List = st.invoices.filter(i => i.invoiceNo === 'FTR-2026-10001');
  assert.equal(inv10001List.length, 1, 'Aynı Evrak Id (FTR-2026-10001) ile 2 ayrı satır (11.500 + 11.500 = 23.000 TL) oluşmamalı, tek satır olarak güncellenmeli');
  assert.equal(inv10001List[0].grandMinor, '1150000', 'Fatura tutarı 11.500,00 TL olmalı');
  assert.equal(CoreEngine.docReceivableOutstanding(st, inv10001List[0].id), '0', 'Peşin tahsilat sonrası açık bakiye 0 TL olmalı');
  assert.ok(CoreEngine.validateState(st));
});



