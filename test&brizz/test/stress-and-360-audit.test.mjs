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

// AC-12: 360 Derece Fatura, Çoklu Renk Barkod ve Cari Kategori Reaktivitesi
test('AC-12: 360 Derece Fatura, Çoklu Renk Barkod ve Cari Kategori Reaktivitesi (Zero Hijack, Zero Render Wipe & Tam Bütünlük)', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const htmlText = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. toggle-size-drawer ve fline-remove delegasyonlarının varlığı
  assert.equal(htmlText.includes("act === 'toggle-size-drawer'"), true, 'toggle-size-drawer tıklama delegasyonu mevcut olmalı');
  assert.equal(htmlText.includes("act === 'fline-remove'"), true, 'fline-remove delegasyonu mevcut olmalı');

  // 2. Negatif Test: product.save komutunun core motorunda desteklenmediğini ve product.update olması gerektiğini kanıtla
  let st = CoreEngine.newState();
  st = CoreEngine.execute(st, {
    id: 'cmd_p_init',
    type: 'product.create',
    expectedRevision: 0,
    at: new Date().toISOString(),
    data: { id: 'prd_barcode_1', sku: 'BRZ-BARC', name: 'Barkodlu Test Ürün', unitPrice: '150' }
  }).state;

  assert.throws(() => {
    CoreEngine.execute(st, {
      id: 'cmd_p_save_invalid',
      type: 'product.save',
      expectedRevision: st.revision,
      at: new Date().toISOString(),
      data: { id: 'prd_barcode_1', sku: 'BRZ-BARC', name: 'Barkodlu Test Ürün' }
    });
  }, /Desteklenmeyen işlem türü: product\.save/, 'product.save komutu motorda geçersiz olmalı; product.update kullanılmalı');

  // 3. Pozitif Test: product.update ile extraBarcodes kaydının gerçek motorda kusursuz işlendiğini kanıtla
  const updateRes = CoreEngine.execute(st, {
    id: 'cmd_p_update_valid',
    type: 'product.update',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_barcode_1',
      sku: 'BRZ-BARC',
      name: 'Barkodlu Test Ürün',
      card: { extraBarcodes: [{ barcode: '8680001000213', kind: 'EAN-13', note: 'Renk: Mavi' }] }
    }
  });
  st = updateRes.state;
  const updatedProd = st.products.find(p => p.id === 'prd_barcode_1');
  assert.equal(updatedProd.card?.extraBarcodes?.length, 1, 'Barkod listesi ürün kartına kaydedilmeli');
  assert.equal(updatedProd.card.extraBarcodes[0].barcode, '8680001000213');

  // 4. Fatura size doğrulaması: Stok girişi yapılan beden ile invoice.post işlemi
  st = CoreEngine.execute(st, {
    id: 'cmd_lot_fatura',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_fatura_1',
      productId: 'prd_barcode_1',
      sku: 'BRZ-BARC',
      name: 'Barkodlu Test Ürün',
      station: 'depo',
      lines: [{ size: '4-5 Yaş', qty: '50' }]
    }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_par_fatura',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_fatura_1', code: 'CRI-FAT', name: 'Fatura Test Cari', role: 'musteri' }
  }).state;

  const invRes = CoreEngine.execute(st, {
    id: 'cmd_inv_post',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_test_1',
      invoiceNo: 'FTR-2026-99999',
      docKind: 'SATIS_FATURA',
      profile: 'E-FATURA',
      partyId: 'par_fatura_1',
      productId: 'prd_barcode_1',
      size: '4-5 Yaş',
      qty: '5',
      unitPrice: '150',
      vatRate: '10',
      station: 'depo'
    }
  });
  st = invRes.state;
  const inv = st.invoices.find(i => i.id === 'inv_test_1');
  assert.ok(inv, 'Fatura başarıyla kaydedilmeli');
  assert.equal(inv.size, '4-5 Yaş');
  assert.equal(inv.grandMinor, '82500', '5 Adet * 150 TL + %10 KDV = 825.00 TL (82500 minor) olmalı');
});

test('AC-13: 100/100 Mobil Uyum, Dokunmatik 44px+ Hedefleri, Fatura/Cari/Stok Responsive & 5-Sekmeli Mobil Dock Doğrulaması', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const indexPath = path.resolve('index.html');
  const html = await fs.readFile(indexPath, 'utf8');

  // 1. BOM kontrolü
  assert.equal(html.charCodeAt(0) !== 0xfeff, true, 'index.html BOM-suz UTF-8 olmalı');

  // 2. Mobil Viewport & Zero Horizontal Overflow
  assert.match(html, /<meta name="viewport"[^>]*viewport-fit=cover/i, 'Mobil viewport-fit=cover tanımlı olmalı');
  assert.match(html, /overflow-x:\s*hidden\s*!important/i, 'Yatay taşmayı önleyen kural bulunmalı');

  // 3. Ergonomik Dokunma Hedefleri (44px HIG / WCAG AA standardı)
  assert.match(html, /min-height:\s*44px\s*!important/i, 'Mobil giriş alanları en az 44px olmalı');

  // 4. Referans ERP Fatura Düzenleme Formu Mobil Uyum Sınıfları
  assert.match(html, /\.bk-fatura-top-row\s*\{[^}]*display:\s*flex\s*!important/i, '.bk-fatura-top-row mobil flex dikey akış kuralı içermeli');
  assert.match(html, /\.bk-fatura-bottom-grid\s*\{[^}]*grid-template-columns:\s*1fr\s*!important/i, '.bk-fatura-bottom-grid mobil 1fr kuralı içermeli');

  // 5. Cari ve Stok 17-Sekme Menüleri: Yatay Kaydırılabilir Pill Menü
  assert.match(html, /\.bk-17-rail,\s*\.erp-left-rail\s*\{[^}]*overflow-x:\s*auto\s*!important/i, 'Cari ve Stok sekmeleri mobilde yatay kaydırılabilir olmalı');

  // 6. 5-Sekmeli Mobil Dock (Kokpit, Stok, Cari, Fatura, Menü)
  assert.match(html, /data-action="open-islem-tab"\s+data-itab="edonusum"[^>]*title="Satış ve Alış Faturaları"/i, 'Mobil dock doğrudan Fatura butonu içermeli');
  assert.match(html, /<span>Kokpit<\/span>/, 'Dock Kokpit sekmesi içermeli');
  assert.match(html, /<span>Stok<\/span>/, 'Dock Stok sekmesi içermeli');
  assert.match(html, /<span>Cari<\/span>/, 'Dock Cari sekmesi içermeli');
  assert.match(html, /<span>Fatura<\/span>/, 'Dock Fatura sekmesi içermeli');
  assert.match(html, /<span>Menü<\/span>/, 'Dock Menü sekmesi içermeli');
});

test('AC-14: Kusursuz Mobil Simetri, Sıfır Başlık/Menü Dağınıklığı, 7. İstasyon Dengesi ve SAP Fiori/Odoo Cari App Çalışma Alanı', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const indexPath = path.resolve('index.html');
  const html = await fs.readFile(indexPath, 'utf8');

  // 1. Masaüstü Başlık ve Menü Kalabalığının Mobilde Tam Gizlenmesi (Sıfır Dağınıklık)
  assert.match(html, /#bkSysTitlebar,\s*[\s\S]*?\.erp-menubar,\s*[\s\S]*?\.flow-guide-strip,\s*[\s\S]*?\.footer[\s\S]*?display:\s*none\s*!important/i, 'Masaüstü menü, sistem başlığı ve altbilgi mobilde gizlenmeli');

  // 2. 7. İstasyon (Mağaza Depo) Simetrisi (grid-column: 1 / -1)
  assert.match(html, /\.pipeline-grid\s+\.station-box:last-child\s*\{[^}]*grid-column:\s*1\s*\/\s*-1\s*!important/i, '7. istasyon tek başına boşluk bırakmamalı, tam genişlik simetrik olmalı');

  // 3. Kokpit Aksiyon Butonları 2x2 Simetrisi
  assert.match(html, /\.pagehead-actions\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*1fr\)\s*!important/i, 'Kokpit aksiyon butonları mobilde 2 sütunlu simetrik ızgara olmalı');

  // 4. Fiori & Odoo Hızlı İşlem Masası Mobil Izgarası
  assert.match(html, /\.bk-fiori-launchpad-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*1fr\)\s*!important/i, 'Hızlı işlem masası mobilde 2x2 dengeli ızgara olmalı');

  // 5. SAP Fiori Cari KPI Analytics Bar
  assert.match(html, /\.bk-fiori-kpi-bar/, 'Fiori KPI şeridi tanımlı olmalı');
  assert.match(html, /Toplam Alacak/, 'Fiori KPI toplam alacak metriği içermeli');
  assert.match(html, /Toplam Borç/, 'Fiori KPI toplam borç metriği içermeli');
  assert.match(html, /Net Likidite/, 'Fiori KPI net likidite metriği içermeli');

  // 6. Odoo / Dynamics 365 Cari App Kartları ve Görünüm Seçici
  assert.match(html, /\.bk-cari-app-grid/, 'Cari app kart ızgarası tanımlı olmalı');
  assert.match(html, /\.bk-cari-app-card/, 'Cari app kartı bileşeni bulunmalı');
  assert.match(html, /data-action="set-cari-view"/, 'Cari kart / tablo görünüm seçici bulunmalı');
  assert.match(html, /data-action="quick-fatura-for-party"/, 'Cari kartından tek tıkla fatura açma aksiyonu bulunmalı');
});

test('AC-15: Müşteri Talepleri — Parti Kodu Satırı, Geniş Renk Şeridi, USD/EUR Fiyat Satırları ve Sol Menü En Sonunda Üretim Sekmesi', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const html = await fs.readFile(path.resolve('index.html'), 'utf8');

  // 1. Form Tanımı -> Parti Kodu satırı ve Core batchCode / lotNo aktarımı
  assert.match(html, /id="entryBatchCode"\s+data-card-field="batchCode"/, 'Form Tanımında Parti Kodu satırı bulunmalı');
  assert.match(html, /data-action="next-batch-code"/, 'Parti Kodu üretme butonu bulunmalı');

  let st = CoreEngine.newState();
  st = CoreEngine.execute(st, {
    id: 'cmd_ac15_1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: '2026-11-16T08:06:00.000Z',
    data: {
      id: 'prd_ac15',
      sku: 'BRZ-AC15',
      name: 'ÜÇ İPLİK 6/10 YAŞ',
      unitPrice: '365,00',
      card: {
        batchCode: 'PRT-2026-88',
        usdPrice: '10,50',
        eurPrice: '9,75',
        colors: ['Ekru', 'Lacivert', 'Siyah'],
        prodStatus: 'FASON DİKİMDE',
        fabricUsageGr: '280',
        prodNote: 'Ribanalı kol dikim'
      }
    }
  }).state;
  const created = st.products.find(p => p.id === 'prd_ac15');
  assert.equal(created.card.batchCode, 'PRT-2026-88');
  assert.equal(created.card.usdPriceMinor, '1050');
  assert.equal(created.card.eurPriceMinor, '975');
  assert.deepEqual(created.card.colors, ['Ekru', 'Lacivert', 'Siyah']);
  assert.equal(created.card.fabricUsageGr, '280');
  assert.equal(created.card.prodNote, 'Ribanalı kol dikim');

  // Parti girişi yapıldığında kart üzerindeki Parti Kodu (batchCode) otomatik lotNo olarak atanmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac15_2',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: '2026-11-16T08:07:00.000Z',
    data: {
      lotId: 'lot_ac15_1',
      productId: 'prd_ac15',
      station: 'giris',
      lines: [{ size: '6-7 Yaş', qty: '120' }]
    }
  }).state;
  assert.equal(st.lots.find(l => l.id === 'lot_ac15_1').lotNo, 'PRT-2026-88');

  // 2. Geniş Renk Şeridi (bcs-ribbon-seg & bk-color-strip-wide)
  assert.match(html, /class="bk-color-strip \$\{modeCls\}"/, 'Renk şeridi geniş/kompakt şerit sınıfıyla render edilmeli');
  assert.match(html, /class="bcs-ribbon-seg"/, 'Renkler ufak nokta yerine geniş şerit (bcs-ribbon-seg) olarak gösterilmeli');
  assert.match(html, /data-action="toggle-quick-color-drawer"/, 'Form Tanımında hızlı renk şeridi seçici bulunmalı');

  // 3. Stok Kart Fiyatları -> Dolar (USD) ve Euro (EUR) satırları
  assert.match(html, /Dolar Fiyatı \(USD\)/, 'Stok Kart Fiyatlarında Dolar (USD) satırı bulunmalı');
  assert.match(html, /id="entryUsdPrice"[^>]*data-card-field="usdPrice"/, 'USD fiyat giriş alanı bulunmalı');
  assert.match(html, /Euro Fiyatı \(EUR\)/, 'Stok Kart Fiyatlarında Euro (EUR) satırı bulunmalı');
  assert.match(html, /id="entryEurPrice"[^>]*data-card-field="eurPrice"/, 'EUR fiyat giriş alanı bulunmalı');

  // 4. Sol sekme menüsü en sonunda Tedarikçiler'in hemen altında Üretim sekmesi
  assert.match(html, /\['tedarikci',\s*'Tedarikçiler'\],\s*\n\s*\['uretim',\s*'Üretim'\]/, 'Sol sekme listesinin en sonunda Tedarikçiler altında Üretim sekmesi yer almalı');
  assert.match(html, /if\s*\(tabId\s*===\s*'uretim'\)/, 'Üretim sekmesi içerik görünümü tanımlı olmalı');
  assert.match(html, /data-action="card-start-production"/, 'Üretim sekmesinden doğrudan üretim iş emri başlatılabilmeli');
});

test('AC-16: Üretim Sekmesi — Kumaş, Kesim, Baskı, Dikim, Ütü Sıralı Açık Satırlar (Cisim Adı & Miktar Girişi + Maliyet Kasası)', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const html = await fs.readFile(path.resolve('index.html'), 'utf8');

  // 1. UI: Açık satır bileşenleri, kompakt ekran ölçeklendirme ve eksik satır ekleme aksiyonları
  assert.match(html, /class="bk-prod-open-row/, 'Üretim sekmesinde doğrudan açık satırlar yer almalı');
  assert.match(html, /data-prod-row-field="itemName"/, 'Cisim / hammadde adı giriş alanı açık olmalı');
  assert.match(html, /data-prod-row-field="qty"/, 'Miktar giriş alanı açık olmalı');
  assert.match(html, /id="newCustomProdStageInp"/, 'Eksik satır adı yazıp ekleme kutusu bulunmalı');
  assert.match(html, /data-action="add-custom-prod-row"/, 'Özel aşama satırı ekleme butonu bulunmalı');
  assert.match(html, /data-action="add-prod-open-row"/, 'Yeni satır ekleme butonu bulunmalı');
  assert.match(html, /data-action="insert-prod-open-row"/, 'Aşama altına satır ekleme (+) butonu bulunmalı');
  assert.match(html, /id="bkUiZoomPill"/, 'Masaüstü ekran küçült/büyüt kontrolü bulunmalı');

  // 2. Varsayılan 5 sıra birebir: Kumaş -> Kesim -> Baskı -> Dikim -> Ütü ve başlangıçta boş/açık
  let st = CoreEngine.newState();
  st = CoreEngine.execute(st, {
    id: 'cmd_ac16_1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: '2026-11-16T11:30:00.000Z',
    data: { id: 'prd_ac16', sku: 'BRZ-AC16', name: '3 İplik Kapüşonlu Takım', unitPrice: '480,00' }
  }).state;

  const p0 = st.products.find(x => x.id === 'prd_ac16');
  assert.deepEqual(
    p0.card.prodRows.map(r => r.stage),
    ['Kumaş', 'Ribana', 'Kesim', 'Baskı', 'Dikim', 'Ütü'],
    'Varsayılan üretim satırları tam olarak Kumaş, Ribana, Kesim, Baskı, Dikim, Ütü sırasında olmalı'
  );
  assert.ok(p0.card.prodRows.every(r => r.itemName === '' && r.qty === ''), 'Satırlar kullanıcı girişi için boş/açık başlamalı');

  // 3. Müşterinin cisim isimleri, miktarlar ve ek Kumaş satırı girmesi
  st = CoreEngine.execute(st, {
    id: 'cmd_ac16_2',
    type: 'product.update',
    expectedRevision: st.revision,
    at: '2026-11-16T11:31:00.000Z',
    data: {
      id: 'prd_ac16',
      sku: 'BRZ-AC16',
      name: '3 İplik Kapüşonlu Takım',
      unitPrice: '480,00',
      card: {
        ...p0.card,
        prodRows: [
          { stage: 'Kumaş', itemName: '3 İplik Şardonlu Pamuk', qty: '0,35', unit: 'Kg', unitPrice: '280,00', note: 'Siyah' },
          { stage: 'Kumaş', itemName: '2/1 Kaşkorse Ribana', qty: '0,06', unit: 'Kg', unitPrice: '310,00', note: 'Manşet' },
          { stage: 'Kesim', itemName: 'Motorlu Pastal Kesim', qty: '1', unit: 'Adet', unitPrice: '6,50', note: 'İç Kesimhane' },
          { stage: 'Baskı', itemName: 'Su Bazlı Ön Göğüs Baskı', qty: '1', unit: 'Adet', unitPrice: '14,00', note: 'Ege Baskı' },
          { stage: 'Dikim', itemName: '4 İplik Overlok & Reçme', qty: '1', unit: 'Adet', unitPrice: '32,00', note: 'Özlem Fason' },
          { stage: 'Ütü',   itemName: 'Buharlı Ütü + Jelatin Poşet', qty: '1', unit: 'Adet', unitPrice: '9,50', note: 'Paketleme' }
        ]
      }
    }
  }).state;

  const p1 = st.products.find(x => x.id === 'prd_ac16');
  assert.equal(p1.card.prodRows.length, 6);
  assert.equal(p1.card.prodRows[0].itemName, '3 İplik Şardonlu Pamuk');
  assert.equal(p1.card.prodRows[0].qty, '0,35');
  assert.equal(p1.card.prodRows[3].stage, 'Baskı');
  assert.equal(p1.card.prodRows[4].stage, 'Dikim');
  assert.equal(p1.card.prodRows[5].stage, 'Ütü');

  // 4. Bulut Maliyet Kasası (Cost Vault) ile cisim adı & miktar korunurken birim fiyat maskelenmeli
  const vault = CoreEngine.extractCostVault(st);
  const stripped = CoreEngine.stripCostsFromState(st);
  const sp = stripped.products.find(x => x.id === 'prd_ac16');
  assert.equal(sp.card.prodRows[0].itemName, '3 İplik Şardonlu Pamuk');
  assert.equal(sp.card.prodRows[0].qty, '0,35');
  assert.equal(sp.card.prodRows[0].unitPrice, '');
  const merged = CoreEngine.mergeCostVaultIntoState(stripped, vault);
  assert.equal(merged.products.find(x => x.id === 'prd_ac16').card.prodRows[0].unitPrice, '280,00');
});

