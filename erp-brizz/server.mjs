/* BrizzKids ERP V10.4 — Production Node.js + SQLite WAL + Auth + RBAC + SSE + Auto-Backup Server */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import {
  DomainError,
  newState,
  ensureExtendedCollections,
  execute,
  validateState,
  defaultErpUsers,
  buildGibUblInvoiceXml,
  stripCostsFromState
} from './core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_COOKIE = 'bk_sid';
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_CONCURRENT_SCRYPT = 4;
const MAX_SCRYPT_QUEUE = 64;
const MAX_RATE_ENTRIES = 5000;
const MAX_SSE_CLIENTS = 200;
const MAX_SSE_PER_SESSION = 16;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const DUMMY_SALT = '00112233445566778899aabbccddeeff';
const DUMMY_HASH = crypto.scryptSync('BrizzKidsDummyTimingGuard!2026', DUMMY_SALT, 64, SCRYPT_PARAMS).toString('hex');

let activeScryptCount = 0;
const scryptWaitQueue = [];

function runScryptSlot(password, salt) {
  return new Promise((resolve, reject) => {
    const startTask = () => {
      activeScryptCount += 1;
      crypto.scrypt(String(password ?? ''), salt, 64, SCRYPT_PARAMS, (err, derivedKey) => {
        activeScryptCount -= 1;
        const nextTask = scryptWaitQueue.shift();
        if (nextTask) nextTask();
        if (err) reject(err);
        else resolve(derivedKey);
      });
    };
    if (activeScryptCount < MAX_CONCURRENT_SCRYPT) {
      startTask();
    } else if (scryptWaitQueue.length < MAX_SCRYPT_QUEUE) {
      scryptWaitQueue.push(startTask);
    } else {
      const busyErr = new Error('Kimlik doğrulama kuyruğu yoğun; lütfen birkaç saniye sonra tekrar deneyin.');
      busyErr.statusCode = 503;
      busyErr.code = 'AUTH_BUSY';
      reject(busyErr);
    }
  });
}

const DESTRUCTIVE_COMMANDS = new Set([
  'product.delete', 'lot.delete', 'lot.void', 'bom.delete', 'party.delete',
  'route.delete', 'route.void', 'dispatch.delete', 'dispatch.void',
  'payment.delete', 'cash.delete', 'invoice.delete', 'cheque.delete',
  'quote.delete', 'crm.deleteNote', 'mrp.workOrderDelete', 'mrp.removeDef',
  'defs.removeGeneral', 'card.delete', 'alarm.delete', 'task.delete',
  'stock.mergeCards', 'user.delete'
]);

const ADMIN_ONLY_COMMANDS = new Set([
  'user.save', 'user.delete', 'defs.saveMandatory'
]);

const ROLE_ALLOWED_PREFIXES = {
  MUHASEBE: [
    'party.', 'dispatch.', 'invoice.', 'payment.', 'cash.', 'cheque.',
    'loan.', 'quote.', 'crm.', 'card.', 'po.', 'fire.post', 'tdhp.',
    'stockBook.', 'product.togglePassive', 'stock.excelPriceImport',
    'stock.quickBulkUpdate', 'ecom.', 'alarm.done', 'alarm.snooze',
    'task.toggle', 'meta.markBackup'
  ],
  URETIM: [
    'product.create', 'product.update', 'stock.entry', 'stock.countAdjust',
    'meta.addChip', 'bom.', 'route.', 'fire.post', 'mrp.', 'po.',
    'party.create', 'alarm.', 'task.'
  ],
  DEPO: [
    'product.create', 'product.update', 'stock.entry', 'stock.countAdjust',
    'meta.addChip', 'route.', 'dispatch.', 'party.create', 'po.receive',
    'ecom.orderFulfill', 'alarm.done', 'alarm.snooze', 'task.toggle'
  ],
  ETICARET: [
    'ecom.', 'quote.', 'dispatch.', 'party.create', 'party.update',
    'crm.saveNote', 'product.update', 'alarm.done', 'alarm.snooze', 'task.toggle'
  ]
};

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function sha256FileSync(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const hash = crypto.createHash('sha256');
    const chunk = Buffer.allocUnsafe(65536);
    let sizeBytes = 0;
    let firstChecked = false;
    let sqliteHeaderOk = false;
    while (true) {
      const bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (bytesRead <= 0) break;
      if (!firstChecked) {
        firstChecked = true;
        sqliteHeaderOk = bytesRead >= 16 && chunk.subarray(0, 16).toString('latin1') === 'SQLite format 3\0';
      }
      sizeBytes += bytesRead;
      hash.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
    }
    return { sizeBytes, sha256: hash.digest('hex'), sqliteHeaderOk };
  } finally {
    fs.closeSync(fd);
  }
}

function normalizeUsername(raw) {
  return String(raw || '').trim().toLocaleUpperCase('tr-TR');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64, SCRYPT_PARAMS).toString('hex');
  return { salt, hash };
}

async function hashPasswordAsync(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = await runScryptSlot(String(password), salt);
  return { salt, hash: derived.toString('hex') };
}

async function verifyPasswordConstantTimeAsync(password, salt, expectedHex) {
  let actual;
  try {
    actual = await runScryptSlot(String(password || ''), salt);
  } catch (err) {
    if (err?.code === 'AUTH_BUSY') throw err;
    return false;
  }
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch (_e) {
    return false;
  }
}

function safeEqualText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function generateStrongPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let core = '';
  for (let i = 0; i < 12; i++) core += alphabet[bytes[i] % alphabet.length];
  return `Bk!${core}`;
}

function classifyRoleKey(roleStr) {
  const r = String(roleStr || '').toLocaleUpperCase('tr-TR');
  if (r.includes('YÖNETİCİ') || r.includes('YONETICI') || r === 'ADMIN') return 'ADMIN';
  if (r.includes('MUHASEBE') || r.includes('FİNANS') || r.includes('FINANS')) return 'MUHASEBE';
  if (r.includes('ÜRETİM') || r.includes('URETIM') || r.includes('FASON')) return 'URETIM';
  if (r.includes('E-TİCARET') || r.includes('ETICARET')) return 'ETICARET';
  return 'DEPO';
}

