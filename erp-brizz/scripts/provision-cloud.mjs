import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  newState,
  ensureExtendedCollections,
  canonicalJson,
  defaultErpUsers,
  classifyErpRoleKey,
  usernameToCloudEmail,
  extractCostVault,
  stripCostsFromState,
  splitStateIntoChunks
} from '../core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const FIREBASE_PROJECT_ID = 'erp-proje-51aa1';
export const FIREBASE_WEB_API_KEY = 'AIzaSyDEszS21Z021aLdf7j8jD7qZL_1yeUz_e4';
export const LIVE_HOSTING_URL = 'https://erp-brizz.web.app';

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function generateStrongPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let out = 'Bk!';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function loadSavedCredentialMap(rootDir = ROOT_DIR) {
  const map = new Map();
  const candidates = [
    path.join(rootDir, 'GIRIS_BILGILERI.cloud.local.txt'),
    path.join(rootDir, 'GIRIS_BILGILERI.local.txt'),
    path.join(rootDir, 'data', 'GIRIS_BILGILERI.local.txt')
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^(\S+)\s*\|\s*[^|]+\|\s*Şifre:\s*(\S+)/u);
      if (m && !map.has(m[1].trim())) {
        map.set(m[1].trim(), m[2].trim());
      }
    }
  }
  return map;
}

export function resolveGoogleOAuthToken() {
  if (process.env.GOOGLE_OAUTH_ACCESS_TOKEN) {
    return process.env.GOOGLE_OAUTH_ACCESS_TOKEN.trim();
  }
  try {
    execFileSync('firebase', ['apps:list', '--project', FIREBASE_PROJECT_ID, '--json'], {
      stdio: 'ignore',
      timeout: 20000
    });
  } catch (_e) {
    try {
      execFileSync('npx', ['firebase-tools', 'apps:list', '--project', FIREBASE_PROJECT_ID, '--json'], {
        stdio: 'ignore',
        timeout: 30000
      });
    } catch (_e2) { /* fall through to cached token check */ }
  }
  const cfgPath = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');
  if (!fs.existsSync(cfgPath)) {
    throw new Error('Firebase CLI oturumu bulunamadı (~/.config/configstore/firebase-tools.json). Önce `firebase login` çalıştırın.');
  }
  const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const token = parsed?.tokens?.access_token;
  if (!token) {
    throw new Error('Firebase CLI OAuth access_token alınamadı.');
  }
  return token;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number' && Number.isInteger(val)) return { integerValue: String(val) };
  if (typeof val === 'number') return { doubleValue: val };
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFirestoreValue);
  if ('mapValue' in v) return fromFirestoreFields(v.mapValue?.fields || {});
  return null;
}

export function fromFirestoreFields(fields = {}) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function toFirestoreDoc(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return { fields };
}

const FIRESTORE_DOC_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

export async function firestoreRestGet(docPath, bearerToken) {
  const headers = {};
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const res = await fetch(`${FIRESTORE_DOC_BASE}/${docPath}`, { headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data: res.ok && body.fields ? fromFirestoreFields(body.fields) : null, raw: body };
}

export async function firestoreRestSet(docPath, dataObj, bearerToken) {
  const headers = { 'Content-Type': 'application/json' };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const res = await fetch(`${FIRESTORE_DOC_BASE}/${docPath}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(toFirestoreDoc(dataObj))
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Firestore yazma hatası (${docPath}): HTTP ${res.status} ${body?.error?.message || ''}`);
    err.status = res.status;
    throw err;
  }
  return fromFirestoreFields(body.fields || {});
}

export async function signInFirebaseAuthRest(usernameOrEmail, password) {
  const email = String(usernameOrEmail).includes('@')
    ? String(usernameOrEmail).trim().toLowerCase()
    : usernameToCloudEmail(usernameOrEmail);
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, uid: body.localId || null, idToken: body.idToken || null, email, error: body?.error?.message || null };
}