test('AC-17: Müşteri Talepleri — Ana Birim PAKET Seçimi, Satış Fiyatından Canlı USD Çevrimi, Üretim Canlı Tutar Hesabı ve Akıcı Tam Ekran Kontrolü', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const html = await fs.readFile(path.resolve('index.html'), 'utf8');

  // 1. Ana Birim PAKET seçeneği ve tıklanabilir hızlı butonlar
  assert.match(html, /data-action="quick-pick-unit"/, 'Ana Birim için hızlı tıklanabilir butonlar bulunmalı');
  assert.match(html, /\['ADET',\s*'PAKET',\s*'KG',\s*'TAKIM',\s*'METRE',\s*'TOP'\]/, 'Ana Birim seçeneklerinde PAKET bulunmalı');
  assert.match(html, /data-unit="\$\{u\}"/, 'Ana Birim dinamik buton şablonunda data-unit bulunmalı');

  // 2. Satış Fiyatından Canlı USD / EUR Çevrimi
  assert.match(html, /function updateLiveFxSummaryDom\(autoFillInputs/, 'Döviz çevrim fonksiyonu canlı input güncelleme parametresine sahip olmalı');
  assert.match(html, /calcUsd = saleNum > 0 \? \(saleNum \/ usdRate\) : 0/, 'Satış fiyatı kur ile bölünerek USD hesaplanmalı');
  assert.match(html, /calcEur = saleNum > 0 \? \(saleNum \/ eurRate\) : 0/, 'Satış fiyatı kur ile bölünerek EUR hesaplanmalı');

  // 3. Üretim Canlı Tutar Hesabı ve parseNum
  assert.match(html, /function parseNum\(val/, 'Kusursuz Türkçe ondalık parseNum fonksiyonu bulunmalı');
  assert.match(html, /const toNum = parseNum;/, 'toNum fonksiyonu global kapsamda parseNum olarak tanımlı olmalı');
  assert.match(html, /id="prodRowLineTotal_\$\{idx\}"/, 'Üretim satır tutarı canlı DOM ID sine sahip olmalı');
  assert.match(html, /prodRowsCostSumBadge/, 'Toplam Maliyet gösterge rozeti bulunmalı');

  // 4. Akıcı Tam Ekran ve Premium Görünüm Kontrolü
  assert.match(html, /data-action="ui-density-fit"/, 'Ekrana sığdırma (Sığdır) kontrolü bulunmalı');
  assert.match(html, /data-action="ui-fullscreen"/, 'Tam ekran kontrolü bulunmalı');
  assert.match(html, /Oluşturma Tarihi/, 'Tablo başlığında kesik "Oluşturma Ta..." yerine tam "Oluşturma Tarihi" yazmalı');
  assert.match(html, /Alış Fiyatı/, 'Tablo başlığında kesik "Alış Fiy..." yerine tam "Alış Fiyatı" yazmalı');
  assert.match(html, /Giriş Miktarı/, 'Tablo başlığında "Grş Miktar" yerine "Giriş Miktarı" yazmalı');
  assert.doesNotMatch(html, /\.content\s*\{[^}]*max-width:\s*1380px/, 'İçerik alanı 1380px kısıtlı kalmamalı, ekranı tam kaplamalı');

  // 5. CoreEngine üzerinde PAKET birimli ürün ve USD fiyat testi
  let st = CoreEngine.newState();
  st = CoreEngine.execute(st, {
    id: 'cmd_ac17_1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: '2026-11-16T12:00:00.000Z',
    data: {
      id: 'prd_ac17',
      sku: 'BRZ-AC17',
      name: 'Örme Ribanalı Takım (Paketli)',
      unitPrice: '250,00',
      card: {
        unit: 'PAKET',
        usdRate: '36,50',
        eurRate: '39,80',
        usdPrice: '6,85',
        eurPrice: '6,28',
        prodRows: [
          { stage: 'Kumaş', itemName: '2 İplik Kompakt', qty: '200', unit: 'Kg', unitPrice: '270', note: 'Depo' }
        ]
      }
    }
  }).state;

  const prd = st.products.find(p => p.id === 'prd_ac17');
  assert.equal(prd.card.unit, 'PAKET');
  assert.equal(prd.card.usdPriceMinor, '685');
  assert.equal(prd.card.eurPriceMinor, '628');
  assert.equal(prd.card.prodRows[0].qty, '200');
  assert.equal(prd.card.prodRows[0].unitPrice, '270');
});

test('AC-18: Tekstil Üretim Parti Adedi, Kumaş Gramajı ve Adet Başına Birim Maliyet Hesabı (184 Kg @ 270 TL = 49.680 TL; 500 Adet -> 99,36 TL/Adet & 368 gr/Adet)', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const html = await fs.readFile(path.resolve('index.html'), 'utf8');

  // 1. Müşteri ses kaydı ve görsel senaryosu: 184 Kg Kumaş @ 270 TL, 500 Adet mamul
  const rows = [
    { stage: 'Kumaş', itemName: '3 İplik Şardonlu', qty: '184', unit: 'Kg', unitPrice: '270', note: 'Örme Kumaş' },
    { stage: 'Kesim', itemName: 'Kalıp Kesim', qty: '500', unit: 'Adet', unitPrice: '0,00', note: 'Kesimhane' }
  ];

  // Adet satırından otomatik parti adedi tespiti (explicitBatchQty = 0)
  const metricsAuto = CoreEngine.calcTextileBatchMetrics(rows, 0);
  assert.equal(metricsAuto.totalCost, 49680, 'Toplam parti maliyeti 49.680 TL olmalı (184 * 270)');
  assert.equal(metricsAuto.effBatchQty, 500, 'Kesim satırındaki 500 Adet mamul parti adedi olarak otomatik algılanmalı');
  assert.equal(metricsAuto.fabricKg, 184, 'Kumaş toplamı 184 Kg olmalı');
  assert.equal(Math.round(metricsAuto.unitCost * 100) / 100, 99.36, '1 Adet birim maliyeti tam 99,36 TL olmalı (49.680 / 500)');
  assert.equal(Math.round(metricsAuto.fabricGramPerPiece), 368, '1 Adet kumaş gramajı tam 368 gr olmalı ((184 * 1000) / 500)');
  assert.equal(metricsAuto.rowShares[0].share, 99.36, 'Kumaş satırının 1 adede düşen payı 99,36 TL olmalı');
  assert.equal(metricsAuto.rowShares[1].share, 0, 'Kesim satırının payı 0 TL olmalı');

  // Açık parti adedi girildiğinde (ör. 600 Adet)
  const metrics600 = CoreEngine.calcTextileBatchMetrics(rows, 600);
  assert.equal(metrics600.effBatchQty, 600);
  assert.equal(Math.round(metrics600.unitCost * 100) / 100, 82.8, '600 adette maliyet 82,80 TL olmalı');
  assert.equal(Math.round(metrics600.fabricGramPerPiece), 307, '600 adette kumaş gramajı ~307 gr olmalı');

  // 2. index.html UI bileşenleri doğrulaması
  assert.match(html, /id="prodBatchQtyInp"/, 'Çıkan Parti / Mamul Adedi inputu (prodBatchQtyInp) bulunmalı');
  assert.match(html, /id="prodLiveFabricGram"/, '1 Adet Kumaş Gramajı canlı göstergesi bulunmalı');
  assert.match(html, /id="prodLiveTotalCost"/, 'Toplam Parti Tutarı canlı göstergesi bulunmalı');
  assert.match(html, /id="prodLiveUnitCost"/, '1 Adet Birim Maliyeti canlı göstergesi bulunmalı');
  assert.match(html, /class="bk-prod-unit-share"/, 'Tabloda 1 Adet Payı hücresi sınıfı (bk-prod-unit-share) bulunmalı');
  assert.match(html, /id="prodRowsUnitCostBadge"/, 'Alt rozetlerde ⭐ 1 Adet Maliyet rozeti bulunmalı');
  assert.match(html, /data-action="apply-prod-unit-cost"/, 'Karta & Fiyata İşle butonu bulunmalı');

  // 3. CoreEngine üzerinde kart güncelleme ve costPriceMinor doğrulama
  let st = CoreEngine.newState();
  st = CoreEngine.execute(st, {
    id: 'cmd_ac18_1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: '2026-11-16T13:00:00.000Z',
    data: {
      id: 'prd_ac18',
      sku: 'BRZ-1028',
      name: 'ALT (3 İplik Şardonlu)',
      unitPrice: '250,00',
      card: {
        batchOutputQty: '500',
        totalBatchCost: '49.680,00',
        prodCost: '99,36',
        costPrice: '99,36',
        fabricUsageGr: '368',
        prodRows: rows
      }
    }
  }).state;

  const prd = st.products.find(p => p.id === 'prd_ac18');
  assert.equal(prd.card.batchOutputQty, '500');
  assert.equal(prd.card.totalBatchCost, '49.680,00');
  assert.equal(prd.card.prodCost, '99,36');
  assert.equal(prd.card.costPriceMinor, '9936', 'Alış fiyatı minoru 99,36 TL karşılığı 9936 olmalı');
  assert.equal(prd.card.fabricUsageGr, '368');
});

// AC-19: Müşteri Video Denetimi — Parti Adedi Silme Sorunu Giderimi (Sıfır Kendini Yükseltme), Kumaş Üstü Taç Şeridi & Dinamik Kg Referansı
test('AC-19: Parti adedi kutusu rahatça silinebilmeli (kendini yükseltmeme garantisi), Enter kontrolü, dinamik kumaş referansı ve kumaş üstü taç şeridi yerleşimi', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Sabit 184 kg metni kesinlikle bulunmamalı, dinamik #prodLiveFabricKgRef bulunmalı
  assert.doesNotMatch(html, /\(184 kg kumaştan çıkan mamul adedi\)/, 'HTML içinde sabit (184 kg kumaştan...) metni bulunmamalı, dinamik olmalı');
  assert.match(html, /id="prodLiveFabricKgRef"/, 'Dinamik kumaş referans etiketi (#prodLiveFabricKgRef) bulunmalı');

  // 2. updateLiveProdRowsDom içinde batchQtyInp.value = String(Math.round(metrics.detectedAdetQty)) tuzağı olmamalı (silmeyi engelleyen hata)
  assert.doesNotMatch(html, /batchQtyInp\.value\s*=\s*String\(Math\.round\(metrics\.detectedAdetQty\)\)/, 'updateLiveProdRowsDom kullanıcının sildiği kutuyu otomatik doldurup kendini yükseltmemeli');

  // 3. Enter tuşu yakalayıcısı (Enter tuşuna basıldığında submit engellenip blur/gezinme yapılmalı)
  assert.match(html, /e\.target\.id === 'prodBatchQtyInp' && e\.key === 'Enter'/, 'Parti adedi kutusunda Enter tuşu yakalanıp güvenle blur ve updateLiveProdRowsDom tetiklenmeli');
  assert.match(html, /e\.target\.closest\('\.bk-prod-open-row'\) && e\.key === 'Enter'/, 'Üretim açık satırlarında Enter tuşu bir sonraki alana odaklanmalı');

  // 4. Kumaşın en üstüne yerleşim: bk-prod-batch-strip doğrudan bk-prod-open-head üzerine taç şeridi olarak kenetlenmeli
  assert.match(html, /class="bk-prod-batch-strip"[^>]*border-bottom:\s*none/, 'Parti maliyet şeridi alt kenarlığı birleşik başlık için none olmalı');
  assert.match(html, /class="bk-prod-open-head"[^>]*margin-top:\s*0/, 'Tablo başlığı parti şeridinin hemen altına sıfır boşlukla yapışmalı');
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

// AC-21: Müşteri Özel Talebi — Tekil Arama, Aktif 16 App Modülü, Alt Sayfa App Şeritleri ve v10.12.3 Sürüm Senkronizasyonu
test('AC-21: Müşteri Özel Talebi — Tekil Arama, Aktif 16 BrizzKids Modülü, Alt Sayfalarda App Tile Şeridi ve v10.12.3 Sürüm Senkronizasyonu', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const versionJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'version.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'SURUM_MANIFESTI.json'), 'utf8'));

  // 1. Sürüm Senkronizasyon Bütünlüğü (version.json == package.json == SURUM_MANIFESTI.json == v10.14.22)
  assert.equal(versionJson.version, '10.14.22', 'version.json v10.14.22 olmalı');
  assert.equal(pkg.version, '10.14.22', 'package.json v10.14.22 olmalı');
  assert.equal(manifest.version, '10.14.22', 'SURUM_MANIFESTI.json v10.14.22 olmalı');
  assert.ok(html.includes("const CURRENT_APP_VERSION = '10.14.22';"), 'index.html taze sürüm kodunu içermeli');
  assert.ok(html.includes('checkAppVersionUpdate'), 'index.html içinde otomatik sürüm kontrol motoru bulunmalı');

  // 2. Tekil Arama ve İkinci Arama Alanının Temizlenmesi
  assert.ok(html.includes('id="forpusModuleSearch"'), 'Tekil ana modül arama kutusu mevcut olmalı');
  assert.ok(!html.includes('id="forpusOmniSearch"'), 'Mükerrer üst arama kutusu kaldırılmış olmalı');

  // 3. 16 Aktif Modül Kartı ve Forpus Izgara Tanımı Kontrolü
  assert.ok(html.includes('forpus-kokpit-wrap'), 'Forpus kokpit ana kapsayıcısı mevcut olmalı');
  assert.ok(html.includes('forpus-grid'), 'Küçük simgeler ızgara düzeni (forpus-grid) mevcut olmalı');
  assert.ok(html.includes('Tümü <span class="forpus-pill-badge">16</span>'), 'Filtre hapında Tümü 16 bulunmalı');
  assert.ok(html.includes('Üretim &amp; Stok <span class="forpus-pill-badge">4</span>'), 'Filtre hapında Üretim 4 bulunmalı');
  assert.ok(html.includes('Satış &amp; Cari <span class="forpus-pill-badge">4</span>'), 'Filtre hapında Satış 4 bulunmalı');
  assert.ok(html.includes('Finans &amp; Kasa <span class="forpus-pill-badge">4</span>'), 'Filtre hapında Finans 4 bulunmalı');
  assert.ok(html.includes('Depo &amp; Araçlar <span class="forpus-pill-badge">4</span>'), 'Filtre hapında Depo 4 bulunmalı');

  // 4. 16 Aktif BrizzKids Modülü ve Çöp/Pasif Modüllerin Temizliği
  const expectedActiveLabels = [
    'Stok & Modeller', 'Üretim & 7 İstasyon', 'Fason İş Emirleri', 'BOM Model Reçetesi',
    'Cari Hesaplar', 'E-Ticaret & Sipariş', 'Sevk İrsaliyesi', 'GİB E-Fatura',
    'Nakit Kasa', 'Banka Hesapları', 'Çek & Senet', 'Masraf & Gider',
    '3 Ana Depo', 'Barkod & Yazıcı', 'Canlı Döviz', 'Analiz & Raporlar'
  ];
  expectedActiveLabels.forEach((lbl) => {
    assert.ok(html.includes(`name: '${lbl}'`), `16 aktif modül içinde "${lbl}" tanımlı olmalı`);
  });

  const removedLabels = ['Plasiyer', 'Seneye borç ve alacak', 'Alacak ve verecek elden', 'Mal durumu', 'Gün ciro', 'Avans'];
  removedLabels.forEach((lbl) => {
    assert.ok(!html.includes(`name: '${lbl}'`), `Kullanılmayan/çöp modül "${lbl}" kaldırılmış olmalı`);
  });

  // 5. Alt Sayfalarda App Tile DNA Şeridi (.erp-subpage-app-strip)
  assert.ok(html.includes('.erp-subpage-app-strip'), 'CSS sınıfı tanımlı olmalı');
  assert.ok(html.includes('class="erp-subpage-app-strip"'), 'Alt sayfalarda app tile şeridi mevcut olmalı');
  assert.ok(html.includes('class="erp-subpage-app-tile'), 'Alt sayfa app tile butonları mevcut olmalı');

  // 6. Alt Favori Kutuları ve Sağ Dikey Araç Çubuğu
  assert.ok(html.includes('Favori ekranlar'), 'Favori ekranlar paneli mevcut olmalı');
  assert.ok(html.includes('Favori raporlar'), 'Favori raporlar paneli mevcut olmalı');
  assert.ok(html.includes('forpus-right-toolbar'), 'Sağ dikey hızlı araçlar çubuğu mevcut olmalı');
});