export function authorizeCommand(user, cmdType) {
  if (!user || !user.active) {
    const err = new Error('Oturum yetkisi geçersiz veya kullanıcı pasif.');
    err.statusCode = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  const roleKey = classifyRoleKey(user.role);
  if (ADMIN_ONLY_COMMANDS.has(cmdType) && roleKey !== 'ADMIN') {
    const err = new Error('Bu işlem yalnızca Sistem Yöneticisi (Tam Yetki) rolüne açıktır.');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_ADMIN';
    throw err;
  }
  if (DESTRUCTIVE_COMMANDS.has(cmdType) && !user.canDelete && roleKey !== 'ADMIN') {
    const err = new Error(`"${user.username}" kullanıcısının kayıt silme / storno yetkisi bulunmuyor.`);
    err.statusCode = 403;
    err.code = 'FORBIDDEN_DELETE';
    throw err;
  }
  if (roleKey === 'ADMIN') return true;

  const allowed = ROLE_ALLOWED_PREFIXES[roleKey] || ROLE_ALLOWED_PREFIXES.DEPO;
  const match = allowed.some((prefix) =>
    prefix.endsWith('.') ? cmdType.startsWith(prefix) : cmdType === prefix
  );
  if (!match) {
    const err = new Error(`"${user.role}" rolü "${cmdType}" işlemini çalıştıramaz.`);
    err.statusCode = 403;
    err.code = 'FORBIDDEN_ROLE';
    throw err;
  }
  return true;
}

export function sanitizeStateForUser(state, user) {
  if (!user || user.canSeeCost || classifyRoleKey(user.role) === 'ADMIN') {
    return state;
  }
  return stripCostsFromState(state);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (_e) { out[k] = v; }
  }
  return out;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('İstek gövdesi izin verilen 2 MB sınırını aşıyor.');
        err.statusCode = 413;
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (total === 0) { resolve({}); return; }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (_e) {
        const err = new Error('Geçersiz JSON gövdesi.');
        err.statusCode = 400;
        err.code = 'BAD_JSON';
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function applySecurityHeaders(res, isHtml = false) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (isHtml) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; media-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  applySecurityHeaders(res, false);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null) res.setHeader(k, v);
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

export function createBrizzServer(options = {}) {
  const rootDir = options.rootDir || __dirname;
  const dataDir = options.dataDir || process.env.BRIZZKIDS_DATA_DIR || path.join(rootDir, 'data');
  const backupDir = path.join(dataDir, 'backups');
  const dbPath = path.join(dataDir, 'brizzkids.sqlite');
  const credentialsFile = options.credentialsFile || path.join(rootDir, 'GIRIS_BILGILERI.local.txt');
  const sessionTtlMs = Number(options.sessionTtlMs || process.env.BRIZZKIDS_SESSION_TTL_MS || 12 * 60 * 60 * 1000);
  const backupIntervalMs = Number(options.backupIntervalMs ?? process.env.BRIZZKIDS_BACKUP_INTERVAL_MS ?? 60 * 60 * 1000);
  const maxBackups = Number(options.maxBackups || process.env.BRIZZKIDS_MAX_BACKUPS || 48);
  const trustProxy = Boolean(options.trustProxy ?? (process.env.BRIZZKIDS_TRUST_PROXY === '1'));

  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA wal_autocheckpoint = 1000;

    CREATE TABLE IF NOT EXISTS erp_snapshots (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      instance_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      state_json TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS erp_command_log (
      revision INTEGER PRIMARY KEY,
      cmd_id TEXT NOT NULL UNIQUE,
      cmd_type TEXT NOT NULL,
      actor_username TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      state_sha256 TEXT NOT NULL,
      client_ip TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      branch TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      can_see_cost INTEGER NOT NULL DEFAULT 0,
      can_delete INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      csrf_token TEXT NOT NULL,
      user_agent TEXT,
      ip_addr TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES auth_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS backup_history (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      kind TEXT NOT NULL,
      revision INTEGER NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON auth_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_cmd_type ON erp_command_log(cmd_type);
  `);

  const walRow = db.prepare('PRAGMA journal_mode').get();
  const walMode = String(walRow?.journal_mode || '').toLowerCase();

  // Bootstrap initial users & clean production snapshot (ZERO DEMO DATA)
  const initialCredentials = [];
  const existingUsersCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM auth_users').get().cnt);
  if (existingUsersCount === 0) {
    const nowIso = new Date().toISOString();
    const seedUsers = defaultErpUsers();
    const insertUser = db.prepare(`
      INSERT INTO auth_users (
        id, username, full_name, role, branch, password_salt, password_hash,
        can_see_cost, can_delete, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const envAdminPwd = options.adminPassword || process.env.BRIZZKIDS_ADMIN_PASSWORD || '';
    for (const u of seedUsers) {
      const uname = normalizeUsername(u.username);
      const isAdmin = classifyRoleKey(u.role) === 'ADMIN';
      const plainPwd = (isAdmin && envAdminPwd) ? envAdminPwd : (options.defaultUserPassword || generateStrongPassword());
      const { salt, hash } = hashPassword(plainPwd);
      insertUser.run(
        u.id,
        uname,
        u.fullName,
        u.role,
        u.branch,
        salt,
        hash,
        u.canSeeCost ? 1 : 0,
        u.canDelete ? 1 : 0,
        u.active !== false ? 1 : 0,
        nowIso,
        nowIso
      );
      initialCredentials.push({ username: uname, role: u.role, password: plainPwd, fullName: u.fullName });
    }

    const credLines = [
      'BRIZZKIDS ERP V10.4 — ÜRETİM ORTAMI İLK KURULUM GİRİŞ BİLGİLERİ',
      `Oluşturulma Zamanı: ${nowIso}`,
      'ÖNEMLİ: Bu dosya yerel sunucuda 0600 izniyle tutulur ve .gitignore ile Git deposuna gönderilmez.',
      'İlk girişten sonra Ayarlar -> Şifre Değiştir menüsünden parolalarınızı güncelleyin.',
      '------------------------------------------------------------------------------------',
      ...initialCredentials.map((c) => `${c.username.padEnd(12, ' ')} | ${c.role.padEnd(24, ' ')} | Şifre: ${c.password}  (${c.fullName})`),
      ''
    ].join('\n');
    const dataCredPath = path.join(dataDir, 'GIRIS_BILGILERI.local.txt');
    fs.writeFileSync(dataCredPath, credLines, { encoding: 'utf8', mode: 0o600 });
    if (path.resolve(credentialsFile) !== path.resolve(dataCredPath)) {
      try {
        fs.writeFileSync(credentialsFile, credLines, { encoding: 'utf8', mode: 0o600 });
      } catch (_roFsErr) { /* read-only container rootDir fallback: persisted in dataDir */ }
    }
  }

  function syncErpUsersIntoState(st) {
    const rows = db.prepare('SELECT id, username, full_name, role, branch, can_see_cost, can_delete, active FROM auth_users ORDER BY created_at ASC').all();
    st.erpUsers = rows.map((r) => ({
      id: r.id,
      username: r.username,
      code: r.username,
      fullName: r.full_name,
      role: r.role,
      roleName: r.role,
      branch: r.branch,
      canSeeCost: Boolean(r.can_see_cost),
      canDelete: Boolean(r.can_delete),
      perms: classifyRoleKey(r.role) === 'ADMIN'
        ? 'Tam Yetki (Tüm Modüller, Yedekleme, Kullanıcı Yönetimi)'
        : r.role,
      active: Boolean(r.active)
    }));
    return st;
  }

  const snapExists = db.prepare('SELECT id FROM erp_snapshots WHERE id = 1').get();
  if (!snapExists) {
    const fresh = newState('BRIZZKIDS-PROD-2026', 'Brizz Kids Çocuk Giyim San. ve Tic. Ltd. Şti.');
    fresh.userResetClean = true;
    syncErpUsersIntoState(fresh);
    validateState(fresh);
    const raw = JSON.stringify(fresh);
    const digest = sha256Hex(raw);
    db.prepare(`
      INSERT INTO erp_snapshots (id, instance_id, revision, state_json, sha256, updated_at, updated_by)
      VALUES (1, ?, 0, ?, ?, ?, 'SYSTEM_BOOTSTRAP')
    `).run(fresh.instanceId, raw, digest, new Date().toISOString());
  }

  function readVerifiedSnapshot() {
    const row = db.prepare('SELECT instance_id, revision, state_json, sha256, updated_at, updated_by FROM erp_snapshots WHERE id = 1').get();
    if (!row) throw new Error('SQLite ana durum kaydı bulunamadı.');
    const computed = sha256Hex(row.state_json);
    if (computed !== row.sha256) {
      const err = new Error('SQLite veri bütünlük özeti (SHA-256) uyuşmuyor! Güvenlik kilidi devreye girdi.');
      err.code = 'INTEGRITY_BREACH';
      err.statusCode = 500;
      throw err;
    }
    const parsed = ensureExtendedCollections(JSON.parse(row.state_json));
    validateState(parsed);
    return {
      state: parsed,
      revision: Number(row.revision),
      sha256: row.sha256,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by
    };
  }

  // Verify DB integrity on startup immediately
  readVerifiedSnapshot();

  // Bounded, proxy-aware login rate limiter (per IP+account + per-IP flood ceiling)
  const loginRateMap = new Map();

  function sweepLoginRateMap(now = Date.now()) {
    for (const [k, v] of loginRateMap.entries()) {
      if (v.resetAt <= now) loginRateMap.delete(k);
    }
  }

  function putRateEntry(key, val, now) {
    if (!loginRateMap.has(key) && loginRateMap.size >= MAX_RATE_ENTRIES) {
      sweepLoginRateMap(now);
      if (loginRateMap.size >= MAX_RATE_ENTRIES) {
        const oldestKey = loginRateMap.keys().next().value;
        if (oldestKey !== undefined) loginRateMap.delete(oldestKey);
      }
    }
    loginRateMap.set(key, val);
  }

  function checkLoginRateLimit(ip, uname) {
    const now = Date.now();
    const ipKey = `ip::${ip}`;
    const acctKey = `acct::${ip}::${uname || '_'}`;
    const ipRec = loginRateMap.get(ipKey);
    if (ipRec && ipRec.resetAt > now && ipRec.count >= 60) {
      const err = new Error('Ağ adresinizden çok fazla hatalı giriş denemesi yapıldı. Lütfen 5 dakika sonra tekrar deneyin.');
      err.statusCode = 429;
      err.code = 'RATE_LIMITED';
      throw err;
    }
    const acctRec = loginRateMap.get(acctKey);
    if (acctRec && acctRec.resetAt > now && acctRec.count >= 10) {
      const err = new Error('Bu kullanıcı kodu için çok fazla hatalı deneme yapıldı. Lütfen 5 dakika sonra tekrar deneyin.');
      err.statusCode = 429;
      err.code = 'RATE_LIMITED';
      throw err;
    }
  }

  function recordLoginFailure(ip, uname) {
    const now = Date.now();
    const windowMs = 5 * 60 * 1000;
    for (const key of [`ip::${ip}`, `acct::${ip}::${uname || '_'}`]) {
      const cur = loginRateMap.get(key);
      if (!cur || cur.resetAt <= now) {
        putRateEntry(key, { count: 1, resetAt: now + windowMs }, now);
      } else {
        cur.count += 1;
      }
    }
  }

  function clearAccountRateLimit(ip, uname) {
    loginRateMap.delete(`acct::${ip}::${uname || '_'}`);
  }

  function getClientIp(req) {
    if (trustProxy) {
      const xff = req.headers['x-forwarded-for'];
      const firstHop = (Array.isArray(xff) ? xff[0] : String(xff || '')).split(',')[0].trim();
      if (firstHop) return firstHop.slice(0, 64);
    }
    return String(req.socket?.remoteAddress || '127.0.0.1').slice(0, 64);
  }

  function resolveSession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE];
    if (!rawToken || rawToken.length < 32) return null;
    const tokenHash = sha256Hex(rawToken);
    const now = Date.now();
    const row = db.prepare(`
      SELECT s.token_hash, s.csrf_token, s.expires_at,
             u.id, u.username, u.full_name, u.role, u.branch, u.can_see_cost, u.can_delete, u.active
      FROM auth_sessions s
      JOIN auth_users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(tokenHash);
    if (!row) return null;
    if (Number(row.expires_at) <= now || !row.active) {
      db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    db.prepare('UPDATE auth_sessions SET last_seen_at = ? WHERE token_hash = ?').run(now, tokenHash);
    return {
      tokenHash,
      csrfToken: row.csrf_token,
      user: {
        id: row.id,
        username: row.username,
        fullName: row.full_name,
        role: row.role,
        branch: row.branch,
        canSeeCost: Boolean(row.can_see_cost),
        canDelete: Boolean(row.can_delete),
        active: Boolean(row.active)
      }
    };
  }

  function requireAuth(req, requireCsrf = false) {
    const sess = resolveSession(req);
    if (!sess) {
      const err = new Error('Oturum süresi doldu veya giriş yapılmadı.');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }
    if (requireCsrf) {
      if (req.headers['x-hh-request'] !== '1') {
        const err = new Error('Güvenlik başlığı (X-HH-Request) eksik.');
        err.statusCode = 403;
        err.code = 'CSRF_HEADER_MISSING';
        throw err;
      }
      const headerCsrf = String(req.headers['x-hh-csrf'] || '');
      if (!safeEqualText(headerCsrf, sess.csrfToken)) {
        const err = new Error('Güvenlik anahtarı (CSRF) doğrulanamadı; sayfayı yenileyin.');
        err.statusCode = 403;
        err.code = 'CSRF_INVALID';
        throw err;
      }
    }
    return sess;
  }

  // SSE Connected Terminals Registry
  const sseClients = new Map();
  let nextSseId = 1;

  function writeSseEvent(res, eventName, dataObj) {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(dataObj)}\n\n`);
    } catch (_e) { /* disconnected socket */ }
  }

  function broadcastSse(eventName, payload) {
    for (const client of sseClients.values()) {
      writeSseEvent(client.res, eventName, payload);
    }
  }

  function activeTerminalSummary() {
    const users = new Set();
    for (const c of sseClients.values()) users.add(c.username);
    return {
      connections: sseClients.size,
      uniqueUsers: [...users]
    };
  }

  function evictUserAccess(userId, exceptTokenHash = null) {
    if (!userId) return;
    if (exceptTokenHash) {
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?').run(userId, exceptTokenHash);
    } else {
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);
    }
    let closedAny = false;
    for (const [cid, client] of sseClients.entries()) {
      if (client.userId === userId && (!exceptTokenHash || client.tokenHash !== exceptTokenHash)) {
        try { client.res.end(); } catch (_e) {}
        sseClients.delete(cid);
        closedAny = true;
      }
    }
    if (closedAny) {
      broadcastSse('presence', activeTerminalSummary());
    }
  }

  // Online Hot Backup Engine (SQLite Backup API + Pre-Stamped lastBackupAt + Smart Revision Dedup + Streaming SHA-256 + Rotation)
  let backupInFlight = null;
  async function performOnlineBackup(kind = 'auto', actor = 'SYSTEM_CRON') {
    if (backupInFlight) return backupInFlight;
    backupInFlight = (async () => {
      const snap = readVerifiedSnapshot();

      if (kind === 'scheduled') {
        const latest = db.prepare('SELECT id, filename, revision, size_bytes, sha256, created_at FROM backup_history ORDER BY created_at DESC LIMIT 1').get();
        if (latest && Number(latest.revision) === snap.revision) {
          const latestFile = path.join(backupDir, path.basename(latest.filename));
          if (fs.existsSync(latestFile)) {
            return {
              skipped: true,
              reason: 'UNCHANGED_REVISION',
              id: latest.id,
              filename: latest.filename,
              kind,
              revision: snap.revision,
              sizeBytes: Number(latest.size_bytes),
              sha256: latest.sha256,
              createdBy: actor,
              createdAt: latest.created_at
            };
          }
        }
      }

      const createdAt = new Date().toISOString();
      let backupRevision = snap.revision;

      // Stamp lastBackupAt inside erp_snapshots BEFORE sqliteBackup so the .sqlite archive itself carries the exact timestamp
      db.exec('BEGIN IMMEDIATE');
      try {
        const cur = readVerifiedSnapshot();
        backupRevision = cur.revision;
        cur.state.lastBackupAt = createdAt;
        const updatedRaw = JSON.stringify(cur.state);
        const updatedSha = sha256Hex(updatedRaw);
        db.prepare('UPDATE erp_snapshots SET state_json = ?, sha256 = ?, updated_at = ? WHERE id = 1')
          .run(updatedRaw, updatedSha, createdAt);
        db.exec('COMMIT');
      } catch (preErr) {
        try { db.exec('ROLLBACK'); } catch (_e) {}
        throw preErr;
      }

      const ts = createdAt.replace(/[:.]/g, '-');
      const bkpId = `bkp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const filename = `brizzkids_rev${backupRevision}_${ts}.sqlite`;
      const destPath = path.join(backupDir, filename);

      await sqliteBackup(db, destPath);
      try { fs.chmodSync(destPath, 0o600); } catch (_e) {}

      const { sizeBytes, sha256: fileSha, sqliteHeaderOk } = sha256FileSync(destPath);
      if (!sqliteHeaderOk || sizeBytes < 4096) {
        try { fs.unlinkSync(destPath); } catch (_e) {}
        const bErr = new Error('Oluşturulan SQLite yedek dosyası başlık doğrulamasından geçemedi.');
        bErr.code = 'BACKUP_INVALID';
        bErr.statusCode = 500;
        throw bErr;
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          INSERT INTO backup_history (id, filename, kind, revision, size_bytes, sha256, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(bkpId, filename, kind, backupRevision, sizeBytes, fileSha, actor, createdAt);

        // Prune old backups beyond maxBackups
        const allBackups = db.prepare('SELECT id, filename FROM backup_history ORDER BY created_at DESC').all();
        if (allBackups.length > maxBackups) {
          const toRemove = allBackups.slice(maxBackups);
          const delStmt = db.prepare('DELETE FROM backup_history WHERE id = ?');
          for (const old of toRemove) {
            delStmt.run(old.id);
            const oldFile = path.join(backupDir, path.basename(old.filename));
            if (fs.existsSync(oldFile)) {
              try { fs.unlinkSync(oldFile); } catch (_e) {}
            }
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch (_e) {}
        throw err;
      }

      try { db.exec('PRAGMA wal_checkpoint(PASSIVE);'); } catch (_e) {}

      const record = {
        skipped: false,
        id: bkpId,
        filename,
        kind,
        revision: backupRevision,
        sizeBytes,
        sha256: fileSha,
        createdBy: actor,
        createdAt
      };
      broadcastSse('backup_created', record);
      return record;
    })().finally(() => {
      backupInFlight = null;
    });
    return backupInFlight;
  }

  // Heartbeat & Automatic Backup Timers
  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    sweepLoginRateMap(now);
    try { db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now); } catch (_e) {}
    for (const [cid, client] of sseClients.entries()) {
      try {
        client.res.write(': heartbeat\n\n');
      } catch (_e) {
        sseClients.delete(cid);
      }
    }
  }, 20000);
  heartbeatTimer.unref?.();

  let backupTimer = null;
  if (backupIntervalMs > 0) {
    backupTimer = setInterval(() => {
      performOnlineBackup('scheduled', 'AUTO_BACKUP').catch(() => {});
    }, backupIntervalMs);
    backupTimer.unref?.();
  }

  // Create initial safety backup if none exists yet
  const existingBackupCnt = Number(db.prepare('SELECT COUNT(*) AS cnt FROM backup_history').get().cnt);
  if (existingBackupCnt === 0 && !options.skipInitialBackup) {
    performOnlineBackup('initial', 'SYSTEM_INIT').catch(() => {});
  }

  let _servedIndexCache = null;
  function getServedIndexPayload() {
    const indexPath = path.join(rootDir, 'index.html');
    const stat = fs.statSync(indexPath);
    if (_servedIndexCache && _servedIndexCache.mtimeMs === stat.mtimeMs && _servedIndexCache.size === stat.size) {
      return _servedIndexCache;
    }
    const rawHtml = fs.readFileSync(indexPath, 'utf8');
    const bootstrapScript = `<script id="bk-p2-bootstrap">globalThis.__HH_P2_SQLITE_ACTIVE__=true;globalThis.__HH_P2_STATE_URL__="/api/state";globalThis.__HH_P2_CMD_URL__="/api/command";globalThis.__HH_P2_EVENTS_URL__="/api/events";</script>`;
    const catchupScript = `<script id="bk-p2-catchup">(function(){let inFlight=false;async function syncNow(reconnect){if(inFlight||typeof isOnlineAuthActive!=='function'||!isOnlineAuthActive()||typeof ui==='undefined'||!ui.ready)return;inFlight=true;try{const fresh=await readDatabase();if(fresh&&Number(fresh.revision??-1)!==Number(ui.state?.revision??-1)){ui.state=fresh;if(typeof isUserTypingInContent==='function'&&isUserTypingInContent()){_pendingCloudUiRefresh=true;updateTopChrome();}else{_pendingCloudUiRefresh=false;render();}}else if(typeof updateTopChrome==='function'){updateTopChrome();}if(reconnect&&typeof isP2Active==='function'&&isP2Active()&&(typeof _p2EventSource==='undefined'||!_p2EventSource||_p2EventSource.readyState===2)){startRealtimeSync();}}catch(_e){}finally{inFlight=false;}}if(typeof window!=='undefined'){window.addEventListener('online',()=>{void syncNow(true);});window.addEventListener('pageshow',()=>{void syncNow(true);});window.addEventListener('focus',()=>{void syncNow(true);});window.setInterval(()=>{if(typeof document!=='undefined'&&document.visibilityState==='visible'&&typeof ui!=='undefined'&&ui.ready&&!ui.sseConnected){void syncNow(true);}},15000);}if(typeof document!=='undefined'){document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){void syncNow(true);}});}})();</script>`;
    const fullHtml = rawHtml
      .replace('<script>\n/* MODULE core.mjs */', `${bootstrapScript}\n  <script>\n/* MODULE core.mjs */`)
      .replace('</body>', `${catchupScript}\n</body>`);
    const htmlBuf = Buffer.from(fullHtml, 'utf8');
    const gzipBuf = zlib.gzipSync(htmlBuf, { level: 6 });
    const etag = `"bk-${sha256Hex(htmlBuf).slice(0, 20)}"`;
    _servedIndexCache = { mtimeMs: stat.mtimeMs, size: stat.size, htmlBuf, gzipBuf, etag };
    return _servedIndexCache;
  }

  const startedAt = Date.now();

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const pathname = urlObj.pathname;
      const method = req.method || 'GET';

      // 1. Health Endpoint
      if (method === 'GET' && pathname === '/api/health') {
        const snap = readVerifiedSnapshot();
        sendJson(res, 200, {
          ok: true,
          status: 'healthy',
          engine: 'node-sqlite-wal',
          walMode,
          revision: snap.revision,
          sha256: snap.sha256,
          activeClients: sseClients.size,
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000)
        });
        return;
      }

      // 2. Session Probe (200 OK whether logged in or not, zero console 401 noise)
      if (method === 'GET' && pathname === '/api/auth/session') {
        const sess = resolveSession(req);
        if (!sess) {
          sendJson(res, 200, {
            ok: true,
            authenticated: false,
            serverMode: 'p2-sqlite-wal'
          });
          return;
        }
        const snap = readVerifiedSnapshot();
        sendJson(res, 200, {
          ok: true,
          authenticated: true,
          serverMode: 'p2-sqlite-wal',
          user: sess.user,
          revision: snap.revision,
          lastBackupAt: snap.state.lastBackupAt,
          presence: activeTerminalSummary()
        }, { 'X-HH-CSRF': sess.csrfToken });
        return;
      }

      // 3. Login Endpoint
      if (method === 'POST' && pathname === '/api/auth/login') {
        if (req.headers['x-hh-request'] !== '1') {
          sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'Güvenlik başlığı eksik.' });
          return;
        }
        const clientIp = getClientIp(req);
        const body = await readJsonBody(req);
        const uname = normalizeUsername(body.username);
        const password = String(body.password || '');
        checkLoginRateLimit(clientIp, uname);
        if (!uname || !password) {
          sendJson(res, 400, { ok: false, code: 'CREDENTIALS_REQUIRED', message: 'Kullanıcı kodu ve şifre zorunludur.' });
          return;
        }

        const userRow = db.prepare('SELECT * FROM auth_users WHERE username = ?').get(uname);
        const now = Date.now();

        if (!userRow) {
          await verifyPasswordConstantTimeAsync(password, DUMMY_SALT, DUMMY_HASH);
          recordLoginFailure(clientIp, uname);
          sendJson(res, 401, { ok: false, code: 'INVALID_LOGIN', message: 'Kullanıcı kodu veya şifre hatalı.' });
          return;
        }

        if (!userRow.active) {
          recordLoginFailure(clientIp, uname);
          sendJson(res, 403, { ok: false, code: 'USER_DISABLED', message: 'Bu kullanıcı hesabı pasif durumdadır.' });
          return;
        }

        if (Number(userRow.locked_until) > now) {
          const waitSec = Math.ceil((Number(userRow.locked_until) - now) / 1000);
          sendJson(res, 429, {
            ok: false,
            code: 'ACCOUNT_LOCKED',
            message: `Çok fazla hatalı şifre girildi. Hesap ${waitSec} saniye kilitli.`
          });
          return;
        }

        const validPwd = await verifyPasswordConstantTimeAsync(password, userRow.password_salt, userRow.password_hash);
        if (!validPwd) {
          recordLoginFailure(clientIp, uname);
          const attempts = Number(userRow.failed_attempts || 0) + 1;
          const lockUntil = attempts >= 5 ? now + 5 * 60 * 1000 : 0;
          db.prepare('UPDATE auth_users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
            .run(attempts >= 5 ? 0 : attempts, lockUntil, userRow.id);
          sendJson(res, 401, {
            ok: false,
            code: 'INVALID_LOGIN',
            message: lockUntil > 0
              ? '5 hatalı deneme nedeniyle hesap 5 dakika korumaya alındı.'
              : 'Kullanıcı kodu veya şifre hatalı.'
          });
          return;
        }

        db.prepare('UPDATE auth_users SET failed_attempts = 0, locked_until = 0 WHERE id = ?').run(userRow.id);
        clearAccountRateLimit(clientIp, uname);

        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = sha256Hex(rawToken);
        const csrfToken = crypto.randomBytes(24).toString('hex');
        const expiresAt = now + sessionTtlMs;

        db.prepare(`
          INSERT INTO auth_sessions (token_hash, user_id, csrf_token, user_agent, ip_addr, created_at, expires_at, last_seen_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          tokenHash,
          userRow.id,
          csrfToken,
          String(req.headers['user-agent'] || '').slice(0, 180),
          clientIp,
          now,
          expiresAt,
          now
        );

        const isHttps = req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket?.encrypted);
        const cookieFlags = [
          `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
          'HttpOnly',
          'SameSite=Strict',
          'Path=/',
          `Max-Age=${Math.floor(sessionTtlMs / 1000)}`
        ];
        if (isHttps) cookieFlags.push('Secure');

        const sessionUser = {
          id: userRow.id,
          username: userRow.username,
          fullName: userRow.full_name,
          role: userRow.role,
          branch: userRow.branch,
          canSeeCost: Boolean(userRow.can_see_cost),
          canDelete: Boolean(userRow.can_delete)
        };
        const snap = readVerifiedSnapshot();
        sendJson(res, 200, {
          ok: true,
          user: sessionUser,
          revision: snap.revision,
          state: sanitizeStateForUser(snap.state, sessionUser),
          presence: activeTerminalSummary()
        }, {
          'Set-Cookie': cookieFlags.join('; '),
          'X-HH-CSRF': csrfToken
        });
        return;
      }

      // 4. Logout Endpoint
      if (method === 'POST' && pathname === '/api/auth/logout') {
        const sess = requireAuth(req, true);
        db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sess.tokenHash);
        for (const [cid, client] of sseClients.entries()) {
          if (client.tokenHash === sess.tokenHash) {
            try { client.res.end(); } catch (_e) {}
            sseClients.delete(cid);
          }
        }
        broadcastSse('presence', activeTerminalSummary());
        sendJson(res, 200, { ok: true }, {
          'Set-Cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
        });
        return;
      }

      // 5. Change / Reset Password Endpoint
      if (method === 'POST' && pathname === '/api/auth/password') {
        const sess = requireAuth(req, true);
        const body = await readJsonBody(req);
        const targetUsername = body.targetUsername ? normalizeUsername(body.targetUsername) : sess.user.username;
        const newPassword = String(body.newPassword || '');
        if (newPassword.length < 8 || newPassword.length > 128) {
          sendJson(res, 400, { ok: false, code: 'WEAK_PASSWORD', message: 'Yeni şifre en az 8 karakter olmalıdır.' });
          return;
        }

        const isSelf = targetUsername === sess.user.username;
        const isAdmin = classifyRoleKey(sess.user.role) === 'ADMIN';
        if (!isSelf && !isAdmin) {
          sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'Başka bir kullanıcının şifresini yalnızca Yönetici sıfırlayabilir.' });
          return;
        }

        const targetRow = db.prepare('SELECT * FROM auth_users WHERE username = ?').get(targetUsername);
        if (!targetRow) {
          sendJson(res, 404, { ok: false, code: 'USER_NOT_FOUND', message: 'Kullanıcı bulunamadı.' });
          return;
        }

        if (isSelf && !isAdmin) {
          const curValid = await verifyPasswordConstantTimeAsync(String(body.currentPassword || ''), targetRow.password_salt, targetRow.password_hash);
          if (!curValid) {
            sendJson(res, 401, { ok: false, code: 'BAD_CURRENT_PASSWORD', message: 'Mevcut şifreniz doğrulanamadı.' });
            return;
          }
        } else if (isSelf && body.currentPassword) {
          const curValid = await verifyPasswordConstantTimeAsync(String(body.currentPassword || ''), targetRow.password_salt, targetRow.password_hash);
          if (!curValid) {
            sendJson(res, 401, { ok: false, code: 'BAD_CURRENT_PASSWORD', message: 'Mevcut şifreniz doğrulanamadı.' });
            return;
          }
        }

        const { salt, hash } = await hashPasswordAsync(newPassword);
        db.prepare('UPDATE auth_users SET password_salt = ?, password_hash = ?, failed_attempts = 0, locked_until = 0, updated_at = ? WHERE id = ?')
          .run(salt, hash, new Date().toISOString(), targetRow.id);
        // Revoke active sessions & open SSE streams of that user (preserving current session only if self-change)
        evictUserAccess(targetRow.id, isSelf ? sess.tokenHash : null);

        sendJson(res, 200, { ok: true, message: `${targetUsername} şifresi güvenli olarak güncellendi.` }, { 'X-HH-CSRF': sess.csrfToken });
        return;
      }

      // 6. Real-Time SSE Endpoint (GET /api/events)
      if (method === 'GET' && pathname === '/api/events') {
        const sess = requireAuth(req, false);
        if (sseClients.size >= MAX_SSE_CLIENTS) {
          sendJson(res, 503, { ok: false, code: 'SSE_CAPACITY', message: 'Eşzamanlı canlı terminal kapasitesi doldu.' });
          return;
        }
        const perSessionIds = [];
        for (const [cid, c] of sseClients.entries()) {
          if (c.tokenHash === sess.tokenHash) perSessionIds.push(cid);
        }
        while (perSessionIds.length >= MAX_SSE_PER_SESSION) {
          const evictCid = perSessionIds.shift();
          const oldClient = sseClients.get(evictCid);
          if (oldClient) {
            try { oldClient.res.end(); } catch (_e) {}
            sseClients.delete(evictCid);
          }
        }
        const snap = readVerifiedSnapshot();
        req.socket?.setTimeout?.(0);
        res.setTimeout?.(0);
        applySecurityHeaders(res, false);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no'
        });

        const clientId = nextSseId++;
        sseClients.set(clientId, {
          id: clientId,
          res,
          tokenHash: sess.tokenHash,
          userId: sess.user.id,
          username: sess.user.username
        });

        writeSseEvent(res, 'hello', {
          clientId,
          revision: snap.revision,
          sha256: snap.sha256,
          presence: activeTerminalSummary()
        });
        broadcastSse('presence', activeTerminalSummary());

        req.on('close', () => {
          sseClients.delete(clientId);
          broadcastSse('presence', activeTerminalSummary());
        });
        return;
      }

      // 7. Read State Endpoint (GET /api/state)
      if (method === 'GET' && pathname === '/api/state') {
        const sess = requireAuth(req, false);
        const snap = readVerifiedSnapshot();
        sendJson(res, 200, {
          ok: true,
          revision: snap.revision,
          sha256: snap.sha256,
          updatedAt: snap.updatedAt,
          user: sess.user,
          presence: activeTerminalSummary(),
          state: sanitizeStateForUser(snap.state, sess.user)
        }, { 'X-HH-CSRF': sess.csrfToken });
        return;
      }

      // 8. Execute Atomic Command Endpoint (POST /api/command)
      if (method === 'POST' && pathname === '/api/command') {
        const sess = requireAuth(req, true);
        const cmd = await readJsonBody(req);
        if (!cmd || typeof cmd.type !== 'string' || typeof cmd.id !== 'string') {
          sendJson(res, 400, { ok: false, code: 'INVALID_CMD', message: 'Geçersiz komut zarfı.' }, { 'X-HH-CSRF': sess.csrfToken });
          return;
        }

        authorizeCommand(sess.user, cmd.type);

        // Strip secret fields before domain execution & audit persistence
        const rawPasswordForUser = cmd.type === 'user.save' && cmd.data?.password
          ? String(cmd.data.password)
          : '';
        const cleanData = cmd.data && typeof cmd.data === 'object' ? { ...cmd.data } : {};
        delete cleanData.password;

        const canUserEditCosts = Boolean(sess.user.canSeeCost) || classifyRoleKey(sess.user.role) === 'ADMIN';
        if (!canUserEditCosts && cleanData.card && typeof cleanData.card === 'object') {
          const strippedCard = { ...cleanData.card };
          delete strippedCard.costPrice;
          delete strippedCard.fasonPrice;
          delete strippedCard.fifoCost;
          delete strippedCard.movingAvgCost;
          delete strippedCard.avgCost;
          delete strippedCard.prodCost;
          delete strippedCard.extraProdCost;
          if (Array.isArray(strippedCard.prodRows)) {
            strippedCard.prodRows = strippedCard.prodRows.map(r => {
              const rc = { ...(r || {}) };
              delete rc.unitPrice;
              return rc;
            });
          }
          cleanData.card = strippedCard;
        }

        const cleanCmd = {
          id: cmd.id,
          type: cmd.type,
          data: cleanData,
          at: typeof cmd.at === 'string' && cmd.at ? cmd.at : new Date().toISOString(),
          expectedRevision: cmd.expectedRevision
        };

        if (cmd.type === 'user.delete' && cleanData.id === sess.user.id) {
          sendJson(res, 400, { ok: false, code: 'SELF_DELETE', message: 'Aktif oturumdaki kendi kullanıcı hesabınızı silemezsiniz.' }, { 'X-HH-CSRF': sess.csrfToken });
          return;
        }

        let preHashedUserPwd = null;
        if (cmd.type === 'user.save' && rawPasswordForUser) {
          if (rawPasswordForUser.length < 8 || rawPasswordForUser.length > 128) {
            sendJson(res, 400, { ok: false, code: 'WEAK_PASSWORD', message: 'Kullanıcı giriş şifresi en az 8 karakter olmalıdır.' }, { 'X-HH-CSRF': sess.csrfToken });
            return;
          }
          preHashedUserPwd = await hashPasswordAsync(rawPasswordForUser);
        }

        let committed;
        let postCommitEvict = null;
        db.exec('BEGIN IMMEDIATE');
        try {
          const current = readVerifiedSnapshot();

          if (!canUserEditCosts && cmd.type === 'bom.save' && Array.isArray(current.state.boms)) {
            const prevBom = current.state.boms.find((b) => b.id === cleanData.id);
            if (prevBom) {
              if (Array.isArray(cleanData.materials)) {
                cleanData.materials = cleanData.materials.map((m, idx) => {
                  const prevMat = prevBom.materials?.[idx];
                  if (prevMat && prevMat.name === m.name && (!m.unitPrice || m.unitPrice === '0' || m.unitPrice === '0,00')) {
                    return { ...m, unitPrice: prevMat.unitPrice };
                  }
                  return m;
                });
              }
              if (Array.isArray(cleanData.operations)) {
                cleanData.operations = cleanData.operations.map((op, idx) => {
                  const prevOp = prevBom.operations?.[idx];
                  if (prevOp && prevOp.name === op.name && (!op.fee || op.fee === '0' || op.fee === '0,00')) {
                    return { ...op, fee: prevOp.fee };
                  }
                  return op;
                });
              }
            }
          }

          if (cmd.type === 'user.save') {
            const existingAuth = db.prepare('SELECT id FROM auth_users WHERE id = ? OR username = ?')
              .get(String(cleanData.id || ''), normalizeUsername(cleanData.username || ''));
            if (!existingAuth && !preHashedUserPwd) {
              const pErr = new Error('Yeni açılan kullanıcı için en az 8 karakterli giriş şifresi belirlenmelidir.');
              pErr.statusCode = 400;
              pErr.code = 'PASSWORD_REQUIRED';
              throw pErr;
            }
          }

          const result = execute(current.state, cleanCmd);

          if (!result.duplicate) {
            const nowIso = new Date().toISOString();
            if (cmd.type === 'user.save') {
              const savedUser = result.state.erpUsers.find((u) => u.id === cleanData.id);
              if (savedUser) {
                const existingAuth = db.prepare('SELECT * FROM auth_users WHERE id = ?').get(savedUser.id);
                if (existingAuth) {
                  if (preHashedUserPwd) {
                    const { salt, hash } = preHashedUserPwd;
                    db.prepare(`
                      UPDATE auth_users
                      SET username = ?, full_name = ?, role = ?, branch = ?, password_salt = ?, password_hash = ?,
                          can_see_cost = ?, can_delete = ?, active = ?, updated_at = ?
                      WHERE id = ?
                    `).run(
                      savedUser.username, savedUser.fullName, savedUser.role, savedUser.branch,
                      salt, hash, savedUser.canSeeCost ? 1 : 0, savedUser.canDelete ? 1 : 0,
                      savedUser.active ? 1 : 0, nowIso, savedUser.id
                    );
                  } else {
                    db.prepare(`
                      UPDATE auth_users
                      SET username = ?, full_name = ?, role = ?, branch = ?,
                          can_see_cost = ?, can_delete = ?, active = ?, updated_at = ?
                      WHERE id = ?
                    `).run(
                      savedUser.username, savedUser.fullName, savedUser.role, savedUser.branch,
                      savedUser.canSeeCost ? 1 : 0, savedUser.canDelete ? 1 : 0,
                      savedUser.active ? 1 : 0, nowIso, savedUser.id
                    );
                  }
                } else {
                  const { salt, hash } = preHashedUserPwd;
                  db.prepare(`
                    INSERT INTO auth_users (
                      id, username, full_name, role, branch, password_salt, password_hash,
                      can_see_cost, can_delete, active, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  `).run(
                    savedUser.id, savedUser.username, savedUser.fullName, savedUser.role, savedUser.branch,
                    salt, hash, savedUser.canSeeCost ? 1 : 0, savedUser.canDelete ? 1 : 0,
                    savedUser.active ? 1 : 0, nowIso, nowIso
                  );
                }
                if (!savedUser.active) {
                  postCommitEvict = { userId: savedUser.id, exceptTokenHash: null };
                } else if (preHashedUserPwd) {
                  postCommitEvict = {
                    userId: savedUser.id,
                    exceptTokenHash: savedUser.id === sess.user.id ? sess.tokenHash : null
                  };
                }
              }
            } else if (cmd.type === 'user.delete') {
              db.prepare('DELETE FROM auth_users WHERE id = ?').run(String(cleanData.id));
              postCommitEvict = { userId: String(cleanData.id), exceptTokenHash: null };
            }

            syncErpUsersIntoState(result.state);
            validateState(result.state);

            const nextJson = JSON.stringify(result.state);
            const nextSha = sha256Hex(nextJson);
            db.prepare(`
              UPDATE erp_snapshots
              SET revision = ?, state_json = ?, sha256 = ?, updated_at = ?, updated_by = ?
              WHERE id = 1
            `).run(result.state.revision, nextJson, nextSha, cleanCmd.at, sess.user.username);

            db.prepare(`
              INSERT INTO erp_command_log (
                revision, cmd_id, cmd_type, actor_username, actor_role, payload_json, state_sha256, client_ip, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              result.state.revision,
              cleanCmd.id,
              cleanCmd.type,
              sess.user.username,
              sess.user.role,
              JSON.stringify(cleanCmd.data),
              nextSha,
              getClientIp(req),
              cleanCmd.at
            );

            committed = {
              duplicate: false,
              state: result.state,
              revision: result.state.revision,
              sha256: nextSha
            };
          } else {
            committed = {
              duplicate: true,
              state: current.state,
              revision: current.revision,
              sha256: current.sha256
            };
          }

          db.exec('COMMIT');
        } catch (txErr) {
          try { db.exec('ROLLBACK'); } catch (_e) {}
          throw txErr;
        }

        if (!committed.duplicate) {
          if (postCommitEvict) {
            evictUserAccess(postCommitEvict.userId, postCommitEvict.exceptTokenHash);
          }
          broadcastSse('state_updated', {
            revision: committed.revision,
            cmdId: cleanCmd.id,
            cmdType: cleanCmd.type,
            actor: sess.user.username,
            actorName: sess.user.fullName,
            at: cleanCmd.at,
            sha256: committed.sha256
          });
        }

        sendJson(res, 200, {
          ok: true,
          duplicate: committed.duplicate,
          revision: committed.revision,
          sha256: committed.sha256,
          state: sanitizeStateForUser(committed.state, sess.user)
        }, { 'X-HH-CSRF': sess.csrfToken });
        return;
      }

      // 9. List Server Backups (GET /api/backups)
      if (method === 'GET' && pathname === '/api/backups') {
        const sess = requireAuth(req, false);
        const rk = classifyRoleKey(sess.user.role);
        if (rk !== 'ADMIN' && rk !== 'MUHASEBE') {
          sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'Yedek geçmişini yalnızca Yönetici ve Muhasebe görebilir.' }, { 'X-HH-CSRF': sess.csrfToken });
          return;
        }
        const rows = db.prepare('SELECT id, filename, kind, revision, size_bytes, sha256, created_by, created_at FROM backup_history ORDER BY created_at DESC LIMIT 30').all();
        sendJson(res, 200, {
          ok: true,
          backups: rows.map((r) => ({
            id: r.id,
            filename: r.filename,
            kind: r.kind,
            revision: Number(r.revision),
            sizeBytes: Number(r.size_bytes),
            sha256: r.sha256,
            createdBy: r.created_by,
            createdAt: r.created_at
          }))
        }, { 'X-HH-CSRF': sess.csrfToken });
        return;
      }

      // 10. Create Immediate Hot Backup (POST /api/backups/create)
      if (method === 'POST' && pathname === '/api/backups/create') {
        const sess = requireAuth(req, true);
        if (classifyRoleKey(sess.user.role) !== 'ADMIN') {
          sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'Sunucu yedeğini yalnızca Yönetici tetikleyebilir.' }, { 'X-HH-CSRF': sess.csrfToken });
          return;
        }
        const rec = await performOnlineBackup('manual', sess.user.username);
        const snap = readVerifiedSnapshot();
        sendJson(res, 200, {
          ok: true,
          backup: rec,
          state: sanitizeStateForUser(snap.state, sess.user)
        }, { 'X-HH-CSRF': sess.csrfToken });
        return;
      }

      // 11. Download Specific SQLite Backup (GET /api/backups/download?id=...)
      if (method === 'GET' && pathname === '/api/backups/download') {
        const sess = requireAuth(req, false);
        if (classifyRoleKey(sess.user.role) !== 'ADMIN') {
          sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'SQLite veritabanı dosyasını yalnızca Yönetici indirebilir.' });
          return;
        }
        const bkpId = String(urlObj.searchParams.get('id') || '');
        const row = db.prepare('SELECT filename, sha256 FROM backup_history WHERE id = ?').get(bkpId);
        if (!row) {
          sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'Yedek kaydı bulunamadı.' });
          return;
        }
        const safeName = path.basename(row.filename);
        const fullPath = path.join(backupDir, safeName);
        if (!fs.existsSync(fullPath)) {
          sendJson(res, 404, { ok: false, code: 'FILE_MISSING', message: 'Yedek dosyası diskte bulunamadı.' });
          return;
        }
        const { sizeBytes, sha256: actualSha, sqliteHeaderOk } = sha256FileSync(fullPath);
        if (!sqliteHeaderOk || actualSha !== row.sha256) {
          sendJson(res, 500, { ok: false, code: 'BACKUP_CORRUPT', message: 'Yedek SHA-256 özeti doğrulanamadı.' });
          return;
        }
        applySecurityHeaders(res, false);
        res.writeHead(200, {
          'Content-Type': 'application/vnd.sqlite3',
          'Content-Length': String(sizeBytes),
          'Content-Disposition': `attachment; filename="${safeName}"`,
          'Cache-Control': 'no-store'
        });
        const stream = fs.createReadStream(fullPath);
        stream.on('error', () => { try { res.destroy(); } catch (_e) {} });
        stream.pipe(res);
        return;
      }

      // 12. Admin Verified JSON Snapshot Restore (POST /api/backups/restore)
      if (method === 'POST' && pathname === '/api/backups/restore') {
        const sess = requireAuth(req, true);
        if (classifyRoleKey(sess.user.role) !== 'ADMIN') {
          sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'Veritabanı geri yükleme işlemi yalnızca Yöneticiye açıktır.' }, { 'X-HH-CSRF': sess.csrfToken });
          return;
        }
        const body = await readJsonBody(req);
        if (!body || !body.snapshot || typeof body.snapshot !== 'object') {
          sendJson(res, 400, { ok: false, code: 'BAD_SNAPSHOT', message: 'Geçerli bir yedek nesnesi gönderilmedi.' }, { 'X-HH-CSRF': sess.csrfToken });
          return;
        }
        // Take pre-restore safety backup first
        await performOnlineBackup('pre-restore-safety', sess.user.username);

        const norm = ensureExtendedCollections(structuredClone(body.snapshot));
        syncErpUsersIntoState(norm);
        const nowIso = new Date().toISOString();
        norm.lastBackupAt = nowIso;
        validateState(norm);
        const rawJson = JSON.stringify(norm);
        const digest = sha256Hex(rawJson);

        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare('DELETE FROM erp_command_log').run();
          const insCmd = db.prepare(`
            INSERT INTO erp_command_log (
              revision, cmd_id, cmd_type, actor_username, actor_role, payload_json, state_sha256, client_ip, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          for (let i = 0; i < norm.commands.length; i++) {
            const c = norm.commands[i];
            const a = norm.audit[i];
            insCmd.run(
              c.revision,
              c.id,
              c.type,
              sess.user.username,
              sess.user.role,
              c.signature || '{}',
              digest,
              getClientIp(req),
              a?.at || nowIso
            );
          }
          db.prepare(`
            UPDATE erp_snapshots
            SET instance_id = ?, revision = ?, state_json = ?, sha256 = ?, updated_at = ?, updated_by = ?
            WHERE id = 1
          `).run(norm.instanceId, norm.revision, rawJson, digest, nowIso, sess.user.username);
          db.exec('COMMIT');
        } catch (err) {
          try { db.exec('ROLLBACK'); } catch (_e) {}
          throw err;
        }

        broadcastSse('state_updated', {
          revision: norm.revision,
          cmdId: `restore_${Date.now()}`,
          cmdType: 'system.restore',
          actor: sess.user.username,
          actorName: sess.user.fullName,
          at: nowIso,
          sha256: digest
        });

        sendJson(res, 200, {
          ok: true,
          revision: norm.revision,
          sha256: digest,
          state: sanitizeStateForUser(norm, sess.user)
        }, { 'X-HH-CSRF': sess.csrfToken });
        return;
      }

      // 12b. Official GİB UBL-TR 2.1 XML Export (GET /api/invoices/ubl?id=...)
      if (method === 'GET' && pathname === '/api/invoices/ubl') {
        const sess = requireAuth(req, false);
        const rk = classifyRoleKey(sess.user.role);
        if (rk !== 'ADMIN' && rk !== 'MUHASEBE') {
          sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'Resmi GİB UBL-TR XML belgesini yalnızca Yönetici ve Muhasebe indirebilir.' });
          return;
        }
        const invId = String(urlObj.searchParams.get('id') || '').trim();
        const snap = readVerifiedSnapshot();
        const inv = snap.state.invoices.find((x) => x.id === invId);
        if (!inv) {
          sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'İstenen fatura bulunamadı.' });
          return;
        }
        const xml = buildGibUblInvoiceXml(snap.state, invId);
        const safeNo = String(inv?.invoiceNo || invId).replace(/[^A-Za-z0-9_-]/g, '_');
        applySecurityHeaders(res, false);
        const xmlBuf = Buffer.from(xml, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Length': String(xmlBuf.length),
          'Content-Disposition': `attachment; filename="GIB_UBL_${safeNo}.xml"`,
          'Cache-Control': 'no-store'
        });
        res.end(xmlBuf);
        return;
      }

      // 13. Static Frontend Files (/, /index.html, /manifest.json, /icon.svg, /sw.js)
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const payload = getServedIndexPayload();
        applySecurityHeaders(res, true);
        if (req.headers['if-none-match'] === payload.etag) {
          res.writeHead(304, {
            'Cache-Control': 'no-cache, must-revalidate',
            'ETag': payload.etag,
            'Vary': 'Accept-Encoding'
          });
          res.end();
          return;
        }
        const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
        const outBuf = acceptsGzip ? payload.gzipBuf : payload.htmlBuf;
        const headers = {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache, must-revalidate',
          'ETag': payload.etag,
          'Vary': 'Accept-Encoding',
          'Content-Length': String(outBuf.length)
        };
        if (acceptsGzip) headers['Content-Encoding'] = 'gzip';
        res.writeHead(200, headers);
        res.end(outBuf);
        return;
      }

      const staticMap = {
        '/manifest.json': { file: 'manifest.json', type: 'application/manifest+json; charset=utf-8' },
        '/icon.svg': { file: 'icon.svg', type: 'image/svg+xml; charset=utf-8' },
        '/sw.js': { file: 'sw.js', type: 'application/javascript; charset=utf-8' }
      };
      if (method === 'GET' && staticMap[pathname]) {
        const entry = staticMap[pathname];
        const fpath = path.join(rootDir, entry.file);
        if (!fs.existsSync(fpath)) {
          sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'Dosya bulunamadı.' });
          return;
        }
        applySecurityHeaders(res, false);
        res.writeHead(200, {
          'Content-Type': entry.type,
          'Cache-Control': pathname === '/sw.js' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600'
        });
        res.end(fs.readFileSync(fpath));
        return;
      }

      sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'İstenen uç nokta bulunamadı.' });
    } catch (err) {
      if (err instanceof DomainError) {
        const status = err.code === 'CONFLICT' ? 409 : 400;
        sendJson(res, status, { ok: false, code: err.code, message: err.message });
        return;
      }
      const status = Number(err?.statusCode) || 500;
      const code = err?.code || 'INTERNAL_ERROR';
      const safeMsg = status >= 500 && code === 'INTERNAL_ERROR'
        ? 'Sunucu işlemi sırasında beklenmeyen bir hata oluştu.'
        : (err?.message || 'İşlem hatası.');
      sendJson(res, status, { ok: false, code, message: safeMsg });
    }
  });

  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;

  async function close() {
    clearInterval(heartbeatTimer);
    if (backupTimer) clearInterval(backupTimer);
    if (backupInFlight) {
      try { await backupInFlight; } catch (_e) {}
    }
    for (const c of sseClients.values()) {
      try { c.res.end(); } catch (_e) {}
    }
    sseClients.clear();
    await new Promise((resolve) => {
      if (!server.listening) { resolve(); return; }
      server.close(() => resolve());
    });
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      db.close();
    } catch (_e) {}
  }

  return {
    server,
    db,
    dbPath,
    backupDir,
    credentialsFile,
    initialCredentials,
    performOnlineBackup,
    readVerifiedSnapshot,
    close
  };
}

// CLI Entrypoint
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const isBackupOnce = process.argv.includes('--backup-once');
  const instance = createBrizzServer({ skipInitialBackup: isBackupOnce });

  if (isBackupOnce) {
    const rec = await instance.performOnlineBackup('cli-manual', 'CLI');
    process.stdout.write(`SQLite WAL yedeği oluşturuldu: ${rec.filename} (${rec.sizeBytes} bayt, SHA-256: ${rec.sha256})\n`);
    await instance.close();
    process.exit(0);
  }

  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '0.0.0.0';

  const shutdown = async () => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  instance.server.listen(port, host, () => {
    const snap = instance.readVerifiedSnapshot();
    process.stdout.write(
      `[BrizzKids ERP V10.4] SQLite WAL Canlı Sunucu Aktif -> http://localhost:${port} (Revizyon #${snap.revision})\n`
    );
  });
}