async function ensureFirebaseAuthUser(email, password, fullName, oauthToken, allowPasswordUpdate = false) {
  const firstTry = await signInFirebaseAuthRest(email, password);
  if (firstTry.ok && firstTry.uid) {
    return { uid: firstTry.uid, idToken: firstTry.idToken, created: false, passwordSynced: true };
  }

  const signUpRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName: fullName, returnSecureToken: true })
  });
  const signUpBody = await signUpRes.json().catch(() => ({}));
  if (signUpRes.ok && signUpBody.localId) {
    return { uid: signUpBody.localId, idToken: signUpBody.idToken, created: true, passwordSynced: true };
  }

  if (String(signUpBody?.error?.message || '').includes('EMAIL_EXISTS')) {
    const lookupRes = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/accounts:lookup`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${oauthToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email: [email] })
    });
    const lookupBody = await lookupRes.json().catch(() => ({}));
    const localId = lookupBody?.users?.[0]?.localId;
    if (!localId) {
      throw new Error(`Mevcut kullanıcı UID bulunamadı (${email}): ${JSON.stringify(lookupBody)}`);
    }
    if (!allowPasswordUpdate) {
      return { uid: localId, idToken: null, created: false, passwordSynced: false };
    }
    const updRes = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/accounts:update`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${oauthToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        localId,
        password,
        displayName: fullName,
        emailVerified: true,
        disableUser: false
      })
    });
    if (!updRes.ok) {
      const uBody = await updRes.json().catch(() => ({}));
      throw new Error(`Kullanıcı parolası senkronize edilemedi (${email}): ${uBody?.error?.message || updRes.status}`);
    }
    const verifyLogin = await signInFirebaseAuthRest(email, password);
    if (!verifyLogin.ok || !verifyLogin.uid) {
      throw new Error(`Güncellenen kullanıcı girişi doğrulanamadı (${email}): ${verifyLogin.error}`);
    }
    return { uid: verifyLogin.uid, idToken: verifyLogin.idToken, created: false, passwordSynced: true };
  }

  throw new Error(`Firebase Auth kullanıcı oluşturma hatası (${email}): ${signUpBody?.error?.message || signUpRes.status}`);
}