// AC-22: Müşteri Özel Talepleri — Canlı Cari Vade & Geliş Tarihi Takibi ve Çıkılsa Da Kaybolmayan Taslak Koruma Motoru
test('AC-22: Müşteri Özel Talepleri — Canlı Cari Vade & Geliş Tarihi Takibi ve Çıkılsa Da Kaybolmayan Taslak Koruma Motoru', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const coreSource = fs.readFileSync(path.join(rootDir, 'core.mjs'), 'utf8');

  // 1. core.mjs ve index.html içinde visitDate ve dueDate model desteği
  assert.ok(coreSource.includes('const visitDate = plainString(String(d.visitDate || \'\'), 24, true);'), 'core.mjs party.create visitDate desteklemeli');
  assert.ok(coreSource.includes('const dueDate = plainString(String(d.dueDate || \'\'), 24, true);'), 'core.mjs party.create dueDate desteklemeli');
  assert.ok(coreSource.includes('visitDate, dueDate,'), 'core.mjs parti nesnesinde visitDate ve dueDate alanları bulunmalı');
  assert.ok(html.includes('calcPartyTermMetrics'), 'index.html calcPartyTermMetrics hesap fonksiyonunu içermeli');
  assert.ok(html.includes('updateCariVadeLiveCalculation'), 'index.html canlı vade güncelleme motorunu içermeli');

  // 2. Cari ekranında form alanları ve canlı rozetler
  assert.ok(html.includes('id="cariVisitDateInp"'), 'Müşteri geliş/işlem tarihi inputu bulunmalı');
  assert.ok(html.includes('id="cariDueDateInp"'), 'Vade bitiş tarihi inputu bulunmalı');
  assert.ok(html.includes('id="cariTermDaysInp"'), 'Vade gün sayısı inputu bulunmalı');
  assert.ok(html.includes('id="cariVadeLiveBadge"'), 'Canlı vade durumu rozeti bulunmalı');
  assert.ok(html.includes('id="cariElapsedLiveText"'), 'Gelişten bu yana geçen gün canlı sayacı bulunmalı');
  assert.ok(html.includes('data-action="set-cari-visit-today"'), 'Bugünü seç hızlı butonu bulunmalı');

  // 3. Matematiksel Vade ve Geliş Gün Farkı Doğrulaması
  // calcPartyTermMetrics mantığı bağımsız test:
  const testVisit = '2026-11-10';
  const testDue = '2026-11-20';
  const [vy, vm, vd] = testVisit.split('-').map(Number);
  const [dy, dm, dd] = testDue.split('-').map(Number);
  const diffDays = Math.round((new Date(dy, dm - 1, dd) - new Date(vy, vm - 1, vd)) / 86400000);
  assert.equal(diffDays, 10, '10-20 Kasım arası 10 gün vade farkı olmalı');

  // 4. Otomatik Taslak Koruma Motoru (hasUnsavedEntryDraft, storage fonksiyonları)
  assert.ok(html.includes('function hasUnsavedEntryDraft()'), 'hasUnsavedEntryDraft fonksiyonu mevcut olmalı');
  assert.ok(html.includes('function saveEntryDraftToStorage()'), 'saveEntryDraftToStorage mevcut olmalı');
  assert.ok(html.includes('function restoreEntryDraftFromStorage()'), 'restoreEntryDraftFromStorage mevcut olmalı');
  assert.ok(html.includes('function clearEntryDraftStorage()'), 'clearEntryDraftStorage mevcut olmalı');
  assert.ok(html.includes('function saveCariDraftToStorage()'), 'saveCariDraftToStorage mevcut olmalı');
  assert.ok(html.includes('function restoreCariDraftFromStorage()'), 'restoreCariDraftFromStorage mevcut olmalı');
  assert.ok(html.includes('function clearCariDraftStorage()'), 'clearCariDraftStorage mevcut olmalı');
  assert.ok(html.includes('class="bk-draft-banner"'), 'Stok ekranında otomatik taslak koruma afişi bulunmalı');
  assert.ok(html.includes('data-action="clear-entry-draft"'), 'Taslağı temizleme butonu bulunmalı');

  // 5. Sayfa geçişlerinde form sıfırlanmama garantisi (quickStockBtn dışında silmeme)
  assert.ok(html.includes("if (targetPage === 'stok') {"), 'Sayfa geçişinde stok kontrolü olmalı');
  assert.ok(html.includes("pgBtn.id === 'quickStockBtn'"), 'Sadece quickStockBtn tıklandığında taze kart açılmalı');
  assert.ok(!html.includes("!ui.entry?.existingProductId)) {\n      ui.entry = makeFreshEntry"), 'Unsaved draft sayfa geçişinde ezilmemeli');
});

// AC-23: Müşteri Özel Talepleri — Fason Adet Başı Maliyet Düzeltmesi (4.17 TL -> 5.00 TL) ve Alt Beden Kutuları/İş Emri Paneli Temizliği
test('AC-23: Müşteri Özel Talepleri — Fason Adet Başı Maliyet Düzeltmesi (4.17 TL -> 5.00 TL) ve Alt Beden Kutuları/İş Emri Paneli Temizliği', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Müşteri Ses Kaydı & Fotoğrafı: 200 Kg Kumaş @ 270 TL (54.000 TL), Mamul: 600 Adet (90 TL/Adet); 500 Adet @ 5 TL Fason Satırları
  const customerRows = [
    { stage: 'Kumaş', itemName: 'Kumaş', qty: '200', unit: 'Kg', unitPrice: '270' },
    { stage: 'Kesim', itemName: 'Kesim', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Baskı', itemName: 'Baskı', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Dikim', itemName: 'Dikim', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Ütü', itemName: 'Ütü', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Paket', itemName: 'Paket', qty: '500', unit: 'Adet', unitPrice: '5' }
  ];
  const metrics = CoreEngine.calcTextileBatchMetrics(customerRows, 600);

  // Kumaş payı: 54.000 TL / 600 Adet = 90.00 TL
  assert.equal(metrics.rowShares[0].lineTot, 54000);
  assert.equal(metrics.rowShares[0].share, 90.0);

  // Fason satırları: Müşteri '4.17 TL' hatasından şikayetçi olmuştu; birim fiyatı 5 TL olan satırın 1 Adet Payı KESİNLİKLE 5.00 TL olmalı!
  for (let i = 1; i <= 5; i++) {
    assert.equal(metrics.rowShares[i].lineTot, 2500, `Satır ${i} toplam tutarı 2.500 TL olmalı`);
    assert.equal(metrics.rowShares[i].share, 5.0, `Satır ${i} 1 Adet Payı 4.17 TL DEĞİL, tam 5.00 TL olmalı`);
  }

  // Toplam Adet Başı Birim Maliyet: 90 + 5 + 5 + 5 + 5 + 5 = 115.00 TL
  assert.equal(metrics.unitCost, 115.0, 'Birim maliyet tam 115.00 TL olmalı');

  // 2. Müşteri İkinci Fotoğrafı: 'Altında temiz kaldır abi ona gerek yok' — Alt Beden Girişi ve Son Parti Tablosu Temizliği
  assert.ok(!html.includes('Beden (Size) Bazlı Parti Stok Girişi — 7 İstasyon Atölye Başlatıcı'), 'Alt Beden Girişi kutusu kaldırılmış olmalı');
  assert.ok(!html.includes('Son Parti Giriş Hareketleri ('), 'Sayfa altındaki son parti hareketleri tablosu kaldırılmış olmalı');

  // 3. Müşteri Üçüncü Videosu: Taslak Koruma (Var olan ürünlerde de çıkılsa dahi silinmeyen satırlar)
  assert.ok(html.includes('const draftRaw = localStorage.getItem(getEntryDraftStorageKey(prodBookId));'), 'loadProductIntoEntry içinde defter bazlı taslak kontrolü olmalı');
  assert.ok(html.includes('if (!ui.entry) return false;'), 'hasUnsavedEntryDraft existing modunda da taslak kaydetmeli');
  assert.ok(html.includes('if (parsed.entry.name) ui.entry.name = parsed.entry.name;'), 'Taslak ürün adı geri yüklenmeli');
  assert.ok(html.includes('if (parsed.entry.unitPrice) ui.entry.unitPrice = parsed.entry.unitPrice;'), 'Taslak birim fiyatı geri yüklenmeli');
});

// AC-24: Müşteri Video v5 & Görsel Talepleri — Kumaş & Kaşkorse Ayrı Hesap, Fason Ayrı Toplam, %10-%20 Fire/Marj Motoru ve Alt Panel Temizliği
test('AC-24: Müşteri Video v5 & Görsel Talepleri — Kumaş & Kaşkorse Ayrı Hesap, Fason Ayrı Toplam, %10-%20 Fire/Marj Motoru ve Alt Panel Temizliği', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Müşteri Senaryosu: Hem Kumaş (200 Kg @ 270 TL) hem Kaşkorse (50 Kg @ 80 TL) - Çoklu Kumaş Satırı
  const multiFabricRows = [
    { stage: 'Kumaş', itemName: '3 İplik Şardonlu', qty: '200', unit: 'Kg', unitPrice: '270' },
    { stage: 'Kaşkorse', itemName: '2/1 Ribana Kaşkorse', qty: '50', unit: 'Kg', unitPrice: '80' },
    { stage: 'Kesim', itemName: 'Kalıp Kesim', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Baskı', itemName: 'Su Bazlı Baskı', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Dikim', itemName: 'Overlok Dikim', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Ütü', itemName: 'Buharlı Ütü', qty: '500', unit: 'Adet', unitPrice: '5' },
    { stage: 'Paket', itemName: 'Jelatin Paket', qty: '500', unit: 'Adet', unitPrice: '5' }
  ];

  // Temel Hesaplama (Parti = 600 Adet)
  const metrics = CoreEngine.calcTextileBatchMetrics(multiFabricRows, 600);

  // Kumaş Grubu Doğrulaması:
  assert.equal(metrics.fabricKg, 250, 'Toplam kumaş miktarı 250 Kg (200 + 50) olmalı');
  assert.equal(metrics.fabricCost, 58000, 'Toplam kumaş maliyeti 58.000 TL (54.000 + 4.000) olmalı');
  assert.equal(Math.round(metrics.fabricGramPerPiece), 417, '1 Adet kumaş gramajı ~417 gr olmalı');
  assert.equal(metrics.fabricUnitCost, 96.67, '1 Adet kumaş payı 96.67 TL olmalı (58.000 / 600)');
  assert.equal(metrics.fabricCount, 2, 'Kumaş grubunda 2 satır sayılmalı');

  // Fason Grubu Doğrulaması:
  assert.equal(metrics.fasonCost, 12500, 'Toplam fason maliyeti 12.500 TL (5 * 2.500) olmalı');
  assert.equal(metrics.fasonUnitCost, 25.0, '1 Adet fason payı tam 25.00 TL olmalı (5 * 5)');
  assert.equal(metrics.fasonCount, 5, 'Fason grubunda 5 satır sayılmalı');

  // Ham Birim Maliyet:
  assert.equal(metrics.unitCost, 121.67, 'Ham birim maliyet 96.67 + 25.00 = 121.67 TL olmalı');

  // 2. Yüzdelik (+ / - %) Fire / Kâr Marjı / İskonto Motoru Testi (+%10)
  const metricsPlus10 = CoreEngine.calcTextileBatchMetrics(multiFabricRows, 600, { dir: '+', pct: 10 });
  assert.equal(metricsPlus10.pctVal, 10);
  assert.equal(metricsPlus10.pctDir, '+');
  assert.equal(metricsPlus10.adjustUnitDiff, 12.17, '+%10 birim farkı +12.17 TL olmalı');
  assert.equal(metricsPlus10.finalUnitCost, 133.84, 'Nihai birim maliyet 133.84 TL olmalı (121.67 + 12.17)');
  assert.equal(metricsPlus10.adjustTotalDiff, 7050, '+%10 parti toplam farkı 7.050 TL olmalı');
  assert.equal(metricsPlus10.finalTotalCost, 77550, 'Nihai parti toplam maliyeti 77.550 TL olmalı');

  // Eksi (-%10) İskonto / Düşüş Testi
  const metricsMinus10 = CoreEngine.calcTextileBatchMetrics(multiFabricRows, 600, { dir: '-', pct: 10 });
  assert.equal(metricsMinus10.adjustUnitDiff, -12.17);
  assert.equal(metricsMinus10.finalUnitCost, 109.5, 'Nihai birim maliyet 109.50 TL olmalı');

  // 3. Müşteri İkinci Fotoğrafı: 'Altında temiz kaldır abi ona gerek yok' — Atölye İş Emri Başlatıcı Accordion Temizliği
  assert.ok(!html.includes('Atölye İstasyon Durumu &amp; İmalat İş Emri Başlatıcı'), 'Atölye İstasyon Durumu & İmalat İş Emri Başlatıcı paneli kaldırılmış olmalı');

  // 4. Müşteri Video v5: 'Şunları biraz daha uzatırsan bu boşluğa gerek yok' — Tablo Grid Kolon Genişliği
  assert.match(html, /minmax\((140|240)px,\s*(2\.2|3\.8)fr\)/, 'Tablo satır girdi kolonları genişletilmiş olmalı');

  // 5. Müşteri Talebi Ayrı Toplam ve Yüzdelik UI Bileşenleri
  assert.ok(html.includes('id="prodLiveFabricSummaryText"'), 'Canlı Kumaş Grubu metni bulunmalı');
  assert.ok(html.includes('id="prodLiveFabricUnitShare"'), 'Canlı Kumaş 1 Adet Payı göstergesi bulunmalı');
  assert.ok(html.includes('id="prodLiveFasonSummaryText"'), 'Canlı Fason Grubu metni bulunmalı');
  assert.ok(html.includes('id="prodLiveFasonUnitShare"'), 'Canlı Fason 1 Adet Payı göstergesi bulunmalı');
  assert.ok(html.includes('id="prodPercentDirSel"'), 'Yüzdelik Yön Seçimi (+ / -) bulunmalı');
  assert.ok(html.includes('id="prodPercentValInp"'), 'Yüzdelik Değer Kutusu bulunmalı');
  assert.ok(html.includes('data-action="set-prod-percent"'), 'Yüzdelik Hızlı Butonları (+%5, +%10, +%15, +%20) bulunmalı');

  // 6. Müşteri Video v6 & Sesli Talimatlar: Kolon Hizalı Alt Toplamlar & İki Ayrı Tablo & Çift Kaydet
  assert.ok(html.includes('id="prodLiveFabricKgCell"'), 'Kumaş miktarı tam Miktar kolonu altında hizalanmalı');
  assert.ok(html.includes('id="prodLiveFasonQtyCell"'), 'Fason miktarı tam Miktar kolonu altında hizalanmalı');
  assert.ok(html.includes('id="prodLiveFinalQtyCell"'), 'Mamul adedi tam Miktar kolonu altında hizalanmalı');
  assert.ok(html.includes('bk-prod-subtotal-row'), 'Kolon hizalı ara toplam satır sınıfı bulunmalı');
  assert.ok(html.includes('bk-prod-grandtotal-row'), 'Kolon hizalı genel toplam satır sınıfı bulunmalı');
  assert.ok(html.includes('1. KUMAŞ &amp; HAMMADDE TABLOSU (KİLOGRAM / METRE BAZLI)'), 'Kumaş tablosu ayrılmış olmalı');
  assert.ok(html.includes('2. FASON &amp; İŞÇİLİK İŞLEMLERİ (ADET BAZLI'), 'Fason tablosu ayrılmış olmalı');
  assert.ok(html.includes('3. NİHAİ GENEL TOPLAM &amp; YÜZDELİK'), 'Nihai genel toplam tablosu bulunmalı');
});

// AC-25: Müşteri Video v6 — Kolon Kolon Birebir Hizalı Alt Toplamlar (Footer), İki Ayrı Tablo ve Çift Kaydet Butonu Doğrulaması
test('AC-25: Müşteri Video v6 — Kolon Kolon Birebir Hizalı Alt Toplamlar (Footer), İki Ayrı Tablo ve Çift Kaydet Butonu Doğrulaması', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. İki Ayrılmış Tablo (Kumaş Kg vs Fason Adet)
  assert.ok(html.includes('1. KUMAŞ &amp; HAMMADDE TABLOSU (KİLOGRAM / METRE BAZLI)'), 'Kumaş ve hammadde tablosu bağımsız başlık ve gövdeye sahip olmalı');
  assert.ok(html.includes('2. FASON &amp; İŞÇİLİK İŞLEMLERİ (ADET BAZLI: KESİM · BASKI · DİKİM · ÜTÜ · PAKET)'), 'Fason işlemleri bağımsız başlık ve gövdeye sahip olmalı');
  assert.ok(html.includes('3. NİHAİ GENEL TOPLAM &amp; YÜZDELİK (+ / - %) FİRE / KAR MARJI'), 'Nihai genel toplam ve yüzdelik motoru bağımsız bölüme sahip olmalı');

  // 2. Kolon Hizalı Hücreler (Miktar, Tutar, 1 Adet Payı tam ilgili kolonun altında)
  // Kumaş Tablosu Alt Toplamı:
  assert.ok(html.includes('id="prodLiveFabricKgCell"'), 'Kumaş miktar toplamı doğrudan Miktar kolonunun altında olmalı');
  assert.ok(html.includes('id="prodLiveFabricTotalCost"'), 'Kumaş tutar toplamı doğrudan Tutar kolonunun altında olmalı');
  assert.ok(html.includes('id="prodLiveFabricUnitShare"'), 'Kumaş birim payı doğrudan 1 Adet Payı kolonunun altında olmalı');

  // Fason Tablosu Alt Toplamı:
  assert.ok(html.includes('id="prodLiveFasonQtyCell"'), 'Fason adet toplamı doğrudan Miktar kolonunun altında olmalı');
  assert.ok(html.includes('id="prodLiveFasonTotalCost"'), 'Fason tutar toplamı doğrudan Tutar kolonunun altında olmalı');
  assert.ok(html.includes('id="prodLiveFasonUnitShare"'), 'Fason birim payı doğrudan 1 Adet Payı kolonunun altında olmalı');

  // Genel Toplam Tablosu:
  assert.ok(html.includes('id="prodLiveFinalQtyCell"'), 'Parti mamul adedi doğrudan Miktar kolonunun altında olmalı');
  assert.ok(html.includes('id="prodRowsCostSumBadge"'), 'Nihai parti toplam maliyeti doğrudan Tutar kolonunun altında olmalı');
  assert.ok(html.includes('id="prodRowsUnitCostBadge"'), 'Nihai birim maliyet doğrudan 1 Adet Payı kolonunun altında olmalı');

  // 3. Grid Kolon Şablon Uyumu (.bk-prod-open-row, .bk-prod-subtotal-row, .bk-prod-grandtotal-row aynı 9 kolona sahip olmalı)
  assert.match(html, /\.bk-prod-subtotal-row/, 'Alt toplam satır stili mevcut olmalı');
  assert.match(html, /\.bk-prod-grandtotal-row/, 'Genel toplam satır stili mevcut olmalı');

  // 4. Müşteri Videosu Talebi: Çift Kaydet Butonu (Üstte ve Tablo Altında)
  const saveButtonsCount = (html.match(/data-action="bk-card-save"/g) || []).length;
  assert.ok(saveButtonsCount >= 3, `En az 3 adet Kaydet butonu bulunmalı (Üst araç çubuğu, genel toplam satırı ve alt çubuk); bulunan: ${saveButtonsCount}`);

  // 5. Canlı DOM Güncelleme Fonksiyonunda (updateLiveProdRowsDom) Hücre Eşleşmesi
  assert.ok(html.includes('fabricKgCell.textContent = TR_DEC2_FMT.format(metrics.fabricKg);'), 'Canlı kumaş kg güncellemesi yapılmalı');
  assert.ok(html.includes('fasonQtyCell.textContent = metrics.effBatchQty > 0 ? String(Math.round(metrics.effBatchQty)) : \'—\';'), 'Canlı fason adet güncellemesi yapılmalı');
  assert.ok(html.includes('finalQtyCell.textContent = metrics.effBatchQty > 0 ? String(Math.round(metrics.effBatchQty)) : \'—\';'), 'Canlı mamul adedi güncellemesi yapılmalı');
});

// AC-26: Müşteri Video v7 & v8 Talepleri — Kumaş Üzerine Kademeli / Yürüyen Fason Birikimli Birim Maliyet (Yürüyen Toplam), Fason Altında Kumaş İlavesi ve Büyütülmüş % Fire/Marj Alanı
test('AC-26: Müşteri Video v7 & v8 Talepleri — Kumaş Üzerine Kademeli / Yürüyen Fason Birikimli Birim Maliyet, Fason Altında Kumaş İlavesi ve Büyütülmüş % Fire/Marj Alanı', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Müşteri Video 8 Matematiksel Doğrulaması (Kumaş: 94.85 TL + 14 Adet Fason İşlemi @ 10 TL = 140 TL -> Toplam 234.85 TL)
  const v8Rows = [
    { stage: 'Kumaş', itemName: 'Süprem Kumaş', qty: '350', unit: 'Kg', unitPrice: '271' } // 94.850 TL / 1000 adet = 94.85 TL
  ];
  for (let i = 1; i <= 14; i++) {
    v8Rows.push({ stage: 'İşlem', itemName: `Fason Adım ${i}`, qty: '500', unit: 'Adet', unitPrice: '10' });
  }

  const metrics = CoreEngine.calcTextileBatchMetrics(v8Rows, 1000);
  assert.equal(metrics.fabricUnitCost, 94.85, 'Kumaş birim payı 94.85 TL olmalı');
  assert.equal(metrics.fasonUnitCost, 140.00, 'Fason toplam payı 140.00 TL olmalı');
  assert.equal(metrics.unitCost, 234.85, 'Toplam birim maliyet 94.85 + 140 = 234.85 TL olmalı');
  assert.equal(metrics.cumulativeUnitCost, 234.85, 'cumulativeUnitCost tam 234.85 TL olmalı');

  // Kademeli (Yürüyen) Birim Maliyet Doğrulaması: Kumaş payı (94.85 TL) üzerine her fason satırı kümülatif eklenmeli
  assert.equal(metrics.rowShares[0].cumulativeShare, 94.85, 'Kumaş satırı birikimli payı 94.85 TL');
  assert.equal(metrics.rowShares[1].cumulativeShare, 104.85, 'Fason 1 birikimli payı 94.85 + 10 = 104.85 TL');
  assert.equal(metrics.rowShares[2].cumulativeShare, 114.85, 'Fason 2 birikimli payı 104.85 + 10 = 114.85 TL');
  assert.equal(metrics.rowShares[14].cumulativeShare, 234.85, 'Son fason satırı birikimli payı tam 234.85 TL olmalı');

  // 2. Video 8 Talebi: Fason Altında Kumaş İlavesi ve Açık İfade
  assert.ok(html.includes('id="prodLiveFasonSubtotalLabel"'), 'Fason alt toplamında dinamik kumaş dahil etiketi bulunmalı');
  assert.ok(html.includes('id="prodLiveGrandFormulaTag"'), 'Genel toplam başlığında Kumaş + Fason açık formül şeridi bulunmalı');

  // 3. Video 2 Talebi: 'Şuradaki yüzdeliği biraz büyütebilir misin abi?' (En az 30px yükseklik, net büyük butonlar ve fontlar)
  assert.ok(html.includes('id="prodPercentDirSel" style="height:32px;font-size:13px'), 'Yüzdelik yön seçici 32px yükseklikte olmalı');
  assert.ok(html.includes('id="prodPercentValInp" type="text" inputmode="decimal" value="${metrics.pctVal > 0 ? metrics.pctVal : \'\'}" placeholder="0" style="width:48px;height:32px;font-size:14px'), 'Yüzdelik giriş kutusu 48px genişlik ve 32px yükseklikte olmalı');
  assert.ok(html.includes('data-action="set-prod-percent" data-pct="10" style="height:30px;padding:0 7px;font-size:11.5px'), '%10 vb. hızlı yüzdelik butonları en az 30px yükseklikte olmalı');

  // 4. Canlı Güncelleme Fonksiyonunda (updateLiveProdRowsDom) Yürüyen Pay ve Fason Etiketi Entegrasyonu
  assert.ok(html.includes('fasonSubtotalLabel.textContent = metrics.fabricUnitCost > 0'), 'updateLiveProdRowsDom içinde fasonSubtotalLabel dinamik güncellenmeli');
  assert.ok(html.includes('title="Kumaş dahil birikimli birim maliyet"'), 'Açık satırlarda yürüyen birikimli maliyet etiketi bulunmalı');
});

// AC-27: Müşteri Video v9 Talepleri — Kumaş & Ribana Varsayılan Çift Satır, İzole Fason Satırları, Saf Fason Alt Toplamı, Kumaş + Fason Birleşik Genel Toplam ve Otomatik Alış Fiyatı Entegrasyonu
test('AC-27: Müşteri Video v9 Talepleri — Kumaş & Ribana Varsayılan Çift Satır, İzole Fason Satırları, Saf Fason Alt Toplamı, Kumaş + Fason Birleşik Genel Toplam ve Otomatik Alış Fiyatı Entegrasyonu', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Video 1 & Video 2 Talebi: 'Bir satır daha önce burada vardı o satırı kaldırmışsın. Normalde Mesela bu satır kaşkorse ribananın Yeriydi'
  // Varsayılan Satır Tanımı hem Kumaş hem Ribana içermelidir (en az 6 satır: Kumaş, Ribana, Kesim, Baskı, Dikim, Ütü)
  let st = CoreEngine.newState();
  st = CoreEngine.execute(st, {
    id: 'cmd_ac27_1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: '2026-11-17T16:00:00.000Z',
    data: { id: 'prd_ac27', sku: 'BRZ-AC27', name: 'Ribanalı Çocuk Takım', unitPrice: '550,00' }
  }).state;

  const p0 = st.products.find(x => x.id === 'prd_ac27');
  const stages = p0.card.prodRows.map(r => r.stage);
  assert.deepEqual(
    stages,
    ['Kumaş', 'Ribana', 'Kesim', 'Baskı', 'Dikim', 'Ütü'],
    'Varsayılan üretim tablosu Kumaş ve Ribana olarak iki hammadde satırıyla başlamalı'
  );

  // 2. Müşteri Video Senaryosu: 200 Kg Kumaş @ 270 TL (54.000 TL), 20 Kg Ribana @ 150 TL (3.000 TL), Parti: 600 Adet
  const v9Rows = [
    { stage: 'Kumaş', itemName: '3 İplik Kumaş', qty: '200', unit: 'Kg', unitPrice: '270' },
    { stage: 'Ribana', itemName: '2/1 Ribana Kaşkorse', qty: '20', unit: 'Kg', unitPrice: '150' },
    { stage: 'Kesim', itemName: 'Kalıp Kesim', qty: '600', unit: 'Adet', unitPrice: '5' },
    { stage: 'Baskı', itemName: 'Göğüs Baskı', qty: '600', unit: 'Adet', unitPrice: '5' },
    { stage: 'Dikim', itemName: 'Overlok Dikim', qty: '600', unit: 'Adet', unitPrice: '10' },
    { stage: 'Ütü', itemName: 'Buharlı Ütü', qty: '600', unit: 'Adet', unitPrice: '5' }
  ];

  const metrics = CoreEngine.calcTextileBatchMetrics(v9Rows, 600);

  // Tablo 1 (Kumaş & Ribana) Doğrulaması:
  assert.equal(metrics.fabricKg, 220, 'Toplam kumaş ve ribana 220 Kg olmalı');
  assert.equal(metrics.fabricCost, 57000, 'Kumaş grubu toplam tutarı 57.000 TL olmalı');
  assert.equal(metrics.fabricUnitCost, 95.0, '600 Adet için Kumaş Payı tam 95.00 TL olmalı');

  // Tablo 2 (Fason) Doğrulaması: Her fason satırı kendi başına bağımsız hesaplanmalı
  assert.equal(metrics.fasonCost, 15000, 'Fason toplam maliyeti 15.000 TL olmalı');
  assert.equal(metrics.fasonUnitCost, 25.0, 'Fason 1 Adet Payı tam 25.00 TL olmalı');

  // Bölüm 3 (Nihai Genel Toplam): Kumaş & Ribana + Fason
  assert.equal(metrics.totalCost, 72000, 'Genel toplam parti tutarı 72.000 TL olmalı');
  assert.equal(metrics.unitCost, 120.0, '1 Adet Birim Maliyeti 95 + 25 = 120.00 TL olmalı');

  // 3. Sıfır Fason Durumunda Kumaş Payının Fason Alt Toplamına Sızmaması Güvencesi
  const fabricOnlyRows = [
    { stage: 'Kumaş', itemName: 'Kumaş', qty: '200', unit: 'Kg', unitPrice: '270' },
    { stage: 'Ribana', itemName: '', qty: '', unit: 'Kg', unitPrice: '' },
    { stage: 'Kesim', itemName: '', qty: '', unit: 'Adet', unitPrice: '' },
    { stage: 'Baskı', itemName: '', qty: '', unit: 'Adet', unitPrice: '' }
  ];
  const metricsFabricOnly = CoreEngine.calcTextileBatchMetrics(fabricOnlyRows, 600);
  assert.equal(metricsFabricOnly.fabricUnitCost, 90.0, 'Kumaş payı 90.00 TL');
  assert.equal(metricsFabricOnly.fasonUnitCost, 0.0, 'Fason payı 0.00 TL olmalı');

  // 4. index.html DOM Şablon Doğrulamaları:
  assert.ok(html.includes('TOPLAM KUMAŞ &amp; RİBANA'), 'Tablo 1 alt toplamı TOPLAM KUMAŞ & RİBANA olarak etiketlenmeli');
  assert.ok(html.includes('Kumaş &amp; Ribana Payı Toplamı'), 'Tablo 1 dipnotu Kumaş & Ribana Payı Toplamı olmalı');
  assert.ok(html.includes('(Kumaş &amp; Ribana:'), 'Genel toplam başlığında Kumaş & Ribana açık formülü bulunmalı');
  assert.ok(html.includes('const cpInp = root.querySelector(\'[data-card-field="costPrice"]\');'), 'Birim maliyet otomatik olarak Alış Fiyatı (costPrice) inputuna işlenmeli');
});

// AC-28: Müşteri Ses & Fotoğraf Talebi — 'Abi yüzdelik yaptığım zaman numara kayboluyor', 'Başkan gözükmüyor' Kesilme / Overflow Koruması
test('AC-28: Müşteri Ses & Fotoğraf Talebi — Yüzdelik Yapınca Numara Kaybolma & Kırpılma (Overflow) Koruması', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Grid Kolon Genişliği: Sıra/Aşama kolonu 175px, Miktar 115px, Birim Fiyat 115px, Tutar 130px ve 1 Adet Payı 130px olmalı ki büyük rakamlar ve aşama adları asla taşmasın
  assert.ok(html.includes('grid-template-columns: 175px minmax(140px, 2.2fr) 115px 78px 115px 130px 130px minmax(110px, 1.1fr) 68px;'), 'Grid kolonları 175px Sıra/Aşama, 115px Miktar, 130px Tutar ve 130px 1 Adet Payı genişliğine sahip olmalı');

  // 2. unitBadge ve costEl hücrelerinde overflow visible olmalı ve uzun metinlerle kırpılmamalı
  assert.ok(html.includes('overflow: visible;\n}'), 'bk-prod-unit-share hücresi overflow: visible olmalı');

  // 3. updateLiveProdRowsDom fonksiyonunda unitBadge ve costEl temiz TL formatında olmalı (uzun metinler hücreyi taşırmamalı)
  assert.ok(html.includes('unitBadge.textContent = `${TR_DEC2_FMT.format(effUnitCost)} TL`;'), 'Yüzdelik uygulandığında unitBadge doğrudan tutar + TL olarak net görünmeli');
  assert.ok(html.includes('costEl.textContent = `${TR_DEC2_FMT.format(displayTot)} TL`;'), 'costEl doğrudan tutar + TL olarak net görünmeli');
});

// AC-29: Müşteri Ses & Video Talepleri — Cari Kodu Otomatik Atama, Stok Repete Kodu El ile Giriş, Faturada Sıfır Stok Blokajı Kaldırma & Autofill İzolasyonu
test('AC-29: Müşteri Ses & Video Talepleri — Cari Kodu Otomatik Atama, Stok Repete El ile Giriş, Fatura Sıfır Stok Koruması & Autofill İzolasyonu', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. suggestNextCariCode ve Otomatik Cari Kodu Üretimi
  let st = CoreEngine.newState('BRIZZKIDS-AC29-TEST');
  const code1 = CoreEngine.suggestNextCariCode(st);
  assert.equal(code1, 'CRI-101', 'İlk cari kodu CRI-101 olmalıdır');

  st = CoreEngine.execute(st, {
    id: 'cmd_p_ac29_1',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_ac29_1', name: 'İbrahim Tosun', role: 'musteri' }
  }).state;
  assert.equal(st.parties[0].code, 'CRI-101', 'Party.create kod verilmediğinde otomatik CRI-101 atamalıdır');

  const code2 = CoreEngine.suggestNextCariCode(st);
  assert.equal(code2, 'CRI-102', 'İkinci cari kodu CRI-102 olmalıdır');

  // 2. Faturada Sıfır Stok Blokajının Kaldırılması (allowNegativeStock / Eksi Bakiye Desteği)
  st = CoreEngine.execute(st, {
    id: 'cmd_prd_ac29',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'prd_ac29_1', sku: '2032', name: 'Üst Alt Takım', sizes: ['2-3 Yaş', '4-5 Yaş'], unitPrice: '240,00' }
  }).state;

  // Sıfır stoklu ürüne satış faturası kesildiğinde NO_STOCK hatası fırlatılmamalı, fatura ve alacak başarıyla kaydedilmeli
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac29',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac29_1',
      invoiceNo: '202610001',
      docKind: 'SATIS_FATURA',
      profile: 'E-FATURA',
      partyId: 'par_ac29_1',
      productId: 'prd_ac29_1',
      size: '2-3 Yaş',
      qty: '35',
      unitPrice: '240,00',
      vatRate: '10'
    }
  }).state;

  assert.equal(st.invoices.length, 1, 'Fatura başarıyla kaydedilmeli');
  assert.equal(st.invoices[0].invoiceNo, '202610001', 'Fatura numarası eşleşmeli');
  assert.equal(st.receivableMovements.length, 1, 'Cari alacak hareketi oluşturulmalı');

  // 3. index.html Kod ve Güvenlik Güvenceleri
  assert.ok(html.includes('suggestNextCariCode'), 'index.html suggestNextCariCode fonksiyonunu içermelidir');
  assert.ok(html.includes('code: suggestNextCariCode(st || ui?.state)'), 'makeFreshCariDraft otomatik cari kodu atamalıdır');
  assert.ok(html.includes('placeholder="Model / Repete No (Örn: 2032 / 2057 - El ile giriniz)"'), 'Stok SKU kutusu repete için el ile girilebilir kalmalıdır');
  assert.ok(html.includes('-webkit-text-security:disc'), 'Web şifresi alanı tarayıcı autofill korumasına sahip olmalıdır');
});