export async function provisionErpBrizzCloud(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const rotatePasswords = Boolean(options.rotatePasswords);
  const oauthToken = resolveGoogleOAuthToken();
  const savedMap = rotatePasswords ? new Map() : loadSavedCredentialMap(rootDir);
  const baseUsers = defaultErpUsers();
  const provisionedUsers = [];
  const nowIso = new Date().toISOString();

  for (const u of baseUsers) {
    const uname = String(u.username || u.code).trim();
    const email = usernameToCloudEmail(uname);
    const password = savedMap.get(uname) || generateStrongPassword();
    const authOut = await ensureFirebaseAuthUser(email, password, u.fullName, oauthToken, rotatePasswords);
    const roleKey = classifyErpRoleKey(u.role);
    const existingProfile = await firestoreRestGet(`erpbrizz_users/${authOut.uid}`, oauthToken);
    const createdAt = existingProfile.ok && existingProfile.data?.createdAt ? existingProfile.data.createdAt : nowIso;

    await firestoreRestSet(`erpbrizz_users/${authOut.uid}`, {
      uid: authOut.uid,
      id: String(u.id || authOut.uid),
      username: uname,
      email,
      fullName: u.fullName,
      role: u.role,
      roleKey,
      branch: u.branch || 'Merkez Fabrika & Mağaza',
      canSeeCost: roleKey === 'ADMIN' || Boolean(u.canSeeCost),
      canDelete: roleKey === 'ADMIN' || Boolean(u.canDelete),
      active: true,
      createdAt,
      updatedAt: nowIso
    }, oauthToken);

    provisionedUsers.push({
      uid: authOut.uid,
      id: u.id,
      username: uname,
      email,
      fullName: u.fullName,
      role: u.role,
      roleKey,
      password: authOut.passwordSynced ? password : '[MEVCUT-CANLI-PAROLA-KORUNDU]',
      idToken: authOut.idToken
    });
  }

  const adminAccount = provisionedUsers.find(x => x.roleKey === 'ADMIN' && x.idToken) || provisionedUsers.find(x => x.roleKey === 'ADMIN');
  if (!adminAccount) {
    throw new Error('Yönetici bulut hesabı bulunamadı.');
  }
  const readToken = adminAccount.idToken || oauthToken;

  const wsMeta = await firestoreRestGet('erpbrizz_workspace/meta', readToken);
  let seededInitialWorkspace = false;
  let currentRevision = 0;

  let shouldSeedRev0 = wsMeta.status === 404;
  if (!shouldSeedRev0 && wsMeta.ok && wsMeta.data && Number(wsMeta.data.revision || 0) === 0 && Number(wsMeta.data.chunkCount || 1) === 1) {
    const ch0 = await firestoreRestGet('erpbrizz_workspace_chunks/chunk_000', readToken);
    if (ch0.ok && ch0.data?.data) {
      try {
        const parsed0 = JSON.parse(ch0.data.data);
        if ((parsed0.erpUsers || []).length < baseUsers.length && (parsed0.products || []).length === 0) {
          shouldSeedRev0 = true;
        }
      } catch (_e) { /* keep existing */ }
    }
  }

  if (shouldSeedRev0) {
    const fresh = ensureExtendedCollections(newState('ERPBRIZZ-CLOUD-2026', 'Brizz Kids Çocuk Giyim San. ve Tic. Ltd. Şti.'));
    fresh.lastBackupAt = nowIso;
    const stripped = stripCostsFromState(fresh);
    const rawStripped = canonicalJson(stripped);
    const sha256 = sha256Hex(rawStripped);
    const chunks = splitStateIntoChunks(rawStripped, 650000);
    const sizeBytes = Buffer.byteLength(rawStripped, 'utf8');
    const vaultJson = JSON.stringify(extractCostVault(fresh));
    const vaultSha = sha256Hex(vaultJson);

    for (const ch of chunks) {
      const cid = `chunk_${String(ch.index).padStart(3, '0')}`;
      await firestoreRestSet(`erpbrizz_workspace_chunks/${cid}`, {
        index: ch.index,
        revision: 0,
        data: ch.data,
        updatedAt: nowIso
      }, readToken);
    }

    await firestoreRestSet('erpbrizz_cost_vault/current', {
      revision: 0,
      vaultJson,
      sha256: vaultSha,
      updatedAt: nowIso,
      updatedBy: adminAccount.username
    }, readToken);

    await firestoreRestSet('erpbrizz_workspace/meta', {
      instanceId: fresh.instanceId,
      company: fresh.company,
      revision: 0,
      chunkCount: chunks.length,
      sha256,
      lastBackupAt: nowIso,
      lastBackupRevision: 0,
      lastCmdId: 'init_cloud_rev0',
      lastCmdType: 'system.init',
      updatedAt: nowIso,
      updatedBy: adminAccount.username,
      updatedByRole: adminAccount.role
    }, readToken);

    const existingInitBkp = await firestoreRestGet('erpbrizz_cloud_backups/bkp_init_rev0', readToken);
    const backupId = existingInitBkp.status === 200 ? `bkp_seed_${Date.now().toString(36)}` : 'bkp_init_rev0';
    for (const ch of chunks) {
      const cid = `chunk_${String(ch.index).padStart(3, '0')}`;
      await firestoreRestSet(`erpbrizz_cloud_backups/${backupId}/chunks/${cid}`, {
        index: ch.index,
        revision: 0,
        data: ch.data,
        createdAt: nowIso
      }, readToken);
    }
    await firestoreRestSet(`erpbrizz_cost_vault/bkp_${backupId}`, {
      revision: 0,
      vaultJson,
      sha256: vaultSha,
      updatedAt: nowIso,
      updatedBy: adminAccount.username
    }, readToken);
    await firestoreRestSet(`erpbrizz_cloud_backups/${backupId}`, {
      id: backupId,
      filename: 'erpbrizz_cloud_rev0_initial.json',
      kind: 'init',
      revision: 0,
      chunkCount: chunks.length,
      sizeBytes,
      sha256,
      hasCostVault: true,
      createdBy: adminAccount.username,
      createdByUid: adminAccount.uid,
      createdAt: nowIso
    }, readToken);

    seededInitialWorkspace = true;
    currentRevision = 0;
  } else if (wsMeta.ok && wsMeta.data) {
    currentRevision = Number(wsMeta.data.revision || 0);
  } else {
    throw new Error(`Bulut çalışma alanı okunamadı: HTTP ${wsMeta.status} ${JSON.stringify(wsMeta.raw)}`);
  }

  const credPath = path.join(rootDir, 'GIRIS_BILGILERI.cloud.local.txt');
  const credLines = [
    'ERP-BRIZZ V10.14 — CANLI BULUT (https://erp-brizz.web.app) PERSONEL GİRİŞ BİLGİLERİ',
    `Canlı Web Adresi : ${LIVE_HOSTING_URL}`,
    `Proje Kimliği    : ${FIREBASE_PROJECT_ID} (Koleksiyonlar: erpbrizz_*)`,
    `Son Doğrulama    : ${nowIso}`,
    'ÖNEMLİ: Bu dosya yerel diskte 0600 izniyle saklanır ve .gitignore ile Git deposuna gönderilmez.',
    '------------------------------------------------------------------------------------------------',
    ...provisionedUsers.map(c => `${c.username.padEnd(12, ' ')} | ${c.role.padEnd(24, ' ')} | Şifre: ${c.password}  (${c.fullName})`),
    ''
  ].join('\n');
  fs.writeFileSync(credPath, credLines, { encoding: 'utf8', mode: 0o600 });

  return {
    projectId: FIREBASE_PROJECT_ID,
    liveUrl: LIVE_HOSTING_URL,
    usersCount: provisionedUsers.length,
    seededInitialWorkspace,
    currentRevision,
    credentialsFile: credPath
  };
}

export const provisionBrizzKidsCloud = provisionErpBrizzCloud;

if (import.meta.url === `file://${process.argv[1]}`) {
  const rotate = process.argv.includes('--rotate-passwords');
  provisionErpBrizzCloud({ rotatePasswords: rotate })
    .then((summary) => {
      console.log(JSON.stringify({ ok: true, ...summary }, null, 2));
    })
    .catch((err) => {
      console.error('PROVISION_CLOUD_ERROR:', err.message || err);
      process.exit(1);
    });
}