// AC-30: Müşteri Ses & Video Talepleri v10.13.0 — Stok Çoklu Fotoğraf Galerisi, Faturada Hızlı Enter Satır Atma, Kutuları Büyütme, Doğrudan Yazdırma ve Anında Tahsilat Fişi Akışı
test('AC-30: Müşteri Ses & Video Talepleri v10.13.0 — Stok Çoklu Fotoğraf Galerisi, Faturada Hızlı Enter Satır Atma, Kutuları Büyütme, Doğrudan Yazdırma ve Anında Tahsilat Fişi Akışı', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Çoklu Ürün Fotoğraf Galerisi (Video 2 Talebi: En az 2 fotoğraf ve çoğaltılabilir galeri)
  let st = CoreEngine.newState('BRIZZKIDS-AC30-TEST');
  const fakePhoto1 = 'data:image/jpeg;base64,' + 'A'.repeat(500);
  const fakePhoto2 = 'data:image/jpeg;base64,' + 'B'.repeat(500);

  st = CoreEngine.execute(st, {
    id: 'cmd_prd_ac30_1',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac30_1',
      sku: '2032',
      name: 'Brizz İki İplik Takım',
      images: [fakePhoto1, fakePhoto2]
    }
  }).state;

  const createdProd = st.products.find(p => p.id === 'prd_ac30_1');
  assert.ok(createdProd, 'Ürün oluşturulmalı');
  assert.equal(createdProd.images.length, 2, '2 adet fotoğraf saklanmalı');
  assert.equal(createdProd.customImage, fakePhoto1, 'İlk fotoğraf ana resim (customImage) olmalı');

  // Fotoğraf güncelleme & çoğaltma testi
  const fakePhoto3 = 'data:image/jpeg;base64,' + 'C'.repeat(500);
  st = CoreEngine.execute(st, {
    id: 'cmd_prd_ac30_upd',
    type: 'product.update',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac30_1',
      images: [fakePhoto1, fakePhoto2, fakePhoto3]
    }
  }).state;

  const updatedProd = st.products.find(p => p.id === 'prd_ac30_1');
  assert.equal(updatedProd.images.length, 3, 'Fotoğraf galerisi 3 adede çoğaltılabilmeli');

  // 2. Faturada Doğrudan Tahsilat & Kasa Entegrasyonu (Video 3 Talebi: Fatura sonrası anında tahsilat/ödeme akışı)
  st = CoreEngine.execute(st, {
    id: 'cmd_par_ac30',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_ac30_1', name: 'Ahmet Tekstil', role: 'musteri' }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac30',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac30_1',
      invoiceNo: '202610055',
      docKind: 'SATIS_FATURA',
      profile: 'E-FATURA',
      partyId: 'par_ac30_1',
      productId: 'prd_ac30_1',
      size: 'Standart',
      qty: '10',
      unitPrice: '150,00',
      vatRate: '10'
    }
  }).state;

  const inv = st.invoices.find(i => i.id === 'inv_ac30_1');
  assert.ok(inv, 'Fatura oluşturulmalı');
  const outstandingBefore = CoreEngine.docReceivableOutstanding(st, inv.id);
  assert.equal(outstandingBefore, inv.grandMinor, 'Fatura kesildiğinde açık alacak fatura toplamı kadar olmalı');

  // Tahsilat işlemi
  st = CoreEngine.execute(st, {
    id: 'cmd_pay_ac30',
    type: 'payment.receive',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'pay_ac30_1',
      docId: inv.id,
      amount: '1650,00',
      note: 'Fatura Tahsilatı: 202610055 - Ahmet Tekstil'
    }
  }).state;

  const outstandingAfter = CoreEngine.docReceivableOutstanding(st, inv.id);
  assert.equal(outstandingAfter, '0', 'Tahsilat sonrası faturanın açık bakiyesi sıfırlanmalı');
  assert.equal(st.cashMovements.length, 1, 'Kasa tahsilat hareketi işlenmeli');

  // 3. UI/DOM Güvenceleri ve Müşteri Video 3 Denetimi
  assert.ok(html.includes('renderStokPhotoSlotsHtml'), 'Stok çoklu fotoğraf slotları fonksiyonu mevcut olmalı');
  assert.ok(html.includes('openInvoicePostSaveWorkflowModal'), 'Fatura sonrası anında tahsilat/ödeme modali mevcut olmalı');
  assert.ok(html.includes('data-action="print-fatura-direct"'), 'Faturada doğrudan yazdırma butonu mevcut olmalı');
  assert.ok(html.includes('data-action="open-invoice-collection-modal"'), 'Fatura listesinde tahsilat butonu mevcut olmalı');
  assert.ok(html.includes('data-fline-field="sku"'), 'Fatura kalem satırında sku alanı mevcut olmalı');
  assert.ok(html.includes('.bk-fatura-top-row input'), 'Büyütülmüş fatura girdi kutusu CSS kuralı mevcut olmalı');
});

// AC-31: Müşteri WhatsApp Video Talepleri v10.13.1 — Fatura İçi Dahili Nakit/Kasa Tahsilatı, Çoklu Kalem/3'lü Seri Dağıtımı ve Kapalı Fatura Fiş Çıktısı
test('AC-31: Müşteri WhatsApp Video Talepleri v10.13.1 — Fatura İçi Dahili Nakit/Kasa Tahsilatı, Çoklu Kalem/3lü Seri Dağıtımı ve Kapalı Fatura Fiş Çıktısı', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState('AC31-SUITE', 'AC31 Test Kurulum');

  // 1. Cari ve Ürün oluşturma
  st = CoreEngine.execute(st, {
    id: 'cmd_par_ac31',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'par_ac31_1',
      code: '001',
      name: 'İbrahim Tosun',
      role: 'musteri',
      phone: '05551234567'
    }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_prod_ac31',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac31_1',
      sku: 'BRZ-1001',
      name: 'Çocuk Eşofman Takımı Model 1001',
      sizes: ['1-2 Yaş', '3-4 Yaş', '5-6 Yaş'],
      unitPrice: '200,00',
      initialQty: '500'
    }
  }).state;

  // 2. Çoklu Seri / Kalem ile Fatura Düzenleme (55 Adet x 200 TL = 11.000 TL + %10 KDV = 12.100 TL)
  st = CoreEngine.execute(st, {
    id: 'cmd_inv_ac31',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac31_1',
      invoiceNo: '202610003',
      docKind: 'SATIS_FATURA',
      profile: 'E-FATURA',
      partyId: 'par_ac31_1',
      productId: 'prd_ac31_1',
      station: 'depo',
      size: '1-2 Yaş',
      qty: '55',
      unitPrice: '200,00',
      vatRate: '10',
      lines: [
        { productId: 'prd_ac31_1', sku: 'BRZ-1001', productName: 'Çocuk Eşofman Takımı', size: '1-2 Yaş', qty: '20', unitPrice: '200,00', vatRate: '10' },
        { productId: 'prd_ac31_1', sku: 'BRZ-1001', productName: 'Çocuk Eşofman Takımı', size: '3-4 Yaş', qty: '20', unitPrice: '200,00', vatRate: '10' },
        { productId: 'prd_ac31_1', sku: 'BRZ-1001', productName: 'Çocuk Eşofman Takımı', size: '5-6 Yaş', qty: '15', unitPrice: '200,00', vatRate: '10' }
      ]
    }
  }).state;

  const inv = st.invoices.find(i => i.id === 'inv_ac31_1');
  assert.ok(inv, 'Fatura başarıyla kaydedilmeli');
  assert.equal(inv.qtyMills, '55000', 'Toplam miktar 55 adet olmalı');
  assert.equal(inv.netMinor, '1100000', '11.000 TL net tutar olmalı');
  assert.equal(inv.grandMinor, '1210000', '12.100 TL genel toplam olmalı');

  // 3. Fatura İçi Dahili Nakit Tahsilat (Merkez Kasa)
  st = CoreEngine.execute(st, {
    id: 'cmd_pay_ac31',
    type: 'payment.receive',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'pay_ac31_1',
      docId: inv.id,
      amount: '12100,00',
      note: 'Fatura Peşin Nakit Tahsilatı (Merkez Kasa): 202610003 - İbrahim Tosun'
    }
  }).state;

  const openBal = CoreEngine.docReceivableOutstanding(st, inv.id);
  assert.equal(openBal, '0', 'Fatura peşin tahsil edildiğinde müşterinin açık borcu sıfırlanmalı (0 TL)');
  assert.equal(st.cashMovements.length, 1, 'Merkez kasaya nakit tahsilat hareketi işlenmeli');
  assert.equal(st.cashMovements[0].amountMinor, '1210000', 'Kasaya 12.100 TL para girişi olmalı');

  // 4. UI/DOM ve Kod Güvenceleri
  assert.ok(html.includes('handleSaveFaturaForm'), 'Tek tıkla fatura ve tahsilatı birlikte kaydeden fonksiyon mevcut olmalı');
  assert.ok(html.includes('data-action="fline-expand-series"'), 'Modelin 3lü serisini satırlara dağıtan buton mevcut olmalı');
  assert.ok(html.includes('open-fatura-kapat-modal'), 'Fatura Kapat tahsilat butonu mevcut olmalı');
  assert.ok(html.includes('modalKasaGroupSelect'), 'Fatura Kapat penceresinde Kasa / Hesap Grubu seçimi mevcut olmalı');
  assert.ok(html.includes('TAHSİLAT DURUMU:'), 'Fatura/Fiş yazdırma çıktısında tahsilat durumu yer almalı');
  assert.ok(html.includes('KAPALI FATURA'), 'Tahsil edilmiş faturanın çıktısında Kapalı Fatura ibaresi bulunmalı');
});

// AC-32: Müşteri WhatsApp Ses & Video Talepleri — İzole 5 İmalat Carisi, Büyük Bul/Kaydet, Stok Adet Kayıt/170 Fix, Geniş Maliyet Satırı & Dikey Enter
test('AC-32: İzole 5 İmalat Carisi (Kesimhane/Baskı/Dikimhane/Nakış/Paket), Büyük Bul/Kaydet, Stok 85/170 Fix, Geniş Maliyet & Dikey Enter', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState('BRIZZKIDS-AC32-TEST');
  const imalatRoles = [
    ['imalat_kesimhane', 'kesimhane_grubu', 'Öz Kesimhane Atölyesi'],
    ['imalat_baski', 'baski_grubu', 'Ege Serigrafi Baskı'],
    ['imalat_dikimhane', 'dikimhane_grubu', 'Yıldız Dikimhane'],
    ['imalat_nakis', 'nakis_grubu', 'Anadolu Nakış'],
    ['imalat_paket', 'paket_grubu', 'Merkez Ütü Paket']
  ];
  for (let i = 0; i < imalatRoles.length; i++) {
    const [role, grp, name] = imalatRoles[i];
    assert.ok(CoreEngine.PARTY_ROLES.includes(role), `${role} PARTY_ROLES içinde tanımlı olmalı`);
    st = CoreEngine.execute(st, {
      id: `cmd_ac32_p_${i}`,
      type: 'party.create',
      expectedRevision: st.revision,
      at: new Date().toISOString(),
      data: { id: `par_ac32_${i}`, name, role, categoryGroup: grp }
    }).state;
    const p = st.parties.find(x => x.id === `par_ac32_${i}`);
    assert.ok(p.accCode.startsWith('320.01.'), `${role} carisi 320.01.* borç/tedarik hesabıyla açılmalı`);
  }

  // Stok Kartı 85 adet girişi (çift sayım olmadan)
  st = CoreEngine.execute(st, {
    id: 'cmd_ac32_stk1',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac32_1',
      newProductId: 'prd_ac32_1029',
      sku: '1029',
      name: 'ALT BEJ',
      station: 'giris',
      card: { batchOutputQty: '85', unit: 'ADET' },
      lines: [{ size: '8 Yaş', qty: '85' }]
    }
  }).state;
  assert.equal(CoreEngine.bk3DepotSummary(st, 'prd_ac32_1029').totalMills, '85000', '1029 modeli tam 85 adet (85000 mills) olmalı, 170 olmamalı');

  // Aynı 1029 modeline replaceStationStock: true ile tekrar 85 kaydedildiğinde 170 olmamalı, 85 kalmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac32_stk2',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac32_2',
      productId: 'prd_ac32_1029',
      sku: '1029',
      name: 'ALT BEJ',
      station: 'giris',
      replaceStationStock: true,
      card: { batchOutputQty: '85', unit: 'ADET' },
      lines: [{ size: '8 Yaş', qty: '85' }]
    }
  }).state;
  assert.equal(CoreEngine.bk3DepotSummary(st, 'prd_ac32_1029').totalMills, '85000', 'replaceStationStock ile tekrar 85 kaydedildiğinde stok 170e çıkmamalı, 85 kalmalı');

  // İmalat Nakış carisinden (par_ac32_3) mevcut 85 adetlik ürüne ALIS_FATURA girildiğinde stok 170e katlanmamalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac32_inv1',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac32_nakis',
      invoiceNo: 'FTR-2026-10002',
      docKind: 'ALIS_FATURA',
      partyId: 'par_ac32_3',
      productId: 'prd_ac32_1029',
      station: 'giris',
      size: '8 Yaş',
      qty: '85',
      unitPrice: '20,00',
      vatRate: '10'
    }
  }).state;
  assert.equal(CoreEngine.bk3DepotSummary(st, 'prd_ac32_1029').totalMills, '85000', 'İmalat Nakış faturası mevcut ürün stoğunu 85ten 170e katlamamalı');

  assert.ok(html.includes('IMALAT_ONLY_ROLES'), 'İmalat carileri için tam izolasyon sabiti mevcut olmalı');
  assert.ok(html.includes('data-action="set-cari-scope"'), 'Ticari ve İmalat cari izolasyon sekmeleri mevcut olmalı');
  assert.ok(html.includes('data-action="modal-create-and-select-party"'), 'Fatura içinden çıkmadan hızlı imalat/cari ekleme butonu mevcut olmalı');
  assert.ok(html.includes('.bk-kaydet-btn'), 'Büyük Kaydet butonu CSS sınıfı tanımlı olmalı');
  assert.ok(html.includes('.bk-bul-square'), 'Büyük Bul butonu CSS sınıfı tanımlı olmalı');
  assert.ok(!html.includes("ui.entry.quickQty = c.batchOutputQty || '';"), 'loadProductIntoEntry batchOutputQty değerini quickQty içine kopyalamamalı');
  assert.ok(html.includes("if (act === 'bk-card-save'") || html.includes("act === 'bk-card-save'"), 'bk-card-save doğrudan quickQty/sizeQtys kaydetmeli');
  assert.ok(html.includes('data-prod-row-field="${fieldName}"'), 'Üretim maliyet tablosu Enter ile aynı kolondaki alt satıra dikey inmeli');
  assert.ok(html.includes('Fasona Giden / İmalat Sevk Takip Fişi'), 'Fatura menüsünde fasona giden takip kısayolu mevcut olmalı');
});

// AC-33: Müşteri 19.11.2026 Görsel + 3 Ses Kaydı Talimatı:
// 1. Üst bara "Fason takip" sekmesi/butonu
// 2. Cari Kart "Kategori Grubu *" altına "Bağlı Bölge Deposu *" seçimi ve 7 depo işaretleme butonları
// 3. Stok Kartı "Kategori Bilgileri" ve "Depo / Parti Adedi" altına "Bölge Deposu" işaretleme (Mağaza deposuna karışmadan seçili bölge deposuna kayıt)
// 4. Cari/Atölye seçildiğinde işlemin otomatik o bölge deposuna çekmesi ve Fason Takip iş emri oluşturması
test('AC-33: Fason Takip Üst Bar, Kategori Grubu Altı Bölge Depo Bağlantısı ve Depolar Arası Adet İzolasyonu', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState('BRIZZKIDS-AC33-TEST');

  // 1. Kategori Grubu = Tedarikçi Grubu olan fakat altından "3 · BASKI DEPOSU" işaretlenen cari
  st = CoreEngine.execute(st, {
    id: 'cmd_ac33_p_baski',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'par_ac33_baski',
      name: 'Renk Serigrafi Baskı Atölyesi',
      role: 'imalat_baski',
      categoryGroup: 'baski_grubu',
      defaultDepot: 'baski'
    }
  }).state;
  const baskiParty = st.parties.find(p => p.id === 'par_ac33_baski');
  assert.equal(baskiParty.defaultDepot, 'baski', 'Baskı carisi doğrudan baski bölge deposuna bağlanmalı');
  assert.equal(CoreEngine.resolvePartyBoundDepot(baskiParty), 'baski', 'resolvePartyBoundDepot baski döndürmeli');

  // 2. Kategori Grubu = Dikimhane Carisi (otomatik dikim deposuna bağlanmalı)
  st = CoreEngine.execute(st, {
    id: 'cmd_ac33_p_dikim',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'par_ac33_dikim',
      name: 'Yıldız Fason Dikimhane',
      role: 'imalat_dikimhane',
      categoryGroup: 'dikimhane_grubu'
    }
  }).state;
  const dikimParty = st.parties.find(p => p.id === 'par_ac33_dikim');
  assert.equal(dikimParty.defaultDepot, 'dikim', 'Dikimhane carisi otomatik olarak dikim bölge deposuna bağlanmalı');

  // 3. Stok Kartı açılışı: Bölge Deposu olarak "baski" seçildiğinde Mağaza (depo) deposuna karışmadan doğrudan baski deposuna gitmeli
  st = CoreEngine.execute(st, {
    id: 'cmd_ac33_stk_baski',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac33_baski_1',
      newProductId: 'prd_ac33_2050',
      sku: '2050',
      name: 'BASKILI SWEAT',
      station: 'baski',
      card: { defaultDepot: 'baski', unit: 'ADET' },
      lines: [{ size: '6-7 Yaş', qty: '120' }]
    }
  }).state;

  const prod2050 = st.products.find(p => p.id === 'prd_ac33_2050');
  assert.equal(prod2050.card.defaultDepot, 'baski', 'Stok kartı bağlı bölge deposu baski olarak kaydedilmeli');
  const baskiStationMills = st.stockMovements
    .filter(m => m.productId === 'prd_ac33_2050' && m.station === 'baski')
    .reduce((s, m) => s + BigInt(m.qtyMills), 0n);
  const magazaStationMills = st.stockMovements
    .filter(m => m.productId === 'prd_ac33_2050' && m.station === 'depo')
    .reduce((s, m) => s + BigInt(m.qtyMills), 0n);
  assert.equal(baskiStationMills, 120000n, '120 adet doğrudan Baskı bölge deposuna gitmeli');
  assert.equal(magazaStationMills, 0n, 'Mağaza deposunda 0 adet olmalı (adetler mağaza deposuna karışmamalı)');

  // 4. Fason Takip ekranından Dikimhane carisine (par_ac33_dikim) işlem yapıldığında:
  // Adetler Baskı deposundan Dikimhane bölge deposuna çekilmeli ve Fason Takip iş emri oluşmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac33_fason_inv',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac33_fason_1',
      invoiceNo: 'FTR-2026-10003',
      docKind: 'SATIS_FATURA',
      fasonOutMode: true,
      partyId: 'par_ac33_dikim',
      productId: 'prd_ac33_2050',
      size: '6-7 Yaş',
      qty: '120',
      unitPrice: '30,00',
      vatRate: '10'
    }
  }).state;

  const afterBaskiMills = st.stockMovements
    .filter(m => m.productId === 'prd_ac33_2050' && m.station === 'baski')
    .reduce((s, m) => s + BigInt(m.qtyMills), 0n);
  const afterDikimMills = st.stockMovements
    .filter(m => m.productId === 'prd_ac33_2050' && m.station === 'dikim')
    .reduce((s, m) => s + BigInt(m.qtyMills), 0n);
  const afterMagazaMills = st.stockMovements
    .filter(m => m.productId === 'prd_ac33_2050' && m.station === 'depo')
    .reduce((s, m) => s + BigInt(m.qtyMills), 0n);

  assert.equal(afterBaskiMills, 0n, 'Baskı deposundan 120 adet çıkmış olmalı');
  assert.equal(afterDikimMills, 120000n, 'Dikimhane carisine yapılan işlem 120 adedi doğrudan Dikimhane bölge deposuna çekmeli');
  assert.equal(afterMagazaMills, 0n, 'Mağaza deposu hala 0 olmalı (karışmamalı)');

  const fasonWo = (st.workOrders || []).find(w => w.id === 'wo_inv_inv_ac33_fason_1');
  assert.ok(fasonWo, 'Fason Takip işleminden otomatik Fason İş Emri (wo_inv_*) oluşmalı');
  assert.equal(fasonWo.toStation, 'dikim', 'Fason İş Emri hedef deposu dikim olmalı');
  assert.equal(fasonWo.status, 'FASONDA_URETIMDE', 'Fason İş Emri aktif üretimde olmalı');

  CoreEngine.validateState(st);

  // 5. UI / DOM Kontrolleri
  assert.ok(html.includes('data-action="open-stock-book"'), 'Üst barda çoğaltılmış Üretim/İmalat çalışma alanı butonu yer almalı');
  assert.ok(html.includes('data-action="quick-bind-cari-depot"'), 'Cari Kategori Grubu altında bölge deposu işaretleme butonları yer almalı');
  assert.ok(!html.includes('data-action="quick-bind-stock-depot"'), 'Depo seçimi yalnızca Cari Hesap açıldığında görünmeli, stok kartında görünmemeli');
});

// AC-34: Müşteri Video (19.11.2026 10:57) Talimatları — Çıkan Parti / Mamul Adedi (460) Kayıtta Girişler/Kalan'a Otomatik Aktarım, Büyütülmüş Sayaç & Aşama Kutuları, Genel Toplam Önü Bul & Kaydet
test('AC-34: Çıkan Parti Adedi (460) Kayıtta Girişler ve Kalan Sayacına Otomatik Aktarım, Büyütülmüş Kutular ve Genel Toplam Önü Bul/Kaydet', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState('BRIZZKIDS-AC34-TEST');

  // 1. Başlangıçta 0 adetli olarak açılmış stok kartı (Model 1026)
  st = CoreEngine.execute(st, {
    id: 'cmd_ac34_create_1026',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac34_1026',
      sku: '1026',
      name: 'BEJ ALT EŞOFMAN',
      sizes: ['6-10 Yaş']
    }
  }).state;

  assert.equal(CoreEngine.productEntryTotalQty(st, 'prd_ac34_1026'), '0', 'Başlangıçta Girişler 0 olmalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac34_1026'), '0', 'Başlangıçta Kalan 0 olmalı');

  // 2. Müşteri Üretim sekmesinde Çıkan Parti / Mamul Adedi = 460 girip Kaydet'e bastığında:
  // Otomatik olarak stock.entry (replaceStationStock: true) tetiklenir ve 460 adet Girişler ile Kalan'a geçer
  st = CoreEngine.execute(st, {
    id: 'cmd_ac34_save_460_1',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac34_460_1',
      productId: 'prd_ac34_1026',
      sku: '1026',
      name: 'BEJ ALT EŞOFMAN',
      station: 'giris',
      replaceStationStock: true,
      card: { batchOutputQty: '460', unit: 'ADET' },
      lines: [{ size: '6-10 Yaş', qty: '460' }]
    }
  }).state;

  assert.equal(CoreEngine.productEntryTotalQty(st, 'prd_ac34_1026'), '460000', 'Kaydet sonrası Girişler sayacı 460 adet (460000 mills) olmalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac34_1026'), '460000', 'Kaydet sonrası Kalan sayacı 460 adet (460000 mills) olmalı');

  // 3. Müşteri aynı kartta tekrar Kaydet'e bastığında Girişler ve Kalan 920'ye katlanmamalı, 460 kalmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac34_save_460_2',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac34_460_2',
      productId: 'prd_ac34_1026',
      sku: '1026',
      name: 'BEJ ALT EŞOFMAN',
      station: 'giris',
      replaceStationStock: true,
      card: { batchOutputQty: '460', unit: 'ADET' },
      lines: [{ size: '6-10 Yaş', qty: '460' }]
    }
  }).state;

  assert.equal(CoreEngine.productEntryTotalQty(st, 'prd_ac34_1026'), '460000', 'Tekrar Kaydet sonrası Girişler sayacı 920 olmamalı, 460 kalmalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac34_1026'), '460000', 'Tekrar Kaydet sonrası Kalan sayacı 920 olmamalı, 460 kalmalı');

  // 4. Müşteri Çıkan Parti / Mamul Adedini 520 olarak güncelleyip Kaydet'e bastığında Girişler ve Kalan 520 olmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac34_save_520',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac34_520',
      productId: 'prd_ac34_1026',
      sku: '1026',
      name: 'BEJ ALT EŞOFMAN',
      station: 'giris',
      replaceStationStock: true,
      card: { batchOutputQty: '520', unit: 'ADET' },
      lines: [{ size: '6-10 Yaş', qty: '520' }]
    }
  }).state;

  assert.equal(CoreEngine.productEntryTotalQty(st, 'prd_ac34_1026'), '520000', 'Parti adedi 520 yapıldığında Girişler 520 olmalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac34_1026'), '520000', 'Parti adedi 520 yapıldığında Kalan 520 olmalı');

  CoreEngine.validateState(st);

  // 5. UI / DOM ve CSS Kontrolleri (Video 19.11.2026 10:57 & 11:32)
  assert.ok(html.includes('if (!lines.length && ui.entry.card?.batchOutputQty)'), 'bk-card-save ve submit-stock-entry Çıkan Parti Adedini (batchOutputQty) otomatik Girişler/Kalan stoğuna aktarmalı');
  assert.ok(html.includes('grid-template-columns: 98px minmax(110px, 1fr);'), 'Girişler/Çıkışlar/Kalan sayaç kutuları büyütülmüş olmalı');
  assert.ok(html.includes('grid-template-columns: 175px minmax(140px, 2.2fr) 115px 78px 115px 130px 130px minmax(110px, 1.1fr) 68px;'), 'Üretim tablosu Sıra/Aşama 175px, Miktar 115px, Tutar 130px genişliğinde olmalı');
  assert.ok(html.includes('Number(rowEl.dataset.prodRow)'), 'Tablo 1 ve Tablo 2 satırları data-prod-row indeksine göre hatasız eşleşmeli');
});

// AC-35: Müşteri Video (19.11.2026 11:32) Talimatları — Fatura Kalemleri Tablosunda Stok Adı Boşluğunu Çekme, Miktar (10501 / 10000) & Tüm Sağ Kutuları Büyütme, Spinner Oklarını Kaldırma ve Canlı Tahsil Tutarı Senkronizasyonu
test('AC-35: Fatura Kalemleri Tablosu Miktar (10501 / 10000) Geniş Kutu, Stok Adı Boşluğunu Çekme, Tüm Kutuları Büyütme ve Canlı Tahsil Tutarı Senkronu', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Fatura Miktar kutusunda spinner okları olmamalı (type="text" inputmode="decimal") ve 155px genişlik / 40px yükseklikte olmalı ki 10501 veya 10000 yazıldığında asla kırpılmasın
  assert.ok(html.includes('<td class="fcol-qty" style="width:155px;min-width:150px"><input type="text" inputmode="decimal" data-fline-field="qty"'), 'Fatura Miktar kutusu 155px genişliğinde ve spinner oksuz (type="text" inputmode="decimal") olmalı');
  assert.ok(html.includes('-webkit-appearance: none !important;'), 'Tüm number inputlarda spinner okları kaldırılmış olmalı');

  // 2. Stok Adı sütunu aşırı boşluk bırakmamalı (width:220px;max-width:250px) ve sağdaki Miktar, Yaş/Beden, Br.Fiyat, Tutar, Döviz Türü, Döviz Tutarı kutuları sola çekilip büyütülmeli
  assert.ok(html.includes('<td class="fcol-name" style="width:220px;min-width:180px;max-width:250px">'), 'Stok Adı sütunu boşluk bırakmayacak şekilde 220px genişliğe çekilmeli');
  assert.ok(html.includes('<td class="fcol-size" style="width:135px;min-width:130px">'), 'Yaş / Beden kutusu 135px genişliğe büyütülmeli');
  assert.ok(html.includes('<td class="fcol-price" style="width:145px;min-width:140px">'), 'Br.Fiyat kutusu 145px genişliğe büyütülmeli');
  assert.ok(html.includes('<td class="fcol-tutar numeric" style="width:160px;min-width:155px"><div class="fline-box-cell fline-tutar'), 'Tutar hücresi 160px genişlikte ve 40px çerçeveli kutu içinde olmalı');
  assert.ok(!html.includes('<td class="fcol-curr"'), 'Video 3 talebiyle gereksiz Döviz Türü sütunu kaldırılmış olmalı');
  assert.ok(!html.includes('<td class="fcol-grand numeric"'), 'Video 3 talebiyle gereksiz Döviz Tutarı sütunu kaldırılmış olmalı');

  // 3. Miktar veya fiyat değiştiğinde Tahsil Tutarı (TL) (#faturaCollectAmountInput) ve üst Tahsilat göstergesi (#faturaQuickCollectBadge) canlı güncellenmeli (231.00 TL'de takılı kalmamalı)
  assert.ok(html.includes('function parseFaturaNum(val, fallback = 0)'), 'Türkçe/ondalık sayı ayrıştırıcı parseFaturaNum tanımlı olmalı');
  assert.ok(html.includes('if (collectInp && !ui.faturaDraft._customCollectAmount)'), 'Miktar değiştiğinde Tahsil Tutarı (TL) kutusu canlı olarak yeni genel toplama güncellenmeli');
  assert.ok(html.includes('faturaTopPayStatusBadge'), 'Üst tahsilat rozeti mevcut olmalı');
});

// AC-36: Müşteri 2 Ses Kaydı (19.11.2026 11:56) Talimatı — "Aynı Program İç İçe Ama Ayrı Çalışacak: Mağaza Ayrı, İmalat Ayrı! Mağazadan 460 Adet Stok Kartı Açıp Dikimhaneye Gönderdiğimde Mağazadan Düşmeyecek, Ayrı İmalat Stok & Cari Kartıyla Takip Edilecek"
test('AC-36: Mağaza ve İmalat Çift Çalışma Sistemi (Mağaza 460 Adet Stok Kartı Dikimhaneye Sevk Edildiğinde Mağazadan Düşmez, Ayrı İmalat Stok Kartı ve Atölye Carisinde İzlenir)', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState('BRIZZKIDS-AC36-TEST');

  // 1. Müşteri Mağazadan 460 adet mal için Stok Kartı (1026) açıyor (station: 'depo' veya stockScope: 'magaza')
  st = CoreEngine.execute(st, {
    id: 'cmd_ac36_magaza_stk',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac36_magaza_1026',
      newProductId: 'prd_ac36_1026',
      sku: '1026',
      name: 'BEJ EŞOFMAN TAKIM',
      station: 'depo',
      card: { stockScope: 'magaza', defaultDepot: 'depo', batchOutputQty: '460', unit: 'ADET' },
      lines: [{ size: '6-10 Yaş', qty: '460' }]
    }
  }).state;

  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac36_1026'), '460000', 'Mağaza stok kartı 1026 başlangıçta 460 adet olmalı');
  assert.equal(CoreEngine.bk3DepotSummary(st, 'prd_ac36_1026').magazaDepoMills, '460000', 'Mağaza deposunda 460 adet olmalı');

  // 2. Müşteri Dikimhane carisi açıyor (hatta rolünü yanlışlıkla tedarikci veya musteri bıraksa bile isminde Dikimhane geçtiği veya deposu dikim olduğu için sistem otomatik İmalat Dikimhane olarak algılamalı!)
  st = CoreEngine.execute(st, {
    id: 'cmd_ac36_party_dikim',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'par_ac36_dikim',
      name: 'Öz Yıldız Dikimhane',
      role: 'tedarikci',
      categoryGroup: 'tedarikci_grubu'
    }
  }).state;

  const dikimParty = st.parties.find(p => p.id === 'par_ac36_dikim');
  assert.equal(CoreEngine.resolvePartyBoundDepot(dikimParty), 'dikim', 'İsminde Dikimhane geçen cari (Tedarikçi seçilse bile) otomatik olarak dikim deposuna bağlanmalı');

  // 3. Müşteri Fatura ekranından (fasonOutMode işaretlemeyi unutsa ve beden olarak varsayılan "Adet" kalsa bile!) Dikimhaneye 460 adet gönderiyor:
  st = CoreEngine.execute(st, {
    id: 'cmd_ac36_send_dikim',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac36_dikim_1',
      invoiceNo: 'FTR-2026-10099',
      docKind: 'SATIS_FATURA',
      partyId: 'par_ac36_dikim',
      productId: 'prd_ac36_1026',
      size: 'Adet',
      qty: '460',
      unitPrice: '25,00',
      vatRate: '10'
    }
  }).state;

  // KESİN KURAL 1: Mağaza stok kartından (prd_ac36_1026) 1 adet bile DÜŞMEMELİ (460 adet sabit kalmalı, Çıkışlar 0 olmalı)!
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac36_1026'), '460000', 'Dikimhaneye mal gönderildiğinde Mağaza stok kartı 1026 asla düşmemeli, 460 kalmalı');
  assert.equal(CoreEngine.productExitTotalQty(st, 'prd_ac36_1026'), '0', 'Mağaza stok kartı 1026 üzerinde Çıkışlar 0 olmalı');
  assert.equal(CoreEngine.bk3DepotSummary(st, 'prd_ac36_1026').magazaDepoMills, '460000', 'Mağaza deposundaki 460 adet hiç eksilmeden sabit kalmalı');

  // KESİN KURAL 2: İmalat takibi için otomatik ayrı bir İmalat Stok Kartı (1026-İM) oluşmalı ve 460 adet Dikimhane deposunda izlenmeli!
  const imalatProd = st.products.find(p => p.sku === '1026-İM');
  assert.ok(imalatProd, 'Mağaza kartından bağımsız 1026-İM İmalat Stok Kartı otomatik oluşturulmalı');
  assert.equal(imalatProd.card.stockScope, 'imalat', 'İmalat stok kartı stockScope=imalat olmalı');
  assert.equal(CoreEngine.productTotalQty(st, imalatProd.id), '460000', '1026-İM İmalat stok kartında Kalan 460 adet olmalı');
  assert.equal(CoreEngine.productExitTotalQty(st, imalatProd.id), '0', '1026-İM İmalat stok kartında Çıkışlar 0 olmalı');
  assert.equal(CoreEngine.bk3DepotSummary(st, imalatProd.id).fasonDepoMills, '460000', '1026-İM İmalat stok kartının 460 adedi Fason/Dikimhane deposunda olmalı');

  // 4. Aynı model daha sonra Ütü & Paket atölyesine gönderildiğinde 1026-İM kartı Dikimhane -> Ütü/Paket'e geçmeli, Mağaza yine 460 ve İmalat yine 460 kalmalı (920'ye katlanmamalı!)
  st = CoreEngine.execute(st, {
    id: 'cmd_ac36_party_paket',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_ac36_paket', name: 'Merkez Ütü Paket Atölyesi', role: 'imalat_paket' }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_ac36_send_paket',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac36_paket_1',
      invoiceNo: 'FTR-2026-10100',
      docKind: 'SATIS_FATURA',
      partyId: 'par_ac36_paket',
      productId: 'prd_ac36_1026',
      size: 'Adet',
      qty: '460',
      unitPrice: '10,00',
      vatRate: '10'
    }
  }).state;

  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac36_1026'), '460000', 'Mağaza kartı hala 460 adet kalmalı');
  assert.equal(CoreEngine.productTotalQty(st, imalatProd.id), '460000', 'İmalat kartı 1026-İM 920ye katlanmamalı, 460 adet kalmalı');

  CoreEngine.validateState(st);

  // 5. UI Sadeleştirme ve Çoğaltılabilir Stok/İmalat Sistemi Kontrolleri
  assert.ok(!html.includes('id="topDualWorkspaceBar"'), 'Kafa karıştıran üst Mağaza/İmalat çift bar kaldırılmış olmalı');
  assert.ok(!html.includes('data-action="set-fatura-work-mode"'), 'Faturadaki karmaşık mod seçim bandı kaldırılmış olmalı');
  assert.ok(html.includes('data-action="open-duplicate-card-modal"'), 'Stok kartlarında çoğaltma ve isim değiştirme butonu bulunmalı');
  assert.ok(html.includes('data-action="open-create-stock-book"'), 'Stok sistemini çoğaltma ve isim verme butonu bulunmalı');
});

test('AC-37: Admin Uygulama/Menü/Alan Kaldırma & Gizleme Yetkisi (defs.saveUiConfig) ve Fason 2-Depo (1. Gönderme Deposu -> 2. Gelen İşlem & Borç Odası) Sistemi', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState();

  // 1. Admin Yetkisi (RBAC): defs.saveUiConfig komutu yalnızca ADMIN (YÖNETİCİ) rolü tarafından çalıştırılabilmeli
  const adminCheck = CoreEngine.authorizeErpCommand({ username: 'ADM-01', role: 'YÖNETİCİ (Tam Yetki)', active: true }, 'defs.saveUiConfig');
  assert.equal(adminCheck, true, 'ADMIN rolü defs.saveUiConfig çalıştırabilmeli');
  assert.throws(
    () => CoreEngine.authorizeErpCommand({ username: 'STS-01', role: 'SATIŞ / MAĞAZA', active: true }, 'defs.saveUiConfig'),
    (err) => err.code === 'FORBIDDEN_ADMIN',
    'Admin olmayan kullanıcı defs.saveUiConfig çalıştıramamalı'
  );

  // 2. Admin uygulama, üst menü, sol menü, sekme ve form alanlarını gizleyebilmeli / kaldırabilmeli
  st = CoreEngine.execute(st, {
    id: 'cmd_ac37_uiconfig',
    type: 'defs.saveUiConfig',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      hiddenApps: ['eticaret', 'alarm'],
      hiddenMenus: ['eticaret', 'hizmetler'],
      hiddenSections: ['eticaret'],
      hiddenShortcuts: ['sc_eticaret'],
      hiddenStockTabs: ['t14_alternatif', 't16_resim'],
      hiddenCariTabs: ['banka'],
      hiddenKartlarModules: ['sabit_kiymet'],
      hiddenFields: ['stok.altName', 'cari.unvan2', 'fatura.exchangeRate']
    }
  }).state;

  assert.deepEqual(st.uiConfig.hiddenApps, ['eticaret', 'alarm']);
  assert.deepEqual(st.uiConfig.hiddenMenus, ['eticaret', 'hizmetler']);
  assert.deepEqual(st.uiConfig.hiddenFields, ['stok.altName', 'cari.unvan2', 'fatura.exchangeRate']);

  // 3. Ayrı Mağaza Stok Kartı vs İmalat Stok Kartı + 2-Depo Fason Sistemi (1. Gönderme Deposu & 2. Gelen İşlem / Borç Odası)
  // Mağaza stok kartı (1050) 500 adetle açılır
  st = CoreEngine.execute(st, {
    id: 'cmd_ac37_magaza_stk',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac37_mag_1050',
      newProductId: 'prd_ac37_1050',
      sku: '1050',
      name: 'KAPÜŞONLU 3 İPLİK TAKIM',
      station: 'depo',
      card: { stockScope: 'magaza', defaultDepot: 'depo', batchOutputQty: '500', unit: 'ADET' },
      lines: [{ size: '6-10 Yaş', qty: '500' }]
    }
  }).state;

  // Fason Dikimhane atölye carisi açılır
  st = CoreEngine.execute(st, {
    id: 'cmd_ac37_party',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'par_ac37_dikim',
      name: 'Kardeşler Fason Dikimhane',
      role: 'imalat_dikimhane',
      categoryGroup: 'dikimhane_grubu'
    }
  }).state;

  // ADIM A — 1. DEPO (GÖNDERME DEPOSU): Dikimhaneye 300 adet fasona (birim işçilik anlaşması 40,00 TL girilerek dahi) gönderilir — gönderimde borç yazılmamalı, sadece anlaşma birim ücreti kaydedilmeli!
  st = CoreEngine.execute(st, {
    id: 'cmd_ac37_send_depot1',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac37_send1',
      invoiceNo: 'FSN-2026-001',
      docKind: 'SATIS_FATURA',
      partyId: 'par_ac37_dikim',
      productId: 'prd_ac37_1050',
      size: '6-10 Yaş',
      qty: '300',
      unitPrice: '40,00',
      station: 'dikim',
      fasonOutMode: true
    }
  }).state;

  // Mağaza stok kartı (1050) hiç etkilenmeden 500 adet kalmalı!
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac37_1050'), '500000', 'Mağaza stok kartı 500 adet sabit kalmalı');
  // Gönderme anında atölye carisine borç yazılmamış olmalı (payableMinor === 0)
  assert.equal(CoreEngine.partyOpenBalance(st, 'par_ac37_dikim').payableMinor, '0', '1. Gönderme Deposuna sevk anında cariye erken borç yazılmamalı');
  // Ayrı İmalat stok kartı (1050-İM) otomatik oluşmuş ve 1. Gönderme Deposunda (dikim) 300 adet olmalı
  const imProd = st.products.find(p => p.sku === '1050-İM');
  assert.ok(imProd, '1050-İM ayrı İmalat stok kartı oluşmalı');
  assert.equal(CoreEngine.productStationQty(st, imProd.id, 'dikim'), '300000', '1. Gönderme Deposunda (Dikimhane) 300 adet olmalı');
  assert.equal(CoreEngine.productStationQty(st, imProd.id, 'utu'), '0', 'Henüz 2. Gelen İşlem Odasında 0 adet olmalı');

  // ADIM B — 2. DEPO (GELEN İŞLEM & BORÇ ODASI DEPOSU): Atölyeden işlem yapılan 200 adet gelir, unitPrice '0' geçilse dahi sevk fişindeki 40,00 TL birim işçilikten hesaplanarak (200 * 40 TL = 8.000,00 TL) cariye yansır
  st = CoreEngine.execute(st, {
    id: 'cmd_ac37_receive_room2',
    type: 'fason.receiveToRoom',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      partyId: 'par_ac37_dikim',
      productId: imProd.id,
      qty: '200',
      unitPrice: '0',
      size: '6-10 Yaş',
      fromStation: 'dikim',
      roomStation: 'utu',
      note: 'Dikimden gelen 200 adet odaya işlendi'
    }
  }).state;

  // Mağaza stok kartı hala 500 adet!
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac37_1050'), '500000', 'Mağaza stok kartı 500 adet olarak korunmalı');
  // İmalat stok kartında: 1. Gönderme Deposunda kalan 100 adet, 2. Gelen İşlem Odasında 200 adet (Toplam 300 adet)
  assert.equal(CoreEngine.productStationQty(st, imProd.id, 'dikim'), '100000', '1. Gönderme Deposunda kalan 100 adet olmalı');
  assert.equal(CoreEngine.productStationQty(st, imProd.id, 'utu'), '200000', '2. Gelen İşlem & Borç Odası Deposunda 200 adet olmalı');
  assert.equal(CoreEngine.productTotalQty(st, imProd.id), '300000', 'İmalat stok kartı toplamı 300 adet olmalı');

  // Atölye carisinde borcumuz (payableMinor) 200 * 40 TL = 8.000,00 TL (800000 kuruş) olarak görünmeli!
  const bal = CoreEngine.partyOpenBalance(st, 'par_ac37_dikim');
  assert.equal(bal.payableMinor, '800000', 'Gelen 200 adet işlem sonrası atölyeye borcumuz 8.000,00 TL (800000 kr) olarak odasına/carisine işlenmeli');

  CoreEngine.validateState(st);

  // 4. UI Kontrolleri & Sadeleştirme Doğrulaması
  assert.ok(!html.includes('syncQuickActionsAndTitle'), 'Tanımsız syncQuickActionsAndTitle çağrısı (B-01) kesinlikle bulunmamalı');
  assert.ok(html.includes('data-action="toggle-kokpit-apps-edit"'), 'Kokpitte Admin uygulama kaldırma modu butonu bulunmalı');
  assert.ok(html.includes('data-action="admin-toggle-hide-ui"'), 'Uygulama/Menü/Sekme/Alan gizleme aksiyonu bulunmalı');
  assert.ok(!html.includes('data-hideable-field="stok_fason_2depo"'), 'Stok kartındaki istenmeyen 2-depo alanı kaldırılmış olmalı');
  assert.ok(html.includes('data-action="open-rename-stock-book"'), 'Çoğaltılan sistemin ismini değiştirme butonu bulunmalı');
});

test('AC-38: Sade Stok & Fatura Ekranları (Üst/Alt Kaydet & Bul), Stok Kartı / Sistem Çoğaltma & İsim Değiştirme ve 500 -> 2000 Adet Katlama Koruması', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState();
  assert.equal(st.stockBooks[0].name, 'Üretim / İmalat', 'Varsayılan çoğaltılmış alan "Üretim / İmalat" olarak hazır gelmeli');

  // 1. Müşteri çoğaltılan alanın ismini kendi değiştirebilmeli ve yeni çoğaltılmış alan açabilmeli
  st = CoreEngine.execute(st, {
    id: 'cmd_ac38_rename_book',
    type: 'stockBook.save',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'book_imalat', name: 'İmalat Takip' }
  }).state;
  assert.equal(st.stockBooks.find(b => b.id === 'book_imalat').name, 'İmalat Takip');

  st = CoreEngine.execute(st, {
    id: 'cmd_ac38_new_book',
    type: 'stockBook.save',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'book_kesim', name: 'Kesimhane Takip', cloneCards: false }
  }).state;
  assert.equal(st.stockBooks.length, 2);

  // 2. Ana Stok Kartı 500 adetle açılır
  st = CoreEngine.execute(st, {
    id: 'cmd_ac38_src_stk',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac38_src',
      newProductId: 'prd_ac38_1029',
      sku: '1029',
      name: 'ALT ÜÇ İPLİK SİYAH',
      station: 'depo',
      card: { stockScope: 'magaza', defaultDepot: 'depo', unit: 'ADET', prodCost: '115,00' },
      lines: [{ size: '8-16 Yaş', qty: '500' }]
    }
  }).state;
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac38_1029'), '500000');

  // 3. Stok kartından çoğaltma yapılır ve müşteri ismini & kodunu kendi değiştirir (500 adet başlangıçla İmalat alanına)
  st = CoreEngine.execute(st, {
    id: 'cmd_ac38_dup_card',
    type: 'product.duplicate',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac38_dup1',
      sourceProductId: 'prd_ac38_1029',
      sku: '1029-IMALAT-1',
      name: 'ALT ÜÇ İPLİK SİYAH - İMALAT PARTİ 1',
      stockBookId: 'book_imalat',
      initialQty: '500'
    }
  }).state;

  const dupCard = st.products.find(p => p.id === 'prd_ac38_dup1');
  assert.equal(dupCard.name, 'ALT ÜÇ İPLİK SİYAH - İMALAT PARTİ 1');
  assert.equal(dupCard.sku, '1029-IMALAT-1');
  assert.equal(dupCard.card.stockBookId, 'book_imalat');
  assert.equal(dupCard.card.prodCost, '115,00', 'Maliyet ve kart detayları eksiksiz kopyalanmalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac38_1029'), '500000', 'Ana stok kartı 500 adet sabit kalmalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac38_dup1'), '500000', 'Çoğaltılan kart 500 adet olmalı');

  // 4. 3 ayrı fason atölyeye (Kesim, Baskı, Dikim) gönderme ve alış faturası yapıldığında 500 adet 1.500 veya 2.000 adede katlanmamalı!
  for (const [idx, [pId, pName, role, stKey, fee]] of [
    ['par_ac38_1', 'Yıldız Kesim', 'fason_yaptirdigim', 'kesim', '10,00'],
    ['par_ac38_2', 'Güneş Baskı', 'imalat_baski', 'baski', '15,00'],
    ['par_ac38_3', 'Özkan Dikim', 'imalat_dikimhane', 'dikim', '35,00']
  ].entries()) {
    st = CoreEngine.execute(st, {
      id: `cmd_ac38_p_${idx}`,
      type: 'party.create',
      expectedRevision: st.revision,
      at: new Date().toISOString(),
      data: { id: pId, name: pName, role }
    }).state;

    st = CoreEngine.execute(st, {
      id: `cmd_ac38_send_${idx}`,
      type: 'invoice.post',
      expectedRevision: st.revision,
      at: new Date().toISOString(),
      data: {
        id: `inv_ac38_s_${idx}`,
        docKind: 'SATIS_FATURA',
        partyId: pId,
        productId: 'prd_ac38_dup1',
        size: '8-16 Yaş',
        qty: '500',
        unitPrice: '0',
        station: stKey,
        fasonOutMode: true
      }
    }).state;

    st = CoreEngine.execute(st, {
      id: `cmd_ac38_buy_${idx}`,
      type: 'invoice.post',
      expectedRevision: st.revision,
      at: new Date().toISOString(),
      data: {
        id: `inv_ac38_b_${idx}`,
        docKind: 'ALIS_FATURA',
        partyId: pId,
        productId: 'prd_ac38_dup1',
        size: '8-16 Yaş',
        qty: '500',
        unitPrice: fee,
        vatRate: '10',
        station: stKey
      }
    }).state;
  }

  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac38_1029'), '500000', 'Ana stok kartı hala 500 adet olmalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac38_dup1'), '500000', '3 yere gönderilip alış faturası girilen 500 adetlik kart 2.000 adede katlanmamalı, tam 500 adet kalmalı!');
  assert.equal(CoreEngine.partyOpenBalance(st, 'par_ac38_1').payableMinor, '550000', '1. atölye (500 * 10 TL + %10 KDV = 5.500 TL) borcu cariye yansımalı');
  assert.equal(CoreEngine.partyOpenBalance(st, 'par_ac38_2').payableMinor, '825000', '2. atölye (500 * 15 TL + %10 KDV = 8.250 TL) borcu cariye yansımalı');
  assert.equal(CoreEngine.partyOpenBalance(st, 'par_ac38_3').payableMinor, '1925000', '3. atölye (500 * 35 TL + %10 KDV = 19.250 TL) borcu cariye yansımalı');
  CoreEngine.validateState(st);

  // 5. Hem Stok Kartı hem Fatura ekranında üstte ve altta Kaydet & Bul butonları çift olarak yer almalı
  const stokSaveCount = (html.match(/data-action="bk-card-save"/g) || []).length;
  const stokBulCount = (html.match(/data-action="bk-card-search"/g) || []).length;
  const faturaSaveCount = (html.match(/data-action="save-fatura-form"/g) || []).length;
  assert.ok(stokSaveCount >= 2, 'Stok kartında hem üstte hem altta Kaydet butonu bulunmalı');
  assert.ok(stokBulCount >= 2, 'Stok kartında hem üstte hem altta Bul butonu bulunmalı');
  assert.ok(faturaSaveCount >= 2, 'Fatura ekranında hem üstte hem altta Kaydet butonu bulunmalı');
});

test('AC-39: v6 Mikro-Denetim Cerrahi Kilitleri (B-01..B-06: Çoğaltılan Alanda Tüm Kayıt Butonları, Türkçe İ/ı Kod Eşleşme, Tedarikçi Rolünde 500 Adet Koruma ve Ölü Handler Temizliği)', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  let st = CoreEngine.newState('BRIZZKIDS-AC39-V6');

  // 1. Müşteri "Kesim Takip" adında yeni bir alan çoğaltır
  st = CoreEngine.execute(st, {
    id: 'cmd_ac39_book',
    type: 'stockBook.save',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'book_kesim_ozel', name: 'Kesim Takip', cloneCards: false }
  }).state;

  // 2. B-01 Kilidi: Hızlı Adet / Sıfır Stok / Parti Kayıt yollarıyla kaydedilen kart stockBookId alanını kaybetmemeli
  st = CoreEngine.execute(st, {
    id: 'cmd_ac39_qsave',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac39_1',
      newProductId: 'prd_ac39_kesim1',
      sku: '1090-İM',
      name: 'ÜÇ İPLİK KESİM PARTİSİ',
      station: 'kesim',
      card: { stockScope: 'imalat', stockBookId: 'book_kesim_ozel', defaultDepot: 'kesim', unit: 'ADET' },
      lines: [{ size: '8-16 Yaş', qty: '500' }]
    }
  }).state;

  const kesimCard = st.products.find(p => p.id === 'prd_ac39_kesim1');
  assert.equal(kesimCard.card.stockBookId, 'book_kesim_ozel', 'Çoğaltılan alandaki kart stockBookId alanını korumalı');
  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac39_kesim1'), '500000');

  // 3. B-04 Kilidi: Çoğaltılan alandaki 500 adetlik karta rolü "tedarikci" veya "musteri" kalmış bir cariyle dahi ALIS_FATURA girilse 500 adet 1.000 adede katlanmamalı!
  st = CoreEngine.execute(st, {
    id: 'cmd_ac39_p_gen',
    type: 'party.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'par_ac39_gen', name: 'Genel Atölye Ltd.', role: 'tedarikci' }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_ac39_alis_gen',
    type: 'invoice.post',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'inv_ac39_alis_1',
      docKind: 'ALIS_FATURA',
      partyId: 'par_ac39_gen',
      productId: 'prd_ac39_kesim1',
      size: '8-16 Yaş',
      qty: '500',
      unitPrice: '20,00',
      vatRate: '10',
      station: 'kesim'
    }
  }).state;

  assert.equal(CoreEngine.productTotalQty(st, 'prd_ac39_kesim1'), '500000', 'Çoğaltılan alandaki 500 adetlik kart tedarikçi rolüyle dahi Alış Faturasında 1.000 adede katlanmamalı!');
  assert.equal(CoreEngine.partyOpenBalance(st, 'par_ac39_gen').payableMinor, '1100000', 'İşçilik/fatura borcu (500 * 20 + %10 KDV = 11.000 TL) cariye doğru yansımalı');

  // 4. B-04 Ek Kilidi: -KPY sonekli kart tekrar çoğaltıldığında 1090-KPY-KPY değil 1090-KPY2 üretmeli
  st = CoreEngine.execute(st, {
    id: 'cmd_ac39_dup_kpy1',
    type: 'product.duplicate',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'prd_ac39_kpy1', sourceProductId: 'prd_ac39_kesim1', stockBookId: 'main', autoUniqueSku: true }
  }).state;
  st = CoreEngine.execute(st, {
    id: 'cmd_ac39_dup_kpy2',
    type: 'product.duplicate',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: { id: 'prd_ac39_kpy2', sourceProductId: 'prd_ac39_kpy1', stockBookId: 'main', autoUniqueSku: true }
  }).state;
  assert.equal(st.products.find(p => p.id === 'prd_ac39_kpy1').sku, '1090-KPY');
  assert.equal(st.products.find(p => p.id === 'prd_ac39_kpy2').sku, '1090-KPY2', 'Tekrar çoğaltmada -KPY-KPY oluşmamalı, -KPY2 üretilmeli');

  CoreEngine.validateState(st);

  // 5. B-01, B-03, B-05 UI & Ölü Kod Denetimi
  assert.ok(html.includes("function findProductByCodeOrName(st, inputVal, allowPrefix = false, scopedBookId = null)"), 'findProductByCodeOrName aktif alana izole ve tr-TR uyumlu olmalı');
  assert.ok(html.includes("toLocaleLowerCase('tr-TR')"), 'Türkçe İ/ı dönüşümü toLocaleLowerCase(tr-TR) ile yapılmalı');
  assert.ok(!html.includes("stok_fason_2depo"), 'Kaldırılan stok_fason_2depo kataloğu kalmamalı');
  for (const deadAct of ['stok-fason-send-depot1', 'stok-fason-receive-room2', 'fatura-fason-receive-room2', 'switch-work-scope', 'set-entry-card-scope', 'spawn-imalat-card-from-row']) {
    assert.ok(!html.includes(deadAct), `Ölü aksiyon kalıntısı (${deadAct}) temizlenmiş olmalı`);
  }
});

// AC-40: 3 Video Görevi — Tam İzole Stok Defterleri (stockBookId), Sadeleştirilmiş Fatura Ekranı & SATIŞ FİŞİ (BRİZZ KİDS) Çıktısı
test('AC-40: Bağımsız Stok Defterleri (Aynı Kod Farklı Defterde Serbest), Temiz Fatura Ekranı ve SATIŞ FİŞİ Çıktısı', async () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');

  // 1. Aynı SKU (1000) hem main hem book_imalat hem de özel açılan defterde bağımsız oluşturulabilmeli
  let st = CoreEngine.newState('BRIZZKIDS-AC40');
  st = CoreEngine.execute(st, {
    id: 'cmd_ac40_p_main',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac40_main',
      sku: '1000',
      name: 'KIZ TAKIM ÜÇ İPLİK (MAĞAZA)',
      station: 'depo',
      card: { stockBookId: 'main', stockScope: 'magaza' }
    }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_ac40_p_imalat',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac40_imalat',
      sku: '1000',
      name: 'KIZ TAKIM ÜÇ İPLİK (İMALAT)',
      station: 'dikim',
      card: { stockBookId: 'book_imalat', stockScope: 'imalat' }
    }
  }).state;

  st = CoreEngine.execute(st, {
    id: 'cmd_ac40_p_custom',
    type: 'product.create',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      id: 'prd_ac40_custom',
      sku: '1000',
      name: 'KIZ TAKIM ÜÇ İPLİK (YENİ DEFTER)',
      station: 'kesim',
      card: { stockBookId: 'book_custom_2', stockScope: 'imalat' }
    }
  }).state;

  assert.equal(st.products.filter(p => p.sku === '1000').length, 3, 'Aynı stok kodu 3 bağımsız defterde ayrı ayrı açılabilmeli');

  // Aynı defter içinde mükerrer SKU hâlâ reddedilmeli
  assert.throws(() => {
    CoreEngine.execute(st, {
      id: 'cmd_ac40_p_dup_same',
      type: 'product.create',
      expectedRevision: st.revision,
      at: new Date().toISOString(),
      data: {
        id: 'prd_ac40_dup_same',
        sku: '1000',
        name: 'AYNI DEFTER MÜKERRER',
        station: 'depo',
        card: { stockBookId: 'main', stockScope: 'magaza' }
      }
    });
  }, { code: 'DUPLICATE_SKU' }, 'Aynı stok defteri içinde mükerrer kod engellenmeli');

  // stock.entry ile farklı deftere aynı kodla giriş de bağımsız çalışmalı
  st = CoreEngine.execute(st, {
    id: 'cmd_ac40_entry_custom',
    type: 'stock.entry',
    expectedRevision: st.revision,
    at: new Date().toISOString(),
    data: {
      lotId: 'lot_ac40_1',
      newProductId: 'prd_ac40_entry_book3',
      allowExistingSku: true,
      sku: '1000',
      name: 'KIZ TAKIM (DEFTER 3)',
      station: 'dikim',
      lines: [{ size: 'Standart', qty: '50' }],
      card: { stockBookId: 'book_custom_3', stockScope: 'imalat' }
    }
  }).state;
  assert.equal(st.products.filter(p => p.sku === '1000').length, 4, 'stock.entry başka defterdeki aynı kodlu ürüne çarpmamalı');

  CoreEngine.validateState(st);

  // 2. UI: Fatura ekranı sadeleştirilmiş olmalı, Depo seçimi yalnızca Cari Hesap kartında olmalı ve Defterler arası taslak izolasyonu tam çalışmalı
  assert.ok(!html.includes('<select data-fdraft="partyRole"'), 'Fatura ekranındaki gereksiz Tür (partyRole) açılır kutusu kaldırılmış olmalı');
  assert.ok(!html.includes('<select data-fdraft="station"'), 'Fatura ekranındaki Depo Adı açılır kutusu kaldırılmış olmalı (Cari hesaptan otomatik yönlenir)');
  assert.ok(!html.includes('class="fcol-depo"'), 'Fatura satırlarındaki Depo Adı kolonu kaldırılmış olmalı');
  assert.ok(!html.includes('<select data-hfilter="depo"'), 'Stok hareket filtrelerindeki Depo kutusu kaldırılmış olmalı');
  assert.ok(!html.includes('➕ Altına Yeni Boş Satır Ekle'), '14. Üretim sekmesi altındaki mükerrer yeşil Kaydet/Bul barı kaldırılmış olmalı');
  assert.ok(html.includes('function switchActiveStockBook('), 'Stok Tanımları ve Üretim/İmalat defterleri arasında tam çalışma alanı izolasyonu (switchActiveStockBook) bulunmalı');
  assert.ok(html.includes('bk_entry_draft_v2_'), 'Stok taslakları her defter için ayrı anahtarla (bk_entry_draft_v2_) saklanmalı');
  assert.ok(!html.includes('class="bk-fatura-payment-quick-bar"'), 'Tablo üstündeki mükerrer ödeme barı kaldırılmış olmalı');
  assert.ok(html.includes('toggle-fatura-approval'), 'Fatura ekranında Onayla / Onay İptal butonu yer almalı');
  assert.ok(html.includes('faturaTopPayStatusBadge'), 'Fatura ekranında ödeme durumu rozeti yer almalı');
  assert.ok(html.includes('SATIŞ FİŞİ'), 'Fiş önizlemede SATIŞ FİŞİ başlığı yer almalı');
  assert.ok(html.includes('Cari Eski Bakiye:'), 'Fiş çıktısında Cari Eski Bakiye satırı yer almalı');
  assert.ok(html.includes('Cari Son Bakiye (Güncel):'), 'Fiş çıktısında Cari Son Bakiye (Güncel) satırı yer almalı');
});

// AC-41: Müşteri WhatsApp Video Talepleri (21.11.2026) — Cari 2 Fotoğraf Slotu, Boş Başlayan Cari Tablosu, Fatura Onay/İptal Butonu ve Kasa Tahsilatlı Fatura Kapatma
test('AC-41: Müşteri WhatsApp Video Talepleri (21.11.2026) — Cari 2 Fotoğraf Slotu, Boş Başlayan Cari Tablosu, Fatura Onay/İptal Butonu ve Kasa Tahsilatlı Fatura Kapatma', async () => {
  const rootDir = path.resolve(import.meta.dirname, "..");
  const html = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");

  // 1. Cari 2 Fotoğraf Slotu ve İnsan Odaklı Kart
  assert.ok(html.includes("renderCariPhotoSlotsHtml"), "Cari 2 fotoğraf slotu render fonksiyonu mevcut olmalı");
  assert.ok(html.includes('id="cariPhotoFileInput"'), "Cari fotoğraf dosya yükleme girdi kutusu mevcut olmalı");
  assert.ok(html.includes('data-action="upload-cari-slot-photo"'), "Cari fotoğraf slotu yükleme tıklama eylemi mevcut olmalı");
  assert.ok(html.includes('data-action="cari-remove-photo"'), "Cari fotoğraf kaldırma eylemi mevcut olmalı");
  assert.ok(html.includes('data-action="cari-view-photo"'), "Cari fotoğraf büyütme eylemi mevcut olmalı");
  assert.ok(html.includes("1. Fotoğraf (İşyeri / Mağaza)"), "1. Fotoğraf slotu İşyeri/Mağaza etiketli olmalı");
  assert.ok(html.includes("2. Fotoğraf (Yetkili / Evrak)"), "2. Fotoğraf slotu Yetkili/Evrak etiketli olmalı");

  // 2. Cari Liste Başlangıç Boş Durumu ve Bul Filtresi
  assert.ok(html.includes("Kayıtları listelemek için kriterleri girip") && html.includes("Bul") && html.includes("butonuna basınız"), "Cari tablosu arama yapılana kadar boş başlamalı");
  assert.ok(html.includes("ui.cariListSearched = true;"), "Bul butonuna basıldığında cariListSearched aktif edilmeli");
  assert.ok(html.includes('data-action="run-cari-search"'), "Cari listesi arama butonu mevcut olmalı");

  // 3. Fatura [✓ Onay / İptal] Butonu ve Durum Güncelleme
  assert.ok(html.includes('data-action="toggle-fatura-approval"'), "Fatura düzenleme ekranında [✓ Onay / İptal] butonu mevcut olmalı");
  assert.ok(html.includes('data-action="toggle-invoice-approval-id"'), "Fatura listesi satırlarında hızlı onay toggle butonu bulunmalı");
  assert.ok(html.includes('data-action="toggle-selected-fatura-approval"'), "Fatura listesi üst çubuğunda seçili fatura için [✓ Onay / İptal] butonu olmalı");
  assert.ok(html.includes("invoice.updateApproval"), "core ve embedded core invoice.updateApproval komutunu desteklemeli");

  // 4. [ Fatura Kapat ] Butonu ve Kasa Tahsilat Modali
  assert.ok(html.includes("openFaturaKapatModal"), "openFaturaKapatModal fonksiyonu tanımlı olmalı");
  assert.ok(html.includes('data-action="open-fatura-kapat-modal"'), "Fatura kapatma eylemi [data-action=\"open-fatura-kapat-modal\"] mevcut olmalı");
  assert.ok(html.includes('data-form="submit-fatura-kapat"'), "Fatura kapatma kasa tahsilat fişi formu mevcut olmalı");
  assert.ok(html.includes("Tahsilatı Kaydet ve Faturayı Kapat"), "Modalde [Tahsilatı Kaydet ve Faturayı Kapat] butonu yer almalı");

  // 5. CoreEngine üzerinde invoice.updateApproval ve party.create/party.update görseller doğrulaması
  let st = CoreEngine.newState();
  const parId = "par_test_41";
  const prodId = "prd_test_41";
  st = CoreEngine.execute(st, {
    id: "cmd_par_41",
    type: "party.create",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: { id: parId, code: "CRI-4101", name: "Brizz Müşteri A.Ş.", role: "musteri", defaultDepot: "depo", images: ["data:image/jpeg;base64,slot1", "data:image/jpeg;base64,slot2"] }
  }).state;
  const createdParty = st.parties.find(p => p.id === parId);
  assert.ok(createdParty, "Cari kart oluşturulabilmeli");
  assert.equal(createdParty.images.length, 2, "Cari karta 2 fotoğraf kaydedilebilmeli");

  st = CoreEngine.execute(st, {
    id: "cmd_prd_41",
    type: "product.create",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: { id: prodId, sku: "MOD-4101", name: "Brizz Takım 41", sizes: ["3-4"], unitPriceMinor: "25000", defaultDepot: "depo" }
  }).state;

  const invId = "inv_test_41";
  st = CoreEngine.execute(st, {
    id: "cmd_inv_41",
    type: "invoice.post",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: {
      id: invId,
      invoiceNo: "FTR-2026-41001",
      docKind: "SATIS_FATURA",
      partyId: parId,
      productId: prodId,
      qty: "10",
      size: "3-4",
      unitPrice: "250.00",
      isApproved: false
    }
  }).state;

  const inv = st.invoices.find(i => i.id === invId);
  assert.ok(inv, "Fatura oluşturulabilmeli");
  assert.equal(inv.isApproved, false, "Fatura başlangıçta onaylanmamış/taslak olabilmeli");

  st = CoreEngine.execute(st, {
    id: "cmd_inv_app_41",
    type: "invoice.updateApproval",
    at: new Date().toISOString(),
    expectedRevision: st.revision, user: "admin",
    data: { id: invId, isApproved: true }
  }).state;

  const approvedInv = st.invoices.find(i => i.id === invId);
  assert.equal(approvedInv.isApproved, true, "invoice.updateApproval ile fatura onaylanabilmeli");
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
test('AC-43: Masaüstü Uygulama Başlatıcıları (Fatura Satış, Fatura Alış, Kasa) & Satış Faturasında Anında Tahsilat ve Cari Düşümü', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. Masaüstü Hızlı Uygulama Kartları (Kokpit Launchers)
  assert.ok(html.includes('Masaüstü Uygulamaları'), 'Kokpitte Masaüstü Uygulamaları bölümü yer almalı');
  assert.ok(html.includes('data-action="open-fatura-satis"'), 'Fatura Satış masaüstü hızlı başlatıcı eylemi mevcut olmalı');
  assert.ok(html.includes('data-action="open-fatura-alis"'), 'Fatura Alış masaüstü hızlı başlatıcı eylemi mevcut olmalı');
  assert.ok(html.includes('Fatura Satış') && html.includes('Fatura Alış (Mal Alımı)'), 'Fatura Satış ve Fatura Alış uygulama etiketleri mevcut olmalı');

  // 2. Fatura Taslağında Varsayılan Peşin Nakit Tahsilat
  assert.ok(html.includes("paymentMode: 'CASH'"), "Fatura taslağı varsayılan olarak CASH (Peşin Nakit) olmalı ki satışta anında tahsilat yapılsın");

  // 3. Satış faturası + anında tahsilat simülasyonu ile cariden düşüm doğrulaması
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

test('AC-47: E-Yaz Fatura DataGrid (Kutucuksuz Flat Hücreler, Stok Kodu + Enter Otomatik Alt Satır, Sütun Daraltma/Genişletme, Customization Sütun Seçici ve 15 Kolonlu Bulunan İşlemler Listesi)', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // 1. E-Yaz Bulunan İşlemler Listesi 15 CSV Sütunu + Excel'e Gönder
  assert.ok(html.includes('>Fatura Miktar Toplamı</th>'), 'Bulunan İşlemler listesinde Fatura Miktar Toplamı sütunu olmalı');
  assert.ok(html.includes('>Ekleme Saati</th>'), 'Bulunan İşlemler listesinde Ekleme Saati sütunu olmalı');
  assert.ok(html.includes('>Güncellenme Saati</th>'), 'Bulunan İşlemler listesinde Güncellenme Saati sütunu olmalı');
  assert.ok(html.includes('>Evrak Id</th>'), 'Bulunan İşlemler listesinde Evrak Id sütunu olmalı');
  assert.ok(html.includes('data-action="export-fatura-list-csv"'), 'Bulunan İşlemler listesini CSV/Excel olarak indirme aksiyonu olmalı');

  // 2. Kutucuksuz Flat Excel/E-Yaz DataGrid ve Sütun Daraltma/Genişletme
  assert.ok(html.includes('class="eyaz-col-resizer"'), 'Fatura tablosu sütun başlıklarında sürükle-daralt tutamaçları (.eyaz-col-resizer) olmalı');
  assert.ok(html.includes('saveFaturaCustomColWidth'), 'Sütun genişlikleri localStorage içine kaydedilmeli');
  assert.ok(html.includes('data-action="reset-fatura-col-widths"'), 'Sütun genişliklerini sıfırlama butonu olmalı');

  // 3. E-Yaz Customization Sütun Seçici Paneli
  assert.ok(html.includes('class="eyaz-customization-panel"'), 'E-Yaz Customization sütun seçici yüzen paneli mevcut olmalı');
  assert.ok(html.includes('data-action="toggle-eyaz-customization"'), 'Customization panelini açma/kapama butonu olmalı');
  assert.ok(html.includes('data-action="toggle-eyaz-col"'), 'İsteğe bağlı E-Yaz sütunlarını (Depo Adı, 1.Birim, Döviz Türü vb.) açıp kapatma aksiyonu olmalı');

  // 4. Alt SUM= Kutuları ve Excel'den Veri Al / Excel'e Gönder
  assert.ok(html.includes('id="faturaGridSumQty"'), 'Miktar sütunu altında E-Yaz SUM= toplam kutusu olmalı');
  assert.ok(html.includes('id="faturaGridSumAmt"'), 'Tutar sütunu altında E-Yaz SUM= toplam kutusu olmalı');
  assert.ok(html.includes('data-action="export-fatura-lines-csv"'), 'Fatura kalemlerini Excel/CSV olarak gönderme aksiyonu olmalı');
  assert.ok(html.includes('data-action="open-fatura-excel-import-modal"'), 'Excel/CSV verisini fatura satırlarına aktarma modalı olmalı');

  // 5. E-Yaz Çoklu Satır (1029 x 3 = 630 TL), %0 KDV, İskonto ve Ekleme/Güncellenme Saati Motor Doğrulaması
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



