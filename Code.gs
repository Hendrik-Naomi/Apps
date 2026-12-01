/**
 * =========================================================
 * BACKEND API - MONITORING ARMADA (RBAC, PR APPROVAL & DIGITAL TTD)
 *
 * Struktur Kolom Users (8 Kolom):
 * A: Username | B: Password_Hash | C: Nama_Lengkap | D: Role
 * E: Lokasi_Akses | F: Status_Akun | G: Last_Login | H: Signature_File_ID
 *
 * Struktur Kolom Log_PR (11 Kolom):
 * A: No_PR | B: Tanggal | C: Requestor | D: Divisi | E: No_Polisi
 * F: Kategori | G: Purpose | H: Item_JSON | I: Status
 * J: Approval_Log_JSON | K: Catatan_Approval
 *
 * Struktur Kolom Log_Servis (11 Kolom):
 * A: ID_Servis | B: Tanggal | C: No_Polisi | D: Lokasi | E: KM_Servis
 * F: Jenis_Pekerjaan | G: Kategori_Part | H: Detail_Part | I: Keterangan
 * J: Status_Servis | K: Selisih_Telat_KM
 *
 * Struktur Kolom Master_Kendaraan (18 Kolom):
 * A: No_Polisi | B: Jenis | C: Lokasi | D: Interval_Servis | E: KM_Terakhir
 * F: Tgl_Terakhir | G: Sisa_Servis | H: Rasio_Keseluruhan | I: Status
 * J: Tgl_Mogok | K: Ket_Mogok | L: Total_KM | M: Total_Liter
 * N: Total_Telat_Servis | O: Tgl_Telat_Terakhir
 * P: Tgl_Pajak_STNK | Q: Tgl_KIR | R: Tgl_Asuransi
 * =========================================================
 */

const SESSION_DEFAULT_IDLE_MINUTES_ = 5;
const SIGNATURE_DRIVE_FOLDER_NAME_ = 'TTD PR Warehouse';
const DEFAULT_TTD_MAX_WIDTH_ = 120;
const DEFAULT_TTD_MAX_HEIGHT_ = 55;
const DEFAULT_TTD_OFFSET_X_ = 0;
const DEFAULT_TTD_OFFSET_Y_ = 0;
const MAX_PR_ITEMS_ = 17;

const CACHE_KEY_CONFIG_BUNDLE_ = 'ARMADAKU_CONFIG_BUNDLE_V1';
const CACHE_KEY_SCHEMA_READY_ = 'ARMADAKU_SCHEMA_READY_V2';
const CACHE_KEY_SERVICE_HISTORY_ = 'ARMADAKU_SERVICE_HISTORY_V1';
const CACHE_KEY_DASHBOARD_ALL_ = 'ARMADAKU_DASHBOARD_ALL_V1';
const CACHE_KEY_PR_LIST_ = 'ARMADAKU_PR_LIST_V1';
const CACHE_TTL_SERVICE_HISTORY_ = 600;
const CACHE_TTL_DASHBOARD_ = 300;
const CACHE_TTL_PR_LIST_ = 300;
const CACHE_CHUNK_SIZE_ = 30000;
const CACHE_MAX_CHUNKS_ = 40;
const NOTIF_SETTINGS_PROP_KEY_ = 'ARMADAKU_NOTIF_SETTINGS_V1';
const LOGIN_MAX_ATTEMPTS_ = 5;
const LOGIN_LOCKOUT_SECONDS_ = 600;
const PASSWORD_HASH_ITERATIONS_ = 1500;
const DOC_WARNING_DAYS_ = 30;

function cachePutLarge_(key, obj, ttlSeconds) {
  try {
    const cache = CacheService.getScriptCache();
    const str = JSON.stringify(obj);
    const count = Math.max(1, Math.ceil(str.length / CACHE_CHUNK_SIZE_));
    if (count > CACHE_MAX_CHUNKS_) return;

    const oldCount = parseInt(cache.get(key + '_N'), 10) || 0;
    const batch = {};
    for (let i = 0; i < count; i++) {
      batch[key + '_' + i] = str.substring(i * CACHE_CHUNK_SIZE_, (i + 1) * CACHE_CHUNK_SIZE_);
    }
    batch[key + '_N'] = String(count);
    cache.putAll(batch, ttlSeconds);

    if (oldCount > count) {
      const staleKeys = [];
      for (let j = count; j < oldCount; j++) staleKeys.push(key + '_' + j);
      if (staleKeys.length > 0) cache.removeAll(staleKeys);
    }
  } catch (e) {}
}

function cacheGetLarge_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const count = parseInt(cache.get(key + '_N'), 10);
    if (!count || count < 1) return null;
    const keys = [];
    for (let i = 0; i < count; i++) keys.push(key + '_' + i);
    const got = cache.getAll(keys);
    let str = '';
    for (let i = 0; i < count; i++) {
      const part = got[key + '_' + i];
      if (part === null || part === undefined) return null;
      str += part;
    }
    return JSON.parse(str);
  } catch (e) {
    return null;
  }
}

function cacheRemoveLarge_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const count = parseInt(cache.get(key + '_N'), 10) || 0;
    const keysToRemove = [key + '_N'];
    const limit = count > 0 ? Math.min(count, CACHE_MAX_CHUNKS_) : 0;
    for (let i = 0; i < limit; i++) {
      keysToRemove.push(key + '_' + i);
    }
    cache.removeAll(keysToRemove);
  } catch (e) {}
}

function invalidateServiceHistoryCache_() {
  cacheRemoveLarge_(CACHE_KEY_SERVICE_HISTORY_);
}

function invalidateDashboardCache_() {
  cacheRemoveLarge_(CACHE_KEY_DASHBOARD_ALL_);
}

function invalidatePRCache_() {
  cacheRemoveLarge_(CACHE_KEY_PR_LIST_);
}

function daysBetweenYMD_(fromYMD, toYMDStr) {
  const a = parseDateSafe_(fromYMD);
  const b = parseDateSafe_(toYMDStr);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.max(0, Math.round((utcB - utcA) / 86400000));
}

function signedDaysBetweenYMD_(fromYMD, toYMDStr) {
  const a = parseDateSafe_(fromYMD);
  const b = parseDateSafe_(toYMDStr);
  if (!a || !b) return null;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Monitoring Armada')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

/**
 * Fungsi khusus untuk memicu otorisasi akses Google Drive dari Editor Apps Script.
 */
function authorizeDriveAccess() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const folder = getSignatureFolder_(ss);
  const testBlob = Utilities.newBlob('auth_test', 'text/plain', '_auth_test_temp.txt');
  const tempFile = folder.createFile(testBlob);
  tempFile.setTrashed(true);
  return "Izin Google Drive berhasil diverifikasi pada folder: " + folder.getName();
}

/**
 * =========================================================
 * MODUL CACHE & KEAMANAN SESI
 * =========================================================
 */

function invalidateConfigCache_() {
  try {
    CacheService.getScriptCache().remove(CACHE_KEY_CONFIG_BUNDLE_);
  } catch (e) {}
  invalidateDashboardCache_();
}

function isSchemaVerifiedRecently_() {
  try {
    return CacheService.getScriptCache().get(CACHE_KEY_SCHEMA_READY_) === '1';
  } catch (e) {
    return false;
  }
}

function markSchemaVerified_() {
  try {
    CacheService.getScriptCache().put(CACHE_KEY_SCHEMA_READY_, '1', 21600);
  } catch (e) {}
}

function getSessionTtlSeconds_(idleMinutes) {
  const mins = parseInt(idleMinutes, 10);
  const validMins = (!isNaN(mins) && mins >= 1) ? mins : SESSION_DEFAULT_IDLE_MINUTES_;
  return Math.min(Math.max(validMins * 60, 60), 21600);
}

function bytesToHex_(bytes) {
  return bytes.map(b => ('0' + ((b < 0 ? b + 256 : b)).toString(16)).slice(-2)).join('');
}

function constantTimeEquals_(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function legacyHashPassword_(username, rawPassword) {
  const userNorm = (username || '').toString().trim().toLowerCase();
  const salted = 'ARMADAKU_SEC_2026::' + userNorm + '::' + String(rawPassword || '');
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salted, Utilities.Charset.UTF_8);
  return bytesToHex_(digest);
}

function generateRandomSaltHex_() {
  const entropy = Utilities.getUuid() + ':' + new Date().getTime() + ':' + Math.random();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, entropy, Utilities.Charset.UTF_8);
  return bytesToHex_(digest).substring(0, 32);
}

function hashPassword_(username, rawPassword, existingSalt, iterations) {
  const userNorm = (username || '').toString().trim().toLowerCase();
  const salt = existingSalt || generateRandomSaltHex_();
  const iter = Math.max(100, parseInt(iterations, 10) || PASSWORD_HASH_ITERATIONS_);
  const baseSecret = salt + '::' + userNorm + '::' + String(rawPassword || '');
  let digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'ARMADAKU_V2::' + baseSecret, Utilities.Charset.UTF_8);
  for (let i = 1; i < iter; i++) {
    digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytesToHex_(digest) + ':' + baseSecret, Utilities.Charset.UTF_8);
  }
  return 'v2$' + iter + '$' + salt + '$' + bytesToHex_(digest);
}

function verifyPassword_(username, rawPassword, storedHash) {
  const cleanStored = (storedHash || '').toString().trim();
  if (!cleanStored) return { valid: false, needsUpgrade: false };
  if (cleanStored.indexOf('v2$') === 0) {
    const parts = cleanStored.split('$');
    if (parts.length !== 4) return { valid: false, needsUpgrade: false };
    const iter = parseInt(parts[1], 10);
    const salt = parts[2];
    if (!iter || iter < 1 || !salt) return { valid: false, needsUpgrade: false };
    const computed = hashPassword_(username, rawPassword, salt, iter);
    return { valid: constantTimeEquals_(cleanStored, computed), needsUpgrade: false };
  }
  const legacy = legacyHashPassword_(username, rawPassword);
  return { valid: constantTimeEquals_(cleanStored, legacy), needsUpgrade: true };
}

function normalizeUserLocations_(lokasiAksesStr) {
  const raw = (lokasiAksesStr || '').toString().trim();
  if (!raw) return [];
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

function canAccessLocation_(sessionUser, targetLokasi) {
  if (!sessionUser) return false;
  if (sessionUser.role === 'ADMIN') return true;
  const allowed = sessionUser.allowedLocations || [];
  if (allowed.length === 0) return false;
  if (allowed.some(loc => loc.toUpperCase() === 'ALL')) return true;

  const targetNorm = (targetLokasi || '').toString().trim().toUpperCase();
  if (!targetNorm) return false;
  return allowed.some(loc => loc.toUpperCase() === targetNorm);
}

function ensureUsersSheet_(ss, forceCheck) {
  let usersSheet = ss.getSheetByName('Users');
  if (usersSheet && !forceCheck && isSchemaVerifiedRecently_()) {
    return usersSheet;
  }

  const headers = [
    'Username', 'Password_Hash', 'Nama_Lengkap', 'Role',
    'Lokasi_Akses', 'Status_Akun', 'Last_Login', 'Signature_File_ID'
  ];

  if (!usersSheet) {
    usersSheet = ss.insertSheet('Users');
    usersSheet.appendRow(headers);
    usersSheet.getRange(1, 1, 1, headers.length)
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
    usersSheet.setFrozenRows(1);
  } else if (usersSheet.getLastColumn() < 8) {
    const existingHdr = usersSheet.getRange(1, 1, 1, Math.max(usersSheet.getLastColumn(), 1)).getValues()[0];
    const mergedHdr = headers.map((h, i) => (existingHdr[i] || '').toString().trim() || h);
    usersSheet.getRange(1, 1, 1, headers.length)
      .setValues([mergedHdr])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
  }

  if (usersSheet.getLastRow() < 2) {
    usersSheet.appendRow([
      'admin',
      hashPassword_('admin', 'admin123'),
      'Administrator',
      'ADMIN',
      'ALL',
      'AKTIF',
      '',
      ''
    ]);
  }

  return usersSheet;
}

function ensureLogPRSchema_(ss, forceCheck) {
  const prSheet = ss.getSheetByName('Log_PR');
  if (!prSheet) return null;
  if (!forceCheck && isSchemaVerifiedRecently_()) return prSheet;

  const headers = [
    'No_PR', 'Tanggal', 'Requestor', 'Divisi', 'No_Polisi',
    'Kategori', 'Purpose', 'Item_JSON', 'Status',
    'Approval_Log_JSON', 'Catatan_Approval'
  ];

  if (prSheet.getLastColumn() < 11) {
    const existingHdr = prSheet.getLastColumn() > 0
      ? prSheet.getRange(1, 1, 1, prSheet.getLastColumn()).getValues()[0]
      : [];
    const mergedHdr = headers.map((h, i) => (existingHdr[i] || '').toString().trim() || h);
    prSheet.getRange(1, 1, 1, headers.length)
      .setValues([mergedHdr])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
  }

  // Kolom tambahan (additive, data lama tidak tersentuh): L = Realisasi_Log_JSON
  const colL = (prSheet.getLastColumn() >= 12)
    ? (prSheet.getRange(1, 12).getValue() || '').toString().trim()
    : '';
  if (colL !== 'Realisasi_Log_JSON') {
    prSheet.getRange(1, 12)
      .setValue('Realisasi_Log_JSON')
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
  }
  return prSheet;
}

function registerUserToken_(username, token) {
  if (!username || !token) return;
  try {
    const cache = CacheService.getScriptCache();
    const key = 'USER_TOKENS_' + username.toString().trim().toLowerCase();
    let list = [];
    const raw = cache.get(key);
    if (raw) {
      try { list = JSON.parse(raw) || []; } catch (e) { list = []; }
    }
    if (list.indexOf(token) === -1) list.push(token);
    if (list.length > 10) list = list.slice(list.length - 10);
    cache.put(key, JSON.stringify(list), 21600);
  } catch (e) {}
}

function removeUserToken_(username, token) {
  if (!username || !token) return;
  try {
    const cache = CacheService.getScriptCache();
    const key = 'USER_TOKENS_' + username.toString().trim().toLowerCase();
    const raw = cache.get(key);
    if (!raw) return;
    let list = [];
    try { list = JSON.parse(raw) || []; } catch (e) { list = []; }
    const filtered = list.filter(t => t !== token);
    if (filtered.length === 0) {
      cache.remove(key);
    } else {
      cache.put(key, JSON.stringify(filtered), 21600);
    }
  } catch (e) {}
}

function invalidateUserSessions_(username) {
  if (!username) return;
  try {
    const cache = CacheService.getScriptCache();
    const key = 'USER_TOKENS_' + username.toString().trim().toLowerCase();
    const raw = cache.get(key);
    if (raw) {
      let list = [];
      try { list = JSON.parse(raw) || []; } catch (e) { list = []; }
      const sessionKeys = list.map(t => 'SESSION_' + t);
      if (sessionKeys.length > 0) cache.removeAll(sessionKeys);
    }
    cache.remove(key);
  } catch (e) {}
}

function recordFailedLoginAttempt_(cache, failKey) {
  let count = 0;
  try {
    const raw = cache.get(failKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.count === 'number') count = parsed.count;
    }
  } catch (e) {}
  count += 1;
  const lockedUntil = count >= LOGIN_MAX_ATTEMPTS_ ? (Date.now() + LOGIN_LOCKOUT_SECONDS_ * 1000) : 0;
  try {
    cache.put(failKey, JSON.stringify({ count: count, lockedUntil: lockedUntil }), LOGIN_LOCKOUT_SECONDS_);
  } catch (e) {}
  return { count: count, lockedUntil: lockedUntil };
}

function createSessionToken_(userObj) {
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put(
    'SESSION_' + token,
    JSON.stringify(userObj),
    getSessionTtlSeconds_(userObj.idleTimeoutMinutes)
  );
  registerUserToken_(userObj.username, token);
  return token;
}

function requireAuth_(token, requiredRole) {
  if (!token || typeof token !== 'string') {
    const err = new Error("Sesi tidak ditemukan. Silakan login terlebih dahulu.");
    err.isAuthError = true;
    throw err;
  }

  const cache = CacheService.getScriptCache();
  const cacheKey = 'SESSION_' + token;
  const rawJson = cache.get(cacheKey);
  if (!rawJson) {
    const err = new Error("Sesi Anda telah berakhir karena tidak aktif, habis waktu, atau hak akses diperbarui oleh Admin. Silakan login kembali.");
    err.isAuthError = true;
    throw err;
  }

  let userObj = null;
  try {
    userObj = JSON.parse(rawJson);
  } catch (e) {
    const err = new Error("Data sesi tidak valid. Silakan login kembali.");
    err.isAuthError = true;
    throw err;
  }

  cache.put(cacheKey, rawJson, getSessionTtlSeconds_(userObj.idleTimeoutMinutes));

  if (requiredRole && userObj.role !== requiredRole) {
    throw new Error("Akses ditolak. Fitur ini hanya tersedia untuk role " + requiredRole + ".");
  }

  return userObj;
}

/**
 * Login User + Langsung Mengembalikan Data Awal Dashboard & PR (1x Roundtrip Cepat)
 */
function loginUser(username, password) {
  try {
    const userInput = (username || '').toString().trim().toLowerCase();
    const passInput = (password || '').toString();
    if (!userInput || !passInput) {
      return { success: false, message: "Username dan password wajib diisi." };
    }

    const cache = CacheService.getScriptCache();
    const failKey = 'LOGIN_FAIL_' + userInput;
    try {
      const failRaw = cache.get(failKey);
      if (failRaw) {
        const failInfo = JSON.parse(failRaw);
        if (failInfo && failInfo.lockedUntil && Date.now() < failInfo.lockedUntil) {
          const remMin = Math.max(1, Math.ceil((failInfo.lockedUntil - Date.now()) / 60000));
          return {
            success: false,
            message: "Terlalu banyak percobaan login gagal. Akun diblokir sementara selama " + remMin + " menit."
          };
        }
      }
    } catch (e) {}

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ensureUsersSheet_(ss, false);
    const lastRow = usersSheet.getLastRow();
    const rows = usersSheet.getRange(2, 1, lastRow - 1, 8).getValues();

    let foundIndex = -1;
    let foundRow = null;
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toLowerCase() === userInput) {
        foundIndex = i;
        foundRow = rows[i];
        break;
      }
    }

    if (!foundRow) {
      const resFail = recordFailedLoginAttempt_(cache, failKey);
      if (resFail.lockedUntil) {
        return { success: false, message: "Terlalu banyak percobaan login gagal (5x). Akun diblokir sementara selama 10 menit." };
      }
      return {
        success: false,
        message: "Username atau password salah. (Sisa percobaan: " + (LOGIN_MAX_ATTEMPTS_ - resFail.count) + "x)"
      };
    }

    if ((foundRow[5] || '').toString().trim().toUpperCase() !== 'AKTIF') {
      return { success: false, message: "Akun Anda berstatus NONAKTIF. Silakan hubungi Administrator." };
    }

    const passCheck = verifyPassword_(userInput, passInput, foundRow[1]);
    if (!passCheck.valid) {
      const resFail = recordFailedLoginAttempt_(cache, failKey);
      if (resFail.lockedUntil) {
        return { success: false, message: "Terlalu banyak percobaan login gagal (5x). Akun diblokir sementara selama 10 menit." };
      }
      return {
        success: false,
        message: "Username atau password salah. (Sisa percobaan: " + (LOGIN_MAX_ATTEMPTS_ - resFail.count) + "x)"
      };
    }

    try { cache.remove(failKey); } catch (e) {}

    if (passCheck.needsUpgrade) {
      try {
        usersSheet.getRange(foundIndex + 2, 2).setValue(hashPassword_(userInput, passInput));
      } catch (e) {}
    }

    const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'));
    const roleNorm = ((foundRow[3] || 'USER').toString().trim().toUpperCase() === 'ADMIN') ? 'ADMIN' : 'USER';
    const rawLokasi = (foundRow[4] || '').toString().trim() || (roleNorm === 'ADMIN' ? 'ALL' : '');
    const allowedLocations = roleNorm === 'ADMIN' ? ['ALL'] : normalizeUserLocations_(rawLokasi);
    const sigFileId = (foundRow[7] || '').toString().trim();

    const sessionUser = {
      username: userInput,
      namaLengkap: (foundRow[2] || userInput).toString().trim(),
      role: roleNorm,
      lokasiAkses: roleNorm === 'ADMIN' ? 'ALL' : (allowedLocations.join(', ') || '-'),
      allowedLocations: allowedLocations,
      signatureFileId: sigFileId,
      hasSignature: sigFileId !== '',
      idleTimeoutMinutes: cfgBundle.idleTimeoutMinutes
    };

    const nowFormatted = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
    usersSheet.getRange(foundIndex + 2, 7).setValue(nowFormatted);

    const token = createSessionToken_(sessionUser);
    const initialData = buildInitialPayloadForUser_(ss, sessionUser, cfgBundle);
    markSchemaVerified_();

    return {
      success: true,
      token: token,
      user: sessionUser,
      initialData: initialData
    };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

/**
 * Validasi Sesi Tersimpan saat Refresh Halaman + Muat Data Dashboard & PR Sekaligus
 */
function resumeSession(token) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'));
    const usersSheet = ensureUsersSheet_(ss, false);

    if (usersSheet.getLastRow() >= 2) {
      const uRows = usersSheet.getRange(2, 1, usersSheet.getLastRow() - 1, 8).getValues();
      for (let i = 0; i < uRows.length; i++) {
        if ((uRows[i][0] || '').toString().trim().toLowerCase() === sessionUser.username) {
          const statusAkun = (uRows[i][5] || '').toString().trim().toUpperCase();
          if (statusAkun !== 'AKTIF') {
            invalidateUserSessions_(sessionUser.username);
            return { success: false, valid: false, message: "Akun Anda telah dinonaktifkan oleh Administrator." };
          }
          const latestSigId = (uRows[i][7] || '').toString().trim();
          sessionUser.signatureFileId = latestSigId;
          sessionUser.hasSignature = latestSigId !== '';
          sessionUser.namaLengkap = (uRows[i][2] || sessionUser.namaLengkap).toString().trim();
          break;
        }
      }
    }

    sessionUser.idleTimeoutMinutes = cfgBundle.idleTimeoutMinutes;
    CacheService.getScriptCache().put(
      'SESSION_' + token,
      JSON.stringify(sessionUser),
      getSessionTtlSeconds_(cfgBundle.idleTimeoutMinutes)
    );
    registerUserToken_(sessionUser.username, token);

    const initialData = buildInitialPayloadForUser_(ss, sessionUser, cfgBundle);
    markSchemaVerified_();

    return {
      success: true,
      valid: true,
      user: sessionUser,
      initialData: initialData
    };
  } catch (error) {
    return { success: false, valid: false, message: error.message };
  }
}

function logoutUser(token) {
  try {
    if (token) {
      const cache = CacheService.getScriptCache();
      const sessionKey = 'SESSION_' + token;
      const rawSession = cache.get(sessionKey);
      if (rawSession) {
        try {
          const userObj = JSON.parse(rawSession);
          if (userObj && userObj.username) {
            removeUserToken_(userObj.username, token);
          }
        } catch (e) {}
      }
      cache.remove(sessionKey);
    }
  } catch (e) {}
  return { success: true };
}

function pingSession(token) {
  try {
    requireAuth_(token, null);
    return { success: true };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function changeOwnPassword(token, oldPassword, newPassword) {
  try {
    const sessionUser = requireAuth_(token, null);
    if (sessionUser.role !== 'ADMIN') {
      throw new Error("Akses ditolak: User cabang tidak diizinkan mengubah password secara mandiri. Silakan hubungi Administrator untuk reset password.");
    }
    if (!oldPassword || !newPassword) {
      throw new Error("Password lama dan password baru wajib diisi.");
    }
    if (String(newPassword).length < 5) {
      throw new Error("Password baru minimal 5 karakter.");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ensureUsersSheet_(ss, false);
    const lastRow = usersSheet.getLastRow();
    const rows = usersSheet.getRange(2, 1, lastRow - 1, 2).getValues();

    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toLowerCase() === sessionUser.username) {
        if (!verifyPassword_(sessionUser.username, oldPassword, rows[i][1]).valid) {
          throw new Error("Password lama tidak sesuai.");
        }
        usersSheet.getRange(i + 2, 2).setValue(hashPassword_(sessionUser.username, newPassword));
        return { success: true, message: "Password Anda berhasil diperbarui." };
      }
    }

    throw new Error("Akun pengguna tidak ditemukan di database.");
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

/**
 * =========================================================
 * MODUL UPLOAD & PREVIEW TANDA TANGAN DIGITAL (GOOGLE DRIVE)
 * =========================================================
 */

function getDriveFileBlobSafe_(fileId) {
  if (!fileId) return null;
  try {
    const f = DriveApp.getFileById(fileId);
    if (!f || f.isTrashed()) return null;
    return f.getBlob();
  } catch (e) {
    return null;
  }
}

function isValidDriveFile_(fileId) {
  if (!fileId) return false;
  try {
    const f = DriveApp.getFileById(fileId);
    return !!(f && !f.isTrashed());
  } catch (e) {
    return false;
  }
}

function getSignatureFolder_(ss) {
  try {
    const activeSS = ss || SpreadsheetApp.getActiveSpreadsheet();
    const configSheet = activeSS ? activeSS.getSheetByName('Config') : null;
    if (configSheet && configSheet.getLastRow() > 1) {
      const cfgRows = configSheet.getRange(2, 1, configSheet.getLastRow() - 1, 2).getValues();
      for (let i = 0; i < cfgRows.length; i++) {
        if ((cfgRows[i][0] || '').toString().trim().toUpperCase() === 'TTD_FOLDER_ID' && cfgRows[i][1]) {
          const customId = cfgRows[i][1].toString().trim();
          if (customId) return DriveApp.getFolderById(customId);
        }
      }
    }
  } catch (e) {}

  try {
    const folders = DriveApp.getFoldersByName(SIGNATURE_DRIVE_FOLDER_NAME_);
    return folders.hasNext() ? folders.next() : DriveApp.createFolder(SIGNATURE_DRIVE_FOLDER_NAME_);
  } catch (folderErr) {
    return DriveApp.getRootFolder();
  }
}

function saveUserSignature(token, targetUsername, base64DataUrl) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba simpan tanda tangan beberapa detik lagi." };
  }

  try {
    const targetUserNorm = (targetUsername || sessionUser.username || '').toString().trim().toLowerCase();
    if (!targetUserNorm) throw new Error("Username target tidak valid.");

    if (sessionUser.role !== 'ADMIN' && targetUserNorm !== sessionUser.username) {
      throw new Error("Akses ditolak: Anda hanya dapat mengunggah tanda tangan untuk akun Anda sendiri.");
    }

    if (!base64DataUrl || typeof base64DataUrl !== 'string') {
      throw new Error("Data gambar tanda tangan kosong.");
    }

    const cleanBase64 = base64DataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const bytes = Utilities.base64Decode(cleanBase64);
    if (!bytes || bytes.length === 0) {
      throw new Error("Format file gambar tanda tangan tidak valid.");
    }
    if (bytes.length > 2 * 1024 * 1024) {
      throw new Error("Ukuran file hasil kompresi terlalu besar (maksimal 2 MB).");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ensureUsersSheet_(ss, false);
    const lastRow = usersSheet.getLastRow();
    if (lastRow < 2) throw new Error("Data Users kosong.");

    const rows = usersSheet.getRange(2, 1, lastRow - 1, 8).getValues();
    let rowIdx = -1;
    let oldFileId = '';
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toLowerCase() === targetUserNorm) {
        rowIdx = i + 2;
        oldFileId = (rows[i][7] || '').toString().trim();
        break;
      }
    }

    if (rowIdx === -1) {
      throw new Error("Akun '" + targetUserNorm + "' tidak ditemukan di sheet Users.");
    }

    const folder = getSignatureFolder_(ss);
    const fileName = "TTD_" + targetUserNorm + "_" + new Date().getTime() + ".png";
    const newFile = folder.createFile(Utilities.newBlob(bytes, 'image/png', fileName));
    const newFileId = newFile.getId();

    usersSheet.getRange(rowIdx, 8).setValue(newFileId);

    if (oldFileId && oldFileId !== newFileId) {
      try { DriveApp.getFileById(oldFileId).setTrashed(true); } catch (e) {}
    }

    if (targetUserNorm === sessionUser.username) {
      sessionUser.signatureFileId = newFileId;
      sessionUser.hasSignature = true;
      CacheService.getScriptCache().put(
        'SESSION_' + token,
        JSON.stringify(sessionUser),
        getSessionTtlSeconds_(sessionUser.idleTimeoutMinutes)
      );
    }

    return {
      success: true,
      message: "Tanda tangan berhasil disimpan ke Google Drive (" + folder.getName() + ")!",
      targetUsername: targetUserNorm,
      signatureFileId: newFileId
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function getSignaturePreviewBase64(token, targetUsername) {
  try {
    const sessionUser = requireAuth_(token, null);
    const targetUserNorm = (targetUsername || sessionUser.username || '').toString().trim().toLowerCase();

    if (sessionUser.role !== 'ADMIN' && targetUserNorm !== sessionUser.username) {
      throw new Error("Akses ditolak.");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ensureUsersSheet_(ss, false);
    if (usersSheet.getLastRow() < 2) return { success: true, hasSignature: false, dataUrl: '' };

    const rows = usersSheet.getRange(2, 1, usersSheet.getLastRow() - 1, 8).getValues();
    let fileId = '';
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toLowerCase() === targetUserNorm) {
        fileId = (rows[i][7] || '').toString().trim();
        break;
      }
    }

    if (!fileId) return { success: true, hasSignature: false, dataUrl: '' };

    const blob = getDriveFileBlobSafe_(fileId);
    if (!blob) {
      return {
        success: true,
        hasSignature: false,
        dataUrl: '',
        warning: 'File tanda tangan di Google Drive tidak ditemukan atau telah dihapus.'
      };
    }

    const mime = blob.getContentType() || 'image/png';
    return {
      success: true,
      hasSignature: true,
      dataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(blob.getBytes())
    };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

/**
 * =========================================================
 * MODUL MANAJEMEN USER (KHUSUS ROLE ADMIN)
 * =========================================================
 */

function buildUsersListPayload_(usersSheet) {
  const lastRow = usersSheet.getLastRow();
  if (lastRow < 2) return [];

  const rows = usersSheet.getRange(2, 1, lastRow - 1, 8).getValues();
  const users = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const uname = (r[0] || '').toString().trim();
    if (!uname) continue;
    const sigId = (r[7] || '').toString().trim();
    users.push({
      username: uname,
      namaLengkap: (r[2] || '').toString().trim(),
      role: ((r[3] || 'USER').toString().trim().toUpperCase() === 'ADMIN') ? 'ADMIN' : 'USER',
      lokasiAkses: (r[4] || '').toString().trim() || '-',
      statusAkun: ((r[5] || 'AKTIF').toString().trim().toUpperCase() === 'AKTIF') ? 'AKTIF' : 'NONAKTIF',
      lastLogin: (r[6] || '').toString().trim() || '-',
      signatureFileId: sigId,
      hasSignature: sigId !== ''
    });
  }
  return users;
}

function getUsersList(token) {
  try {
    requireAuth_(token, 'ADMIN');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ensureUsersSheet_(ss, false);
    return { success: true, users: buildUsersListPayload_(usersSheet) };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function createUserAccount(token, payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    requireAuth_(token, 'ADMIN');
    const uname = (payload.username || '').toString().trim().toLowerCase().replace(/\s+/g, '');
    const rawPass = (payload.password || '').toString();
    const namaLengkap = (payload.namaLengkap || '').toString().trim();
    const role = ((payload.role || 'USER').toString().trim().toUpperCase() === 'ADMIN') ? 'ADMIN' : 'USER';
    let lokasiAkses = (payload.lokasiAkses || '').toString().trim();

    if (!uname || uname.length < 3) throw new Error("Username minimal 3 karakter tanpa spasi.");
    if (!/^[a-z0-9._-]+$/.test(uname)) throw new Error("Username hanya boleh berisi huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).");
    if (!rawPass || rawPass.length < 5) throw new Error("Password minimal 5 karakter.");
    if (!namaLengkap) throw new Error("Nama Lengkap wajib diisi.");

    if (role === 'ADMIN') {
      lokasiAkses = 'ALL';
    } else if (!lokasiAkses) {
      throw new Error("Lokasi Akses wajib dipilih untuk role USER.");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ensureUsersSheet_(ss, false);
    const lastRow = usersSheet.getLastRow();
    if (lastRow >= 2) {
      const existingUsers = usersSheet.getRange(2, 1, lastRow - 1, 1).getValues();
      if (existingUsers.some(r => (r[0] || '').toString().trim().toLowerCase() === uname)) {
        throw new Error("Username '" + uname + "' sudah digunakan. Silakan pilih username lain.");
      }
    }

    usersSheet.appendRow([uname, hashPassword_(uname, rawPass), namaLengkap, role, lokasiAkses, 'AKTIF', '', '']);
    return { success: true, users: buildUsersListPayload_(usersSheet) };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function updateUserAccount(token, payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const adminSession = requireAuth_(token, 'ADMIN');
    const targetUsername = (payload.username || '').toString().trim().toLowerCase();
    const namaLengkap = (payload.namaLengkap || '').toString().trim();
    const role = ((payload.role || 'USER').toString().trim().toUpperCase() === 'ADMIN') ? 'ADMIN' : 'USER';
    let lokasiAkses = (payload.lokasiAkses || '').toString().trim();
    const statusAkun = ((payload.statusAkun || 'AKTIF').toString().trim().toUpperCase() === 'AKTIF') ? 'AKTIF' : 'NONAKTIF';
    const newPassword = (payload.newPassword || '').toString();

    if (!targetUsername) throw new Error("Username target tidak valid.");
    if (!namaLengkap) throw new Error("Nama Lengkap wajib diisi.");

    if (targetUsername === adminSession.username && statusAkun !== 'AKTIF') {
      throw new Error("Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan.");
    }
    if (targetUsername === adminSession.username && role !== 'ADMIN') {
      throw new Error("Anda tidak dapat menurunkan role akun Anda sendiri.");
    }

    if (role === 'ADMIN') {
      lokasiAkses = 'ALL';
    } else if (!lokasiAkses) {
      throw new Error("Lokasi Akses wajib diisi untuk role USER.");
    }

    if (newPassword && newPassword.length < 5) {
      throw new Error("Password baru minimal 5 karakter.");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ensureUsersSheet_(ss, false);
    const lastRow = usersSheet.getLastRow();
    if (lastRow < 2) throw new Error("Data user kosong.");

    const rows = usersSheet.getRange(2, 1, lastRow - 1, 2).getValues();
    let rowIdx = -1;
    let currentHash = '';
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toLowerCase() === targetUsername) {
        rowIdx = i + 2;
        currentHash = (rows[i][1] || '').toString().trim();
        break;
      }
    }

    if (rowIdx === -1) throw new Error("User '" + targetUsername + "' tidak ditemukan.");

    const finalHash = newPassword ? hashPassword_(targetUsername, newPassword) : currentHash;
    usersSheet.getRange(rowIdx, 2, 1, 5).setValues([[
      finalHash,
      namaLengkap,
      role,
      lokasiAkses,
      statusAkun
    ]]);

    if (targetUsername === adminSession.username) {
      adminSession.namaLengkap = namaLengkap;
      CacheService.getScriptCache().put(
        'SESSION_' + token,
        JSON.stringify(adminSession),
        getSessionTtlSeconds_(adminSession.idleTimeoutMinutes)
      );
    } else {
      invalidateUserSessions_(targetUsername);
    }

    return { success: true, users: buildUsersListPayload_(usersSheet) };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * =========================================================
 * HELPER KONFIGURASI TUNGGAL (CACHED) & NOTIFIKASI SERVIS
 * =========================================================
 */

function parseConfigNumber_(val, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const num = Number(val);
  return isNaN(num) ? fallback : num;
}

function normalizeConfigKey_(str) {
  return (str || '').toString().trim().replace(/\s+/g, ' ').toUpperCase();
}

function loadConfigBundle_(configSheet, bypassCache) {
  if (!bypassCache) {
    try {
      const cached = CacheService.getScriptCache().get(CACHE_KEY_CONFIG_BUNDLE_);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.notifRules && parsed.partCatalog) return parsed;
      }
    } catch (e) {}
  }

  const defaultCategories = [
    'Part Mesin',
    'Part Transmisi',
    'Part Kaki-Kaki',
    'Part Kelistrikan',
    'Part Aksesoris',
    'Part Ban'
  ];
  const catalogMap = {};
  defaultCategories.forEach(cat => { catalogMap[cat] = []; });

  const notifRules = {
    defaultRule: { segeraKm: 1000, terlambatKm: 0 },
    byTarget: {}
  };

  const bundle = {
    companyCode: 'WHS',
    division: '',
    approverDefault: '',
    gaChecker: '',
    gaApprover: '',
    idleTimeoutMinutes: SESSION_DEFAULT_IDLE_MINUTES_,
    ttdMaxWidth: DEFAULT_TTD_MAX_WIDTH_,
    ttdMaxHeight: DEFAULT_TTD_MAX_HEIGHT_,
    ttdOffsetX: DEFAULT_TTD_OFFSET_X_,
    ttdOffsetY: DEFAULT_TTD_OFFSET_Y_,
    notifRules: notifRules,
    partCatalog: catalogMap
  };

  if (!configSheet) {
    getDefaultPartSeeds_().forEach(seed => {
      catalogMap[seed[1]].push(seed[2]);
    });
    return bundle;
  }

  const lastRow = configSheet.getLastRow();
  const lastCol = configSheet.getLastColumn();
  const readRows = Math.max(lastRow, 2);
  const readCols = Math.max(lastCol, 8);
  const grid = configSheet.getRange(1, 1, readRows, readCols).getValues();

  if ((grid[0][4] || '').toString().trim() === '' && (grid[1][4] || '').toString().trim() === '') {
    configSheet.getRange(1, 5, 1, 4)
      .setValues([[
        'Target_Notif (DEFAULT / Jenis / No_Polisi)',
        'Batas_Segera_Servis (KM)',
        'Batas_Terlambat_Servis (KM)',
        'Keterangan Pengaturan Notif'
      ]])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");

    const defaultNotifRow = [
      'DEFAULT',
      1000,
      0,
      'Batas standar semua armada. Ubah F2 ke 100 jika global, atau tambah baris di bawah per Jenis / No_Polisi.'
    ];
    configSheet.getRange(2, 5, 1, 4).setValues([defaultNotifRow]);
    grid[1][4] = defaultNotifRow[0];
    grid[1][5] = defaultNotifRow[1];
    grid[1][6] = defaultNotifRow[2];
    grid[1][7] = defaultNotifRow[3];
  }

  let hasPartRows = false;
  let hasTtdWidth = false;
  let hasTtdHeight = false;
  let hasTtdOffsetX = false;
  let hasTtdOffsetY = false;

  for (let i = 1; i < grid.length; i++) {
    const r = grid[i];
    const key = (r[0] || '').toString().trim().toUpperCase();

    if (key === 'COMPANY_CODE' && r[1]) {
      bundle.companyCode = r[1].toString().trim();
    } else if (key === 'DIVISION') {
      bundle.division = r[1] || '';
    } else if (key === 'APPROVER') {
      bundle.approverDefault = r[1] || '';
    } else if (key === 'GA_CHECKER') {
      bundle.gaChecker = r[1] || '';
    } else if (key === 'GA_APPROVER') {
      bundle.gaApprover = r[1] || '';
    } else if (key === 'IDLE_TIMEOUT_MINUTES') {
      const parsedIdle = parseInt(r[1], 10);
      if (!isNaN(parsedIdle) && parsedIdle >= 1 && parsedIdle <= 360) {
        bundle.idleTimeoutMinutes = parsedIdle;
      }
    } else if (key === 'TTD_MAX_WIDTH') {
      hasTtdWidth = true;
      const parsedW = parseInt(r[1], 10);
      if (!isNaN(parsedW) && parsedW >= 20 && parsedW <= 600) {
        bundle.ttdMaxWidth = parsedW;
      }
    } else if (key === 'TTD_MAX_HEIGHT') {
      hasTtdHeight = true;
      const parsedH = parseInt(r[1], 10);
      if (!isNaN(parsedH) && parsedH >= 15 && parsedH <= 300) {
        bundle.ttdMaxHeight = parsedH;
      }
    } else if (key === 'TTD_OFFSET_X') {
      hasTtdOffsetX = true;
      const parsedOX = parseInt(r[1], 10);
      if (!isNaN(parsedOX)) bundle.ttdOffsetX = parsedOX;
    } else if (key === 'TTD_OFFSET_Y') {
      hasTtdOffsetY = true;
      const parsedOY = parseInt(r[1], 10);
      if (!isNaN(parsedOY)) bundle.ttdOffsetY = parsedOY;
    } else if (key === 'PART') {
      hasPartRows = true;
      const category = (r[1] || '').toString().trim() || 'Lainnya';
      const partName = (r[2] || '').toString().trim();
      if (partName) {
        if (!catalogMap[category]) catalogMap[category] = [];
        if (catalogMap[category].indexOf(partName) === -1) {
          catalogMap[category].push(partName);
        }
      }
    }

    const rawTarget = normalizeConfigKey_(r[4]);
    if (rawTarget) {
      const segeraKm = parseConfigNumber_(r[5], notifRules.defaultRule.segeraKm);
      const terlambatKm = parseConfigNumber_(r[6], notifRules.defaultRule.terlambatKm);
      if (rawTarget === 'DEFAULT') {
        notifRules.defaultRule = { segeraKm: segeraKm, terlambatKm: terlambatKm };
      } else {
        notifRules.byTarget[rawTarget] = { segeraKm: segeraKm, terlambatKm: terlambatKm };
      }
    }
  }

  if (!hasTtdWidth || !hasTtdHeight || !hasTtdOffsetX || !hasTtdOffsetY) {
    const newCfgRows = [];
    if (!hasTtdWidth) {
      newCfgRows.push(['TTD_MAX_WIDTH', DEFAULT_TTD_MAX_WIDTH_, 'Lebar maksimal (px) gambar tanda tangan pada PDF PR (Default: 120)']);
    }
    if (!hasTtdHeight) {
      newCfgRows.push(['TTD_MAX_HEIGHT', DEFAULT_TTD_MAX_HEIGHT_, 'Tinggi maksimal (px) gambar tanda tangan pada PDF PR (Default: 55)']);
    }
    if (!hasTtdOffsetX) {
      newCfgRows.push(['TTD_OFFSET_X', DEFAULT_TTD_OFFSET_X_, 'Geser horizontal tambahan (px) dari titik tengah sel TTD (+ kanan / - kiri, Default: 0)']);
    }
    if (!hasTtdOffsetY) {
      newCfgRows.push(['TTD_OFFSET_Y', DEFAULT_TTD_OFFSET_Y_, 'Geser vertikal tambahan (px) dari titik tengah sel TTD (+ bawah / - atas, Default: 0)']);
    }
    configSheet.getRange(configSheet.getLastRow() + 1, 1, newCfgRows.length, 3).setValues(newCfgRows);
  }

  if (!hasPartRows) {
    getDefaultPartSeeds_().forEach(seed => {
      const category = seed[1];
      const partName = seed[2];
      if (!catalogMap[category]) catalogMap[category] = [];
      if (catalogMap[category].indexOf(partName) === -1) {
        catalogMap[category].push(partName);
      }
    });
  }

  try {
    CacheService.getScriptCache().put(CACHE_KEY_CONFIG_BUNDLE_, JSON.stringify(bundle), 300);
  } catch (e) {}

  return bundle;
}

function getVehicleNotifThresholds_(notifRules, noPolisi, jenisKendaraan) {
  const safeRules = notifRules || { defaultRule: { segeraKm: 1000, terlambatKm: 0 }, byTarget: {} };
  const nopolKey = normalizeConfigKey_(noPolisi);
  const jenisKey = normalizeConfigKey_(jenisKendaraan);

  if (nopolKey && Object.prototype.hasOwnProperty.call(safeRules.byTarget, nopolKey)) {
    return safeRules.byTarget[nopolKey];
  }
  if (jenisKey && Object.prototype.hasOwnProperty.call(safeRules.byTarget, jenisKey)) {
    return safeRules.byTarget[jenisKey];
  }
  return safeRules.defaultRule;
}

function getServiceStatus_(sisaServis, segeraKm, terlambatKm) {
  if (sisaServis <= terlambatKm) return 'Terlambat Servis';
  if (sisaServis <= segeraKm) return 'Segera Servis';
  return 'Aman';
}

function getDefaultPartSeeds_() {
  return [
    ['PART', 'Part Mesin', 'Oli Mesin'],
    ['PART', 'Part Mesin', 'Filter Oli'],
    ['PART', 'Part Mesin', 'Filter Udara'],
    ['PART', 'Part Mesin', 'Filter Solar / Bensin'],
    ['PART', 'Part Mesin', 'Busi'],
    ['PART', 'Part Mesin', 'Van Belt / Fan Belt'],
    ['PART', 'Part Mesin', 'Timing Belt'],
    ['PART', 'Part Mesin', 'Water Pump'],
    ['PART', 'Part Mesin', 'Radiator / Selang Radiator'],
    ['PART', 'Part Mesin', 'Packing / Gasket Mesin'],
    ['PART', 'Part Transmisi', 'Oli Transmisi / Persneling'],
    ['PART', 'Part Transmisi', 'Oli Gardan'],
    ['PART', 'Part Transmisi', 'Kampas Kopling (Clutch Disc)'],
    ['PART', 'Part Transmisi', 'Matahari Kopling (Clutch Cover)'],
    ['PART', 'Part Transmisi', 'Laher / Bearing Kopling'],
    ['PART', 'Part Transmisi', 'Master Kopling Atas / Bawah'],
    ['PART', 'Part Transmisi', 'Kopel / Cross Joint'],
    ['PART', 'Part Kaki-Kaki', 'Kampas Rem Depan'],
    ['PART', 'Part Kaki-Kaki', 'Kampas Rem Belakang'],
    ['PART', 'Part Kaki-Kaki', 'Piringan Cakram / Tromol'],
    ['PART', 'Part Kaki-Kaki', 'Shockbreaker Depan'],
    ['PART', 'Part Kaki-Kaki', 'Shockbreaker Belakang'],
    ['PART', 'Part Kaki-Kaki', 'Ball Joint'],
    ['PART', 'Part Kaki-Kaki', 'Tie Rod / Long Tie Rod'],
    ['PART', 'Part Kaki-Kaki', 'Laher / Bearing Roda'],
    ['PART', 'Part Kaki-Kaki', 'Bushing Arm / Per Daun'],
    ['PART', 'Part Kelistrikan', 'Aki / Accu'],
    ['PART', 'Part Kelistrikan', 'Alternator / Dinamo Ampere'],
    ['PART', 'Part Kelistrikan', 'Dinamo Starter'],
    ['PART', 'Part Kelistrikan', 'Bohlam Lampu Utama'],
    ['PART', 'Part Kelistrikan', 'Bohlam Lampu Rem / Sein'],
    ['PART', 'Part Kelistrikan', 'Sekring / Relay'],
    ['PART', 'Part Kelistrikan', 'Klakson'],
    ['PART', 'Part Kelistrikan', 'Kabel Bodi / Soket'],
    ['PART', 'Part Aksesoris', 'Wiper Blade'],
    ['PART', 'Part Aksesoris', 'Kaca Spion'],
    ['PART', 'Part Aksesoris', 'Sabuk Pengaman (Seatbelt)'],
    ['PART', 'Part Aksesoris', 'Karpet Kabin'],
    ['PART', 'Part Aksesoris', 'Handle Pintu / Kunci'],
    ['PART', 'Part Aksesoris', 'Bumper / Grill'],
    ['PART', 'Part Aksesoris', 'Terpal / Bak Penutup'],
    ['PART', 'Part Ban', 'Ban Luar Depan'],
    ['PART', 'Part Ban', 'Ban Luar Belakang'],
    ['PART', 'Part Ban', 'Ban Dalam'],
    ['PART', 'Part Ban', 'Pentil Tubeless'],
    ['PART', 'Part Ban', 'Velg Roda'],
    ['PART', 'Part Ban', 'Baut Roda']
  ];
}

function ensureMasterKendaraanSchema_(masterSheet, existingHeaderRow) {
  if (!masterSheet || masterSheet.getLastColumn() === 0) return masterSheet;
  const requiredHeaders = [
    'Tgl_Mogok', 'Ket_Mogok', 'Total_KM', 'Total_Liter',
    'Total_Telat_Servis', 'Tgl_Telat_Terakhir',
    'Tgl_Pajak_STNK', 'Tgl_KIR', 'Tgl_Asuransi'
  ];
  const currentCols = Math.max(masterSheet.getLastColumn(), 18);
  const headerSlice = existingHeaderRow
    ? existingHeaderRow.slice(9, 18)
    : masterSheet.getRange(1, 10, 1, 9).getValues()[0];

  let needsUpdate = currentCols < 18;
  const mergedHeaders = requiredHeaders.map((reqName, idx) => {
    const cur = (headerSlice[idx] || '').toString().trim();
    if (!cur) {
      needsUpdate = true;
      return reqName;
    }
    return cur;
  });

  if (needsUpdate) {
    masterSheet.getRange(1, 10, 1, 9)
      .setValues([mergedHeaders])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
  }
  return masterSheet;
}

function ensureLogServisSchema_(ss, forceCheck) {
  const servis = ss.getSheetByName('Log_Servis');
  if (!servis || servis.getLastColumn() === 0) return servis;
  if (!forceCheck && isSchemaVerifiedRecently_()) return servis;

  let hd = servis.getRange(1, 1, 1, Math.max(servis.getLastColumn(), 11)).getValues()[0];
  if (hd.indexOf('Lokasi') === -1) {
    servis.insertColumnAfter(3);
    servis.getRange(1, 4).setValue('Lokasi').setFontWeight("bold").setBackground("#1e40af").setFontColor("#ffffff");
    hd = servis.getRange(1, 1, 1, Math.max(servis.getLastColumn(), 11)).getValues()[0];
  }

  if (hd.indexOf('Kategori_Part') === -1) {
    servis.insertColumnAfter(6);
    servis.getRange(1, 7)
      .setValue('Kategori_Part')
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");

    const lastRow = servis.getLastRow();
    if (lastRow >= 2) {
      const catalogMap = loadConfigBundle_(ss.getSheetByName('Config')).partCatalog;
      const partToCat = {};
      Object.keys(catalogMap).forEach(cat => {
        (catalogMap[cat] || []).forEach(pName => {
          partToCat[pName.toLowerCase()] = cat;
        });
      });

      const existingParts = servis.getRange(2, 8, lastRow - 1, 1).getValues();
      const migratedCats = existingParts.map(r => {
        const p = (r[0] || '').toString().trim();
        if (!p || p === '-') return ['-'];
        return [partToCat[p.toLowerCase()] || '-'];
      });
      servis.getRange(2, 7, migratedCats.length, 1).setValues(migratedCats);
    }
    hd = servis.getRange(1, 1, 1, Math.max(servis.getLastColumn(), 11)).getValues()[0];
  }

  const col10 = (hd[9] || '').toString().trim();
  const col11 = (hd[10] || '').toString().trim();
  if (!col10 || !col11) {
    servis.getRange(1, 10, 1, 2)
      .setValues([[col10 || 'Status_Servis', col11 || 'Selisih_Telat_KM']])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
  }

  // Kolom L = sumber PR (digunakan saat membatalkan realisasi agar log servis ikut terhapus)
  if (servis.getLastColumn() < 12) servis.insertColumnAfter(11);
  const col12 = (servis.getRange(1, 12, 1, 1).getValue() || '').toString().trim();
  if (!col12) {
    servis.getRange(1, 12).setValue('ID_PR_Sumber')
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
  }

  return servis;
}

function parseDateSafe_(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val.getTime())) return val;
  const str = val.toString().trim();
  if (!str || str === '-') return null;

  if (str.indexOf('/') !== -1) {
    const parts = str.split('/');
    if (parts.length === 3) {
      const d = new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
      if (!isNaN(d.getTime())) return d;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const parts = str.split('-');
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function toYMD_(val) {
  if (!val) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = val.getMonth() + 1;
    const d = val.getDate();
    return y + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
  }
  const str = val.toString().trim();
  if (!str || str === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (str.indexOf('/') !== -1) {
    const parts = str.split('/');
    if (parts.length === 3 && parts[2].length === 4) {
      return parts[2] + '-' + parts[1].padStart(2, '0') + '-' + parts[0].padStart(2, '0');
    }
  }
  const d = parseDateSafe_(str);
  if (!d) return '';
  const yr = d.getFullYear();
  const mo = d.getMonth() + 1;
  const dy = d.getDate();
  return yr + '-' + (mo < 10 ? '0' + mo : mo) + '-' + (dy < 10 ? '0' + dy : dy);
}

function formatYMDToDMY_(ymd) {
  if (!ymd || ymd.indexOf('-') === -1) return ymd || '-';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

/**
 * FUNGSI SETUP / MIGRASI: JALANKAN SATU KALI DARI EDITOR
 */
function initDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  invalidateConfigCache_();
  invalidatePRCache_();
  cleanupStaleTempPRSheets_(ss, 300000);
  ensureUsersSheet_(ss, true);

  const sheets = {
    'Config': ['Kunci', 'Nilai / Kategori Part', 'Keterangan / Nama Part'],
    'Master_Kendaraan': [
      'No_Polisi', 'Jenis', 'Lokasi', 'Interval_Servis', 'KM_Terakhir',
      'Tgl_Terakhir', 'Sisa_Servis', 'Rasio_Keseluruhan', 'Status',
      'Tgl_Mogok', 'Ket_Mogok', 'Total_KM', 'Total_Liter',
      'Total_Telat_Servis', 'Tgl_Telat_Terakhir',
      'Tgl_Pajak_STNK', 'Tgl_KIR', 'Tgl_Asuransi'
    ],
    'Log_BBM': ['ID_BBM', 'Tanggal', 'No_Polisi', 'Lokasi', 'KM_Awal', 'KM_Akhir', 'Liter', 'Rasio', 'Keterangan'],
    'Log_Servis': [
      'ID_Servis', 'Tanggal', 'No_Polisi', 'Lokasi', 'KM_Servis',
      'Jenis_Pekerjaan', 'Kategori_Part', 'Detail_Part', 'Keterangan',
      'Status_Servis', 'Selisih_Telat_KM'
    ],
    'Log_PR': [
      'No_PR', 'Tanggal', 'Requestor', 'Divisi', 'No_Polisi',
      'Kategori', 'Purpose', 'Item_JSON', 'Status',
      'Approval_Log_JSON', 'Catatan_Approval'
    ],
    'Notif_Kontak': ['Lokasi', 'Nama_Koordinator', 'No_WA', 'Email']
  };

  for (const [sheetName, headers] of Object.entries(sheets)) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#1e40af").setFontColor("#ffffff");
      sheet.setFrozenRows(1);

      if (sheetName === 'Config') {
        const initialConfigRows = [
          ['COMPANY_CODE', 'WHS', 'Kode perusahaan untuk penomoran PR. Contoh: WHS'],
          ['DIVISION', 'GA/Workshop', 'Divisi default yang otomatis muncul di Form PR'],
          ['APPROVER', 'Nama Approver', 'Nama default Approver di PDF jika belum ada approval'],
          ['GA_CHECKER', 'Nama Checker', 'Nama penandatangan GA Checker di PDF'],
          ['GA_APPROVER', 'Nama GA Approver', 'Nama penandatangan GA Approver di PDF'],
          ['IDLE_TIMEOUT_MINUTES', 5, 'Batas waktu tidak aktif (menit) sebelum user otomatis logout. Default: 5'],
          ['TTD_MAX_WIDTH', DEFAULT_TTD_MAX_WIDTH_, 'Lebar maksimal (px) gambar tanda tangan pada PDF PR (Default: 120)'],
          ['TTD_MAX_HEIGHT', DEFAULT_TTD_MAX_HEIGHT_, 'Tinggi maksimal (px) gambar tanda tangan pada PDF PR (Default: 55)'],
          ['TTD_OFFSET_X', DEFAULT_TTD_OFFSET_X_, 'Geser horizontal tambahan (px) dari titik tengah sel TTD (+ kanan / - kiri, Default: 0)'],
          ['TTD_OFFSET_Y', DEFAULT_TTD_OFFSET_Y_, 'Geser vertikal tambahan (px) dari titik tengah sel TTD (+ bawah / - atas, Default: 0)']
        ];
        sheet.getRange(2, 1, initialConfigRows.length, 3).setValues(initialConfigRows);
      }
    }
  }

  const configSheet = ss.getSheetByName('Config');
  if (configSheet) {
    configSheet.getRange(1, 1, 1, 3)
      .setValues([['Kunci', 'Nilai / Kategori Part', 'Keterangan / Nama Part']])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");

    loadConfigBundle_(configSheet, true);

    let hasExistingParts = false;
    let hasIdleConfig = false;
    if (configSheet.getLastRow() > 1) {
      const keys = configSheet.getRange(2, 1, configSheet.getLastRow() - 1, 1).getValues();
      hasExistingParts = keys.some(k => (k[0] || '').toString().trim().toUpperCase() === 'PART');
      hasIdleConfig = keys.some(k => (k[0] || '').toString().trim().toUpperCase() === 'IDLE_TIMEOUT_MINUTES');
    }

    if (!hasIdleConfig) {
      configSheet.appendRow(['IDLE_TIMEOUT_MINUTES', 5, 'Batas waktu tidak aktif (menit) sebelum user otomatis logout. Default: 5']);
    }

    if (!hasExistingParts) {
      const partSeeds = getDefaultPartSeeds_();
      const startRow = configSheet.getLastRow() + 1;
      configSheet.getRange(startRow, 1, partSeeds.length, 3).setValues(partSeeds);

      const catRule = SpreadsheetApp.newDataValidation()
        .requireValueInList(['Part Mesin', 'Part Transmisi', 'Part Kaki-Kaki', 'Part Kelistrikan', 'Part Aksesoris', 'Part Ban'], true)
        .setAllowInvalid(true)
        .build();
      configSheet.getRange(startRow, 2, partSeeds.length + 30, 1).setDataValidation(catRule);
    }
  }

  const master = ss.getSheetByName('Master_Kendaraan');
  if (master && master.getLastColumn() > 0) {
    let hd = master.getRange(1, 1, 1, master.getLastColumn()).getValues()[0];
    if (hd.indexOf('Lokasi') === -1) {
      master.insertColumnAfter(2);
      master.getRange(1, 3).setValue('Lokasi').setFontWeight("bold").setBackground("#1e40af").setFontColor("#ffffff");
      hd = master.getRange(1, 1, 1, master.getLastColumn()).getValues()[0];
    }
    if (hd[7] === 'Rasio_Terakhir') {
      master.getRange(1, 8).setValue('Rasio_Keseluruhan').setFontWeight("bold").setBackground("#1e40af").setFontColor("#ffffff");
    }
    ensureMasterKendaraanSchema_(master);
  }

  const bbm = ss.getSheetByName('Log_BBM');
  if (bbm && bbm.getLastColumn() > 0) {
    const hd = bbm.getRange(1, 1, 1, bbm.getLastColumn()).getValues()[0];
    if (hd.indexOf('Lokasi') === -1) {
      bbm.insertColumnAfter(3);
      bbm.getRange(1, 4).setValue('Lokasi').setFontWeight("bold").setBackground("#1e40af").setFontColor("#ffffff");
    }
  }

  ensureLogServisSchema_(ss, true);
  ensureLogPRSchema_(ss, true);
  invalidateConfigCache_();
  markSchemaVerified_();
  authorizeDriveAccess();

  return "Database, Folder Drive '" + SIGNATURE_DRIVE_FOLDER_NAME_ + "', Approval PR 1-Jenjang, & Izin Drive Penuh berhasil disiapkan!";
}

function evalDocExpiryItem_(docType, dueYMD, todayYMD) {
  if (!dueYMD) return null;
  const daysLeft = signedDaysBetweenYMD_(todayYMD, dueYMD);
  if (daysLeft === null || daysLeft > DOC_WARNING_DAYS_) return null;
  return {
    type: docType,
    dueYMD: dueYMD,
    dueDisplay: formatYMDToDMY_(dueYMD),
    daysLeft: daysLeft,
    status: daysLeft < 0 ? 'EXPIRED' : 'WARNING'
  };
}

function buildVehicleDocAlerts_(tglStnkYMD, tglKirYMD, tglAsuransiYMD, todayYMD) {
  const refToday = todayYMD || toYMD_(new Date());
  const alerts = [];
  const stnk = evalDocExpiryItem_('STNK', tglStnkYMD, refToday);
  if (stnk) alerts.push(stnk);
  const kir = evalDocExpiryItem_('KIR', tglKirYMD, refToday);
  if (kir) alerts.push(kir);
  const asuransi = evalDocExpiryItem_('Asuransi', tglAsuransiYMD, refToday);
  if (asuransi) alerts.push(asuransi);
  return alerts;
}

/**
 * Helper internal: Menyusun payload Dashboard (mendukung preloadedAllGrid & cache)
 */
function buildDashboardPayload_(masterSheet, notifRules, sessionUser, preloadedAllGrid, bypassCache) {
  const todayYMD = toYMD_(new Date());
  let cachedAll = null;

  if (!preloadedAllGrid && !bypassCache) {
    const got = cacheGetLarge_(CACHE_KEY_DASHBOARD_ALL_);
    if (got && got.generatedYMD === todayYMD && Array.isArray(got.vehicles)) {
      cachedAll = got;
    }
  }

  let allVehicles = null;
  let allLocations = null;

  if (cachedAll) {
    allVehicles = cachedAll.vehicles;
    allLocations = cachedAll.availableLocations || [];
  } else {
    const activeNotifRules = notifRules || loadConfigBundle_(
      SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Config')
    ).notifRules;

    const allGrid = (Array.isArray(preloadedAllGrid) && preloadedAllGrid.length > 0)
      ? preloadedAllGrid
      : ((masterSheet && masterSheet.getLastRow() > 1)
        ? masterSheet.getRange(1, 1, masterSheet.getLastRow(), 18).getValues()
        : null);

    allVehicles = [];
    const locationSet = new Set();

    if (allGrid && allGrid.length > 1) {
      if (!preloadedAllGrid && masterSheet && !isSchemaVerifiedRecently_()) {
        ensureMasterKendaraanSchema_(masterSheet, allGrid[0]);
      }

      const data = allGrid.slice(1);
      const statusColUpdates = [];
      let statusSheetChanged = false;

      for (let i = 0; i < data.length; i++) {
        const row = data[i];
        if (!row[0] || row[0].toString().trim() === '') {
          statusColUpdates.push([row[8] || '']);
          continue;
        }

        const noPolisi = row[0].toString().trim();
        const jenis = row[1] || '';
        const lokasi = (row[2] || '').toString().trim();
        if (lokasi) locationSet.add(lokasi);

        const interval = parseFloat(row[3]) || 5000;
        const kmTerakhir = parseFloat(row[4]) || 0;
        const sisaServis = (row[6] !== '' && row[6] !== null && !isNaN(parseFloat(row[6])))
          ? parseFloat(row[6])
          : interval;

        const thresholds = getVehicleNotifThresholds_(activeNotifRules, noPolisi, jenis);
        const status = getServiceStatus_(sisaServis, thresholds.segeraKm, thresholds.terlambatKm);

        if ((row[8] || '').toString().trim() !== status) {
          statusSheetChanged = true;
        }
        statusColUpdates.push([status]);

        const totalKm = parseFloat(row[11]) || 0;
        const totalLiter = parseFloat(row[12]) || 0;
        const rasioKeseluruhan = (totalLiter > 0 && totalKm > 0)
          ? parseFloat((totalKm / totalLiter).toFixed(2))
          : (parseFloat(row[7]) || 0);

        const totalTelatServis = Math.max(0, parseInt(row[13], 10) || 0);
        const tglTelatTerakhirYMD = toYMD_(row[14]);
        const tglTelatTerakhir = tglTelatTerakhirYMD ? formatYMDToDMY_(tglTelatTerakhirYMD) : '';

        const tglYMD = toYMD_(row[5]);
        const tglFormatted = tglYMD ? formatYMDToDMY_(tglYMD) : "-";
        const hasHistory = (kmTerakhir > 0 || tglYMD !== '');

        const tglMogokYMD = toYMD_(row[9]);
        const ketMogokRaw = (row[10] || '').toString().trim();
        const isMogok = (tglMogokYMD !== '' || ketMogokRaw !== '');

        const tglPajakStnkYMD = toYMD_(row[15]);
        const tglKirYMD = toYMD_(row[16]);
        const tglAsuransiYMD = toYMD_(row[17]);
        const docAlerts = buildVehicleDocAlerts_(tglPajakStnkYMD, tglKirYMD, tglAsuransiYMD, todayYMD);

        allVehicles.push({
          noPolisi: noPolisi,
          jenis: jenis,
          lokasi: lokasi,
          interval: interval,
          kmTerakhir: kmTerakhir,
          tglTerakhir: tglFormatted,
          tglTerakhirYMD: tglYMD,
          hasHistory: hasHistory,
          sisaServis: sisaServis,
          totalKm: totalKm,
          totalLiter: totalLiter,
          rasioKeseluruhan: rasioKeseluruhan,
          status: status,
          warnThreshold: thresholds.segeraKm,
          overdueThreshold: thresholds.terlambatKm,
          totalTelatServis: totalTelatServis,
          tglTelatTerakhir: tglTelatTerakhir,
          tglTelatTerakhirYMD: tglTelatTerakhirYMD,
          isMogok: isMogok,
          tglMogok: tglMogokYMD ? formatYMDToDMY_(tglMogokYMD) : '',
          tglMogokYMD: tglMogokYMD,
          ketMogok: ketMogokRaw,
          tglPajakStnkYMD: tglPajakStnkYMD,
          tglPajakStnk: tglPajakStnkYMD ? formatYMDToDMY_(tglPajakStnkYMD) : '',
          tglKirYMD: tglKirYMD,
          tglKir: tglKirYMD ? formatYMDToDMY_(tglKirYMD) : '',
          tglAsuransiYMD: tglAsuransiYMD,
          tglAsuransi: tglAsuransiYMD ? formatYMDToDMY_(tglAsuransiYMD) : '',
          docAlerts: docAlerts,
          hasDocAlert: docAlerts.length > 0
        });
      }

      if (statusSheetChanged && masterSheet && statusColUpdates.length > 0) {
        masterSheet.getRange(2, 9, statusColUpdates.length, 1).setValues(statusColUpdates);
      }
    }

    allLocations = Array.from(locationSet).sort();
    cachePutLarge_(CACHE_KEY_DASHBOARD_ALL_, {
      generatedYMD: todayYMD,
      vehicles: allVehicles,
      availableLocations: allLocations
    }, CACHE_TTL_DASHBOARD_);
  }

  const vehicles = [];
  const mogokList = [];
  const stats = {
    total: 0,
    aman: 0,
    servis: 0,
    telat: 0,
    mogok: 0,
    docWarningCount: 0,
    everLateVehicles: 0,
    totalLateEvents: 0,
    borosNoPol: '-',
    borosRasio: 0,
    top3Boros: []
  };

  for (let i = 0; i < allVehicles.length; i++) {
    const v = allVehicles[i];
    if (sessionUser && !canAccessLocation_(sessionUser, v.lokasi)) {
      continue;
    }

    if (v.totalTelatServis > 0) {
      stats.everLateVehicles++;
      stats.totalLateEvents += v.totalTelatServis;
    }

    stats.total++;
    if (v.status === 'Aman') stats.aman++;
    else if (v.status === 'Segera Servis') stats.servis++;
    else stats.telat++;

    if (v.hasDocAlert) stats.docWarningCount++;

    if (v.isMogok) {
      stats.mogok++;
      mogokList.push({
        noPolisi: v.noPolisi,
        jenis: v.jenis || '-',
        lokasi: v.lokasi || '-',
        kmTerakhir: v.kmTerakhir,
        tglMogokYMD: v.tglMogokYMD || '',
        tglMogok: v.tglMogok || v.tglTerakhir,
        keterangan: v.ketMogok || '-'
      });
    }

    vehicles.push(v);
  }

  mogokList.sort((a, b) => (b.tglMogokYMD || '').localeCompare(a.tglMogokYMD || ''));

  const rankedBoros = vehicles
    .filter(v => v.rasioKeseluruhan > 0)
    .sort((a, b) => a.rasioKeseluruhan - b.rasioKeseluruhan)
    .slice(0, 3)
    .map(v => ({
      noPolisi: v.noPolisi,
      lokasi: v.lokasi || '-',
      jenis: v.jenis || '-',
      rasio: parseFloat(v.rasioKeseluruhan.toFixed(2)),
      totalKm: v.totalKm,
      totalLiter: parseFloat(v.totalLiter.toFixed(2)),
      kmTerakhir: v.kmTerakhir
    }));

  stats.top3Boros = rankedBoros;
  if (rankedBoros.length > 0) {
    stats.borosNoPol = rankedBoros[0].noPolisi;
    stats.borosRasio = rankedBoros[0].rasio;
  }

  return {
    vehicles: vehicles,
    stats: stats,
    mogokList: mogokList,
    availableLocations: allLocations
  };
}

function buildInitialPayloadForUser_(ss, sessionUser, preloadedCfgBundle, bypassCache) {
  const masterSheet = ss.getSheetByName('Master_Kendaraan');
  const cfgBundle = preloadedCfgBundle || loadConfigBundle_(ss.getSheetByName('Config'), bypassCache);
  const dash = buildDashboardPayload_(masterSheet, cfgBundle.notifRules, sessionUser, null, bypassCache);
  const prPayload = buildPRHistoryPayload_(ss, sessionUser, bypassCache);

  return {
    vehicles: dash.vehicles,
    stats: dash.stats,
    mogokList: dash.mogokList,
    availableLocations: dash.availableLocations,
    prHistory: prPayload.data || [],
    pendingPRCount: prPayload.pendingCount || 0,
    unrealizedPRCount: prPayload.unrealizedCount || 0,
    overduePRCount: prPayload.overdueCount || 0,
    idleTimeoutMinutes: cfgBundle.idleTimeoutMinutes,
    ttdConfig: {
      maxWidth: cfgBundle.ttdMaxWidth,
      maxHeight: cfgBundle.ttdMaxHeight,
      folderName: SIGNATURE_DRIVE_FOLDER_NAME_
    },
    config: { division: cfgBundle.division },
    notifConfig: {
      defaultRule: cfgBundle.notifRules.defaultRule,
      customRulesCount: Object.keys(cfgBundle.notifRules.byTarget).length
    },
    partCatalog: cfgBundle.partCatalog
  };
}

function getAppInitialData(token, forceRefresh) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const bypass = !!forceRefresh;
    if (bypass) {
      invalidateConfigCache_();
      invalidatePRCache_();
    }
    const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'), bypass);

    if (sessionUser.idleTimeoutMinutes !== cfgBundle.idleTimeoutMinutes) {
      sessionUser.idleTimeoutMinutes = cfgBundle.idleTimeoutMinutes;
      CacheService.getScriptCache().put(
        'SESSION_' + token,
        JSON.stringify(sessionUser),
        getSessionTtlSeconds_(cfgBundle.idleTimeoutMinutes)
      );
    }

    return Object.assign({ success: true }, buildInitialPayloadForUser_(ss, sessionUser, cfgBundle, bypass));
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

/**
 * Membangun histori Terlambat Servis & Mogok dalam 1x pemindaian sheet
 * (Log_Servis + semua Arsip_Servis_*). Hasil disimpan di CacheService.
 */
function buildServiceHistoryAll_(ss) {
  const servisSheet = ensureLogServisSchema_(ss, false);
  const masterSheet = ss.getSheetByName('Master_Kendaraan');

  const vehicleMetaMap = {};
  if (masterSheet && masterSheet.getLastRow() >= 2) {
    const mRows = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 3).getValues();
    mRows.forEach(r => {
      const nopol = (r[0] || '').toString().trim();
      if (!nopol) return;
      vehicleMetaMap[nopol.toUpperCase()] = {
        noPolisi: nopol,
        jenis: (r[1] || '').toString().trim() || '-',
        lokasi: (r[2] || '').toString().trim() || ''
      };
    });
  }

  const archiveSheets = [];
  ss.getSheets().forEach(sh => {
    if (sh.getName().indexOf('Arsip_Servis_') === 0 && sh.getLastRow() >= 2) archiveSheets.push(sh);
  });
  archiveSheets.sort((a, b) => a.getName().localeCompare(b.getName()));
  const sheetsToScan = archiveSheets.slice();
  if (servisSheet && servisSheet.getLastRow() >= 2) sheetsToScan.push(servisSheet);

  const lateMap = {};
  const lateOrder = [];
  const timelineByVehicle = {};
  const mogokSeen = {};
  const mogokRaw = [];
  let orderCounter = 0;

  sheetsToScan.forEach(sh => {
    const cols = Math.min(11, sh.getMaxColumns());
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();

    rows.forEach(r => {
      orderCounter++;
      const rawNoPol = (r[2] || '').toString().trim();
      if (!rawNoPol) return;

      const nopolKey = rawNoPol.toUpperCase();
      const idServis = (r[0] || '').toString().trim();
      const tglYMD = toYMD_(r[1]);
      const kmServis = parseFloat(r[4]) || 0;
      const jenisPekerjaan = (r[5] || '').toString().trim() || '-';
      const jenisLower = jenisPekerjaan.toLowerCase();
      const meta = vehicleMetaMap[nopolKey] || { noPolisi: rawNoPol, jenis: '-', lokasi: '' };
      const lokasiRaw = (r[3] || '').toString().trim() || meta.lokasi;
      const keterangan = (r[8] || '').toString().trim();

      if (!timelineByVehicle[nopolKey]) timelineByVehicle[nopolKey] = [];
      timelineByVehicle[nopolKey].push({
        ymd: tglYMD,
        order: orderCounter,
        jenisLower: jenisLower,
        jenis: jenisPekerjaan,
        km: kmServis
      });

      if (jenisLower === 'mogok') {
        const mKey = idServis || (nopolKey + '|' + tglYMD + '|' + kmServis + '|' + orderCounter);
        if (!mogokSeen[mKey]) {
          mogokSeen[mKey] = true;
          mogokRaw.push({
            idServis: idServis || '-',
            nopolKey: nopolKey,
            order: orderCounter,
            tanggalYMD: tglYMD,
            noPolisi: meta.noPolisi,
            jenisKendaraan: meta.jenis,
            lokasiRaw: lokasiRaw,
            kmServis: kmServis,
            keterangan: keterangan || '-'
          });
        }
      }

      const statusServis = (r[9] || '').toString().trim();
      if (statusServis.toLowerCase() !== 'terlambat') return;

      const detailPart = (r[7] || '').toString().trim();
      const selisihTelatKm = parseFloat(r[10]) || 0;
      const dedupKey = idServis || (nopolKey + '|' + tglYMD + '|' + kmServis + '|' + jenisPekerjaan + '|' + orderCounter);

      if (!lateMap[dedupKey]) {
        lateMap[dedupKey] = {
          idServis: idServis || '-',
          tanggalYMD: tglYMD,
          tanggal: tglYMD ? formatYMDToDMY_(tglYMD) : '-',
          noPolisi: meta.noPolisi,
          jenisKendaraan: meta.jenis,
          lokasiRaw: lokasiRaw,
          kmServis: kmServis,
          jenisPekerjaan: jenisPekerjaan,
          selisihTelatKm: selisihTelatKm,
          parts: [],
          keterangan: keterangan
        };
        lateOrder.push(dedupKey);
      }

      const ev = lateMap[dedupKey];
      if (detailPart && detailPart !== '-' && ev.parts.indexOf(detailPart) === -1) ev.parts.push(detailPart);
      if (!ev.keterangan && keterangan) ev.keterangan = keterangan;
      if (selisihTelatKm > ev.selisihTelatKm) ev.selisihTelatKm = selisihTelatKm;
    });
  });

  // ---- Histori Terlambat ----
  const late = lateOrder.map(k => {
    const ev = lateMap[k];
    return {
      idServis: ev.idServis,
      tanggalYMD: ev.tanggalYMD,
      tanggal: ev.tanggal,
      noPolisi: ev.noPolisi,
      jenisKendaraan: ev.jenisKendaraan,
      lokasiRaw: ev.lokasiRaw,
      kmServis: ev.kmServis,
      jenisPekerjaan: ev.jenisPekerjaan,
      selisihTelatKm: ev.selisihTelatKm,
      partsSummary: ev.parts.length > 0 ? ev.parts.join(', ') : '-',
      keterangan: ev.keterangan || '-'
    };
  });
  late.sort((a, b) => {
    const cmpDate = (b.tanggalYMD || '').localeCompare(a.tanggalYMD || '');
    return cmpDate !== 0 ? cmpDate : (b.kmServis - a.kmServis);
  });

  // ---- Histori Mogok (selesai jika ada Servis Ringan/Besar/Ganti Part setelahnya) ----
  Object.keys(timelineByVehicle).forEach(k => {
    timelineByVehicle[k].sort((a, b) => {
      const c = (a.ymd || '').localeCompare(b.ymd || '');
      return c !== 0 ? c : (a.order - b.order);
    });
  });

  const mogok = mogokRaw.map(m => {
    const tl = timelineByVehicle[m.nopolKey] || [];
    let pos = -1;
    for (let i = 0; i < tl.length; i++) {
      if (tl[i].order === m.order) { pos = i; break; }
    }
    let fix = null;
    if (pos !== -1) {
      for (let j = pos + 1; j < tl.length; j++) {
        const jl = tl[j].jenisLower;
        if (jl === 'servis ringan' || jl === 'servis besar' || jl === 'ganti part') {
          fix = tl[j];
          break;
        }
      }
    }
    return {
      idServis: m.idServis,
      order: m.order,
      tanggalYMD: m.tanggalYMD,
      tanggal: m.tanggalYMD ? formatYMDToDMY_(m.tanggalYMD) : '-',
      noPolisi: m.noPolisi,
      jenisKendaraan: m.jenisKendaraan,
      lokasiRaw: m.lokasiRaw,
      kmServis: m.kmServis,
      keterangan: m.keterangan,
      resolved: !!fix,
      resolvedYMD: fix ? fix.ymd : '',
      resolvedTanggal: (fix && fix.ymd) ? formatYMDToDMY_(fix.ymd) : '',
      resolvedJenis: fix ? fix.jenis : '',
      resolvedKm: fix ? fix.km : 0
    };
  });
  mogok.sort((a, b) => {
    const c = (b.tanggalYMD || '').localeCompare(a.tanggalYMD || '');
    return c !== 0 ? c : (b.order - a.order);
  });

  return { late: late, mogok: mogok };
}

function getServiceHistoryBundle_(ss) {
  const cached = cacheGetLarge_(CACHE_KEY_SERVICE_HISTORY_);
  if (cached && Array.isArray(cached.late) && Array.isArray(cached.mogok)) return cached;
  const fresh = buildServiceHistoryAll_(ss);
  cachePutLarge_(CACHE_KEY_SERVICE_HISTORY_, fresh, CACHE_TTL_SERVICE_HISTORY_);
  return fresh;
}

function getLateServiceHistory(token) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const bundle = getServiceHistoryBundle_(ss);

    const events = bundle.late
      .filter(ev => canAccessLocation_(sessionUser, ev.lokasiRaw))
      .map(ev => ({
        idServis: ev.idServis,
        tanggalYMD: ev.tanggalYMD,
        tanggal: ev.tanggal,
        noPolisi: ev.noPolisi,
        jenisKendaraan: ev.jenisKendaraan,
        lokasi: ev.lokasiRaw || '-',
        kmServis: ev.kmServis,
        jenisPekerjaan: ev.jenisPekerjaan,
        selisihTelatKm: ev.selisihTelatKm,
        partsSummary: ev.partsSummary,
        keterangan: ev.keterangan
      }));

    return { success: true, events: events };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function getMogokHistory(token) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const bundle = getServiceHistoryBundle_(ss);
    const todayYMD = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');

    const events = bundle.mogok
      .filter(ev => canAccessLocation_(sessionUser, ev.lokasiRaw))
      .map(ev => ({
        idServis: ev.idServis,
        tanggalYMD: ev.tanggalYMD,
        tanggal: ev.tanggal,
        noPolisi: ev.noPolisi,
        jenisKendaraan: ev.jenisKendaraan,
        lokasi: ev.lokasiRaw || '-',
        kmServis: ev.kmServis,
        keterangan: ev.keterangan,
        resolved: ev.resolved,
        resolvedTanggal: ev.resolvedTanggal,
        resolvedJenis: ev.resolvedJenis,
        resolvedKm: ev.resolvedKm,
        durasiHari: daysBetweenYMD_(ev.tanggalYMD, ev.resolved ? ev.resolvedYMD : todayYMD)
      }));

    return { success: true, events: events };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function getVehicleLastData(token, noPolisi) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName('Master_Kendaraan');
    if (!sheet || sheet.getLastRow() < 2) return { success: false, message: "Master kendaraan kosong" };

    const notifRules = loadConfigBundle_(ss.getSheetByName('Config')).notifRules;
    const colCount = Math.min(Math.max(sheet.getLastColumn(), 9), 15);
    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, colCount).getValues();

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (row[0] && row[0].toString().trim() === noPolisi) {
        const jenis = row[1] || '';
        const lokasi = (row[2] || '').toString().trim();
        if (!canAccessLocation_(sessionUser, lokasi)) {
          return { success: false, message: "Anda tidak memiliki hak akses untuk armada cabang " + (lokasi || '-') + "." };
        }

        const interval = parseFloat(row[3]) || 5000;
        const kmTerakhir = parseFloat(row[4]) || 0;
        const tglTerakhirYMD = toYMD_(row[5]);
        const sisaServis = (row[6] !== '' && row[6] !== null && !isNaN(parseFloat(row[6])))
          ? parseFloat(row[6])
          : interval;
        const totalKm = colCount >= 12 ? (parseFloat(row[11]) || 0) : 0;
        const totalLiter = colCount >= 13 ? (parseFloat(row[12]) || 0) : 0;
        const hasHistory = (kmTerakhir > 0 || tglTerakhirYMD !== '');
        const thresholds = getVehicleNotifThresholds_(notifRules, noPolisi, jenis);

        return {
          success: true,
          kmTerakhir: kmTerakhir,
          sisaServis: sisaServis,
          interval: interval,
          totalKm: totalKm,
          totalLiter: totalLiter,
          warnThreshold: thresholds.segeraKm,
          overdueThreshold: thresholds.terlambatKm,
          tglTerakhirYMD: tglTerakhirYMD,
          tglTerakhirDisplay: tglTerakhirYMD ? formatYMDToDMY_(tglTerakhirYMD) : '-',
          hasHistory: hasHistory
        };
      }
    }

    return { success: false, message: "Kendaraan tidak ditemukan" };
  } catch (e) {
    return { success: false, authError: !!e.isAuthError, message: e.message };
  }
}

/**
 * Helper internal: Menghitung & menyimpan update baris Master_Kendaraan secara single-read
 */
function applyMasterVehicleUpdate_(masterSheet, allGrid, gridIdx, updates, notifRules) {
  const row = allGrid[gridIdx];
  const noPolisi = (row[0] || '').toString().trim();
  const jenisKendaraan = row[1] || '';
  const interval = parseFloat(row[3]) || 5000;
  const kmLama = parseFloat(row[4]) || 0;
  const sisaLama = (row[6] !== '' && row[6] !== null && !isNaN(parseFloat(row[6])))
    ? parseFloat(row[6])
    : interval;

  let jarakTerpakai = updates.kmTerpakai || 0;
  if (jarakTerpakai === 0 && !updates.isResetServis && updates.kmTerakhir > kmLama && kmLama > 0) {
    jarakTerpakai = updates.kmTerakhir - kmLama;
  }

  const sisaBaru = updates.isResetServis ? interval : (sisaLama - jarakTerpakai);
  const thresholds = getVehicleNotifThresholds_(notifRules, noPolisi, jenisKendaraan);
  const statusBaru = getServiceStatus_(sisaBaru, thresholds.segeraKm, thresholds.terlambatKm);

  const totalKmBaru = (parseFloat(row[11]) || 0) + jarakTerpakai;
  const totalLiterBaru = (parseFloat(row[12]) || 0) + (parseFloat(updates.literBBM) || 0);
  const rasioKeseluruhanBaru = (totalLiterBaru > 0 && totalKmBaru > 0)
    ? parseFloat((totalKmBaru / totalLiterBaru).toFixed(2))
    : 0;

  let tglMogokBaru = toYMD_(row[9]);
  let ketMogokBaru = (row[10] || '').toString().trim();
  if (updates.mogokAction === 'SET') {
    tglMogokBaru = updates.tanggal;
    ketMogokBaru = updates.ketMogok || '-';
  } else if (updates.mogokAction === 'CLEAR') {
    tglMogokBaru = '';
    ketMogokBaru = '';
  }

  let totalTelatBaru = Math.max(0, parseInt(row[13], 10) || 0);
  let tglTelatBaru = toYMD_(row[14]);
  if (updates.isResetServis && updates.isRecordedLate) {
    totalTelatBaru += 1;
    if (!tglTelatBaru || updates.tanggal >= tglTelatBaru) {
      tglTelatBaru = updates.tanggal;
    }
  }

  const updatedSlice = [
    updates.kmTerakhir,
    updates.tanggal,
    sisaBaru,
    rasioKeseluruhanBaru,
    statusBaru,
    tglMogokBaru,
    ketMogokBaru,
    totalKmBaru,
    totalLiterBaru,
    totalTelatBaru,
    tglTelatBaru
  ];

  masterSheet.getRange(gridIdx + 1, 5, 1, 11).setValues([updatedSlice]);
  invalidateServiceHistoryCache_();
  invalidateDashboardCache_();
  for (let c = 0; c < updatedSlice.length; c++) {
    allGrid[gridIdx][4 + c] = updatedSlice[c];
  }
}

/**
 * =========================================================
 * MODUL INPUT BBM & MAINTENANCE / SERVIS
 * =========================================================
 */

function saveBBM(token, payload) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk memproses input cabang lain. Silakan coba klik Simpan beberapa detik lagi." };
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    const logSheet = ss.getSheetByName('Log_BBM');
    const notifRules = loadConfigBundle_(ss.getSheetByName('Config')).notifRules;

    if (!payload.noPolisi) throw new Error("Nomor Polisi wajib dipilih.");
    if (!masterSheet || masterSheet.getLastRow() < 2) throw new Error("Data Master_Kendaraan kosong.");

    const allGrid = masterSheet.getRange(1, 1, masterSheet.getLastRow(), 18).getValues();
    if (!isSchemaVerifiedRecently_()) ensureMasterKendaraanSchema_(masterSheet, allGrid[0]);

    let foundGridIdx = -1;
    for (let i = 1; i < allGrid.length; i++) {
      if (allGrid[i][0] && allGrid[i][0].toString().trim() === payload.noPolisi) {
        foundGridIdx = i;
        break;
      }
    }
    if (foundGridIdx === -1) throw new Error("Kendaraan '" + payload.noPolisi + "' tidak ditemukan di Master_Kendaraan.");

    const vehicleRow = allGrid[foundGridIdx];
    const lokasiMaster = (vehicleRow[2] || '').toString().trim();
    if (!canAccessLocation_(sessionUser, lokasiMaster)) {
      throw new Error("Akses ditolak: Anda hanya diizinkan menginput armada lokasi " + sessionUser.lokasiAkses + ".");
    }

    const kmTerakhirSheet = parseFloat(vehicleRow[4]) || 0;
    const tglTerakhirYMD = getLastTxDateYMD_(ss, payload.noPolisi) || toYMD_(vehicleRow[5]);
    const hasHistory = (kmTerakhirSheet > 0 || tglTerakhirYMD !== '');

    const inputYMD = toYMD_(payload.tanggal);
    if (!inputYMD) throw new Error("Tanggal input tidak valid.");
    if (tglTerakhirYMD !== '' && inputYMD < tglTerakhirYMD) {
      throw new Error("Tanggal input (" + formatYMDToDMY_(inputYMD) + ") tidak boleh lebih kecil (backdate) dari tanggal transaksi terakhir (" + formatYMDToDMY_(tglTerakhirYMD) + ").");
    }

    const kmAkhir = parseFloat(payload.kmAkhir);
    if (isNaN(kmAkhir) || kmAkhir < 0) throw new Error("KM Akhir harus berupa angka positif.");

    let kmAwal = 0;
    if (hasHistory) {
      if (kmAkhir < kmTerakhirSheet) {
        throw new Error("KM Akhir (" + kmAkhir.toLocaleString('id-ID') + ") tidak boleh lebih kecil dari KM terakhir kendaraan (" + kmTerakhirSheet.toLocaleString('id-ID') + "). Data kemungkinan baru saja diperbarui oleh admin lain.");
      }
      kmAwal = kmTerakhirSheet;
    } else {
      kmAwal = parseFloat(payload.kmAwal) || 0;
      if (kmAwal < 0) throw new Error("KM Awal tidak boleh negatif.");
      if (kmAkhir < kmAwal) {
        throw new Error("KM Akhir (" + kmAkhir.toLocaleString('id-ID') + ") tidak boleh lebih kecil dari KM Awal (" + kmAwal.toLocaleString('id-ID') + ").");
      }
    }

    const liter = parseFloat(payload.liter) || 0;
    if (liter <= 0) throw new Error("Jumlah liter BBM harus lebih dari 0.");

    const jarakTransaksi = Math.max(0, kmAkhir - kmAwal);
    if (jarakTransaksi === 0 && !payload.allowZeroDistance) {
      throw new Error("Jarak tempuh 0 KM (KM Akhir sama dengan KM Awal: " + kmAkhir.toLocaleString('id-ID') + " KM). Periksa kembali angka odometer Anda agar tidak merusak Rasio Keseluruhan, atau konfirmasi ulang jika memang pengisian ulang di KM yang sama.");
    }

    const idBBM = "BBM-" + new Date().getTime();
    const lokasi = lokasiMaster || payload.lokasi || "";
    const rasioTransaksi = (liter > 0 && jarakTransaksi > 0)
      ? parseFloat((jarakTransaksi / liter).toFixed(2))
      : 0;

    logSheet.appendRow([idBBM, inputYMD, payload.noPolisi, lokasi, kmAwal, kmAkhir, liter, rasioTransaksi, payload.keterangan || ""]);

    applyMasterVehicleUpdate_(masterSheet, allGrid, foundGridIdx, {
      kmTerakhir: kmAkhir,
      tanggal: inputYMD,
      kmTerpakai: jarakTransaksi,
      literBBM: liter,
      isResetServis: false,
      mogokAction: 'KEEP'
    }, notifRules);

    const freshDash = buildDashboardPayload_(masterSheet, notifRules, sessionUser, allGrid);

    return {
      success: true,
      message: "Data BBM Berhasil Disimpan (" + kmAkhir.toLocaleString('id-ID') + " KM)",
      vehicles: freshDash.vehicles,
      stats: freshDash.stats,
      mogokList: freshDash.mogokList
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * =========================================================
 * INTERNAL MAINTENANCE CORE (dipakai saveMaintenance & realizePRAndService)
 * Tidak melakukan auth/lock sendiri — dipanggil dari fungsi pemanggil yang sudah mengelola lock.
 * =========================================================
 */
/**
 * Tanggal input terakhir untuk satu armada, dibaca langsung dari DUA log
 * (Log_BBM & Log_Servis) — jadi sumber kebenaran, bukan kolom turunan Master_Kendaraan.
 * Solusi kasus kolom Tgl_Terakhir bisa mundur/bergeser setelah log diedit atau dihapus.
 * Membaca hanya 2 kolom per log (Tanggal = B, No_Polisi = C) agar hemat.
 */
function getLastTxDateYMD_(ss, noPolisi) {
  const target = (noPolisi || '').toString().trim();
  if (!target || !ss) return '';
  let maxYMD = '';
  [['Log_BBM', 2, 3], ['Log_Servis', 2, 3]].forEach(function (cfg) {
    const sh = ss.getSheetByName(cfg[0]);
    if (!sh || sh.getLastRow() < 2) return;
    const n = sh.getLastRow() - 1;
    let rows = null;
    try { rows = sh.getRange(2, cfg[1], n, 2).getValues(); } catch (e) { return; }
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][1] || '').toString().trim() !== target) continue;
      const ymd = toYMD_(rows[i][0]);
      if (ymd && ymd > maxYMD) maxYMD = ymd;   // format YMD bisa dibandingkan string
    }
  });
  return maxYMD;
}

function applyMaintenanceInternal_(ss, masterSheet, logSheet, payload, sessionUser, notifRules, partCatalogInput) {
  if (!payload.noPolisi) throw new Error("Nomor Polisi wajib dipilih.");
  if (!masterSheet || masterSheet.getLastRow() < 2) throw new Error("Data Master_Kendaraan kosong.");
  if (!logSheet) throw new Error("Sheet Log_Servis belum tersedia.");

  const allGrid = masterSheet.getRange(1, 1, masterSheet.getLastRow(), 18).getValues();
  if (!isSchemaVerifiedRecently_()) ensureMasterKendaraanSchema_(masterSheet, allGrid[0]);

  let foundGridIdx = -1;
  for (let i = 1; i < allGrid.length; i++) {
    if (allGrid[i][0] && allGrid[i][0].toString().trim() === payload.noPolisi) {
      foundGridIdx = i;
      break;
    }
  }
  if (foundGridIdx === -1) throw new Error("Kendaraan '" + payload.noPolisi + "' tidak ditemukan di Master_Kendaraan.");

  const vehicleRow = allGrid[foundGridIdx];
  const lokasiMaster = (vehicleRow[2] || '').toString().trim();
  if (!canAccessLocation_(sessionUser, lokasiMaster)) {
    throw new Error("Akses ditolak: Anda hanya diizinkan menginput armada lokasi " + sessionUser.lokasiAkses + ".");
  }

  const jenisKendaraan = (vehicleRow[1] || '').toString().trim();
  const intervalServis = parseFloat(vehicleRow[3]) || 5000;
  const kmTerakhirSheet = parseFloat(vehicleRow[4]) || 0;
  const tglTerakhirYMD = getLastTxDateYMD_(ss, payload.noPolisi) || toYMD_(vehicleRow[5]);
  const sisaServisLama = (vehicleRow[6] !== '' && vehicleRow[6] !== null && !isNaN(parseFloat(vehicleRow[6])))
    ? parseFloat(vehicleRow[6])
    : intervalServis;
  const hasHistory = (kmTerakhirSheet > 0 || tglTerakhirYMD !== '');

  const inputYMD = toYMD_(payload.tanggal);
  if (!inputYMD) throw new Error("Tanggal servis tidak valid.");
  if (tglTerakhirYMD !== '' && inputYMD < tglTerakhirYMD) {
    throw new Error("Tanggal servis (" + formatYMDToDMY_(inputYMD) + ") tidak boleh lebih kecil (backdate) dari tanggal transaksi terakhir (" + formatYMDToDMY_(tglTerakhirYMD) + ").");
  }

  const kmServis = parseFloat(payload.km);
  if (isNaN(kmServis) || kmServis < 0) throw new Error("KM saat servis harus berupa angka positif.");
  if (hasHistory && kmServis < kmTerakhirSheet) {
    throw new Error("KM saat servis (" + kmServis.toLocaleString('id-ID') + ") tidak boleh lebih kecil dari KM terakhir kendaraan (" + kmTerakhirSheet.toLocaleString('id-ID') + "). Data kemungkinan baru saja diperbarui oleh admin lain.");
  }

  const idServis = "SVC-" + new Date().getTime();
  const lokasi = lokasiMaster || payload.lokasi || "";
  const jenisPekerjaan = (payload.jenis || "").toString().trim();
  const isMogok = (jenisPekerjaan.toLowerCase() === 'mogok');
  const jarakServis = (kmTerakhirSheet > 0 && kmServis > kmTerakhirSheet) ? (kmServis - kmTerakhirSheet) : 0;

  if (isMogok) {
    const ketMogok = (payload.keterangan || "").toString().trim();
    if (!ketMogok) throw new Error("Keterangan Mogok wajib diisi!");

    logSheet.appendRow([
      idServis, inputYMD, payload.noPolisi, lokasi, kmServis,
      "Mogok", "-", "-", ketMogok, "-", 0, payload.sourcePR || ''
    ]);

    applyMasterVehicleUpdate_(masterSheet, allGrid, foundGridIdx, {
      kmTerakhir: kmServis,
      tanggal: inputYMD,
      kmTerpakai: jarakServis,
      literBBM: 0,
      isResetServis: false,
      mogokAction: 'SET',
      ketMogok: ketMogok
    }, notifRules);

    const freshDash = buildDashboardPayload_(masterSheet, notifRules, sessionUser, allGrid);

    return {
      success: true,
      message: "Laporan Armada Mogok Berhasil Disimpan (" + payload.noPolisi + ")",
      vehicles: freshDash.vehicles,
      stats: freshDash.stats,
      mogokList: freshDash.mogokList
    };
  }

  const partCatalog = (partCatalogInput && typeof partCatalogInput === 'object') ? partCatalogInput : {};
  const validPartsLookup = {};
  Object.keys(partCatalog).forEach(cat => {
    (partCatalog[cat] || []).forEach(pName => {
      const keyLower = pName.toLowerCase();
      if (!validPartsLookup[keyLower]) {
        validPartsLookup[keyLower] = { name: pName, categories: {} };
      }
      validPartsLookup[keyLower].categories[cat.toLowerCase()] = cat;
      if (!validPartsLookup[keyLower].defaultCategory) {
        validPartsLookup[keyLower].defaultCategory = cat;
      }
    });
  });

  const rawSelected = Array.isArray(payload.selectedParts)
    ? payload.selectedParts
    : (payload.detail ? payload.detail.split(/,|\n/) : []);

  const cleanedParts = [];
  const seenParts = {};

  rawSelected.forEach(item => {
    const rawName = (item && typeof item === 'object') ? item.name : item;
    const rawCat = (item && typeof item === 'object') ? item.category : '';
    const trimmedName = (rawName || '').toString().trim();
    if (!trimmedName || trimmedName === '-') return;

    const found = validPartsLookup[trimmedName.toLowerCase()];
    if (!found) {
      throw new Error("Part '" + trimmedName + "' tidak terdaftar di master Config. Silakan hubungi Admin untuk menambahkannya terlebih dahulu.");
    }

    const trimmedCat = (rawCat || '').toString().trim();
    const resolvedCategory = (trimmedCat && found.categories[trimmedCat.toLowerCase()])
      ? found.categories[trimmedCat.toLowerCase()]
      : found.defaultCategory;

    const dedupKey = resolvedCategory + '::' + found.name;
    if (!seenParts[dedupKey]) {
      seenParts[dedupKey] = true;
      cleanedParts.push({ category: resolvedCategory, name: found.name });
    }
  });

  if (jenisPekerjaan.toLowerCase() === 'ganti part' && cleanedParts.length === 0) {
    throw new Error("Untuk jenis pekerjaan 'Ganti Part', silakan pilih minimal 1 part yang diganti.");
  }

  const partsToLog = cleanedParts.length > 0 ? cleanedParts : [{ category: "-", name: "-" }];
  const ketTambahan = (payload.keterangan || "").toString().trim();
  const isReset = (jenisPekerjaan === 'Servis Ringan' || jenisPekerjaan === 'Servis Besar');

  let statusServisLog = "-";
  let selisihTelatKm = 0;
  let isRecordedLate = false;

  if (isReset) {
    const thresholds = getVehicleNotifThresholds_(notifRules, payload.noPolisi, jenisKendaraan);
    const sisaSebelumReset = sisaServisLama - jarakServis;
    if (sisaSebelumReset <= thresholds.terlambatKm) {
      statusServisLog = "Terlambat";
      selisihTelatKm = Math.max(0, Math.round((thresholds.terlambatKm - sisaSebelumReset) * 100) / 100);
      isRecordedLate = true;
    } else {
      statusServisLog = "Tepat Waktu";
    }
  }

  const rowsToInsert = partsToLog.map(partObj => [
    idServis, inputYMD, payload.noPolisi, lokasi, kmServis,
    jenisPekerjaan, partObj.category, partObj.name, ketTambahan,
    statusServisLog, selisihTelatKm,
    payload.sourcePR || ''            // kolom L: sumber PR (untuk rollback saat dibatalkan)
  ]);

  logSheet.getRange(logSheet.getLastRow() + 1, 1, rowsToInsert.length, rowsToInsert[0].length).setValues(rowsToInsert);

  applyMasterVehicleUpdate_(masterSheet, allGrid, foundGridIdx, {
    kmTerakhir: kmServis,
    tanggal: inputYMD,
    kmTerpakai: jarakServis,
    literBBM: 0,
    isResetServis: isReset,
    isRecordedLate: isRecordedLate,
    mogokAction: 'CLEAR'
  }, notifRules);

  const freshDash = buildDashboardPayload_(masterSheet, notifRules, sessionUser, allGrid);

  let successMsg = cleanedParts.length > 0
    ? ("Data Servis Berhasil Disimpan (" + cleanedParts.length + " part diganti)")
    : "Data Servis Berhasil Disimpan (Tanpa ganti part)";

  if (isRecordedLate) {
    successMsg += " — Tercatat dalam histori sebagai Servis Terlambat (+" + selisihTelatKm.toLocaleString('id-ID') + " KM)";
  }

  return {
    success: true,
    message: successMsg,
    vehicles: freshDash.vehicles,
    stats: freshDash.stats,
    mogokList: freshDash.mogokList
  };
}

function saveMaintenance(token, payload) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk memproses input cabang lain. Silakan coba klik Simpan beberapa detik lagi." };
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    const logSheet = ensureLogServisSchema_(ss, false);
    const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'));
    const notifRules = cfgBundle.notifRules;

    return applyMaintenanceInternal_(ss, masterSheet, logSheet, payload, sessionUser, notifRules, cfgBundle.partCatalog);
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Helper internal: Rekalkulasi 1 kendaraan atau semua kendaraan secara konsisten
 * Ikut memindai sheet Arsip_BBM_* & Arsip_Servis_* (read-only) agar akumulasi tidak hilang!
 */
function recalculateVehiclesInternal_(ss, targetNoPolisi, sessionUser) {
  invalidateServiceHistoryCache_();
  const masterSheet = ss.getSheetByName('Master_Kendaraan');
  const bbmSheet = ss.getSheetByName('Log_BBM');
  const servisSheet = ensureLogServisSchema_(ss, false);
  const notifRules = loadConfigBundle_(ss.getSheetByName('Config')).notifRules;

  if (!masterSheet || masterSheet.getLastRow() < 2) {
    throw new Error("Data Master_Kendaraan masih kosong.");
  }

  const isAll = (targetNoPolisi === 'ALL');
  const targetNorm = targetNoPolisi.toString().trim().toUpperCase();

  const masterAllGrid = masterSheet.getRange(1, 1, masterSheet.getLastRow(), 18).getValues();
  ensureMasterKendaraanSchema_(masterSheet, masterAllGrid[0]);
  const masterData = masterAllGrid.slice(1);

  const masterLokasiByNopol = {};
  masterData.forEach(mRow => {
    const rawNoPol = (mRow[0] || '').toString().trim();
    if (rawNoPol) masterLokasiByNopol[rawNoPol.toUpperCase()] = (mRow[2] || '').toString().trim();
  });

  if (!isAll && !Object.prototype.hasOwnProperty.call(masterLokasiByNopol, targetNorm)) {
    throw new Error("Kendaraan '" + targetNoPolisi + "' tidak ditemukan di Master_Kendaraan.");
  }

  // Kumpulkan data dari sheet Arsip (urut tahun terlama -> terbaru, read-only)
  const archiveBbmSheets = [];
  const archiveServisSheets = [];
  ss.getSheets().forEach(sh => {
    const sName = sh.getName();
    if (sName.indexOf('Arsip_BBM_') === 0 && sh.getLastRow() >= 2) {
      archiveBbmSheets.push(sh);
    } else if (sName.indexOf('Arsip_Servis_') === 0 && sh.getLastRow() >= 2) {
      archiveServisSheets.push(sh);
    }
  });
  archiveBbmSheets.sort((a, b) => a.getName().localeCompare(b.getName()));
  archiveServisSheets.sort((a, b) => a.getName().localeCompare(b.getName()));

  const archivedBbmByVehicle = {};
  archiveBbmSheets.forEach(sh => {
    const cols = Math.min(Math.max(sh.getLastColumn(), 7), 9);
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    rows.forEach((r, idx) => {
      const nopol = (r[2] || '').toString().trim().toUpperCase();
      if (!nopol || (!isAll && nopol !== targetNorm)) return;
      if (!archivedBbmByVehicle[nopol]) archivedBbmByVehicle[nopol] = [];
      archivedBbmByVehicle[nopol].push({ row: r, archIdx: idx });
    });
  });

  const archivedServisByVehicle = {};
  archiveServisSheets.forEach(sh => {
    const cols = Math.min(Math.max(sh.getLastColumn(), 9), 11);
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    rows.forEach((r, idx) => {
      const nopol = (r[2] || '').toString().trim().toUpperCase();
      if (!nopol || (!isAll && nopol !== targetNorm)) return;
      if (!archivedServisByVehicle[nopol]) archivedServisByVehicle[nopol] = [];
      archivedServisByVehicle[nopol].push({ row: r, archIdx: idx });
    });
  });

  // Baca sheet aktif Log_BBM & Log_Servis
  const bbmLastRow = bbmSheet ? bbmSheet.getLastRow() : 1;
  const bbmData = (bbmLastRow >= 2) ? bbmSheet.getRange(2, 1, bbmLastRow - 1, 9).getValues() : [];

  const servisLastRow = servisSheet ? servisSheet.getLastRow() : 1;
  const servisData = (servisLastRow >= 2) ? servisSheet.getRange(2, 1, servisLastRow - 1, 11).getValues() : [];

  const usedBbmIds = new Set();
  bbmData.forEach(r => {
    const id = (r[0] || '').toString().trim();
    if (id) usedBbmIds.add(id);
  });

  const usedServisIds = new Set();
  const existingServisEventGroupMap = {};
  servisData.forEach(r => {
    const id = (r[0] || '').toString().trim();
    if (id) {
      usedServisIds.add(id);
      const nopol = (r[2] || '').toString().trim().toUpperCase();
      const tglYMD = toYMD_(r[1]);
      const kmVal = parseFloat(r[4]) || 0;
      const jenisLower = (r[5] || '').toString().trim().toLowerCase();
      if (nopol && tglYMD) {
        const grpKey = nopol + '|' + tglYMD + '|' + kmVal + '|' + jenisLower;
        if (!existingServisEventGroupMap[grpKey]) existingServisEventGroupMap[grpKey] = id;
      }
    }
  });

  let nextBbmTs = new Date().getTime();
  let nextServisTs = new Date().getTime();

  let bbmIdModified = false, bbmLocModified = false, bbmCalcModified = false;
  let servisIdModified = false, servisLocModified = false, servisLateModified = false;
  let autoFilledBbmCount = 0, autoFilledServisCount = 0, autoFilledLokasiCount = 0;

  const bbmByVehicle = {};
  bbmData.forEach((row, idx) => {
    const nopol = (row[2] || '').toString().trim().toUpperCase();
    if (!nopol || (!isAll && nopol !== targetNorm)) return;

    if (Object.prototype.hasOwnProperty.call(masterLokasiByNopol, nopol)) {
      if (!(row[0] || '').toString().trim()) {
        let newId = "BBM-" + nextBbmTs;
        while (usedBbmIds.has(newId)) { nextBbmTs++; newId = "BBM-" + nextBbmTs; }
        usedBbmIds.add(newId);
        nextBbmTs++;
        bbmData[idx][0] = newId;
        bbmIdModified = true;
        autoFilledBbmCount++;
      }

      const masterLokasi = masterLokasiByNopol[nopol] || '';
      if (!(row[3] || '').toString().trim() && masterLokasi) {
        bbmData[idx][3] = masterLokasi;
        bbmLocModified = true;
        autoFilledLokasiCount++;
      }
    }

    if (!bbmByVehicle[nopol]) bbmByVehicle[nopol] = [];
    bbmByVehicle[nopol].push({ row: bbmData[idx], rowIdx: idx });
  });

  const servisByVehicle = {};
  servisData.forEach((row, idx) => {
    const nopol = (row[2] || '').toString().trim().toUpperCase();
    if (!nopol || (!isAll && nopol !== targetNorm)) return;

    if (Object.prototype.hasOwnProperty.call(masterLokasiByNopol, nopol)) {
      if (!(row[0] || '').toString().trim()) {
        const tglYMD = toYMD_(row[1]);
        const kmVal = parseFloat(row[4]) || 0;
        const jenisLower = (row[5] || '').toString().trim().toLowerCase();
        const groupKey = tglYMD ? (nopol + '|' + tglYMD + '|' + kmVal + '|' + jenisLower) : (nopol + '|ROW_' + idx);

        let assignedId = existingServisEventGroupMap[groupKey];
        if (!assignedId) {
          let newId = "SVC-" + nextServisTs;
          while (usedServisIds.has(newId)) { nextServisTs++; newId = "SVC-" + nextServisTs; }
          usedServisIds.add(newId);
          nextServisTs++;
          assignedId = newId;
          existingServisEventGroupMap[groupKey] = assignedId;
        }

        servisData[idx][0] = assignedId;
        servisIdModified = true;
        autoFilledServisCount++;
      }

      const masterLokasi = masterLokasiByNopol[nopol] || '';
      if (!(row[3] || '').toString().trim() && masterLokasi) {
        servisData[idx][3] = masterLokasi;
        servisLocModified = true;
        autoFilledLokasiCount++;
      }
    }

    if (!servisByVehicle[nopol]) servisByVehicle[nopol] = [];
    servisByVehicle[nopol].push({ row: servisData[idx], rowIdx: idx });
  });

  let updatedVehiclesCount = 0;
  let totalBbmRowsProcessed = 0;
  let totalServisEventsProcessed = 0;

  for (let mIdx = 0; mIdx < masterData.length; mIdx++) {
    const mRow = masterData[mIdx];
    const rawNoPol = (mRow[0] || '').toString().trim();
    if (!rawNoPol) continue;

    const nopolKey = rawNoPol.toUpperCase();
    if (!isAll && nopolKey !== targetNorm) continue;

    const jenisKendaraan = (mRow[1] || '').toString().trim();
    const interval = parseFloat(mRow[3]) || 5000;
    const thresholds = getVehicleNotifThresholds_(notifRules, rawNoPol, jenisKendaraan);

    const archBbmRows = archivedBbmByVehicle[nopolKey] || [];
    const archServisRows = archivedServisByVehicle[nopolKey] || [];
    const vehicleBbmRows = bbmByVehicle[nopolKey] || [];
    const vehicleServisRows = servisByVehicle[nopolKey] || [];

    const timeline = [];

    // 1. Masukkan data arsip BBM (isArchived = true)
    archBbmRows.forEach((item, aIdx) => {
      const r = item.row;
      const d = parseDateSafe_(r[1]);
      timeline.push({
        type: 'BBM',
        isArchived: true,
        time: d ? d.getTime() : 0,
        dateYMD: toYMD_(r[1]),
        order: -1000000 + aIdx,
        rowIdx: -1,
        kmAwal: parseFloat(r[4]) || 0,
        kmAkhir: parseFloat(r[5]) || 0,
        liter: parseFloat(r[6]) || 0
      });
    });

    // 2. Masukkan data arsip Servis (isArchived = true)
    const seenArchServisMap = {};
    archServisRows.forEach((item, aIdx) => {
      const r = item.row;
      const idServis = (r[0] || '').toString().trim();
      const kmServis = parseFloat(r[4]) || 0;
      const jenis = (r[5] || '').toString().trim();
      const keterangan = (r[8] || '').toString().trim();
      const dedupKey = idServis || (String(r[1]) + '_' + kmServis + '_' + jenis + '_' + aIdx);
      if (seenArchServisMap[dedupKey]) {
        if (!seenArchServisMap[dedupKey].keterangan && keterangan) seenArchServisMap[dedupKey].keterangan = keterangan;
        return;
      }
      const d = parseDateSafe_(r[1]);
      const evObj = {
        type: 'SERVIS',
        isArchived: true,
        time: d ? d.getTime() : 0,
        dateYMD: toYMD_(r[1]),
        order: -1000000 + aIdx + 0.5,
        rowIndices: [],
        kmServis: kmServis,
        jenis: jenis,
        keterangan: keterangan
      };
      seenArchServisMap[dedupKey] = evObj;
      timeline.push(evObj);
    });

    // 3. Masukkan data BBM aktif
    vehicleBbmRows.forEach(item => {
      const r = item.row;
      const d = parseDateSafe_(r[1]);
      timeline.push({
        type: 'BBM',
        isArchived: false,
        time: d ? d.getTime() : 0,
        dateYMD: toYMD_(r[1]),
        order: item.rowIdx,
        rowIdx: item.rowIdx,
        kmAwal: parseFloat(r[4]) || 0,
        kmAkhir: parseFloat(r[5]) || 0,
        liter: parseFloat(r[6]) || 0
      });
    });

    // 4. Masukkan data Servis aktif
    const seenServisMap = {};
    vehicleServisRows.forEach(item => {
      const r = item.row;
      const idServis = (r[0] || '').toString().trim();
      const kmServis = parseFloat(r[4]) || 0;
      const jenis = (r[5] || '').toString().trim();
      const keterangan = (r[8] || '').toString().trim();
      const dedupKey = idServis || (String(r[1]) + '_' + kmServis + '_' + jenis + '_' + item.rowIdx);

      if (seenServisMap[dedupKey]) {
        seenServisMap[dedupKey].rowIndices.push(item.rowIdx);
        if (!seenServisMap[dedupKey].keterangan && keterangan) seenServisMap[dedupKey].keterangan = keterangan;
        return;
      }

      const d = parseDateSafe_(r[1]);
      const evObj = {
        type: 'SERVIS',
        isArchived: false,
        time: d ? d.getTime() : 0,
        dateYMD: toYMD_(r[1]),
        order: item.rowIdx + 0.5,
        rowIndices: [item.rowIdx],
        kmServis: kmServis,
        jenis: jenis,
        keterangan: keterangan
      };
      seenServisMap[dedupKey] = evObj;
      timeline.push(evObj);
    });

    timeline.sort((a, b) => (a.time !== b.time) ? (a.time - b.time) : (a.order - b.order));

    let prevKm = 0, sisaServis = interval, totalKm = 0, totalLiter = 0;
    let lastDate = '';
    let activeMogokDate = '', activeMogokKet = '';
    let totalTelatCount = 0, lastTelatDate = '';

    for (let t = 0; t < timeline.length; t++) {
      const ev = timeline[t];
      if (ev.type === 'BBM') {
        const kmAwalHitung = (prevKm === 0) ? ev.kmAwal : ((ev.kmAkhir >= prevKm) ? prevKm : ev.kmAwal);
        const jarak = Math.max(0, ev.kmAkhir - kmAwalHitung);
        const rasioBaris = (ev.liter > 0 && jarak > 0) ? parseFloat((jarak / ev.liter).toFixed(2)) : 0;

        if (!ev.isArchived && ev.rowIdx >= 0) {
          if (bbmData[ev.rowIdx][4] !== kmAwalHitung || bbmData[ev.rowIdx][7] !== rasioBaris) {
            bbmData[ev.rowIdx][4] = kmAwalHitung;
            bbmData[ev.rowIdx][7] = rasioBaris;
            bbmCalcModified = true;
          }
          totalBbmRowsProcessed++;
        }

        totalKm += jarak;
        totalLiter += Math.max(0, ev.liter);
        sisaServis -= jarak;
        prevKm = ev.kmAkhir;
        if (ev.dateYMD) lastDate = ev.dateYMD;
      } else if (ev.type === 'SERVIS') {
        const jarak = (prevKm > 0 && ev.kmServis > prevKm) ? (ev.kmServis - prevKm) : 0;
        const jenisLower = ev.jenis.toLowerCase();
        const isReset = (jenisLower === 'servis ringan' || jenisLower === 'servis besar');

        totalKm += jarak;

        let statusServisLog = "-";
        let selisihTelatKm = 0;

        if (isReset) {
          const sisaSebelumReset = sisaServis - jarak;
          if (sisaSebelumReset <= thresholds.terlambatKm) {
            statusServisLog = "Terlambat";
            selisihTelatKm = Math.max(0, Math.round((thresholds.terlambatKm - sisaSebelumReset) * 100) / 100);
            totalTelatCount++;
            if (ev.dateYMD) lastTelatDate = ev.dateYMD;
          } else {
            statusServisLog = "Tepat Waktu";
          }
          sisaServis = interval;
        } else {
          sisaServis -= jarak;
        }

        if (!ev.isArchived && ev.rowIndices.length > 0) {
          ev.rowIndices.forEach(rIdx => {
            if ((servisData[rIdx][9] || '').toString().trim() !== statusServisLog || Number(servisData[rIdx][10] || 0) !== selisihTelatKm) {
              servisData[rIdx][9] = statusServisLog;
              servisData[rIdx][10] = selisihTelatKm;
              servisLateModified = true;
            }
          });
          totalServisEventsProcessed++;
        }

        if (jenisLower === 'mogok') {
          activeMogokDate = ev.dateYMD;
          activeMogokKet = ev.keterangan || '-';
        } else if (jenisLower === 'servis ringan' || jenisLower === 'servis besar' || jenisLower === 'ganti part') {
          activeMogokDate = '';
          activeMogokKet = '';
        }

        prevKm = Math.max(prevKm, ev.kmServis);
        if (ev.dateYMD) lastDate = ev.dateYMD;
      }
    }

    const rasioKeseluruhan = (totalLiter > 0 && totalKm > 0) ? parseFloat((totalKm / totalLiter).toFixed(2)) : 0;
    const statusBaru = getServiceStatus_(sisaServis, thresholds.segeraKm, thresholds.terlambatKm);

    masterData[mIdx][4] = prevKm;
    masterData[mIdx][5] = lastDate;
    masterData[mIdx][6] = sisaServis;
    masterData[mIdx][7] = rasioKeseluruhan;
    masterData[mIdx][8] = statusBaru;
    masterData[mIdx][9] = activeMogokDate;
    masterData[mIdx][10] = activeMogokKet;
    masterData[mIdx][11] = totalKm;
    masterData[mIdx][12] = totalLiter;
    masterData[mIdx][13] = totalTelatCount;
    masterData[mIdx][14] = lastTelatDate;
    masterAllGrid[mIdx + 1] = masterData[mIdx];
    updatedVehiclesCount++;
  }

  if (updatedVehiclesCount === 0) {
    throw new Error("Kendaraan '" + targetNoPolisi + "' tidak ditemukan di Master_Kendaraan.");
  }

  if (bbmData.length > 0) {
    if (bbmIdModified) bbmSheet.getRange(2, 1, bbmData.length, 1).setValues(bbmData.map(r => [r[0]]));
    if (bbmLocModified) bbmSheet.getRange(2, 4, bbmData.length, 1).setValues(bbmData.map(r => [r[3]]));
    if (bbmCalcModified) {
      bbmSheet.getRange(2, 5, bbmData.length, 1).setValues(bbmData.map(r => [r[4]]));
      bbmSheet.getRange(2, 8, bbmData.length, 1).setValues(bbmData.map(r => [r[7]]));
    }
  }

  if (servisData.length > 0) {
    if (servisIdModified) servisSheet.getRange(2, 1, servisData.length, 1).setValues(servisData.map(r => [r[0]]));
    if (servisLocModified) servisSheet.getRange(2, 4, servisData.length, 1).setValues(servisData.map(r => [r[3]]));
    if (servisLateModified) servisSheet.getRange(2, 10, servisData.length, 2).setValues(servisData.map(r => [r[9], r[10]]));
  }

  const masterUpdates = masterData.map(r => [r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[11], r[12], r[13], r[14]]);
  masterSheet.getRange(2, 5, masterUpdates.length, 11).setValues(masterUpdates);
  invalidateServiceHistoryCache_();
  invalidateDashboardCache_();

  const freshDash = buildDashboardPayload_(masterSheet, notifRules, sessionUser, masterAllGrid);

  return {
    freshDash: freshDash,
    updatedVehiclesCount: updatedVehiclesCount,
    totalBbmRowsProcessed: totalBbmRowsProcessed,
    totalServisEventsProcessed: totalServisEventsProcessed,
    autoFilledBbmCount: autoFilledBbmCount,
    autoFilledServisCount: autoFilledServisCount,
    autoFilledLokasiCount: autoFilledLokasiCount
  };
}

/**
 * REKALKULASI ULANG (KHUSUS ROLE ADMIN)
 */
function recalculateFleet(token, targetNoPolisi) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk memproses transaksi lain. Silakan coba lagi sebentar." };
  }

  try {
    if (!targetNoPolisi) throw new Error("Target kendaraan tidak dipilih.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const isAll = (targetNoPolisi === 'ALL');
    const recRes = recalculateVehiclesInternal_(ss, targetNoPolisi, adminSession);

    const autoNotes = [];
    if (recRes.autoFilledBbmCount > 0) autoNotes.push(recRes.autoFilledBbmCount + " ID BBM");
    if (recRes.autoFilledServisCount > 0) autoNotes.push(recRes.autoFilledServisCount + " ID Servis");
    if (recRes.autoFilledLokasiCount > 0) autoNotes.push(recRes.autoFilledLokasiCount + " Lokasi");
    const autoSuffix = autoNotes.length > 0 ? (" | Auto-isi: " + autoNotes.join(", ")) : "";

    const labelHasil = isAll
      ? ("Rekalkulasi " + recRes.updatedVehiclesCount + " armada selesai" + autoSuffix)
      : ("Rekalkulasi " + targetNoPolisi + " selesai (" + recRes.totalBbmRowsProcessed + " BBM, " + recRes.totalServisEventsProcessed + " Servis)" + autoSuffix);

    return {
      success: true,
      message: labelHasil,
      vehicles: recRes.freshDash.vehicles,
      stats: recRes.freshDash.stats,
      mogokList: recRes.freshDash.mogokList
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * =========================================================
 * MODUL PURCHASE REQUEST (PR), APPROVAL 1-JENJANG, REVISI & TTD PDF
 * =========================================================
 */

function getNextPRSequence_(ss, prSheet) {
  let maxSeq = 0;

  const scanPRSheet = (sh) => {
    if (!sh || sh.getLastRow() < 2) return;
    const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    ids.forEach(r => {
      const match = (r[0] || '').toString().trim().match(/^(\d+)\//);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    });
  };

  scanPRSheet(prSheet);
  if (ss) {
    ss.getSheets().forEach(sh => {
      if (sh.getName().indexOf('Arsip_PR_') === 0) scanPRSheet(sh);
    });
  }

  const props = PropertiesService.getScriptProperties();
  const storedMax = parseInt(props.getProperty('PR_MAX_SEQ') || '0', 10) || 0;
  const effectiveMax = Math.max(maxSeq, storedMax);
  const nextSeq = effectiveMax + 1;
  props.setProperty('PR_MAX_SEQ', String(nextSeq));

  return nextSeq;
}

function getUserSignatureFileId_(usersSheet, username) {
  if (!usersSheet || usersSheet.getLastRow() < 2 || !username) return '';
  const target = username.toString().trim().toLowerCase();
  const rows = usersSheet.getRange(2, 1, usersSheet.getLastRow() - 1, 8).getValues();
  for (let i = 0; i < rows.length; i++) {
    if ((rows[i][0] || '').toString().trim().toLowerCase() === target) {
      return (rows[i][7] || '').toString().trim();
    }
  }
  return '';
}

function sanitizePRItems_(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error("Minimal harus ada 1 barang/part dalam Purchase Request.");
  }
  if (rawItems.length > MAX_PR_ITEMS_) {
    throw new Error("Maksimal " + MAX_PR_ITEMS_ + " item barang per Purchase Request (sesuai kapasitas formulir cetak PDF). Silakan buat PR terpisah untuk item selebihnya.");
  }

  const cleaned = [];
  rawItems.forEach((it, idx) => {
    const nama = (it && it.nama ? it.nama : '').toString().trim();
    const qty = Number(it && it.qty);
    const satuan = (it && it.satuan ? it.satuan : '').toString().trim();

    if (!nama) throw new Error("Nama barang pada baris ke-" + (idx + 1) + " wajib diisi.");
    if (isNaN(qty) || qty <= 0) throw new Error("Qty pada baris ke-" + (idx + 1) + " harus lebih dari 0.");
    if (!satuan) throw new Error("Satuan pada baris ke-" + (idx + 1) + " wajib diisi.");

    cleaned.push({ nama: nama, qty: qty, satuan: satuan });
  });

  return cleaned;
}

function savePR(token, payload) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk memproses PR dari cabang lain. Silakan coba klik Ajukan PR lagi." };
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ensureLogPRSchema_(ss, false);
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    const usersSheet = ensureUsersSheet_(ss, false);
    if (!sheet) throw new Error("Sheet Log_PR belum tersedia.");

    const creatorSigFileId = getUserSignatureFileId_(usersSheet, sessionUser.username);
    if (!creatorSigFileId || !isValidDriveFile_(creatorSigFileId)) {
      throw new Error("Anda belum mengunggah foto tanda tangan yang valid. Silakan unggah tanda tangan Anda terlebih dahulu melalui tombol 'Tanda Tangan Saya' di sidebar sebelum membuat PR.");
    }

    const inputYMD = toYMD_(payload.tanggal);
    if (!inputYMD) throw new Error("Tanggal pengajuan PR tidak valid.");
    if (!payload.noPolisi) throw new Error("Nomor Polisi wajib dipilih.");
    if (!payload.kategori) throw new Error("Kategori PR wajib dipilih.");
    const cfgDivisi = loadConfigBundle_(ss.getSheetByName('Config'));
    const finalDivisi = (sessionUser.role === 'ADMIN')
      ? (payload.divisi || '').toString().trim()
      : (cfgDivisi.division || '').toString().trim();
    if (!finalDivisi) {
      throw new Error(sessionUser.role === 'ADMIN'
        ? "Divisi wajib diisi."
        : "Divisi default belum diatur pada sheet Config (baris DIVISION). Silakan hubungi Admin.");
    }
    if (!(payload.purpose || '').toString().trim()) throw new Error("Tujuan / Purpose wajib diisi.");

    const cleanedItems = sanitizePRItems_(payload.items);

    if (masterSheet && masterSheet.getLastRow() >= 2) {
      const mData = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 3).getValues();
      for (let i = 0; i < mData.length; i++) {
        if ((mData[i][0] || '').toString().trim() === payload.noPolisi) {
          const vLokasi = (mData[i][2] || '').toString().trim();
          if (!canAccessLocation_(sessionUser, vLokasi)) {
            throw new Error("Akses ditolak: Kendaraan " + payload.noPolisi + " berada di cabang " + vLokasi + ".");
          }
          break;
        }
      }
    }

    const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'));
    const nextSeq = getNextPRSequence_(ss, sheet);
    const month = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "MM");
    const year = new Date().getFullYear();
    const noPR = nextSeq.toString().padStart(5, "0") + "/" + month + "/" + cfgBundle.companyCode + "/" + year;

    const finalRequestor = (sessionUser.role === 'ADMIN')
      ? ((payload.requestor || sessionUser.namaLengkap).toString().trim())
      : sessionUser.namaLengkap;

    const originalPurpose = payload.purpose || "";
    const flatPurpose = originalPurpose.replace(/[\r\n]+/g, ', ');
    const itemsJson = JSON.stringify({
      items: cleanedItems,
      purpose: originalPurpose,
      createdBy: sessionUser.username
    });

    const approvalLog = JSON.stringify({
      preparerUsername: sessionUser.username,
      preparerName: finalRequestor,
      preparerSigFileId: creatorSigFileId,
      preparerSignedAt: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy")
    });

    sheet.appendRow([
      noPR, inputYMD, finalRequestor, finalDivisi, payload.noPolisi,
      payload.kategori, flatPurpose, itemsJson, "Menunggu Approval", approvalLog, ""
    ]);

    invalidatePRCache_();
    const freshHistory = buildPRHistoryPayload_(ss, sessionUser, true);

    return {
      success: true,
      message: "Purchase Request " + noPR + " berhasil diajukan (Menunggu Approval Admin).",
      data: freshHistory.data || [],
      pendingCount: freshHistory.pendingCount || 0
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function isPROwnedByUser_(row, parsedJson, sessionUser) {
  if (!sessionUser) return false;
  if (sessionUser.role === 'ADMIN') return true;
  if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson) && parsedJson.createdBy) {
    return parsedJson.createdBy.toString().trim().toLowerCase() === sessionUser.username;
  }
  const requestorName = (row[2] || '').toString().trim().toLowerCase();
  return requestorName !== '' && requestorName === (sessionUser.namaLengkap || '').toLowerCase();
}

function buildPRHistoryPayload_(ss, sessionUser, bypassCache) {
  let cachedEntries = (!bypassCache) ? cacheGetLarge_(CACHE_KEY_PR_LIST_) : null;

  if (!Array.isArray(cachedEntries)) {
    const sheet = ensureLogPRSchema_(ss, false);
    if (!sheet || sheet.getLastRow() < 2) {
      return { success: true, data: [], pendingCount: 0, unrealizedCount: 0, overdueCount: 0 };
    }

    const lastCol = Math.min(sheet.getLastColumn() || 11, 12);
    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
    const nowTime = new Date().getTime();
    cachedEntries = [];

    for (let i = data.length - 1; i >= 0; i--) {
      const row = data[i];
      if (!row[0] || row[0].toString().trim() === '') continue;

      let rawStatus = (row[8] || '').toString().trim();
      if (rawStatus === 'Diajukan') rawStatus = 'Menunggu Approval';

      let items = [];
      let purposeToFrontend = row[6];
      let parsedObj = null;
      if (row[7]) {
        try {
          parsedObj = JSON.parse(row[7]);
          if (Array.isArray(parsedObj)) {
            items = parsedObj;
          } else {
            items = parsedObj.items || [];
            if (parsedObj.purpose) purposeToFrontend = parsedObj.purpose;
          }
        } catch (e) {}
      }

      let approvalMeta = {};
      if (row[9]) {
        try { approvalMeta = JSON.parse(row[9]) || {}; } catch (e) {}
      }

      const revHistory = Array.isArray(approvalMeta.revisionHistory) ? approvalMeta.revisionHistory : [];
      const lastRevEntry = revHistory.length > 0 ? revHistory[revHistory.length - 1] : null;
      const ymd = toYMD_(row[1]);
      const createdBy = (parsedObj && typeof parsedObj === 'object' && !Array.isArray(parsedObj) && parsedObj.createdBy)
        ? parsedObj.createdBy.toString().trim().toLowerCase()
        : '';

      // Baca realisasi dari kolom L (index 11) — additive, data lama di kolom J tetap aman
      let realisasiFromColL = null;
      if (row[11]) {
        try { realisasiFromColL = JSON.parse(row[11]) || null; } catch (e) {}
      }

      // Normalisasi realisasi: support format batches (baru) + single object (lama)
      let realisasiBatches = [];
      let realisasiLegacy = approvalMeta.realisasi || null;
      if (realisasiFromColL && Array.isArray(realisasiFromColL.batches)) {
        realisasiBatches = realisasiFromColL.batches;
      } else if (realisasiLegacy && !realisasiLegacy.batches) {
        // Bentuk lama: 1 objek tunggal → bungkus jadi 1 batch
        realisasiBatches = [realisasiLegacy];
      } else if (realisasiLegacy && realisasiLegacy.batches) {
        realisasiBatches = realisasiLegacy.batches;
      }

      // Hitung total PR (qty) & total terrealisasi (qty) agar status parsial akurat
      const legacySingle = !!(realisasiLegacy && !realisasiLegacy.batches);
      let totalPRQty = 0;
      (Array.isArray(items) ? items : []).forEach(function(it) { totalPRQty += Number(it.qty || 0); });
      let totalRealizedQty = 0;
      realisasiBatches.forEach(b => {
        if (b && Array.isArray(b.items)) {
          b.items.forEach(it => { totalRealizedQty += Number(it.realizedQty || 0); });
        }
      });

      // Format lama tanpa `items` = finalisasi penuh (status ikut Terealisasi).
      // Jika objek lama punya `items` (sebagian implementasi), hitung ulang dari qty.
      const hasBatchesFormat = realisasiFromColL && Array.isArray(realisasiFromColL.batches);
      let isPartial = false;
      let isFullyRealized = false;

      if (hasBatchesFormat) {
        // Format baru (kolom L): jumlah qty per item dihitung tiap batch
        isPartial = (realisasiBatches.length > 0 && totalRealizedQty > 0 && totalRealizedQty < totalPRQty);
        isFullyRealized = (totalPRQty > 0 && totalRealizedQty >= totalPRQty);
      } else {
        // Format LAMA (single object di kolom J) = finalisasi penuh, status ikut ditulis
        // ke kolom I (Terealisasi/Dicetak). JANGAN diturunkan ke parsial demi data existing.
        isFullyRealized = (!!realisasiLegacy && !!realisasiLegacy.realizedAt) || (rawStatus === 'Terealisasi');
        isPartial = false;
      }

      // Status turunan: Realisasi Sebagian hanya untuk format baru yang belum penuh
      let computedStatus = rawStatus;
      if (hasBatchesFormat && rawStatus === 'Terealisasi' && isPartial && !isFullyRealized) {
        computedStatus = 'Realisasi Sebagian';
      }

      const isRealized = (computedStatus === 'Terealisasi') || (computedStatus === 'Realisasi Sebagian') || (realisasiBatches.length > 0 && isFullyRealized);

      // For legacy single-object format, keep original summary fields on realisasiData
      let realisasiData = null;
      if (realisasiBatches.length > 0) {
        const lastB = realisasiBatches[realisasiBatches.length - 1] || {};
        realisasiData = {
          batches: realisasiBatches,
          totalRealized: isFullyRealized,
          realizedByName: (lastB.realizedByName) || (realisasiLegacy && realisasiLegacy.realizedByName) || '',
          realizedAt: (lastB.realizedAt) || (realisasiLegacy && realisasiLegacy.realizedAt) || '',
          tanggalRealisasi: (lastB.tanggalRealisasiDisplay || lastB.tanggalRealisasi) || (realisasiLegacy && (realisasiLegacy.tanggalRealisasiDisplay || realisasiLegacy.tanggalRealisasi)) || '',
          noReferensi: (lastB.noReferensi) || (realisasiLegacy && realisasiLegacy.noReferensi) || '',
          catatan: (lastB.catatan) || (realisasiLegacy && realisasiLegacy.catatan) || ''
        };
      } else if (realisasiLegacy) {
        realisasiData = realisasiLegacy;
      }

      let daysUnrealized = 0;
      if (!isRealized && (rawStatus === 'Approved' || rawStatus === 'Dicetak') && ymd) {
        const parts = ymd.split('-');
        if (parts.length === 3) {
          const prD = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
          daysUnrealized = Math.max(0, Math.floor((nowTime - prD.getTime()) / 86400000));
        }
      }

      cachedEntries.push({
        createdBy: createdBy,
        item: {
          noPR: row[0],
          tanggal: ymd ? formatYMDToDMY_(ymd) : (row[1] || '-'),
          tanggalYMD: ymd || '',
          requestor: row[2],
          divisi: row[3],
          noPolisi: row[4],
          kategori: row[5],
          purpose: purposeToFrontend,
          items: items,
          status: computedStatus,
          approvedByName: approvalMeta.approvedByName || '',
          approvedAt: approvalMeta.approvedAt || '',
          approvedAtDisplay: approvalMeta.approvedAtDisplay || '',
          rejectedByName: approvalMeta.rejectedByName || '',
          rejectedAt: approvalMeta.rejectedAt || '',
          catatanApproval: (row[10] || '').toString().trim(),
          revisionCount: Number(approvalMeta.revisionCount) || 0,
          previousRejectionReason: lastRevEntry ? (lastRevEntry.reason || '') : '',
          isRealized: isRealized,
          isPartial: isPartial,
          realisasi: realisasiData,
          realizedByName: (realisasiBatches.length > 0 && realisasiBatches[0].realizedByName) || (realisasiData && realisasiData.realizedByName) || '',
          realizedAt: (realisasiBatches.length > 0 && realisasiBatches[0].realizedAt) || (realisasiData && realisasiData.realizedAt) || '',
          tanggalRealisasi: (realisasiBatches.length > 0 && (realisasiBatches[0].tanggalRealisasiDisplay || realisasiBatches[0].tanggalRealisasi)) || (realisasiData && (realisasiData.tanggalRealisasiDisplay || realisasiData.tanggalRealisasi)) || '',
          noReferensiRealisasi: (realisasiBatches.length > 0 && realisasiBatches[0].noReferensi) || (realisasiData && realisasiData.noReferensi) || '',
          catatanRealisasi: (realisasiBatches.length > 0 && realisasiBatches[0].catatan) || (realisasiData && realisasiData.catatan) || '',
          daysUnrealized: daysUnrealized,
          isOverdueRealisasi: daysUnrealized > 7
        }
      });
    }

    cachePutLarge_(CACHE_KEY_PR_LIST_, cachedEntries, CACHE_TTL_PR_LIST_);
  }

  const history = [];
  let pendingCount = 0;
  let unrealizedCount = 0;
  let overdueCount = 0;
  const userNameLower = (sessionUser && sessionUser.username) ? sessionUser.username : '';
  const userFullLower = (sessionUser && sessionUser.namaLengkap) ? sessionUser.namaLengkap.toLowerCase() : '';
  const isAdminUser = sessionUser && sessionUser.role === 'ADMIN';

  for (let i = 0; i < cachedEntries.length; i++) {
    const entry = cachedEntries[i];
    const it = entry.item;
    if (!isAdminUser) {
      let owned = false;
      if (entry.createdBy) {
        owned = (entry.createdBy === userNameLower);
      } else {
        const reqLower = (it.requestor || '').toString().trim().toLowerCase();
        owned = (reqLower !== '' && reqLower === userFullLower);
      }
      if (!owned) continue;
    }
    if (it.status === 'Menunggu Approval') pendingCount++;
    if (!it.isRealized && (it.status === 'Approved' || it.status === 'Dicetak')) {
      unrealizedCount++;
      if (it.isOverdueRealisasi) overdueCount++;
    }
    history.push(it);
  }

  return {
    success: true,
    data: history,
    pendingCount: pendingCount,
    unrealizedCount: unrealizedCount,
    overdueCount: overdueCount
  };
}

function getPRHistory(token, forceRefresh) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return buildPRHistoryPayload_(ss, sessionUser, !!forceRefresh);
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

/**
 * Edit & Ajukan Ulang PR yang berstatus "Rejected"
 */
function updateRejectedPR(token, payload) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk memproses perubahan lain. Silakan coba sesaat lagi." };
  }

  try {
    const targetNoPR = (payload && payload.noPR ? payload.noPR : '').toString().trim();
    if (!targetNoPR) throw new Error("Nomor PR tidak valid.");

    const inputYMD = toYMD_(payload.tanggal);
    if (!inputYMD) throw new Error("Tanggal pengajuan PR tidak valid.");
    if (!payload.noPolisi) throw new Error("Nomor Polisi wajib dipilih.");
    if (!payload.kategori) throw new Error("Kategori PR wajib dipilih.");
    const ssDivisi = SpreadsheetApp.getActiveSpreadsheet();
    const cfgDivisi = loadConfigBundle_(ssDivisi.getSheetByName('Config'));
    const finalDivisi = (sessionUser.role === 'ADMIN')
      ? (payload.divisi || '').toString().trim()
      : (cfgDivisi.division || '').toString().trim();
    if (!finalDivisi) {
      throw new Error(sessionUser.role === 'ADMIN'
        ? "Divisi wajib diisi."
        : "Divisi default belum diatur pada sheet Config (baris DIVISION). Silakan hubungi Admin.");
    }
    if (!(payload.purpose || '').toString().trim()) throw new Error("Tujuan / Purpose wajib diisi.");

    const cleanedItems = sanitizePRItems_(payload.items);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const logSheet = ensureLogPRSchema_(ss, false);
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    const usersSheet = ensureUsersSheet_(ss, false);
    if (!logSheet || logSheet.getLastRow() < 2) throw new Error("Data Log_PR tidak ditemukan.");

    if (masterSheet && masterSheet.getLastRow() >= 2) {
      const mData = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 3).getValues();
      for (let i = 0; i < mData.length; i++) {
        if ((mData[i][0] || '').toString().trim() === payload.noPolisi) {
          const vLokasi = (mData[i][2] || '').toString().trim();
          if (!canAccessLocation_(sessionUser, vLokasi)) {
            throw new Error("Akses ditolak: Kendaraan " + payload.noPolisi + " berada di cabang " + vLokasi + ".");
          }
          break;
        }
      }
    }

    const dataPR = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 11).getValues();
    let rowIndex = -1;
    let prRow = null;

    for (let i = 0; i < dataPR.length; i++) {
      if ((dataPR[i][0] || '').toString().trim() === targetNoPR) {
        rowIndex = i + 2;
        prRow = dataPR[i];
        break;
      }
    }

    if (!prRow) throw new Error("Data PR '" + targetNoPR + "' tidak ditemukan atau sudah dihapus.");

    let parsedObj = null;
    try { parsedObj = JSON.parse(prRow[7]); } catch (e) {}

    if (!isPROwnedByUser_(prRow, parsedObj, sessionUser)) {
      throw new Error("Akses ditolak: Anda hanya dapat merevisi Purchase Request milik Anda sendiri.");
    }

    const currentStatus = (prRow[8] || '').toString().trim();
    if (currentStatus !== 'Rejected') {
      throw new Error("PR ini tidak dapat diedit karena statusnya saat ini adalah '" + currentStatus + "'. Hanya PR berstatus 'Rejected' yang dapat direvisi.");
    }

    let approvalMeta = {};
    if (prRow[9]) {
      try { approvalMeta = JSON.parse(prRow[9]) || {}; } catch (e) {}
    }

    const origCreatorUsername = (
      approvalMeta.preparerUsername ||
      (parsedObj && !Array.isArray(parsedObj) && parsedObj.createdBy) ||
      sessionUser.username
    ).toString().trim().toLowerCase();

    let resolvedPrepSigId = getUserSignatureFileId_(usersSheet, origCreatorUsername);
    if (!isValidDriveFile_(resolvedPrepSigId)) {
      resolvedPrepSigId = approvalMeta.preparerSigFileId || '';
    }
    if (!isValidDriveFile_(resolvedPrepSigId)) {
      throw new Error("Foto tanda tangan pembuat PR tidak ditemukan atau belum diunggah. Silakan unggah foto tanda tangan terlebih dahulu.");
    }

    const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm");
    if (!Array.isArray(approvalMeta.revisionHistory)) {
      approvalMeta.revisionHistory = [];
    }
    approvalMeta.revisionHistory.push({
      rejectedByName: approvalMeta.rejectedByName || 'Admin',
      rejectedAt: approvalMeta.rejectedAt || '',
      reason: approvalMeta.reason || (prRow[10] || '').toString().trim(),
      revisedByName: sessionUser.namaLengkap,
      revisedAt: nowStr
    });

    delete approvalMeta.rejectedByUsername;
    delete approvalMeta.rejectedByName;
    delete approvalMeta.rejectedAt;
    delete approvalMeta.reason;

    const finalRequestor = (sessionUser.role === 'ADMIN')
      ? ((payload.requestor || prRow[2] || sessionUser.namaLengkap).toString().trim())
      : sessionUser.namaLengkap;

    approvalMeta.preparerUsername = origCreatorUsername;
    approvalMeta.preparerName = finalRequestor;
    approvalMeta.preparerSigFileId = resolvedPrepSigId;
    approvalMeta.revisionCount = (Number(approvalMeta.revisionCount) || 0) + 1;
    approvalMeta.lastRevisedAt = nowStr;

    const originalPurpose = (payload.purpose || '').toString();
    const flatPurpose = originalPurpose.replace(/[\r\n]+/g, ', ');
    const itemsJson = JSON.stringify({
      items: cleanedItems,
      purpose: originalPurpose,
      createdBy: origCreatorUsername
    });

    logSheet.getRange(rowIndex, 2, 1, 10).setValues([[
      inputYMD,
      finalRequestor,
      finalDivisi,
      payload.noPolisi,
      payload.kategori,
      flatPurpose,
      itemsJson,
      "Menunggu Approval",
      JSON.stringify(approvalMeta),
      ""
    ]]);

    invalidatePRCache_();
    const freshHistory = buildPRHistoryPayload_(ss, sessionUser, true);
    return {
      success: true,
      message: "Revisi PR " + targetNoPR + " berhasil disimpan dan diajukan ulang ke Admin!",
      data: freshHistory.data || [],
      pendingCount: freshHistory.pendingCount || 0
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Hapus PR yang berstatus "Rejected"
 */
function deleteRejectedPR(token, noPR) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk memproses perubahan lain. Silakan coba sesaat lagi." };
  }

  try {
    const targetNoPR = (noPR || '').toString().trim();
    if (!targetNoPR) throw new Error("Nomor PR tidak valid.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const logSheet = ensureLogPRSchema_(ss, false);
    if (!logSheet || logSheet.getLastRow() < 2) throw new Error("Data Log_PR tidak ditemukan.");

    const dataPR = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 9).getValues();
    let rowIndex = -1;
    let prRow = null;

    for (let i = 0; i < dataPR.length; i++) {
      if ((dataPR[i][0] || '').toString().trim() === targetNoPR) {
        rowIndex = i + 2;
        prRow = dataPR[i];
        break;
      }
    }

    if (!prRow) throw new Error("Data PR '" + targetNoPR + "' tidak ditemukan atau sudah dihapus.");

    let parsedObj = null;
    try { parsedObj = JSON.parse(prRow[7]); } catch (e) {}

    if (!isPROwnedByUser_(prRow, parsedObj, sessionUser)) {
      throw new Error("Akses ditolak: Anda hanya dapat menghapus Purchase Request milik Anda sendiri.");
    }

    const currentStatus = (prRow[8] || '').toString().trim();
    if (currentStatus !== 'Rejected') {
      throw new Error("PR ini tidak dapat dihapus karena statusnya saat ini adalah '" + currentStatus + "'. Hanya PR berstatus 'Rejected' yang dapat dihapus.");
    }

    logSheet.deleteRow(rowIndex);

    invalidatePRCache_();
    const freshHistory = buildPRHistoryPayload_(ss, sessionUser, true);
    return {
      success: true,
      message: "PR " + targetNoPR + " berhasil dihapus dan daftar pada sheet telah dirapikan.",
      data: freshHistory.data || [],
      pendingCount: freshHistory.pendingCount || 0
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function approvePR(token, noPR, catatan) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba klik Approve beberapa detik lagi." };
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const logSheet = ensureLogPRSchema_(ss, false);
    const usersSheet = ensureUsersSheet_(ss, false);
    if (!logSheet || logSheet.getLastRow() < 2) throw new Error("Data Log_PR tidak ditemukan.");

    const adminSigFileId = getUserSignatureFileId_(usersSheet, adminSession.username);
    if (!adminSigFileId || !isValidDriveFile_(adminSigFileId)) {
      throw new Error("Anda belum mengunggah foto tanda tangan yang valid. Silakan unggah tanda tangan Anda terlebih dahulu melalui tombol 'Tanda Tangan Saya' di sidebar sebelum melakukan Approval.");
    }

    const dataPR = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 11).getValues();
    let rowIndex = -1;
    let prRow = null;

    for (let i = 0; i < dataPR.length; i++) {
      if (dataPR[i][0] === noPR) {
        rowIndex = i + 2;
        prRow = dataPR[i];
        break;
      }
    }

    if (!prRow) throw new Error("Data PR '" + noPR + "' tidak ditemukan.");

    const currentStatus = (prRow[8] || '').toString().trim();
    if (currentStatus !== 'Menunggu Approval' && currentStatus !== 'Diajukan') {
      throw new Error("PR ini tidak dapat di-approve karena statusnya saat ini adalah '" + currentStatus + "'.");
    }

    let approvalMeta = {};
    if (prRow[9]) {
      try { approvalMeta = JSON.parse(prRow[9]) || {}; } catch (e) {}
    }

    if (!approvalMeta.preparerSigFileId) {
      let prepUser = approvalMeta.preparerUsername || '';
      if (!prepUser && prRow[7]) {
        try {
          const parsedItem = JSON.parse(prRow[7]);
          if (parsedItem && parsedItem.createdBy) prepUser = parsedItem.createdBy;
        } catch (e) {}
      }
      if (prepUser) {
        approvalMeta.preparerUsername = prepUser;
        approvalMeta.preparerSigFileId = getUserSignatureFileId_(usersSheet, prepUser);
      }
    }

    const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm");
    approvalMeta.preparerName = approvalMeta.preparerName || prRow[2];
    approvalMeta.approvedByUsername = adminSession.username;
    approvalMeta.approvedByName = adminSession.namaLengkap;
    approvalMeta.approvedAt = nowStr;
    approvalMeta.approvedAtDisplay = nowStr.substring(0, 10);
    approvalMeta.approverSigFileId = adminSigFileId;

    logSheet.getRange(rowIndex, 9, 1, 3).setValues([[
      "Approved",
      JSON.stringify(approvalMeta),
      (catatan || '').toString().trim()
    ]]);

    invalidatePRCache_();
    const freshHistory = buildPRHistoryPayload_(ss, adminSession, true);
    return {
      success: true,
      message: "PR " + noPR + " telah disetujui (Approved) dan siap dicetak PDF!",
      data: freshHistory.data || [],
      pendingCount: freshHistory.pendingCount || 0
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function rejectPR(token, noPR, alasan) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const reasonClean = (alasan || '').toString().trim();
    if (!reasonClean) throw new Error("Alasan penolakan PR wajib diisi.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const logSheet = ensureLogPRSchema_(ss, false);
    if (!logSheet || logSheet.getLastRow() < 2) throw new Error("Data Log_PR tidak ditemukan.");

    const dataPR = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 11).getValues();
    let rowIndex = -1;
    let prRow = null;

    for (let i = 0; i < dataPR.length; i++) {
      if (dataPR[i][0] === noPR) {
        rowIndex = i + 2;
        prRow = dataPR[i];
        break;
      }
    }

    if (!prRow) throw new Error("Data PR '" + noPR + "' tidak ditemukan.");

    const currentStatus = (prRow[8] || '').toString().trim();
    if (currentStatus !== 'Menunggu Approval' && currentStatus !== 'Diajukan') {
      throw new Error("PR ini tidak dapat ditolak karena statusnya saat ini adalah '" + currentStatus + "'.");
    }

    let approvalMeta = {};
    if (prRow[9]) {
      try { approvalMeta = JSON.parse(prRow[9]) || {}; } catch (e) {}
    }

    const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm");
    approvalMeta.rejectedByUsername = adminSession.username;
    approvalMeta.rejectedByName = adminSession.namaLengkap;
    approvalMeta.rejectedAt = nowStr;
    approvalMeta.reason = reasonClean;

    logSheet.getRange(rowIndex, 9, 1, 3).setValues([[
      "Rejected",
      JSON.stringify(approvalMeta),
      reasonClean
    ]]);

    invalidatePRCache_();
    const freshHistory = buildPRHistoryPayload_(ss, adminSession, true);
    return {
      success: true,
      message: "PR " + noPR + " telah ditolak (Rejected).",
      data: freshHistory.data || [],
      pendingCount: freshHistory.pendingCount || 0
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * =========================================================
 * REALISASI PR + SERVIS (GABUNG — Opsi A)
 * Satu input mencatat batch realisasi (kolom L) + opsional buat Log_Servis via applyMaintenanceInternal_.
 * Dukung realisasi parsial: satu PR bisa beberapa batch, status turunan Realisasi Sebagian / Terealisasi.
 * =========================================================
 */
function realizePRAndService(token, payload) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  if (!payload || !payload.noPR) {
    return { success: false, message: "Nomor PR wajib disertakan." };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba klik Realisasi beberapa detik lagi." };
  }

  try {
    const noPR = (payload.noPR || '').toString().trim();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const logSheet = ensureLogPRSchema_(ss, false);
    // Pastikan header kolom L (Realisasi_Log_JSON) ada. Ensure bisa return lebih awal
    // karena cache schema, jadi pastikan di sini juga: header saja, baris data tidak disentuh.
    if (logSheet && logSheet.getLastColumn() < 12) {
      logSheet.getRange(1, 12).setValue('Realisasi_Log_JSON');
    }
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    const usersSheet = ensureUsersSheet_(ss, false);
    if (!logSheet || logSheet.getLastRow() < 2) throw new Error("Data Log_PR tidak ditemukan.");

    const dataPR = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 12).getValues();
    let rowIndex = -1;
    let prRow = null;

    for (let i = 0; i < dataPR.length; i++) {
      if (dataPR[i][0] === noPR) {
        rowIndex = i + 2;
        prRow = dataPR[i];
        break;
      }
    }

    if (!prRow) throw new Error("Data PR '" + noPR + "' tidak ditemukan.");

    let parsedObj = null;
    try { parsedObj = JSON.parse(prRow[7]); } catch (e) {}

    if (!isPROwnedByUser_(prRow, parsedObj, sessionUser)) {
      throw new Error("Akses ditolak: Hanya Admin atau pembuat PR (Requestor) yang berhak merealisasikan PR ini.");
    }

    const currentStatus = (prRow[8] || '').toString().trim();
    if (currentStatus !== 'Approved' && currentStatus !== 'Dicetak' && currentStatus !== 'Realisasi Sebagian') {
      throw new Error("PR belum dapat direalisasikan karena statusnya saat ini adalah '" + currentStatus + "'. Wajib disetujui (Approved) terlebih dahulu.");
    }

    const now = new Date();
    const nowStr = Utilities.formatDate(now, Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm");
    const tglRealYMD = toYMD_(payload.tanggalRealisasi) || toYMD_(now);
    const tglRealDMY = formatYMDToDMY_(tglRealYMD);

    const todayYMDCheck = toYMD_(now);
    if (tglRealYMD > todayYMDCheck) {
      throw new Error("Tanggal realisasi (" + tglRealDMY + ") tidak boleh melebihi tanggal hari ini.");
    }
    if (payload.servis && payload.servis.tanggal) {
      const tglServisCheck = toYMD_(payload.servis.tanggal);
      if (tglServisCheck && tglServisCheck > todayYMDCheck) {
        throw new Error("Tanggal servis (" + formatYMDToDMY_(tglServisCheck) + ") tidak boleh melebihi tanggal hari ini.");
      }
    }

    const batchItems = Array.isArray(payload.batchItems) ? payload.batchItems : [];
    const cleanedBatchItems = batchItems.map(function(it) {
      return {
        nama: (it.nama || '').toString().trim(),
        qty: Number(it.qty || 0),
        satuan: (it.satuan || '').toString().trim(),
        realizedQty: Number(it.realizedQty || 0)
      };
    }).filter(function(it) { return it.nama !== ''; });

    let existingBatches = [];
    if (prRow[11]) {
      try {
        const colL = JSON.parse(prRow[11]);
        if (colL && Array.isArray(colL.batches)) existingBatches = colL.batches;
      } catch (e) {}
    }

    // Log approval (kolom J / index 9) — BUKAN Item_JSON (kolom H / index 7).
    // Dipisah supaya metadata preparer/approver + signature tidak terhapus saat menulis col J.
    // Boleh kosong untuk PR baru; jika isinya realisasi lama (single object), dibungkus jadi batch di bawah.
    let approvalMeta = {};
    if (prRow[9]) {
      try { approvalMeta = JSON.parse(prRow[9]) || {}; }
      catch (e) { throw new Error("Data Approval Log PR " + noPR + " tidak terbaca. Realisasi dihentikan agar tanda tangan tidak hilang."); }
    }

    // Kompatibilitas: PR yang realisasi masih berupa objek tunggal (kolom J) dan belum
    // punya kolom L → bungkus jadi 1 batch supaya riwayat lama tidak hilang saat direalisasi lagi.
    if (existingBatches.length === 0 && approvalMeta.realisasi && !approvalMeta.realisasi.batches) {
      existingBatches = [{
        batchNo: 1,
        tanggalRealisasi: (approvalMeta.realisasi.tanggalRealisasiDisplay || approvalMeta.realisasi.tanggalRealisasi || ''),
        tanggalRealisasiDisplay: (approvalMeta.realisasi.tanggalRealisasiDisplay || ''),
        noReferensi: (approvalMeta.realisasi.noReferensi || '').toString().trim(),
        catatan: (approvalMeta.realisasi.catatan || '').toString().trim(),
        realizedByUsername: (approvalMeta.realisasi.realizedByUsername || '').toString(),
        realizedByName: (approvalMeta.realisasi.realizedByName || '').toString(),
        realizedAt: (approvalMeta.realisasi.realizedAt || '').toString(),
        legacySingle: true,
        items: (Array.isArray(approvalMeta.realisasi.items) ? approvalMeta.realisasi.items : [])
      }];
    }
    const finalBatchNo = existingBatches.length + 1;

    const newBatch = {
      batchNo: finalBatchNo,
      tanggalRealisasi: tglRealYMD,
      tanggalRealisasiDisplay: tglRealDMY,
      noReferensi: (payload.noReferensi || '').toString().trim(),
      catatan: (payload.catatan || '').toString().trim(),
      realizedByUsername: sessionUser.username,
      realizedByName: sessionUser.namaLengkap,
      realizedAt: nowStr,
      items: cleanedBatchItems
    };

    const allBatches = existingBatches.concat([newBatch]);

    const parsedItems = (parsedObj && Array.isArray(parsedObj.items)) ? parsedObj.items : [];
    let totalPRQty = 0;
    parsedItems.forEach(function(it) { totalPRQty += Number(it.qty || 0); });
    let totalRealizedQty = 0;
    allBatches.forEach(function(b) {
      if (b && Array.isArray(b.items)) {
        b.items.forEach(function(it) { totalRealizedQty += Number(it.realizedQty || 0); });
      }
    });

    const isFullyRealized = (totalPRQty > 0 && totalRealizedQty >= totalPRQty);
    const newStatus = isFullyRealized ? 'Terealisasi' : 'Realisasi Sebagian';

    const prevTotalRealized = (allBatches.length > 1)
      ? (prRow[11] ? (function() { try { return !!(JSON.parse(prRow[11]).totalRealized); } catch (e) { return false; } })() : false)
      : isFullyRealized;

    if (currentStatus === 'Approved' || currentStatus === 'Dicetak') {
      approvalMeta.statusSebelumRealisasi = currentStatus;
    }

    approvalMeta.realisasi = {
      batches: allBatches,
      totalRealized: isFullyRealized
    };

    logSheet.getRange(rowIndex, 9, 1, 3).setValues([[
      newStatus,
      JSON.stringify(approvalMeta),
      (prRow[10] || '').toString().trim()
    ]]);
    logSheet.getRange(rowIndex, 12, 1, 1).setValue(JSON.stringify({ batches: allBatches, totalRealized: isFullyRealized }));

    let servisResult = null;
    let servisError = null;
    if (payload.servis) {
      const servisCfg = loadConfigBundle_(ss.getSheetByName('Config'));
      const servisPayload = {
        noPolisi: prRow[4],
        tanggal: payload.servis.tanggal || tglRealYMD,
        km: payload.servis.km,
        jenis: payload.servis.jenis || 'Servis Ringan',
        selectedParts: payload.servis.selectedParts || [],
        keterangan: payload.servis.keterangan || '',
        lokasi: prRow[3],
        sourcePR: noPR              // id PR sumber, supaya bisa dibersihkan saat dibatalkan
      };
      try {
        servisResult = applyMaintenanceInternal_(ss, masterSheet, ensureLogServisSchema_(ss, false), servisPayload, sessionUser, servisCfg.notifRules, servisCfg.partCatalog);
      } catch (servisErr) {
        // Rollback batch realisasi yang baru saja ditulis agar tidak ada setengah jadi.
        // Batalkan terbalik urutan: hapus batch terakhir + kembalikan status sebelumnya.
        if (allBatches.length > 0) {
          allBatches.pop();
          approvalMeta.realisasi = (allBatches.length > 0) ? { batches: allBatches, totalRealized: !!prevTotalRealized } : null;
          const rollbackStatus = (prRow[8] || 'Approved');
          logSheet.getRange(rowIndex, 9, 1, 3).setValues([[
            rollbackStatus,
            JSON.stringify(approvalMeta),
            (prRow[10] || '').toString().trim()
          ]]);
          if (allBatches.length === 0) {
            logSheet.getRange(rowIndex, 12, 1, 1).setValue('');
          } else {
            logSheet.getRange(rowIndex, 12, 1, 1).setValue(JSON.stringify({ batches: allBatches, totalRealized: !!prevTotalRealized }));
          }
        }
        servisError = (servisErr && servisErr.message) ? servisErr.message : 'Validasi servis gagal';
      }
    }

    if (servisError) {
      invalidatePRCache_();
      return { success: false, message: 'Realisasi PR ' + noPR + ' TIDAK disimpan: ' + servisError + '.', data: [] };
    }

    invalidatePRCache_();
    const freshHistory = buildPRHistoryPayload_(ss, sessionUser, true);

    return {
      success: true,
      message: "PR " + noPR + " berhasil direalisasi (Batch #" + finalBatchNo + ") — Status: " + newStatus + (servisResult ? "; " + servisResult.message : ""),
      data: freshHistory.data || [],
      pendingCount: freshHistory.pendingCount || 0,
      unrealizedCount: freshHistory.unrealizedCount || 0,
      overdueCount: freshHistory.overdueCount || 0,
      servis: servisResult || null
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function unrealizePR(token, noPR) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba beberapa detik lagi." };
  }

  try {
    const targetNoPR = (noPR || '').toString().trim();
    if (!targetNoPR) throw new Error("Nomor PR tidak valid.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const logSheet = ensureLogPRSchema_(ss, true);
    if (!logSheet || logSheet.getLastRow() < 2) throw new Error("Data Log_PR tidak ditemukan.");

    const readCols = Math.min(12, logSheet.getMaxColumns());
    const dataPR = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, readCols).getValues();
    let rowIndex = -1;
    let prRow = null;
    for (let i = 0; i < dataPR.length; i++) {
      if ((dataPR[i][0] || '').toString().trim() === targetNoPR) {
        rowIndex = i + 2;
        prRow = dataPR[i];
        break;
      }
    }
    if (!prRow) throw new Error("Data PR '" + targetNoPR + "' tidak ditemukan.");

    const currentStatus = (prRow[8] || '').toString().trim();
    if (currentStatus !== 'Terealisasi' && currentStatus !== 'Realisasi Sebagian') {
      throw new Error("PR ini tidak dalam status Terealisasi / Realisasi Sebagian (status saat ini: '" + currentStatus + "').");
    }

    const noPolisi = (prRow[4] || '').toString().trim();

    // Pastikan armada ada sebelum ada data yang diubah
    if (noPolisi) {
      const masterSheet = ss.getSheetByName('Master_Kendaraan');
      let ada = false;
      if (masterSheet && masterSheet.getLastRow() >= 2) {
        const mRows = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 1).getValues();
        for (let i = 0; i < mRows.length; i++) {
          if ((mRows[i][0] || '').toString().trim().toUpperCase() === noPolisi.toUpperCase()) { ada = true; break; }
        }
      }
      if (!ada) {
        throw new Error('Kendaraan ' + noPolisi + ' tidak ditemukan di Master_Kendaraan. Realisasi tidak dibatalkan (data tidak diubah).');
      }
    }

    let approvalMeta = {};
    if (prRow[9]) {
      try { approvalMeta = JSON.parse(prRow[9]) || {}; }
      catch (e) { throw new Error("Data Approval Log PR " + targetNoPR + " tidak terbaca. Pembatalan dihentikan agar tanda tangan tidak hilang."); }
    }

    // LANGKAH 1: Hapus baris Log_Servis yang berasal dari PR ini (kolom L = ID_PR_Sumber)
    const svcSheet = ensureLogServisSchema_(ss, true);
    let deletedCount = 0;
    if (svcSheet && svcSheet.getLastRow() >= 2 && svcSheet.getMaxColumns() >= 12) {
      const svcData = svcSheet.getRange(2, 1, svcSheet.getLastRow() - 1, 12).getValues();
      const rowsToDelete = [];
      for (let i = 0; i < svcData.length; i++) {
        if ((svcData[i][11] || '').toString().trim() === targetNoPR) rowsToDelete.push(i + 2);
      }
      rowsToDelete.sort((a, b) => b - a);
      rowsToDelete.forEach(r => svcSheet.deleteRow(r));
      deletedCount = rowsToDelete.length;
    }
    SpreadsheetApp.flush();

    // LANGKAH 2: Hitung ulang armada (KM, sisa servis, status, mogok, histori telat)
    let freshDash = null;
    if (noPolisi) {
      const recRes = recalculateVehiclesInternal_(ss, noPolisi, sessionUser);
      if (!recRes || !recRes.updatedVehiclesCount || recRes.updatedVehiclesCount <= 0) {
        throw new Error('Gagal menghitung ulang armada ' + noPolisi + '. Status PR belum diubah, silakan coba lagi.');
      }
      freshDash = recRes.freshDash;
    }

    // LANGKAH 3: Kembalikan status PR seperti semula
    const revertedStatus = approvalMeta.statusSebelumRealisasi || "Dicetak";
    delete approvalMeta.realisasi;
    delete approvalMeta.statusSebelumRealisasi;

    logSheet.getRange(rowIndex, 9, 1, 2).setValues([[revertedStatus, JSON.stringify(approvalMeta)]]);
    if (logSheet.getMaxColumns() >= 12) {
      logSheet.getRange(rowIndex, 12, 1, 1).setValue("");
    }

    invalidatePRCache_();
    invalidateServiceHistoryCache_();
    invalidateDashboardCache_();
    const freshHistory = buildPRHistoryPayload_(ss, sessionUser, true);

    const result = {
      success: true,
      message: "Realisasi PR " + targetNoPR + " dibatalkan (status kembali ke " + revertedStatus + ", " + deletedCount + " baris Log Servis dihapus, data armada dihitung ulang).",
      data: freshHistory.data || [],
      pendingCount: freshHistory.pendingCount || 0,
      unrealizedCount: freshHistory.unrealizedCount || 0,
      overdueCount: freshHistory.overdueCount || 0
    };
    if (freshDash) {
      result.vehicles = freshDash.vehicles;
      result.stats = freshDash.stats;
      result.mogokList = freshDash.mogokList;
    }
    return result;
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Helper cepat: Membaca dimensi lebar & tinggi PNG / JPEG dari byte array
 */
function getImageDimensionsFromBytes_(bytes) {
  if (!bytes || bytes.length < 24) return null;
  const u8 = (i) => (bytes[i] < 0 ? bytes[i] + 256 : bytes[i]);

  if (u8(0) === 0x89 && u8(1) === 0x50 && u8(2) === 0x4E && u8(3) === 0x47) {
    const w = (u8(16) << 24) | (u8(17) << 16) | (u8(18) << 8) | u8(19);
    const h = (u8(20) << 24) | (u8(21) << 16) | (u8(22) << 8) | u8(23);
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  if (u8(0) === 0xFF && u8(1) === 0xD8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (u8(offset) !== 0xFF) break;
      const marker = u8(offset + 1);
      const segLen = (u8(offset + 2) << 8) | u8(offset + 3);
      if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {
        const h = (u8(offset + 5) << 8) | u8(offset + 6);
        const w = (u8(offset + 7) << 8) | u8(offset + 8);
        if (w > 0 && h > 0) return { width: w, height: h };
        break;
      }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }
  return null;
}

/**
 * Menyisipkan gambar tanda tangan tepat di sel / merged range placeholder ({{TTD_Prep}} / {{TTD_App}})
 */
function placeSignatureAtPlaceholder_(sheet, placeholderText, preloadedBlob, maxWidthPx, maxHeightPx, extraOffsetX, extraOffsetY) {
  const matches = sheet.createTextFinder(placeholderText).findAll();
  if (!matches || matches.length === 0) return;

  const nudgeX = Number(extraOffsetX) || 0;
  const nudgeY = Number(extraOffsetY) || 0;
  const parsedDims = preloadedBlob ? getImageDimensionsFromBytes_(preloadedBlob.getBytes()) : null;

  matches.forEach(cell => {
    const targetRange = cell.isPartOfMerge() ? cell.getMergedRanges()[0] : cell;
    const startRow = targetRange.getRow();
    const startCol = targetRange.getColumn();
    const numRows = targetRange.getNumRows();
    const numCols = targetRange.getNumColumns();

    cell.setValue("");
    if (!preloadedBlob) return;

    let areaWidthPx = 0;
    const colWidths = [];
    for (let c = startCol; c < startCol + numCols; c++) {
      const w = sheet.getColumnWidth(c) || 64;
      colWidths.push(w);
      areaWidthPx += w;
    }

    let areaHeightPx = 0;
    const rowHeights = [];
    for (let r = startRow; r < startRow + numRows; r++) {
      const h = sheet.getRowHeight(r) || 21;
      rowHeights.push(h);
      areaHeightPx += h;
    }

    let origW = parsedDims ? parsedDims.width : 0;
    let origH = parsedDims ? parsedDims.height : 0;
    let insertedImg = null;

    if (!origW || !origH) {
      insertedImg = sheet.insertImage(preloadedBlob, startCol, startRow, 0, 0);
      origW = insertedImg.getWidth() || maxWidthPx;
      origH = insertedImg.getHeight() || maxHeightPx;
    }

    const scale = Math.min(maxWidthPx / origW, maxHeightPx / origH);
    const finalW = Math.max(20, Math.round(origW * scale));
    const finalH = Math.max(15, Math.round(origH * scale));

    const desiredX = Math.round((areaWidthPx - finalW) / 2) + nudgeX;
    const desiredY = Math.round((areaHeightPx - finalH) / 2) + nudgeY;

    let anchorCol = startCol;
    let localOffsetX = desiredX;
    if (localOffsetX < 0) {
      while (localOffsetX < 0 && anchorCol > 1) {
        anchorCol--;
        localOffsetX += (sheet.getColumnWidth(anchorCol) || 64);
      }
      localOffsetX = Math.max(0, localOffsetX);
    } else {
      for (let i = 0; i < colWidths.length; i++) {
        if (localOffsetX >= colWidths[i] && i < colWidths.length - 1) {
          localOffsetX -= colWidths[i];
          anchorCol++;
        } else {
          break;
        }
      }
    }

    let anchorRow = startRow;
    let localOffsetY = desiredY;
    if (localOffsetY < 0) {
      while (localOffsetY < 0 && anchorRow > 1) {
        anchorRow--;
        localOffsetY += (sheet.getRowHeight(anchorRow) || 21);
      }
      localOffsetY = Math.max(0, localOffsetY);
    } else {
      for (let j = 0; j < rowHeights.length; j++) {
        if (localOffsetY >= rowHeights[j] && j < rowHeights.length - 1) {
          localOffsetY -= rowHeights[j];
          anchorRow++;
        } else {
          break;
        }
      }
    }

    if (insertedImg) {
      insertedImg.setAnchorCell(sheet.getRange(anchorRow, anchorCol));
      insertedImg.setAnchorCellXOffset(Math.round(localOffsetX));
      insertedImg.setAnchorCellYOffset(Math.round(localOffsetY));
      insertedImg.setWidth(finalW).setHeight(finalH);
    } else {
      sheet.insertImage(
        preloadedBlob,
        anchorCol,
        anchorRow,
        Math.round(localOffsetX),
        Math.round(localOffsetY)
      ).setWidth(finalW).setHeight(finalH);
    }
  });
}

function cleanupStaleTempPRSheets_(ss, maxAgeMs) {
  if (!ss) return 0;
  const thresholdMs = (typeof maxAgeMs === 'number' && maxAgeMs >= 0) ? maxAgeMs : 300000;
  const nowMs = new Date().getTime();
  let deleted = 0;
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const sh = sheets[i];
    const name = sh.getName();
    if (name.indexOf('TEMP_PR_') !== 0) continue;
    const ts = parseInt(name.substring(8), 10);
    if (!ts || isNaN(ts) || (nowMs - ts) > thresholdMs) {
      try {
        ss.deleteSheet(sh);
        deleted++;
      } catch (e) {}
    }
  }
  return deleted;
}

/**
 * Cetak PDF Purchase Request
 */
function generatePRPdf(token, noPR) {
  let sessionUser = null;
  try {
    sessionUser = requireAuth_(token, null);
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk memproses dokumen lain. Silakan coba sebentar lagi." };
  }

  let tempSheet = null;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    cleanupStaleTempPRSheets_(ss, 300000);
    const logSheet = ensureLogPRSchema_(ss, false);
    const templateSheet = ss.getSheetByName('TEMPLATE_PR');
    const usersSheet = ensureUsersSheet_(ss, false);
    if (!templateSheet) throw new Error("Sheet 'TEMPLATE_PR' tidak ditemukan.");

    const dataPR = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 11).getValues();
    let prRow = null;
    let rowIndex = -1;

    for (let i = 0; i < dataPR.length; i++) {
      if (dataPR[i][0] === noPR) {
        prRow = dataPR[i];
        rowIndex = i + 2;
        break;
      }
    }

    if (!prRow) throw new Error("Data PR tidak ditemukan.");

    let items = [];
    let originalPurpose = prRow[6];
    let parsedObj = null;
    try {
      parsedObj = JSON.parse(prRow[7]);
      if (Array.isArray(parsedObj)) {
        items = parsedObj;
      } else {
        items = parsedObj.items || [];
        if (parsedObj.purpose) originalPurpose = parsedObj.purpose;
      }
    } catch (e) {}

    if (!isPROwnedByUser_(prRow, parsedObj, sessionUser)) {
      throw new Error("Akses ditolak: Anda hanya dapat mengunduh PDF Purchase Request yang Anda buat sendiri.");
    }

    const currentStatus = (prRow[8] || '').toString().trim();
    if (currentStatus === 'Dicetak' || currentStatus === 'Terealisasi' || currentStatus === 'Realisasi Sebagian') {
      if (sessionUser.role !== 'ADMIN') {
        throw new Error(currentStatus === 'Terealisasi'
          ? "Akses ditolak: Dokumen PR yang berstatus 'Terealisasi' hanya dapat diunduh oleh Admin."
          : "Sistem mendeteksi bahwa PDF ini sudah pernah diunduh sebelumnya. Hanya Admin yang dapat mengunduh ulang PDF berstatus 'Dicetak' atau realisasi sebagian.");
      }
    } else if (currentStatus !== 'Approved') {
      throw new Error("PR belum dapat dicetak karena statusnya masih '" + currentStatus + "'. Wajib di-approve oleh Admin terlebih dahulu.");
    }

    let approvalMeta = {};
    if (prRow[9]) {
      try { approvalMeta = JSON.parse(prRow[9]) || {}; } catch (e) {}
    }

    let prepSigBlob = getDriveFileBlobSafe_(approvalMeta.preparerSigFileId || '');
    if (!prepSigBlob) {
      const prepUser = approvalMeta.preparerUsername || (parsedObj && parsedObj.createdBy) || '';
      if (prepUser) {
        prepSigBlob = getDriveFileBlobSafe_(getUserSignatureFileId_(usersSheet, prepUser));
      }
    }

    let appSigBlob = getDriveFileBlobSafe_(approvalMeta.approverSigFileId || '');
    if (!appSigBlob && approvalMeta.approvedByUsername) {
      appSigBlob = getDriveFileBlobSafe_(getUserSignatureFileId_(usersSheet, approvalMeta.approvedByUsername));
    }

    const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'));

    // Timestamp tanda tangan DD/MM/YYYY (A2: placeholder TEMPLATE_PR {{Tgl_Prep}} & {{Tgl_App}})
    // Format WAJIB dd/mm/yyyy. preparerSignedAt sudah dd/mm/yyyy; fallback ke tanggal PR (Y-m-d) dikonversi.
    const tglPrepRaw = approvalMeta.preparerSignedAt || (prRow[1] ? toYMD_(prRow[1]) : '');
    const tglPrepDisplay = (tglPrepRaw ? formatYMDToDMY_(tglPrepRaw) : '') || '';

    const tglAppRaw = approvalMeta.approvedAtDisplay
      || (approvalMeta.approvedAt ? approvalMeta.approvedAt.replace(/-/g, '/').substring(0, 10) : '');
    const tglAppDisplay = (tglAppRaw ? formatYMDToDMY_(tglAppRaw) : '') || '';

    const parsedTgl = parseDateSafe_(prRow[1]);
    const tgl = parsedTgl
      ? Utilities.formatDate(parsedTgl, Session.getScriptTimeZone(), "dd MMM yyyy")
      : (prRow[1] || '');

    tempSheet = templateSheet.copyTo(ss);
    tempSheet.setName("TEMP_PR_" + new Date().getTime());
    tempSheet.showSheet();

    tempSheet.getRange("J3").setNumberFormat('@').setValue(tgl);
    tempSheet.getRange("J4").setNumberFormat('@').setValue(prRow[2]);
    tempSheet.getRange("J5").setNumberFormat('@').setValue(prRow[3]);
    tempSheet.getRange("J7").setNumberFormat('@').setValue(prRow[4]);
    tempSheet.getRange("I9").setNumberFormat('@').setValue(noPR);

    const cat = (prRow[5] || '').toString().trim();
    const chkOn = "\u2611 ";
    const chkOff = "\u2610 ";
    tempSheet.createTextFinder("{{Cat_ServisRinga}}").replaceAllWith(cat === "Servis Ringan" ? (chkOn + "Servis Ringan") : (chkOff + "Servis Ringan"));
    tempSheet.createTextFinder("{{Cat_ServisRingan}}").replaceAllWith(cat === "Servis Ringan" ? (chkOn + "Servis Ringan") : (chkOff + "Servis Ringan"));
    tempSheet.createTextFinder("{{Cat_ServisBesar}}").replaceAllWith(cat === "Servis Besar" ? (chkOn + "Servis Besar") : (chkOff + "Servis Besar"));
    tempSheet.createTextFinder("{{Cat_GantiPart}}").replaceAllWith(cat === "Ganti Part" ? (chkOn + "Ganti Part") : (chkOff + "Ganti Part"));
    tempSheet.createTextFinder("{{Cat_Dokumen}}").replaceAllWith(cat === "Dokumen" ? (chkOn + "Dokumen") : (chkOff + "Dokumen"));

    // Batch write daftar item ke B12:J28 (maksimal 17 baris)
    const itemGrid = tempSheet.getRange(12, 2, MAX_PR_ITEMS_, 9).getValues();
    const maxItemsToWrite = Math.min(items.length, MAX_PR_ITEMS_);
    for (let idx = 0; idx < maxItemsToWrite; idx++) {
      const item = items[idx];
      itemGrid[idx][0] = idx + 1;
      itemGrid[idx][1] = item.nama;
      itemGrid[idx][6] = item.qty + " " + item.satuan;
      itemGrid[idx][8] = item.saldo || "";
    }
    tempSheet.getRange(12, 2, MAX_PR_ITEMS_, 9).setValues(itemGrid);

    tempSheet.createTextFinder("{{Bal}}").replaceAllWith("");
    tempSheet.getRange("B30").setValue(originalPurpose);

    const prepName = prRow[2];
    const approverName = approvalMeta.approvedByName || cfgBundle.approverDefault;

    tempSheet.createTextFinder("{{Prep}}").replaceAllWith(prepName);
    tempSheet.createTextFinder("{{App}}").replaceAllWith(approverName);
    tempSheet.createTextFinder("{{Tgl_Prep}}").replaceAllWith(tglPrepDisplay);
    tempSheet.createTextFinder("{{Tgl_App}}").replaceAllWith(tglAppDisplay);
    tempSheet.createTextFinder("{{Checker}}").replaceAllWith(cfgBundle.gaChecker);
    tempSheet.createTextFinder("{{GA_App}}").replaceAllWith(cfgBundle.gaApprover);

    placeSignatureAtPlaceholder_(
      tempSheet, "{{TTD_Prep}}", prepSigBlob,
      cfgBundle.ttdMaxWidth, cfgBundle.ttdMaxHeight, cfgBundle.ttdOffsetX, cfgBundle.ttdOffsetY
    );
    placeSignatureAtPlaceholder_(
      tempSheet, "{{TTD_App}}", appSigBlob,
      cfgBundle.ttdMaxWidth, cfgBundle.ttdMaxHeight, cfgBundle.ttdOffsetX, cfgBundle.ttdOffsetY
    );

    SpreadsheetApp.flush();
    const pdfBlob = exportSheetAsPdf(ss, tempSheet);
    const fileName = "PR_" + noPR.replace(/\//g, "-") + ".pdf";

    if (currentStatus === 'Approved') {
      approvalMeta.printedAt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm");
      logSheet.getRange(rowIndex, 9, 1, 2).setValues([["Dicetak", JSON.stringify(approvalMeta)]]);
      invalidatePRCache_();
    }
    ss.deleteSheet(tempSheet);
    tempSheet = null;

    return {
      success: true,
      fileName: fileName,
      base64: Utilities.base64Encode(pdfBlob.getBytes())
    };
  } catch (error) {
    if (tempSheet) {
      try { SpreadsheetApp.getActiveSpreadsheet().deleteSheet(tempSheet); } catch (e) {}
    }
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function exportSheetAsPdf(ss, sheet) {
  const url = "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/export"
    + "?format=pdf"
    + "&gid=" + sheet.getSheetId()
    + "&size=A4"
    + "&portrait=true"
    + "&fitw=true"
    + "&gridlines=false"
    + "&printtitle=false"
    + "&sheetnames=false"
    + "&pagenum=false"
    + "&top_margin=0.4&bottom_margin=0.4&left_margin=0.4&right_margin=0.4";
  const response = UrlFetchApp.fetch(url, {
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }
  });
  return response.getBlob();
}

/**
 * =========================================================
 * MODUL EXPORT EXCEL & ARSIP TAHUNAN
 * =========================================================
 */

function getExportData(token, tipe, startDate, endDate) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (tipe === 'Servis') ensureLogServisSchema_(ss, false);
    if (tipe === 'PR') ensureLogPRSchema_(ss, false);
    const sheetName = tipe === 'BBM' ? 'Log_BBM' : (tipe === 'Servis' ? 'Log_Servis' : 'Log_PR');
    const archivePrefix = tipe === 'BBM' ? 'Arsip_BBM_' : (tipe === 'Servis' ? 'Arsip_Servis_' : 'Arsip_PR_');
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) throw new Error("Sheet tidak ditemukan di database.");

    const startYMD = toYMD_(startDate);
    const endYMD = toYMD_(endDate);
    const startYear = startYMD ? parseInt(startYMD.substring(0, 4), 10) : null;
    const endYear = endYMD ? parseInt(endYMD.substring(0, 4), 10) : null;
    const currentYear = new Date().getFullYear();

    const archiveSheets = [];
    if (!startYear || startYear < currentYear) {
      ss.getSheets().forEach(sh => {
        const nm = sh.getName();
        if (nm.indexOf(archivePrefix) !== 0 || sh.getLastRow() < 2) return;
        const yr = parseInt(nm.substring(archivePrefix.length), 10);
        if (isNaN(yr)) return;
        if (startYear && yr < startYear) return;
        if (endYear && yr > endYear) return;
        archiveSheets.push({ year: yr, sheet: sh });
      });
      archiveSheets.sort((a, b) => a.year - b.year);
    }

    const sheetsToRead = archiveSheets.map(a => a.sheet);
    sheetsToRead.push(sheet);

    const activeData = sheet.getDataRange().getValues();
    let headers = activeData.length > 0 ? activeData[0] : [];
    const allSourceRows = [];

    sheetsToRead.forEach(sh => {
      const vals = (sh === sheet) ? activeData : sh.getDataRange().getValues();
      if (vals.length === 0) return;
      if (headers.length === 0) headers = vals[0];
      for (let r = 1; r < vals.length; r++) {
        allSourceRows.push(vals[r]);
      }
    });

    if (allSourceRows.length === 0) {
      return { success: true, data: headers.length > 0 ? [headers] : [], fileName: "Export_" + tipe + ".xlsx" };
    }

    const nopolLokasiMap = {};
    if (sessionUser.role !== 'ADMIN') {
      const mSheet = ss.getSheetByName('Master_Kendaraan');
      if (mSheet && mSheet.getLastRow() >= 2) {
        const mRows = mSheet.getRange(2, 1, mSheet.getLastRow() - 1, 3).getValues();
        mRows.forEach(mr => {
          const np = (mr[0] || '').toString().trim().toUpperCase();
          if (np) nopolLokasiMap[np] = (mr[2] || '').toString().trim();
        });
      }
    }

    const filtered = [];
    for (let i = 0; i < allSourceRows.length; i++) {
      const rawRow = allSourceRows[i];
      const row = rawRow.slice();
      const rowYMD = toYMD_(row[1]);
      if (rowYMD) {
        if (startYMD && rowYMD < startYMD) continue;
        if (endYMD && rowYMD > endYMD) continue;
        row[1] = rowYMD;
      }

      if (tipe === 'PR') {
        let parsedObj = null;
        if (row[7]) {
          try {
            parsedObj = JSON.parse(row[7]);
            const items = Array.isArray(parsedObj) ? parsedObj : (parsedObj.items || []);
            row[7] = items.map(x => x.nama + " (" + x.qty + " " + x.satuan + ")").join(", ");
          } catch (e) {}
        }
        if (row[9]) {
          try {
            const appMeta = JSON.parse(row[9]);
            if (appMeta && appMeta.approvedByName) {
              row[9] = "Approved oleh " + appMeta.approvedByName + (appMeta.approvedAt ? " (" + appMeta.approvedAt + ")" : "");
            } else if (appMeta && appMeta.rejectedByName) {
              row[9] = "Rejected oleh " + appMeta.rejectedByName + (appMeta.rejectedAt ? " (" + appMeta.rejectedAt + ")" : "");
            } else {
              row[9] = "-";
            }
          } catch (e) {}
        }
        if (!isPROwnedByUser_(rawRow, parsedObj, sessionUser)) continue;
      } else if (sessionUser.role !== 'ADMIN') {
        const np = (row[2] || '').toString().trim().toUpperCase();
        const rowLoc = (row[3] || '').toString().trim() || nopolLokasiMap[np] || '';
        if (!canAccessLocation_(sessionUser, rowLoc)) continue;
      }

      filtered.push(row);
    }

    return {
      success: true,
      data: [headers].concat(filtered),
      fileName: "Report_" + tipe + "_" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd") + ".xlsx"
    };
  } catch (e) {
    return { success: false, authError: !!e.isAuthError, message: e.message };
  }
}

function buildArchiveSummaryPayload_(ss) {
  const currentYear = new Date().getFullYear();
  const yearMap = {};

  const scanSheet = (sheetName, keyName, onlyPrintedPR) => {
    const sh = ss.getSheetByName(sheetName);
    if (!sh || sh.getLastRow() < 2) return;
    const lastCol = onlyPrintedPR ? 9 : 2;
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();

    rows.forEach(r => {
      const ymd = toYMD_(r[1]);
      if (!ymd || ymd.length < 4) return;
      const yr = parseInt(ymd.substring(0, 4), 10);
      if (isNaN(yr) || yr >= currentYear) return;
      if (onlyPrintedPR && r[8] !== 'Dicetak' && r[8] !== 'Terealisasi') return;

      if (!yearMap[yr]) yearMap[yr] = { year: yr, bbm: 0, servis: 0, pr: 0 };
      yearMap[yr][keyName]++;
    });
  };

  scanSheet('Log_BBM', 'bbm', false);
  scanSheet('Log_Servis', 'servis', false);
  scanSheet('Log_PR', 'pr', true);

  const yearsList = Object.values(yearMap).sort((a, b) => a.year - b.year);
  return { success: true, currentYear: currentYear, years: yearsList };
}

function getArchiveSummary(token) {
  try {
    requireAuth_(token, 'ADMIN');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return buildArchiveSummaryPayload_(ss);
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function archiveYearlyData(token, targetYear) {
  try {
    requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba jalankan proses arsip beberapa saat lagi." };
  }

  try {
    const yr = parseInt(targetYear, 10);
    const currentYear = new Date().getFullYear();
    if (isNaN(yr) || yr < 2000 || yr >= currentYear) {
      throw new Error("Hanya data tahun sebelum tahun berjalan (" + currentYear + ") yang dapat diarsipkan.");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    cleanupStaleTempPRSheets_(ss, 300000);
    ensureLogServisSchema_(ss, false);
    ensureLogPRSchema_(ss, false);
    const yrPrefix = String(yr) + '-';

    const archiveSingleSheet = (activeName, archivePrefix, onlyPrintedPR) => {
      const activeSheet = ss.getSheetByName(activeName);
      if (!activeSheet || activeSheet.getLastRow() < 2) return 0;

      const allValues = activeSheet.getDataRange().getValues();
      const headers = allValues[0];
      const rows = allValues.slice(1);

      const toArchive = [];
      const toKeep = [];

      rows.forEach(r => {
        const ymd = toYMD_(r[1]);
        const isTargetYear = (ymd && ymd.indexOf(yrPrefix) === 0);
        const eligible = onlyPrintedPR ? (isTargetYear && (r[8] === 'Dicetak' || r[8] === 'Terealisasi')) : isTargetYear;
        if (eligible) toArchive.push(r);
        else toKeep.push(r);
      });

      if (toArchive.length === 0) return 0;

      const archiveSheetName = archivePrefix + "_" + yr;
      let archiveSheet = ss.getSheetByName(archiveSheetName);
      if (!archiveSheet) {
        archiveSheet = ss.insertSheet(archiveSheetName);
        archiveSheet.appendRow(headers);
        archiveSheet.getRange(1, 1, 1, headers.length)
          .setFontWeight("bold")
          .setBackground("#334155")
          .setFontColor("#ffffff");
        archiveSheet.setFrozenRows(1);
      }

      archiveSheet.getRange(archiveSheet.getLastRow() + 1, 1, toArchive.length, headers.length).setValues(toArchive);

      if (toKeep.length > 0) {
        activeSheet.getRange(2, 1, toKeep.length, headers.length).setValues(toKeep);
        const lastUsedRow = 1 + toKeep.length;
        const maxRows = activeSheet.getMaxRows();
        if (maxRows > lastUsedRow) {
          activeSheet.deleteRows(lastUsedRow + 1, maxRows - lastUsedRow);
        }
      } else {
        activeSheet.getRange(2, 1, 1, headers.length).clearContent();
        const maxRows = activeSheet.getMaxRows();
        if (maxRows > 2) {
          activeSheet.deleteRows(3, maxRows - 2);
        }
      }

      return toArchive.length;
    };

    const countBBM = archiveSingleSheet('Log_BBM', 'Arsip_BBM', false);
    const countServis = archiveSingleSheet('Log_Servis', 'Arsip_Servis', false);
    const countPR = archiveSingleSheet('Log_PR', 'Arsip_PR', true);

    if ((countBBM + countServis + countPR) === 0) {
      return { success: false, message: "Tidak ada data tahun " + yr + " yang memenuhi syarat untuk diarsipkan." };
    }

    if (countServis > 0) invalidateServiceHistoryCache_();
    if (countPR > 0) invalidatePRCache_();

    const updatedSummary = buildArchiveSummaryPayload_(ss);
    return {
      success: true,
      message: "Arsip tahun " + yr + " selesai! Dipindahkan: " + countBBM + " Log BBM, " + countServis + " Log Servis, " + countPR + " Log PR.",
      summary: updatedSummary.years || []
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * =========================================================
 * UPGRADE 1 (KHUSUS ADMIN): MANAJEMEN MASTER ARMADA & KATALOG PART
 * =========================================================
 */

function createMasterVehicle(token, payload) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const noPolisi = (payload.noPolisi || '').toString().trim().replace(/\s+/g, ' ').toUpperCase();
    const jenis = (payload.jenis || '').toString().trim();
    const lokasi = (payload.lokasi || '').toString().trim();
    const interval = parseFloat(payload.interval) || 5000;
    const kmAwal = Math.max(0, parseFloat(payload.kmAwal) || 0);

    if (!noPolisi) throw new Error("Nomor Polisi wajib diisi.");
    if (!jenis) throw new Error("Jenis Kendaraan wajib diisi.");
    if (!lokasi) throw new Error("Lokasi Cabang wajib diisi.");
    if (interval <= 0) throw new Error("Interval Servis harus lebih dari 0 KM.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let masterSheet = ss.getSheetByName('Master_Kendaraan');
    if (!masterSheet) throw new Error("Sheet Master_Kendaraan belum tersedia.");
    if (!isSchemaVerifiedRecently_()) ensureMasterKendaraanSchema_(masterSheet);

    const lastRow = masterSheet.getLastRow();
    if (lastRow >= 2) {
      const existingNopols = masterSheet.getRange(2, 1, lastRow - 1, 1).getValues();
      const targetKey = noPolisi.replace(/\s+/g, '');
      if (existingNopols.some(r => (r[0] || '').toString().trim().replace(/\s+/g, '').toUpperCase() === targetKey)) {
        throw new Error("Nomor Polisi '" + noPolisi + "' sudah terdaftar di Master_Kendaraan.");
      }
    }

    const tglPajakStnk = toYMD_(payload.tglPajakStnk);
    const tglKir = toYMD_(payload.tglKir);
    const tglAsuransi = toYMD_(payload.tglAsuransi);

    const notifRules = loadConfigBundle_(ss.getSheetByName('Config')).notifRules;
    const thresholds = getVehicleNotifThresholds_(notifRules, noPolisi, jenis);
    const statusAwal = getServiceStatus_(interval, thresholds.segeraKm, thresholds.terlambatKm);
    const tglAwal = kmAwal > 0 ? Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd") : '';

    masterSheet.appendRow([
      noPolisi, jenis, lokasi, interval, kmAwal,
      tglAwal, interval, 0, statusAwal,
      '', '', 0, 0, 0, '',
      tglPajakStnk, tglKir, tglAsuransi
    ]);

    invalidateDashboardCache_();
    const freshDash = buildDashboardPayload_(masterSheet, notifRules, adminSession, null, true);
    return {
      success: true,
      message: "Armada " + noPolisi + " (" + lokasi + ") berhasil ditambahkan!",
      vehicles: freshDash.vehicles,
      stats: freshDash.stats,
      mogokList: freshDash.mogokList,
      availableLocations: freshDash.availableLocations
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function updateMasterVehicle(token, payload) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const origNoPol = (payload.originalNoPolisi || '').toString().trim();
    const newNoPol = (payload.noPolisi || '').toString().trim().replace(/\s+/g, ' ').toUpperCase();
    const jenis = (payload.jenis || '').toString().trim();
    const lokasi = (payload.lokasi || '').toString().trim();
    const newInterval = parseFloat(payload.interval) || 5000;
    const hasTglStnk = Object.prototype.hasOwnProperty.call(payload, 'tglPajakStnk');
    const hasTglKir = Object.prototype.hasOwnProperty.call(payload, 'tglKir');
    const hasTglAsuransi = Object.prototype.hasOwnProperty.call(payload, 'tglAsuransi');

    if (!origNoPol) throw new Error("Nomor Polisi asal tidak valid.");
    if (!newNoPol) throw new Error("Nomor Polisi wajib diisi.");
    if (!jenis) throw new Error("Jenis Kendaraan wajib diisi.");
    if (!lokasi) throw new Error("Lokasi Cabang wajib diisi.");
    if (newInterval <= 0) throw new Error("Interval Servis harus lebih dari 0 KM.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    if (!masterSheet || masterSheet.getLastRow() < 2) throw new Error("Data Master_Kendaraan kosong.");

    const allGrid = masterSheet.getRange(1, 1, masterSheet.getLastRow(), 18).getValues();
    if (!isSchemaVerifiedRecently_()) ensureMasterKendaraanSchema_(masterSheet, allGrid[0]);

    let targetIdx = -1;
    const origKey = origNoPol.replace(/\s+/g, '').toUpperCase();
    const newKey = newNoPol.replace(/\s+/g, '').toUpperCase();

    for (let i = 1; i < allGrid.length; i++) {
      const rowKey = (allGrid[i][0] || '').toString().trim().replace(/\s+/g, '').toUpperCase();
      if (rowKey === origKey) {
        targetIdx = i;
      } else if (rowKey === newKey) {
        throw new Error("Nomor Polisi '" + newNoPol + "' sudah digunakan oleh kendaraan lain.");
      }
    }

    if (targetIdx === -1) throw new Error("Kendaraan '" + origNoPol + "' tidak ditemukan.");

    const row = allGrid[targetIdx];
    const oldNoPolExact = (row[0] || '').toString().trim();
    const oldLokasi = (row[2] || '').toString().trim();
    const oldInterval = parseFloat(row[3]) || 5000;
    const oldSisa = (row[6] !== '' && row[6] !== null && !isNaN(parseFloat(row[6]))) ? parseFloat(row[6]) : oldInterval;

    const nopolChanged = oldNoPolExact.toUpperCase() !== newNoPol.toUpperCase();
    const lokasiChanged = oldLokasi !== lokasi;

    if (nopolChanged) {
      const configSheet = ss.getSheetByName('Config');
      if (configSheet && configSheet.getLastRow() >= 2 && configSheet.getLastColumn() >= 5) {
        const cfgTargets = configSheet.getRange(2, 5, configSheet.getLastRow() - 1, 1).getValues();
        const oldTargetNorm = normalizeConfigKey_(oldNoPolExact);
        let cfgChanged = false;
        for (let i = 0; i < cfgTargets.length; i++) {
          if (normalizeConfigKey_(cfgTargets[i][0]) === oldTargetNorm) {
            cfgTargets[i][0] = newNoPol;
            cfgChanged = true;
          }
        }
        if (cfgChanged) {
          configSheet.getRange(2, 5, cfgTargets.length, 1).setValues(cfgTargets);
          invalidateConfigCache_();
        }
      }
    }

    const adjustedSisa = oldSisa + (newInterval - oldInterval);
    const notifRules = loadConfigBundle_(ss.getSheetByName('Config')).notifRules;
    const thresholds = getVehicleNotifThresholds_(notifRules, newNoPol, jenis);
    const newStatus = getServiceStatus_(adjustedSisa, thresholds.segeraKm, thresholds.terlambatKm);

    row[0] = newNoPol;
    row[1] = jenis;
    row[2] = lokasi;
    row[3] = newInterval;
    row[6] = adjustedSisa;
    row[8] = newStatus;
    if (hasTglStnk) row[15] = toYMD_(payload.tglPajakStnk);
    if (hasTglKir) row[16] = toYMD_(payload.tglKir);
    if (hasTglAsuransi) row[17] = toYMD_(payload.tglAsuransi);
    allGrid[targetIdx] = row;

    masterSheet.getRange(targetIdx + 1, 1, 1, 9).setValues([row.slice(0, 9)]);
    if (hasTglStnk || hasTglKir || hasTglAsuransi) {
      masterSheet.getRange(targetIdx + 1, 16, 1, 3).setValues([[row[15] || '', row[16] || '', row[17] || '']]);
    }

    if (nopolChanged || lokasiChanged) {
      const oldNopolUpper = oldNoPolExact.toUpperCase();
      const updateBbmOrServisSheet = (sh) => {
        if (!sh || sh.getLastRow() < 2) return;
        const rows = sh.getRange(2, 3, sh.getLastRow() - 1, 2).getValues();
        let changed = false;
        for (let i = 0; i < rows.length; i++) {
          if ((rows[i][0] || '').toString().trim().toUpperCase() === oldNopolUpper) {
            rows[i][0] = newNoPol;
            rows[i][1] = lokasi;
            changed = true;
          }
        }
        if (changed) sh.getRange(2, 3, rows.length, 2).setValues(rows);
      };

      const updatePRSheet = (sh) => {
        if (!sh || sh.getLastRow() < 2) return;
        const rows = sh.getRange(2, 5, sh.getLastRow() - 1, 1).getValues();
        let changed = false;
        for (let i = 0; i < rows.length; i++) {
          if ((rows[i][0] || '').toString().trim().toUpperCase() === oldNopolUpper) {
            rows[i][0] = newNoPol;
            changed = true;
          }
        }
        if (changed) sh.getRange(2, 5, rows.length, 1).setValues(rows);
      };

      updateBbmOrServisSheet(ss.getSheetByName('Log_BBM'));
      updateBbmOrServisSheet(ensureLogServisSchema_(ss, false));
      if (nopolChanged) updatePRSheet(ss.getSheetByName('Log_PR'));

      ss.getSheets().forEach(sh => {
        const sName = sh.getName();
        if (sName.indexOf('Arsip_BBM_') === 0 || sName.indexOf('Arsip_Servis_') === 0) {
          updateBbmOrServisSheet(sh);
        } else if (nopolChanged && sName.indexOf('Arsip_PR_') === 0) {
          updatePRSheet(sh);
        }
      });

      if (nopolChanged) invalidatePRCache_();
    }

    invalidateServiceHistoryCache_();
    invalidateDashboardCache_();
    const freshDash = buildDashboardPayload_(masterSheet, notifRules, adminSession, allGrid);
    return {
      success: true,
      message: "Data armada " + newNoPol + " berhasil diperbarui!",
      vehicles: freshDash.vehicles,
      stats: freshDash.stats,
      mogokList: freshDash.mogokList,
      availableLocations: freshDash.availableLocations
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteMasterVehicle(token, noPolisi) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const targetNoPol = (noPolisi || '').toString().trim();
    if (!targetNoPol) throw new Error("Nomor Polisi tidak valid.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    if (!masterSheet || masterSheet.getLastRow() < 2) throw new Error("Data Master_Kendaraan kosong.");

    const nopols = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 1).getValues();
    let rowIdx = -1;
    for (let i = 0; i < nopols.length; i++) {
      if ((nopols[i][0] || '').toString().trim().toUpperCase() === targetNoPol.toUpperCase()) {
        rowIdx = i + 2;
        break;
      }
    }

    if (rowIdx === -1) throw new Error("Kendaraan '" + targetNoPol + "' tidak ditemukan.");

    masterSheet.deleteRow(rowIdx);
    invalidateServiceHistoryCache_();
    invalidateDashboardCache_();

    const notifRules = loadConfigBundle_(ss.getSheetByName('Config')).notifRules;
    const freshDash = buildDashboardPayload_(masterSheet, notifRules, adminSession, null, true);

    return {
      success: true,
      message: "Armada " + targetNoPol + " berhasil dihapus dari Master_Kendaraan.",
      vehicles: freshDash.vehicles,
      stats: freshDash.stats,
      mogokList: freshDash.mogokList,
      availableLocations: freshDash.availableLocations
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function ensurePartRowsMaterializedInConfig_(configSheet) {
  if (!configSheet) throw new Error("Sheet Config tidak ditemukan.");
  const lastRow = configSheet.getLastRow();
  let hasPartRows = false;
  if (lastRow >= 2) {
    const keys = configSheet.getRange(2, 1, lastRow - 1, 1).getValues();
    hasPartRows = keys.some(k => (k[0] || '').toString().trim().toUpperCase() === 'PART');
  }
  if (!hasPartRows) {
    const seeds = getDefaultPartSeeds_();
    configSheet.getRange(configSheet.getLastRow() + 1, 1, seeds.length, 3).setValues(seeds);
  }
}

function addMasterPart(token, payload) {
  try {
    requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const category = (payload.category || '').toString().trim();
    const partName = (payload.partName || '').toString().trim();
    if (!category) throw new Error("Kategori Part wajib dipilih atau diisi.");
    if (!partName) throw new Error("Nama Part wajib diisi.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const configSheet = ss.getSheetByName('Config');
    if (!configSheet) throw new Error("Sheet Config tidak ditemukan.");

    ensurePartRowsMaterializedInConfig_(configSheet);

    const rows = configSheet.getRange(2, 1, configSheet.getLastRow() - 1, 3).getValues();
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toUpperCase() === 'PART') {
        const c = (rows[i][1] || '').toString().trim().toLowerCase();
        const p = (rows[i][2] || '').toString().trim().toLowerCase();
        if (c === category.toLowerCase() && p === partName.toLowerCase()) {
          throw new Error("Part '" + partName + "' sudah ada di kategori '" + category + "'.");
        }
      }
    }

    configSheet.appendRow(['PART', category, partName]);
    invalidateConfigCache_();
    const updatedCatalog = loadConfigBundle_(configSheet, true).partCatalog;

    return {
      success: true,
      message: "Part '" + partName + "' (" + category + ") berhasil ditambahkan!",
      partCatalog: updatedCatalog
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function updateMasterPart(token, payload) {
  try {
    requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const oldCategory = (payload.oldCategory || '').toString().trim();
    const oldName = (payload.oldName || '').toString().trim();
    const newCategory = (payload.newCategory || '').toString().trim();
    const newName = (payload.newName || '').toString().trim();

    if (!oldCategory || !oldName) throw new Error("Data part lama tidak valid.");
    if (!newCategory) throw new Error("Kategori Part wajib diisi.");
    if (!newName) throw new Error("Nama Part wajib diisi.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const configSheet = ss.getSheetByName('Config');
    if (!configSheet) throw new Error("Sheet Config tidak ditemukan.");

    ensurePartRowsMaterializedInConfig_(configSheet);

    const rows = configSheet.getRange(2, 1, configSheet.getLastRow() - 1, 3).getValues();
    let targetRowIdx = -1;

    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toUpperCase() === 'PART') {
        const c = (rows[i][1] || '').toString().trim().toLowerCase();
        const p = (rows[i][2] || '').toString().trim().toLowerCase();
        if (c === oldCategory.toLowerCase() && p === oldName.toLowerCase()) {
          targetRowIdx = i + 2;
        } else if (c === newCategory.toLowerCase() && p === newName.toLowerCase()) {
          throw new Error("Part '" + newName + "' sudah ada di kategori '" + newCategory + "'.");
        }
      }
    }

    if (targetRowIdx === -1) throw new Error("Part '" + oldName + "' tidak ditemukan di Config.");

    configSheet.getRange(targetRowIdx, 2, 1, 2).setValues([[newCategory, newName]]);
    invalidateConfigCache_();
    const updatedCatalog = loadConfigBundle_(configSheet, true).partCatalog;

    return {
      success: true,
      message: "Part berhasil diperbarui menjadi '" + newName + "' (" + newCategory + ").",
      partCatalog: updatedCatalog
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteMasterPart(token, payload) {
  try {
    requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const category = (payload.category || '').toString().trim();
    const partName = (payload.partName || '').toString().trim();
    if (!category || !partName) throw new Error("Data part yang akan dihapus tidak valid.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const configSheet = ss.getSheetByName('Config');
    if (!configSheet) throw new Error("Sheet Config tidak ditemukan.");

    ensurePartRowsMaterializedInConfig_(configSheet);

    const rows = configSheet.getRange(2, 1, configSheet.getLastRow() - 1, 3).getValues();
    let targetRowIdx = -1;

    for (let i = 0; i < rows.length; i++) {
      if ((rows[i][0] || '').toString().trim().toUpperCase() === 'PART') {
        const c = (rows[i][1] || '').toString().trim().toLowerCase();
        const p = (rows[i][2] || '').toString().trim().toLowerCase();
        if (c === category.toLowerCase() && p === partName.toLowerCase()) {
          targetRowIdx = i + 2;
          break;
        }
      }
    }

    if (targetRowIdx === -1) throw new Error("Part '" + partName + "' tidak ditemukan di Config.");

    configSheet.deleteRow(targetRowIdx);
    invalidateConfigCache_();
    const updatedCatalog = loadConfigBundle_(configSheet, true).partCatalog;

    return {
      success: true,
      message: "Part '" + partName + "' berhasil dihapus dari katalog.",
      partCatalog: updatedCatalog
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * =========================================================
 * UPGRADE 2 (KHUSUS ADMIN): RIWAYAT & KOREKSI TRANSAKSI BBM / SERVIS
 * =========================================================
 */

function getTransactionLogs(token, filters) {
  try {
    requireAuth_(token, 'ADMIN');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tipe = ((filters && filters.tipe) || 'BBM').toString().trim().toUpperCase();
    const filterNoPol = ((filters && filters.noPolisi) || 'ALL').toString().trim().toUpperCase();
    const startYMD = toYMD_(filters && filters.startDate);
    const endYMD = toYMD_(filters && filters.endDate);
    const maxLimit = Math.min(Math.max(parseInt(filters && filters.limit, 10) || 100, 10), 500);

    const fastYMD_ = (val) => {
      if (!val) return '';
      if (val instanceof Date && !isNaN(val.getTime())) {
        const y = val.getFullYear();
        const m = val.getMonth() + 1;
        const d = val.getDate();
        return y + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
      }
      const s = String(val).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      return toYMD_(s);
    };

    const results = [];

    if (tipe === 'BBM') {
      const sheet = ss.getSheetByName('Log_BBM');
      if (!sheet || sheet.getLastRow() < 2) return { success: true, rows: [], totalMatched: 0 };

      const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
      let totalMatched = 0;

      for (let i = data.length - 1; i >= 0; i--) {
        const r = data[i];
        const noPol = (r[2] || '').toString().trim();
        if (!noPol) continue;
        if (filterNoPol !== 'ALL' && noPol.toUpperCase() !== filterNoPol) continue;

        const ymd = fastYMD_(r[1]);
        if (startYMD && ymd && ymd < startYMD) continue;
        if (endYMD && ymd && ymd > endYMD) continue;

        totalMatched++;
        if (results.length < maxLimit) {
          const kmAwal = parseFloat(r[4]) || 0;
          const kmAkhir = parseFloat(r[5]) || 0;
          const liter = parseFloat(r[6]) || 0;
          const rasio = parseFloat(r[7]) || 0;
          results.push({
            rowNumber: i + 2,
            idBBM: (r[0] || '').toString().trim(),
            tanggalYMD: ymd,
            tanggal: ymd ? formatYMDToDMY_(ymd) : '-',
            noPolisi: noPol,
            lokasi: (r[3] || '').toString().trim() || '-',
            kmAwal: kmAwal,
            kmAkhir: kmAkhir,
            jarak: Math.max(0, kmAkhir - kmAwal),
            liter: liter,
            rasio: rasio,
            keterangan: (r[8] || '').toString().trim()
          });
        }
      }

      return { success: true, rows: results, totalMatched: totalMatched };
    } else {
      const sheet = ensureLogServisSchema_(ss, false);
      if (!sheet || sheet.getLastRow() < 2) return { success: true, rows: [], totalMatched: 0 };

      const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 11).getValues();
      const eventCountById = {};
      for (let i = 0; i < data.length; i++) {
        const idS = (data[i][0] || '').toString().trim();
        if (idS) eventCountById[idS] = (eventCountById[idS] || 0) + 1;
      }

      let totalMatched = 0;
      for (let i = data.length - 1; i >= 0; i--) {
        const r = data[i];
        const noPol = (r[2] || '').toString().trim();
        if (!noPol) continue;
        if (filterNoPol !== 'ALL' && noPol.toUpperCase() !== filterNoPol) continue;

        const ymd = fastYMD_(r[1]);
        if (startYMD && ymd && ymd < startYMD) continue;
        if (endYMD && ymd && ymd > endYMD) continue;

        totalMatched++;
        if (results.length < maxLimit) {
          const idServis = (r[0] || '').toString().trim();
          results.push({
            rowNumber: i + 2,
            idServis: idServis,
            eventRowCount: idServis ? (eventCountById[idServis] || 1) : 1,
            tanggalYMD: ymd,
            tanggal: ymd ? formatYMDToDMY_(ymd) : '-',
            noPolisi: noPol,
            lokasi: (r[3] || '').toString().trim() || '-',
            kmServis: parseFloat(r[4]) || 0,
            jenisPekerjaan: (r[5] || '').toString().trim() || '-',
            kategoriPart: (r[6] || '').toString().trim() || '-',
            detailPart: (r[7] || '').toString().trim() || '-',
            keterangan: (r[8] || '').toString().trim(),
            statusServis: (r[9] || '').toString().trim() || '-',
            selisihTelatKm: parseFloat(r[10]) || 0
          });
        }
      }

      return { success: true, rows: results, totalMatched: totalMatched };
    }
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function updateBBMTransaction(token, payload) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const rowNumber = parseInt(payload.rowNumber, 10);
    const idBBM = (payload.idBBM || '').toString().trim();
    const inputYMD = toYMD_(payload.tanggal);
    const kmAwal = parseFloat(payload.kmAwal);
    const kmAkhir = parseFloat(payload.kmAkhir);
    const liter = parseFloat(payload.liter);
    const keterangan = (payload.keterangan || '').toString().trim();

    if (!inputYMD) throw new Error("Tanggal transaksi tidak valid.");
    if (isNaN(kmAwal) || kmAwal < 0) throw new Error("KM Awal harus berupa angka positif.");
    if (isNaN(kmAkhir) || kmAkhir < kmAwal) throw new Error("KM Akhir tidak boleh lebih kecil dari KM Awal.");
    if (isNaN(liter) || liter <= 0) throw new Error("Liter BBM harus lebih dari 0.");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const bbmSheet = ss.getSheetByName('Log_BBM');
    if (!bbmSheet || bbmSheet.getLastRow() < 2) throw new Error("Data Log_BBM kosong.");

    let targetRowIdx = -1;
    let targetNoPol = '';
    const allRows = bbmSheet.getRange(2, 1, bbmSheet.getLastRow() - 1, 9).getValues();

    if (rowNumber >= 2 && rowNumber <= allRows.length + 1) {
      const candidate = allRows[rowNumber - 2];
      if (!idBBM || (candidate[0] || '').toString().trim() === idBBM) {
        targetRowIdx = rowNumber;
        targetNoPol = (candidate[2] || '').toString().trim();
      }
    }
    if (targetRowIdx === -1 && idBBM) {
      for (let i = 0; i < allRows.length; i++) {
        if ((allRows[i][0] || '').toString().trim() === idBBM) {
          targetRowIdx = i + 2;
          targetNoPol = (allRows[i][2] || '').toString().trim();
          break;
        }
      }
    }

    if (targetRowIdx === -1 || !targetNoPol) throw new Error("Baris transaksi BBM tidak ditemukan.");

    const jarak = Math.max(0, kmAkhir - kmAwal);
    const rasio = (liter > 0 && jarak > 0) ? parseFloat((jarak / liter).toFixed(2)) : 0;

    bbmSheet.getRange(targetRowIdx, 2, 1, 1).setValue(inputYMD);
    bbmSheet.getRange(targetRowIdx, 5, 1, 5).setValues([[kmAwal, kmAkhir, liter, rasio, keterangan]]);

    const recRes = recalculateVehiclesInternal_(ss, targetNoPol, adminSession);

    return {
      success: true,
      message: "Transaksi BBM (" + targetNoPol + ") diperbarui & status armada dihitung ulang!",
      vehicles: recRes.freshDash.vehicles,
      stats: recRes.freshDash.stats,
      mogokList: recRes.freshDash.mogokList
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteBBMTransaction(token, rowNumber, idBBM) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const rNum = parseInt(rowNumber, 10);
    const idTarget = (idBBM || '').toString().trim();

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const bbmSheet = ss.getSheetByName('Log_BBM');
    if (!bbmSheet || bbmSheet.getLastRow() < 2) throw new Error("Data Log_BBM kosong.");

    let targetRowIdx = -1;
    let targetNoPol = '';
    const allRows = bbmSheet.getRange(2, 1, bbmSheet.getLastRow() - 1, 4).getValues();

    if (rNum >= 2 && rNum <= allRows.length + 1) {
      const candidate = allRows[rNum - 2];
      if (!idTarget || (candidate[0] || '').toString().trim() === idTarget) {
        targetRowIdx = rNum;
        targetNoPol = (candidate[2] || '').toString().trim();
      }
    }
    if (targetRowIdx === -1 && idTarget) {
      for (let i = 0; i < allRows.length; i++) {
        if ((allRows[i][0] || '').toString().trim() === idTarget) {
          targetRowIdx = i + 2;
          targetNoPol = (allRows[i][2] || '').toString().trim();
          break;
        }
      }
    }

    if (targetRowIdx === -1 || !targetNoPol) throw new Error("Baris transaksi BBM tidak ditemukan.");

    bbmSheet.deleteRow(targetRowIdx);

    const recRes = recalculateVehiclesInternal_(ss, targetNoPol, adminSession);

    return {
      success: true,
      message: "Transaksi BBM (" + targetNoPol + ") dihapus & status armada dihitung ulang!",
      vehicles: recRes.freshDash.vehicles,
      stats: recRes.freshDash.stats,
      mogokList: recRes.freshDash.mogokList
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function updateServisTransaction(token, payload) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const rowNumber = parseInt(payload.rowNumber, 10);
    const idServis = (payload.idServis || '').toString().trim();
    const inputYMD = toYMD_(payload.tanggal);
    const kmServis = parseFloat(payload.kmServis);
    const jenisPekerjaan = (payload.jenisPekerjaan || '').toString().trim();
    const kategoriPart = (payload.kategoriPart || '-').toString().trim() || '-';
    const detailPart = (payload.detailPart || '-').toString().trim() || '-';
    const keterangan = (payload.keterangan || '').toString().trim();

    if (!inputYMD) throw new Error("Tanggal servis tidak valid.");
    if (isNaN(kmServis) || kmServis < 0) throw new Error("KM Servis harus berupa angka positif.");
    if (!jenisPekerjaan) throw new Error("Jenis Pekerjaan wajib diisi.");
    if (jenisPekerjaan.toLowerCase() === 'mogok' && !keterangan) {
      throw new Error("Keterangan Mogok wajib diisi.");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const svcSheet = ensureLogServisSchema_(ss, false);
    if (!svcSheet || svcSheet.getLastRow() < 2) throw new Error("Data Log_Servis kosong.");

    const allRows = svcSheet.getRange(2, 1, svcSheet.getLastRow() - 1, 11).getValues();
    let targetRowIdx = -1;
    let targetNoPol = '';

    if (rowNumber >= 2 && rowNumber <= allRows.length + 1) {
      const candidate = allRows[rowNumber - 2];
      if (!idServis || (candidate[0] || '').toString().trim() === idServis) {
        targetRowIdx = rowNumber;
        targetNoPol = (candidate[2] || '').toString().trim();
      }
    }
    if (targetRowIdx === -1 && idServis) {
      for (let i = 0; i < allRows.length; i++) {
        if ((allRows[i][0] || '').toString().trim() === idServis) {
          targetRowIdx = i + 2;
          targetNoPol = (allRows[i][2] || '').toString().trim();
          break;
        }
      }
    }

    if (targetRowIdx === -1 || !targetNoPol) throw new Error("Baris transaksi Servis tidak ditemukan.");

    const idx0 = targetRowIdx - 2;
    allRows[idx0][1] = inputYMD;
    allRows[idx0][4] = kmServis;
    allRows[idx0][5] = jenisPekerjaan;
    allRows[idx0][6] = (jenisPekerjaan.toLowerCase() === 'mogok') ? '-' : kategoriPart;
    allRows[idx0][7] = (jenisPekerjaan.toLowerCase() === 'mogok') ? '-' : detailPart;
    allRows[idx0][8] = keterangan;

    svcSheet.getRange(targetRowIdx, 2, 1, 8).setValues([[
      allRows[idx0][1],
      allRows[idx0][2],
      allRows[idx0][3],
      allRows[idx0][4],
      allRows[idx0][5],
      allRows[idx0][6],
      allRows[idx0][7],
      allRows[idx0][8]
    ]]);

    if (idServis) {
      for (let i = 0; i < allRows.length; i++) {
        if (i !== idx0 && (allRows[i][0] || '').toString().trim() === idServis) {
          svcSheet.getRange(i + 2, 2).setValue(inputYMD);
          svcSheet.getRange(i + 2, 5, 1, 2).setValues([[kmServis, jenisPekerjaan]]);
        }
      }
    }

    const recRes = recalculateVehiclesInternal_(ss, targetNoPol, adminSession);

    return {
      success: true,
      message: "Transaksi Servis (" + targetNoPol + ") diperbarui & status armada dihitung ulang!",
      vehicles: recRes.freshDash.vehicles,
      stats: recRes.freshDash.stats,
      mogokList: recRes.freshDash.mogokList
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteServisTransaction(token, rowNumber, idServis, deleteAllInEvent) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const rNum = parseInt(rowNumber, 10);
    const idTarget = (idServis || '').toString().trim();

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const svcSheet = ensureLogServisSchema_(ss, false);
    if (!svcSheet || svcSheet.getLastRow() < 2) throw new Error("Data Log_Servis kosong.");

    const allRows = svcSheet.getRange(2, 1, svcSheet.getLastRow() - 1, 4).getValues();
    let targetNoPol = '';
    const rowsToDelete = [];

    if (deleteAllInEvent && idTarget) {
      for (let i = 0; i < allRows.length; i++) {
        if ((allRows[i][0] || '').toString().trim() === idTarget) {
          rowsToDelete.push(i + 2);
          if (!targetNoPol) targetNoPol = (allRows[i][2] || '').toString().trim();
        }
      }
    } else {
      let targetRowIdx = -1;
      if (rNum >= 2 && rNum <= allRows.length + 1) {
        const candidate = allRows[rNum - 2];
        if (!idTarget || (candidate[0] || '').toString().trim() === idTarget) {
          targetRowIdx = rNum;
          targetNoPol = (candidate[2] || '').toString().trim();
        }
      }
      if (targetRowIdx === -1 && idTarget) {
        for (let i = 0; i < allRows.length; i++) {
          if ((allRows[i][0] || '').toString().trim() === idTarget) {
            targetRowIdx = i + 2;
            targetNoPol = (allRows[i][2] || '').toString().trim();
            break;
          }
        }
      }
      if (targetRowIdx !== -1) rowsToDelete.push(targetRowIdx);
    }

    if (rowsToDelete.length === 0 || !targetNoPol) {
      throw new Error("Baris transaksi Servis tidak ditemukan.");
    }

    rowsToDelete.sort((a, b) => b - a);
    rowsToDelete.forEach(rIdx => svcSheet.deleteRow(rIdx));

    const recRes = recalculateVehiclesInternal_(ss, targetNoPol, adminSession);

    return {
      success: true,
      message: rowsToDelete.length + " baris log servis (" + targetNoPol + ") dihapus & status armada dihitung ulang!",
      vehicles: recRes.freshDash.vehicles,
      stats: recRes.freshDash.stats,
      mogokList: recRes.freshDash.mogokList
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * =========================================================
 * MODUL NOTIFIKASI SERVIS (WA 1-KLIK & EMAIL MANUAL) - KHUSUS ADMIN
 * Pengaturan format & kontak disimpan di Script Properties.
 * =========================================================
 */
function formatNumberId_(n) {
  const num = Math.abs(Math.round(Number(n) || 0));
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function renderNotifTemplate_(tpl, vars) {
  return String(tpl || '').replace(/\{([A-Z_]+)\}/g, function (m, k) {
    return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m;
  });
}

function normalizeWaNumber_(raw) {
  let d = (raw || '').toString().replace(/\D/g, '');
  if (!d) return '';
  if (d.indexOf('0') === 0) d = '62' + d.substring(1);
  else if (d.indexOf('8') === 0) d = '62' + d;
  if (d.indexOf('62') !== 0) return '';
  if (d.length < 10 || d.length > 15) return '';
  return d;
}

function parseEmailList_(raw) {
  const valid = [];
  const invalid = [];
  (raw || '').toString().split(/[,;\s]+/).forEach(function (e) {
    const s = e.trim();
    if (!s) return;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
      if (valid.indexOf(s) === -1) valid.push(s);
    } else {
      invalid.push(s);
    }
  });
  return { valid: valid, invalid: invalid };
}

function getDefaultNotifSettings_() {
  return {
    waTemplate:
      '*PEMBERITAHUAN SERVIS ARMADA*\n' +
      'Cabang: {CABANG}\n' +
      'Tanggal: {TANGGAL}\n\n' +
      'Yth. {KOORDINATOR},\n' +
      'Berikut armada cabang {CABANG} yang perlu perhatian servis:\n\n' +
      '{DAFTAR_ARMADA}\n\n' +
      'Ringkasan: {JUMLAH_TERLAMBAT} unit terlambat servis, {JUMLAH_SEGERA} unit segera servis.\n' +
      'Mohon segera dijadwalkan servis dan dicatat pada aplikasi ArmadaKu.\n\n' +
      'Terima kasih.\n{PENGIRIM}',
    armadaLineTemplate: '{NO}. {NOPOL} ({JENIS}) - {STATUS} - {SISA}',
    emailSubject: '[ArmadaKu] Armada Perlu Servis - Cabang {CABANG} ({TANGGAL})',
    emailBody:
      'Yth. {KOORDINATOR},\n\n' +
      'Berikut daftar armada cabang {CABANG} yang perlu servis per tanggal {TANGGAL}:\n\n' +
      '{DAFTAR_ARMADA}\n\n' +
      'Ringkasan: {JUMLAH_TERLAMBAT} unit terlambat servis, {JUMLAH_SEGERA} unit segera servis.\n' +
      'Mohon segera dijadwalkan servis dan dicatat pada aplikasi ArmadaKu.\n\n' +
      'Hormat kami,\n{PENGIRIM}'
  };
}

function ensureNotifKontakSheet_(ss, forceCheck) {
  const activeSS = ss || SpreadsheetApp.getActiveSpreadsheet();
  let kontakSheet = activeSS.getSheetByName('Notif_Kontak');
  const headers = ['Lokasi', 'Nama_Koordinator', 'No_WA', 'Email'];

  if (!kontakSheet) {
    kontakSheet = activeSS.insertSheet('Notif_Kontak');
    kontakSheet.appendRow(headers);
    kontakSheet.getRange(1, 1, 1, headers.length)
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
    kontakSheet.setFrozenRows(1);
  } else if (forceCheck || kontakSheet.getLastColumn() < 4) {
    const existingHdr = kontakSheet.getLastColumn() > 0
      ? kontakSheet.getRange(1, 1, 1, Math.max(kontakSheet.getLastColumn(), 4)).getValues()[0]
      : [];
    const mergedHdr = headers.map((h, i) => (existingHdr[i] || '').toString().trim() || h);
    kontakSheet.getRange(1, 1, 1, headers.length)
      .setValues([mergedHdr])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");
    kontakSheet.setFrozenRows(1);
  }
  return kontakSheet;
}

function writeNotifContactsToSheet_(ss, contacts) {
  const kontakSheet = ensureNotifKontakSheet_(ss, false);
  const rows = (Array.isArray(contacts) ? contacts : []).map(c => [
    (c.lokasi || '').toString().trim(),
    (c.nama || '').toString().trim(),
    (c.wa || '').toString().trim(),
    (c.email || '').toString().trim()
  ]);

  if (rows.length > 0) {
    kontakSheet.getRange(2, 1, rows.length, 4).setNumberFormat('@').setValues(rows);
    const lastUsedRow = 1 + rows.length;
    const maxRows = kontakSheet.getMaxRows();
    if (maxRows > lastUsedRow) {
      kontakSheet.deleteRows(lastUsedRow + 1, maxRows - lastUsedRow);
    }
  } else {
    kontakSheet.getRange(2, 1, 1, 4).clearContent();
    const maxRows = kontakSheet.getMaxRows();
    if (maxRows > 2) {
      kontakSheet.deleteRows(3, maxRows - 2);
    }
  }
}

function loadNotifSettings_(ss) {
  const activeSS = ss || SpreadsheetApp.getActiveSpreadsheet();
  const def = getDefaultNotifSettings_();
  const result = {
    waTemplate: def.waTemplate,
    armadaLineTemplate: def.armadaLineTemplate,
    emailSubject: def.emailSubject,
    emailBody: def.emailBody,
    ccEmails: '',
    contacts: []
  };

  let legacyContacts = [];
  let hasLegacyContactsInProp = false;
  let parsedProp = null;

  try {
    const raw = PropertiesService.getScriptProperties().getProperty(NOTIF_SETTINGS_PROP_KEY_);
    if (raw) {
      parsedProp = JSON.parse(raw) || {};
      result.waTemplate = (parsedProp.waTemplate || '').toString() || def.waTemplate;
      result.armadaLineTemplate = (parsedProp.armadaLineTemplate || '').toString() || def.armadaLineTemplate;
      result.emailSubject = (parsedProp.emailSubject || '').toString() || def.emailSubject;
      result.emailBody = (parsedProp.emailBody || '').toString() || def.emailBody;
      result.ccEmails = (parsedProp.ccEmails || '').toString();
      if (Array.isArray(parsedProp.contacts) && parsedProp.contacts.length > 0) {
        legacyContacts = parsedProp.contacts;
        hasLegacyContactsInProp = true;
      }
    }
  } catch (e) {}

  try {
    let kontakSheet = activeSS.getSheetByName('Notif_Kontak');
    if (kontakSheet && kontakSheet.getLastRow() >= 2) {
      const rows = kontakSheet.getRange(2, 1, kontakSheet.getLastRow() - 1, 4).getValues();
      rows.forEach(r => {
        const lokasi = (r[0] || '').toString().trim();
        const nama = (r[1] || '').toString().trim();
        const wa = (r[2] || '').toString().trim();
        const email = (r[3] || '').toString().trim();
        if (!lokasi || (!nama && !wa && !email)) return;
        result.contacts.push({ lokasi: lokasi, nama: nama, wa: wa, email: email });
      });
    } else if (hasLegacyContactsInProp) {
      result.contacts = legacyContacts.map(c => ({
        lokasi: ((c && c.lokasi) || '').toString().trim(),
        nama: ((c && c.nama) || '').toString().trim(),
        wa: ((c && c.wa) || '').toString().trim(),
        email: ((c && c.email) || '').toString().trim()
      })).filter(c => c.lokasi && (c.nama || c.wa || c.email));

      writeNotifContactsToSheet_(activeSS, result.contacts);
      try {
        PropertiesService.getScriptProperties().setProperty(NOTIF_SETTINGS_PROP_KEY_, JSON.stringify({
          waTemplate: result.waTemplate,
          armadaLineTemplate: result.armadaLineTemplate,
          emailSubject: result.emailSubject,
          emailBody: result.emailBody,
          ccEmails: result.ccEmails
        }));
      } catch (propErr) {}
    } else if (!kontakSheet) {
      ensureNotifKontakSheet_(activeSS, false);
    }
  } catch (e) {
    if (hasLegacyContactsInProp) result.contacts = legacyContacts;
  }

  return result;
}

function getMondayTriggerStatus_() {
  const props = PropertiesService.getScriptProperties();
  const triggers = ScriptApp.getProjectTriggers();
  const active = triggers.some(t => t.getHandlerFunction() === 'runScheduledServiceNotif');
  return {
    active: active,
    lastSentAt: props.getProperty('NOTIF_AUTO_LAST_SENT_AT') || '',
    lastSentSummary: props.getProperty('NOTIF_AUTO_LAST_SUMMARY') || ''
  };
}

function buildDocAlertBranchSummary_(docDueVehicles) {
  if (!Array.isArray(docDueVehicles) || docDueVehicles.length === 0) return '';
  const lines = docDueVehicles.map((v, idx) => {
    const desc = v.docAlerts.map(a => {
      const label = a.type === 'STNK' ? 'Pajak STNK' : a.type;
      const timing = a.daysLeft < 0
        ? ('LEWAT ' + Math.abs(a.daysLeft) + ' hari')
        : (a.daysLeft === 0 ? 'Jatuh Tempo HARI INI' : ('H-' + a.daysLeft));
      return label + ': ' + timing + ' (' + a.dueDisplay + ')';
    }).join(', ');
    return (idx + 1) + '. ' + v.noPolisi + ' (' + (v.jenis || '-') + ') - ' + desc;
  });
  return '[PERINGATAN DOKUMEN H-30 / JATUH TEMPO (STNK / KIR / ASURANSI)]\n' + lines.join('\n');
}

function appendDocAlertsToText_(baseText, docSection, hasTokenInTpl) {
  if (!docSection) return baseText;
  if (hasTokenInTpl) return baseText;
  return String(baseText || '') + '\n\n' + docSection;
}

function buildNotifOverview_(ss, sessionUser) {
  const settings = loadNotifSettings_(ss);
  const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'));
  const dash = buildDashboardPayload_(ss.getSheetByName('Master_Kendaraan'), cfgBundle.notifRules, sessionUser, null);
  const tanggalStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy');

  const contactsByLoc = {};
  settings.contacts.forEach(c => {
    const k = (c.lokasi || '').toString().trim().toUpperCase();
    if (!k) return;
    if (!contactsByLoc[k]) contactsByLoc[k] = [];
    contactsByLoc[k].push({
      lokasi: (c.lokasi || '').toString().trim(),
      nama: (c.nama || '').toString().trim(),
      wa: (c.wa || '').toString().trim(),
      email: (c.email || '').toString().trim()
    });
  });

  const branches = (dash.availableLocations || []).map(lokasi => {
    const branchVehicles = dash.vehicles.filter(v => (v.lokasi || '').toString().trim() === lokasi);
    const due = branchVehicles.filter(v => v.status !== 'Aman');
    due.sort((a, b) => {
      const ra = a.status === 'Terlambat Servis' ? 0 : 1;
      const rb = b.status === 'Terlambat Servis' ? 0 : 1;
      return ra !== rb ? (ra - rb) : (a.sisaServis - b.sisaServis);
    });

    const docDueVehicles = branchVehicles.filter(v => Array.isArray(v.docAlerts) && v.docAlerts.length > 0);
    const docSectionText = buildDocAlertBranchSummary_(docDueVehicles);

    const jumlahTerlambat = due.filter(v => v.status === 'Terlambat Servis').length;
    const jumlahSegera = due.length - jumlahTerlambat;

    const vehicleItems = due.map(v => ({
      noPolisi: v.noPolisi,
      jenis: v.jenis || '-',
      status: v.status,
      sisaText: v.sisaServis < 0
        ? ('lewat ' + formatNumberId_(v.sisaServis) + ' KM')
        : ('sisa ' + formatNumberId_(v.sisaServis) + ' KM'),
      kmTerakhirText: formatNumberId_(v.kmTerakhir) + ' KM'
    }));

    const docItems = docDueVehicles.map(v => ({
      noPolisi: v.noPolisi,
      jenis: v.jenis || '-',
      alerts: v.docAlerts
    }));

    const lines = vehicleItems.map((it, i) => renderNotifTemplate_(settings.armadaLineTemplate, {
      NO: i + 1,
      NOPOL: it.noPolisi,
      JENIS: it.jenis,
      STATUS: it.status,
      SISA: it.sisaText,
      KM_TERAKHIR: it.kmTerakhirText,
      CABANG: lokasi
    }));

    const baseVars = {
      CABANG: lokasi,
      TANGGAL: tanggalStr,
      DAFTAR_ARMADA: lines.length > 0 ? lines.join('\n') : '- (Tidak ada armada segera/terlambat servis)',
      DAFTAR_DOKUMEN: docSectionText || '-',
      JUMLAH_TERLAMBAT: jumlahTerlambat,
      JUMLAH_SEGERA: jumlahSegera,
      JUMLAH_TOTAL: due.length,
      JUMLAH_DOKUMEN: docDueVehicles.length,
      PENGIRIM: sessionUser.namaLengkap
    };

    const hasNeedAttention = (due.length > 0 || docDueVehicles.length > 0);
    const waHasDocTag = settings.waTemplate.indexOf('{DAFTAR_DOKUMEN}') !== -1;
    const emailHasDocTag = settings.emailBody.indexOf('{DAFTAR_DOKUMEN}') !== -1;

    const rawList = contactsByLoc[lokasi.toUpperCase()] || [];
    const coordinators = rawList.map((c, idx) => {
      const labelNama = c.nama || ('Koordinator ' + (idx + 1));
      const cVars = Object.assign({}, baseVars, { KOORDINATOR: c.nama || 'Koordinator Cabang' });
      const cWaRendered = renderNotifTemplate_(settings.waTemplate, cVars);
      const cWaText = appendDocAlertsToText_(cWaRendered, docSectionText, waHasDocTag);
      const waNum = normalizeWaNumber_(c.wa);
      const em = parseEmailList_(c.email);
      return {
        nama: c.nama,
        labelNama: labelNama,
        wa: c.wa,
        email: c.email,
        waReady: !!waNum && hasNeedAttention,
        waUrl: waNum ? ('https://wa.me/' + waNum + '?text=' + encodeURIComponent(cWaText)) : '',
        waText: cWaText,
        emailReady: em.valid.length > 0 && hasNeedAttention
      };
    });

    const allNames = coordinators.map(c => c.nama).filter(Boolean);
    const combinedKoordinatorName = allNames.length > 0 ? allNames.join(' & ') : 'Koordinator Cabang';
    const allEmailSet = [];
    coordinators.forEach(c => {
      parseEmailList_(c.email).valid.forEach(e => {
        if (allEmailSet.indexOf(e) === -1) allEmailSet.push(e);
      });
    });

    const branchVars = Object.assign({}, baseVars, { KOORDINATOR: combinedKoordinatorName });
    const firstCoord = coordinators[0] || { nama: '', wa: '', email: '' };
    const waText = coordinators.length > 0
      ? coordinators[0].waText
      : appendDocAlertsToText_(renderNotifTemplate_(settings.waTemplate, branchVars), docSectionText, waHasDocTag);

    let emailSubject = renderNotifTemplate_(settings.emailSubject, branchVars);
    if (due.length === 0 && docDueVehicles.length > 0) {
      emailSubject = '[ArmadaKu] Peringatan Pajak STNK/KIR/Asuransi H-30 - Cabang ' + lokasi + ' (' + tanggalStr + ')';
    } else if (due.length > 0 && docDueVehicles.length > 0) {
      emailSubject = emailSubject + ' + Dokumen H-30';
    }

    const emailBodyRendered = renderNotifTemplate_(settings.emailBody, branchVars);
    const emailBody = appendDocAlertsToText_(emailBodyRendered, docSectionText, emailHasDocTag);

    return {
      lokasi: lokasi,
      jumlahTotal: due.length,
      jumlahTerlambat: jumlahTerlambat,
      jumlahSegera: jumlahSegera,
      docAlertsCount: docDueVehicles.length,
      docDueVehicles: docItems,
      vehicles: vehicleItems,
      coordinators: coordinators,
      contact: {
        nama: combinedKoordinatorName === 'Koordinator Cabang' ? '' : combinedKoordinatorName,
        wa: firstCoord.wa,
        email: allEmailSet.join(', ')
      },
      waReady: coordinators.some(c => c.waReady),
      waUrl: (coordinators.find(c => c.waReady) || {}).waUrl || '',
      waText: waText,
      emailReady: allEmailSet.length > 0 && hasNeedAttention,
      emailSubject: emailSubject,
      emailBody: emailBody
    };
  });

  return {
    success: true,
    settings: {
      waTemplate: settings.waTemplate,
      armadaLineTemplate: settings.armadaLineTemplate,
      emailSubject: settings.emailSubject,
      emailBody: settings.emailBody,
      ccEmails: settings.ccEmails || ''
    },
    contacts: settings.contacts,
    defaults: getDefaultNotifSettings_(),
    triggerStatus: getMondayTriggerStatus_(),
    branches: branches
  };
}

function getNotifOverview(token) {
  try {
    const adminSession = requireAuth_(token, 'ADMIN');
    return buildNotifOverview_(SpreadsheetApp.getActiveSpreadsheet(), adminSession);
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function saveNotifSettings(token, payload) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const p = payload || {};
    const waTemplate = (p.waTemplate || '').toString().trim();
    const armadaLineTemplate = (p.armadaLineTemplate || '').toString().trim();
    const emailSubject = (p.emailSubject || '').toString().trim();
    const emailBody = (p.emailBody || '').toString().trim();
    const ccEmailsRaw = (p.ccEmails || '').toString().trim();

    if (!waTemplate) throw new Error("Format pesan WhatsApp wajib diisi.");
    if (!armadaLineTemplate) throw new Error("Format baris armada wajib diisi.");
    if (!emailSubject) throw new Error("Subjek Email wajib diisi.");
    if (!emailBody) throw new Error("Isi Email wajib diisi.");
    if (waTemplate.indexOf('{DAFTAR_ARMADA}') === -1) throw new Error("Format pesan WhatsApp wajib memuat {DAFTAR_ARMADA}.");
    if (emailBody.indexOf('{DAFTAR_ARMADA}') === -1) throw new Error("Isi Email wajib memuat {DAFTAR_ARMADA}.");
    if (armadaLineTemplate.indexOf('{NOPOL}') === -1) throw new Error("Format baris armada wajib memuat {NOPOL}.");

    let ccEmailsClean = '';
    if (ccEmailsRaw) {
      const ccChk = parseEmailList_(ccEmailsRaw);
      if (ccChk.invalid.length > 0 || ccChk.valid.length === 0) {
        throw new Error("Format Email CC tidak valid (" + ccChk.invalid.join(', ') + "). Pisahkan beberapa email dengan koma.");
      }
      ccEmailsClean = ccChk.valid.join(', ');
    }

    const contacts = [];
    (Array.isArray(p.contacts) ? p.contacts : []).forEach(c => {
      const lokasi = ((c && c.lokasi) || '').toString().trim();
      if (!lokasi) return;

      const nama = ((c && c.nama) || '').toString().trim();
      const wa = ((c && c.wa) || '').toString().trim();
      const email = ((c && c.email) || '').toString().trim();
      const labelPic = nama ? ("'" + nama + "' (cabang " + lokasi + ")") : ("cabang " + lokasi);

      if (wa && !normalizeWaNumber_(wa)) {
        throw new Error("Nomor WhatsApp " + labelPic + " tidak valid. Gunakan format 08xxxxxxxxxx atau 628xxxxxxxxxx.");
      }
      if (email) {
        const chk = parseEmailList_(email);
        if (chk.invalid.length > 0 || chk.valid.length === 0) {
          throw new Error("Alamat Email " + labelPic + " tidak valid. Pisahkan beberapa email dengan koma.");
        }
      }
      if (!nama && !wa && !email) return;
      contacts.push({ lokasi: lokasi, nama: nama, wa: wa, email: email });
    });

    const serializedTemplates = JSON.stringify({
      waTemplate: waTemplate,
      armadaLineTemplate: armadaLineTemplate,
      emailSubject: emailSubject,
      emailBody: emailBody,
      ccEmails: ccEmailsClean
    });
    if (serializedTemplates.length > 8500) {
      throw new Error("Template pesan terlalu panjang (maks 8.500 karakter). Persingkat teks template.");
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    writeNotifContactsToSheet_(ss, contacts);
    PropertiesService.getScriptProperties().setProperty(NOTIF_SETTINGS_PROP_KEY_, serializedTemplates);

    const overview = buildNotifOverview_(ss, adminSession);
    overview.message = "Pengaturan template & " + contacts.length + " kontak koordinator (sheet Notif_Kontak) berhasil disimpan.";
    return overview;
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function sendServiceEmail(token, lokasi) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  try {
    const target = (lokasi || '').toString().trim().toUpperCase();
    if (!target) throw new Error("Cabang tujuan tidak valid.");

    const overview = buildNotifOverview_(SpreadsheetApp.getActiveSpreadsheet(), adminSession);
    const branch = overview.branches.find(b => b.lokasi.toUpperCase() === target);
    if (!branch) throw new Error("Cabang '" + lokasi + "' tidak ditemukan.");
    if (branch.jumlahTotal === 0 && (branch.docAlertsCount || 0) === 0) {
      throw new Error("Tidak ada armada yang perlu servis atau peringatan dokumen H-7 di cabang " + branch.lokasi + ".");
    }

    const emails = parseEmailList_(branch.contact.email);
    if (emails.valid.length === 0) throw new Error("Email koordinator cabang " + branch.lokasi + " belum diisi atau tidak valid.");

    const ccList = parseEmailList_((overview.settings && overview.settings.ccEmails) || '').valid
      .filter(e => emails.valid.indexOf(e) === -1);

    const totalRecipients = emails.valid.length + ccList.length;
    if (MailApp.getRemainingDailyQuota() < totalRecipients) {
      throw new Error("Kuota pengiriman email harian tidak mencukupi. Coba lagi besok.");
    }

    const mailPayload = {
      to: emails.valid.join(','),
      subject: branch.emailSubject,
      body: branch.emailBody,
      name: 'ArmadaKu - Monitoring Armada'
    };
    if (ccList.length > 0) mailPayload.cc = ccList.join(',');

    MailApp.sendEmail(mailPayload);

    return {
      success: true,
      message: "Email notifikasi cabang " + branch.lokasi + " terkirim ke " + emails.valid.join(', ') +
        (ccList.length > 0 ? (" (CC: " + ccList.join(', ') + ")") : "") + "."
    };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

function toggleMondayServiceTrigger(token, enable) {
  try {
    requireAuth_(token, 'ADMIN');
    const triggers = ScriptApp.getProjectTriggers();
    triggers.forEach(t => {
      if (t.getHandlerFunction() === 'runScheduledServiceNotif') {
        ScriptApp.deleteTrigger(t);
      }
    });

    if (enable) {
      ScriptApp.newTrigger('runScheduledServiceNotif')
        .timeBased()
        .onWeekDay(ScriptApp.WeekDay.MONDAY)
        .atHour(8)
        .inTimezone(Session.getScriptTimeZone())
        .create();
    }

    return {
      success: true,
      triggerStatus: getMondayTriggerStatus_(),
      message: enable
        ? "Jadwal otomatis setiap Senin pukul 08.00 WIB berhasil diaktifkan!"
        : "Jadwal otomatis Senin pagi telah dimatikan."
    };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function executeScheduledServiceNotifInternal_(bypassWeekGuard) {
  const props = PropertiesService.getScriptProperties();
  const tz = Session.getScriptTimeZone();
  const now = new Date();
  const weekKey = Utilities.formatDate(now, tz, "yyyy-'W'ww");

  if (!bypassWeekGuard && props.getProperty('NOTIF_AUTO_LAST_WEEK_KEY') === weekKey) {
    return { sentBranches: 0, skipped: 'Sudah terkirim minggu ini (' + weekKey + ')' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const systemUser = { role: 'ADMIN', lokasiAkses: 'ALL', namaLengkap: 'Sistem Otomatis ArmadaKu' };
  const overview = buildNotifOverview_(ss, systemUser);
  const globalCc = parseEmailList_((overview.settings && overview.settings.ccEmails) || '').valid;

  let sentCount = 0;
  const sentDetails = [];

  (overview.branches || []).forEach(branch => {
    const hasServiceDue = branch.jumlahTotal > 0;
    const hasDocDue = (branch.docAlertsCount || 0) > 0;
    if (!hasServiceDue && !hasDocDue) return;
    const toList = parseEmailList_(branch.contact && branch.contact.email).valid;
    if (toList.length === 0) return;

    const ccList = globalCc.filter(e => toList.indexOf(e) === -1);
    if (MailApp.getRemainingDailyQuota() < (toList.length + ccList.length)) return;

    const mailPayload = {
      to: toList.join(','),
      subject: branch.emailSubject,
      body: branch.emailBody,
      name: 'ArmadaKu - Pengingat Servis & Dokumen Otomatis'
    };
    if (ccList.length > 0) mailPayload.cc = ccList.join(',');

    MailApp.sendEmail(mailPayload);
    sentCount++;
    const parts = [];
    if (hasServiceDue) parts.push(branch.jumlahTotal + ' servis');
    if (hasDocDue) parts.push(branch.docAlertsCount + ' dok H-30');
    sentDetails.push(branch.lokasi + ' (' + parts.join(', ') + ')');
  });

  const stamp = Utilities.formatDate(now, tz, 'dd/MM/yyyy HH:mm') + ' WIB';
  const summaryText = sentCount > 0
    ? ('Terkirim ke ' + sentCount + ' cabang: ' + sentDetails.join(', '))
    : 'Tidak ada cabang dengan armada Segera/Terlambat Servis atau Dokumen H-7 (0 email dikirim)';

  props.setProperty('NOTIF_AUTO_LAST_WEEK_KEY', weekKey);
  props.setProperty('NOTIF_AUTO_LAST_SENT_AT', stamp);
  props.setProperty('NOTIF_AUTO_LAST_SUMMARY', summaryText);

  return { sentBranches: sentCount, summary: summaryText, timestamp: stamp };
}

function runScheduledServiceNotif() {
  return executeScheduledServiceNotifInternal_(false);
}

function testScheduledServiceNotifNow(token) {
  try {
    requireAuth_(token, 'ADMIN');
    const res = executeScheduledServiceNotifInternal_(true);
    return {
      success: true,
      triggerStatus: getMondayTriggerStatus_(),
      message: "Eksekusi jadwal selesai: " + res.summary
    };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

/**
 * Jalankan SEKALI dari editor Apps Script untuk memberi izin email & trigger.
 */
function authorizeMailAccess() {
  return "Izin email berhasil diverifikasi. Sisa kuota harian: " + MailApp.getRemainingDailyQuota();
}

/**
 * =========================================================
 * UPGRADE 3: PENGATURAN THRESHOLD SERVIS & ANALITIK ARMADA
 * =========================================================
 */
function getThresholdConfigRules(token) {
  try {
    requireAuth_(token, 'ADMIN');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const configSheet = ss.getSheetByName('Config');
    const cfgBundle = loadConfigBundle_(configSheet, true);

    const customRules = [];
    if (configSheet && configSheet.getLastRow() >= 2 && configSheet.getLastColumn() >= 5) {
      const grid = configSheet.getRange(2, 5, configSheet.getLastRow() - 1, Math.min(4, configSheet.getLastColumn() - 4)).getValues();
      grid.forEach(r => {
        const rawTarget = (r[0] || '').toString().trim();
        if (!rawTarget || rawTarget.toUpperCase() === 'DEFAULT') return;
        customRules.push({
          target: rawTarget,
          segeraKm: parseConfigNumber_(r[1], cfgBundle.notifRules.defaultRule.segeraKm),
          terlambatKm: parseConfigNumber_(r[2], cfgBundle.notifRules.defaultRule.terlambatKm),
          keterangan: (r[3] || '').toString().trim()
        });
      });
    }

    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    const vehicleTypesSet = new Set();
    const vehicleOptions = [];
    if (masterSheet && masterSheet.getLastRow() >= 2) {
      const mRows = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 3).getValues();
      mRows.forEach(r => {
        const np = (r[0] || '').toString().trim();
        const jn = (r[1] || '').toString().trim();
        const lk = (r[2] || '').toString().trim();
        if (jn) vehicleTypesSet.add(jn);
        if (np) vehicleOptions.push({ noPolisi: np, jenis: jn, lokasi: lk });
      });
    }

    return {
      success: true,
      defaultRule: cfgBundle.notifRules.defaultRule,
      customRules: customRules,
      vehicleTypes: Array.from(vehicleTypesSet).sort(),
      vehicleOptions: vehicleOptions
    };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function saveThresholdConfigRules(token, payload) {
  let adminSession = null;
  try {
    adminSession = requireAuth_(token, 'ADMIN');
  } catch (authErr) {
    return { success: false, authError: !!authErr.isAuthError, message: authErr.message };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return { success: false, message: "Server sedang sibuk. Silakan coba sesaat lagi." };
  }

  try {
    const p = payload || {};
    const defSegera = parseFloat(p.defaultRule && p.defaultRule.segeraKm);
    const defTerlambat = parseFloat(p.defaultRule && p.defaultRule.terlambatKm);

    if (isNaN(defSegera) || isNaN(defTerlambat)) {
      throw new Error("Batas KM Default harus berupa angka.");
    }
    if (defSegera < defTerlambat) {
      throw new Error("Batas Segera Servis (" + defSegera + " KM) tidak boleh lebih kecil dari Batas Terlambat (" + defTerlambat + " KM).");
    }

    const rowsToWrite = [
      ['DEFAULT', defSegera, defTerlambat, 'Batas standar semua armada (diatur via Web App)']
    ];

    const seenTargets = { 'DEFAULT': true };
    (Array.isArray(p.customRules) ? p.customRules : []).forEach(rule => {
      const targetRaw = ((rule && rule.target) || '').toString().trim().replace(/\s+/g, ' ');
      if (!targetRaw) return;
      const key = targetRaw.toUpperCase();
      if (seenTargets[key]) {
        throw new Error("Target aturan ganda: '" + targetRaw + "'. Pastikan tiap Jenis / No. Polisi hanya muncul 1 kali.");
      }
      seenTargets[key] = true;

      const sKm = parseFloat(rule.segeraKm);
      const tKm = parseFloat(rule.terlambatKm);
      if (isNaN(sKm) || isNaN(tKm)) {
        throw new Error("Batas KM untuk '" + targetRaw + "' harus berupa angka.");
      }
      if (sKm < tKm) {
        throw new Error("Batas Segera Servis untuk '" + targetRaw + "' tidak boleh lebih kecil dari Batas Terlambat.");
      }
      rowsToWrite.push([targetRaw, sKm, tKm, ((rule.keterangan || '') + '').trim()]);
    });

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const configSheet = ss.getSheetByName('Config');
    if (!configSheet) throw new Error("Sheet Config tidak ditemukan.");

    configSheet.getRange(1, 5, 1, 4)
      .setValues([['Target_Notif (DEFAULT / Jenis / No_Polisi)', 'Batas_Segera_Servis (KM)', 'Batas_Terlambat_Servis (KM)', 'Keterangan Pengaturan Notif']])
      .setFontWeight("bold")
      .setBackground("#1e40af")
      .setFontColor("#ffffff");

    const clearRows = Math.max(configSheet.getLastRow(), rowsToWrite.length + 5);
    configSheet.getRange(2, 5, clearRows, 4).clearContent();
    configSheet.getRange(2, 5, rowsToWrite.length, 4).setValues(rowsToWrite);

    invalidateConfigCache_();
    const recRes = recalculateVehiclesInternal_(ss, 'ALL', adminSession);

    return {
      success: true,
      message: "Aturan threshold servis disimpan & status seluruh armada diperbarui!",
      vehicles: recRes.freshDash.vehicles,
      stats: recRes.freshDash.stats,
      mogokList: recRes.freshDash.mogokList
    };
  } catch (error) {
    return { success: false, message: error.message };
  } finally {
    lock.releaseLock();
  }
}

function getFleetAnalyticsData(token, filters) {
  try {
    const sessionUser = requireAuth_(token, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
        const f = filters || {};
    const startYMD = toYMD_(f.startDate);
    const endYMD = toYMD_(f.endDate);
    
    // Penentuan filter cabang: Role USER otomatis dikunci ke cabang miliknya
    let filterCabang = (f.cabang || 'ALL').toString().trim();
    if (sessionUser.role !== 'ADMIN') {
      if (sessionUser.allowedLocations && sessionUser.allowedLocations.length === 1 && sessionUser.allowedLocations[0].toUpperCase() !== 'ALL') {
        filterCabang = sessionUser.allowedLocations[0];
      }
    }

    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    const vehicleMeta = {};
    if (masterSheet && masterSheet.getLastRow() >= 2) {
      const mRows = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 18).getValues();
      mRows.forEach(r => {
        const np = (r[0] || '').toString().trim();
        if (!np) return;
        vehicleMeta[np.toUpperCase()] = {
          noPolisi: np,
          jenis: (r[1] || '').toString().trim() || '-',
          lokasi: (r[2] || '').toString().trim() || '-',
          avgRasioMaster: parseFloat(r[7]) || 0
        };
      });
    }

    const isAllowedRow = (lokasi, nopolKey) => {
      const meta = vehicleMeta[nopolKey];
      const effLoc = (lokasi || (meta ? meta.lokasi : '') || '').toString().trim();
      if (!canAccessLocation_(sessionUser, effLoc)) return null;
      if (filterCabang !== 'ALL' && effLoc.toUpperCase() !== filterCabang.toUpperCase()) return null;
      return effLoc || 'Tanpa Cabang';
    };

    // 1. Kumpulkan Log_BBM (+ Arsip_BBM_* jika filter tanggal mencakup tahun lalu)
    const bbmSheets = [];
    const servisSheets = [];
    const currentYear = new Date().getFullYear();
    const startYear = startYMD ? parseInt(startYMD.substring(0, 4), 10) : currentYear;

    const mainBbm = ss.getSheetByName('Log_BBM');
    if (mainBbm && mainBbm.getLastRow() >= 2) bbmSheets.push(mainBbm);
    const mainServis = ensureLogServisSchema_(ss, false);
    if (mainServis && mainServis.getLastRow() >= 2) servisSheets.push(mainServis);

    if (startYear < currentYear) {
      ss.getSheets().forEach(sh => {
        const nm = sh.getName();
        if (sh.getLastRow() < 2) return;
        if (nm.indexOf('Arsip_BBM_') === 0) bbmSheets.push(sh);
        else if (nm.indexOf('Arsip_Servis_') === 0) servisSheets.push(sh);
      });
    }

    let totalKm = 0;
    let totalLiter = 0;
    let totalBbmTx = 0;
    const branchMap = {};
    const monthMap = {};
    const vehicleBbmStats = {};
    const allBbmRecords = [];

    const ensureBranch = (loc) => {
      if (!branchMap[loc]) {
        branchMap[loc] = { lokasi: loc, totalKm: 0, totalLiter: 0, txCount: 0, servisCount: 0, mogokCount: 0 };
      }
      return branchMap[loc];
    };

    bbmSheets.forEach(sh => {
      const cols = Math.min(Math.max(sh.getLastColumn(), 8), 9);
      const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
      rows.forEach(r => {
        const np = (r[2] || '').toString().trim();
        if (!np) return;
        const npKey = np.toUpperCase();
        const loc = isAllowedRow(r[3], npKey);
        if (!loc) return;

        const ymd = toYMD_(r[1]);
        if (startYMD && ymd && ymd < startYMD) return;
        if (endYMD && ymd && ymd > endYMD) return;

        const kmAwal = parseFloat(r[4]) || 0;
        const kmAkhir = parseFloat(r[5]) || 0;
        const liter = parseFloat(r[6]) || 0;
        const jarak = Math.max(0, kmAkhir - kmAwal);
        const rasio = (liter > 0 && jarak > 0) ? (jarak / liter) : (parseFloat(r[7]) || 0);

        totalKm += jarak;
        totalLiter += liter;
        totalBbmTx++;

        const bObj = ensureBranch(loc);
        bObj.totalKm += jarak;
        bObj.totalLiter += liter;
        bObj.txCount++;

        if (ymd && ymd.length >= 7) {
          const ym = ymd.substring(0, 7);
          if (!monthMap[ym]) monthMap[ym] = { ym: ym, totalKm: 0, totalLiter: 0, servisCount: 0 };
          monthMap[ym].totalKm += jarak;
          monthMap[ym].totalLiter += liter;
        }

        if (!vehicleBbmStats[npKey]) {
          const meta = vehicleMeta[npKey] || { noPolisi: np, jenis: '-', lokasi: loc, avgRasioMaster: 0 };
          vehicleBbmStats[npKey] = {
            noPolisi: meta.noPolisi,
            jenis: meta.jenis,
            lokasi: loc,
            totalKm: 0,
            totalLiter: 0,
            txCount: 0,
            avgRasioMaster: meta.avgRasioMaster
          };
        }
        vehicleBbmStats[npKey].totalKm += jarak;
        vehicleBbmStats[npKey].totalLiter += liter;
        vehicleBbmStats[npKey].txCount++;

        if (liter > 0 && jarak > 0) {
          allBbmRecords.push({
            tanggalYMD: ymd,
            tanggal: ymd ? formatYMDToDMY_(ymd) : '-',
            noPolisi: np,
            npKey: npKey,
            lokasi: loc,
            kmAwal: kmAwal,
            kmAkhir: kmAkhir,
            jarak: jarak,
            liter: liter,
            rasio: parseFloat(rasio.toFixed(2)),
            keterangan: (r[8] || '').toString().trim()
          });
        }
      });
    });

    // 2. Deteksi Anomali BBM (Drop >= 20% atau Lonjakan >= 50% dibanding baseline unit)
    const anomalies = [];
    allBbmRecords.forEach(rec => {
      const vStat = vehicleBbmStats[rec.npKey];
      const periodAvg = (vStat && vStat.totalLiter > 0 && vStat.totalKm > 0) ? (vStat.totalKm / vStat.totalLiter) : 0;
      const baseline = (vStat && vStat.avgRasioMaster > 0) ? vStat.avgRasioMaster : periodAvg;
      if (baseline <= 0) return;

      const diffPct = ((rec.rasio - baseline) / baseline) * 100;
      if (diffPct <= -20 || diffPct >= 50) {
        const expectedLiter = rec.jarak / baseline;
        const extraLiter = diffPct < 0 ? Math.max(0, rec.liter - expectedLiter) : 0;
        anomalies.push({
          tanggalYMD: rec.tanggalYMD,
          tanggal: rec.tanggal,
          noPolisi: rec.noPolisi,
          jenis: (vStat && vStat.jenis) || '-',
          lokasi: rec.lokasi,
          kmAwal: rec.kmAwal,
          kmAkhir: rec.kmAkhir,
          jarak: rec.jarak,
          liter: rec.liter,
          rasio: rec.rasio,
          baselineRasio: parseFloat(baseline.toFixed(2)),
          diffPct: parseFloat(diffPct.toFixed(1)),
          type: diffPct < 0 ? 'BOROS_DROP' : 'SPIKE_ODOMETER',
          extraLiter: parseFloat(extraLiter.toFixed(1)),
          keterangan: rec.keterangan
        });
      }
    });
    anomalies.sort((a, b) => (b.tanggalYMD || '').localeCompare(a.tanggalYMD || ''));

    // 3. Kumpulkan Log_Servis (Frekuensi Servis, Mogok, & Top Sparepart)
    let totalServisEvents = 0;
    let totalMogokEvents = 0;
    const seenServisEvent = {};
    const partFreqMap = {};
    const vehicleServisCount = {};

    servisSheets.forEach(sh => {
      const cols = Math.min(Math.max(sh.getLastColumn(), 9), 11);
      const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
      rows.forEach((r, idx) => {
        const np = (r[2] || '').toString().trim();
        if (!np) return;
        const npKey = np.toUpperCase();
        const loc = isAllowedRow(r[3], npKey);
        if (!loc) return;

        const ymd = toYMD_(r[1]);
        if (startYMD && ymd && ymd < startYMD) return;
        if (endYMD && ymd && ymd > endYMD) return;

        const idServis = (r[0] || '').toString().trim();
        const jenisPekerjaan = (r[5] || '').toString().trim();
        const katPart = (r[6] || '').toString().trim();
        const detPart = (r[7] || '').toString().trim();
        const evKey = idServis || (npKey + '|' + ymd + '|' + (r[4] || '') + '|' + jenisPekerjaan + '|' + idx);

        if (!seenServisEvent[evKey]) {
          seenServisEvent[evKey] = true;
          const bObj = ensureBranch(loc);
          if (jenisPekerjaan.toLowerCase() === 'mogok') {
            totalMogokEvents++;
            bObj.mogokCount++;
          } else {
            totalServisEvents++;
            bObj.servisCount++;
          }

          if (ymd && ymd.length >= 7) {
            const ym = ymd.substring(0, 7);
            if (!monthMap[ym]) monthMap[ym] = { ym: ym, totalKm: 0, totalLiter: 0, servisCount: 0 };
            monthMap[ym].servisCount++;
          }

          if (!vehicleServisCount[npKey]) {
            const meta = vehicleMeta[npKey] || { noPolisi: np, jenis: '-', lokasi: loc };
            vehicleServisCount[npKey] = { noPolisi: meta.noPolisi, jenis: meta.jenis, lokasi: loc, servisCount: 0, mogokCount: 0 };
          }
          if (jenisPekerjaan.toLowerCase() === 'mogok') vehicleServisCount[npKey].mogokCount++;
          else vehicleServisCount[npKey].servisCount++;
        }

        if (detPart && detPart !== '-') {
          const pKey = detPart.toUpperCase();
          if (!partFreqMap[pKey]) {
            partFreqMap[pKey] = { namaPart: detPart, kategori: katPart || '-', count: 0 };
          }
          partFreqMap[pKey].count++;
        }
      });
    });

    const branchBreakdown = Object.values(branchMap).map(b => ({
      lokasi: b.lokasi,
      totalKm: Math.round(b.totalKm),
      totalLiter: parseFloat(b.totalLiter.toFixed(1)),
      avgRasio: (b.totalLiter > 0 && b.totalKm > 0) ? parseFloat((b.totalKm / b.totalLiter).toFixed(2)) : 0,
      txCount: b.txCount,
      servisCount: b.servisCount,
      mogokCount: b.mogokCount
    })).sort((a, b) => b.totalLiter - a.totalLiter);

    const monthlyTrend = Object.values(monthMap)
      .sort((a, b) => a.ym.localeCompare(b.ym))
      .slice(-12)
      .map(m => ({
        ym: m.ym,
        totalKm: Math.round(m.totalKm),
        totalLiter: parseFloat(m.totalLiter.toFixed(1)),
        avgRasio: (m.totalLiter > 0 && m.totalKm > 0) ? parseFloat((m.totalKm / m.totalLiter).toFixed(2)) : 0,
        servisCount: m.servisCount
      }));

    const topVehiclesByLiter = Object.values(vehicleBbmStats)
      .map(v => ({
        noPolisi: v.noPolisi,
        jenis: v.jenis,
        lokasi: v.lokasi,
        totalKm: Math.round(v.totalKm),
        totalLiter: parseFloat(v.totalLiter.toFixed(1)),
        avgRasio: (v.totalLiter > 0 && v.totalKm > 0) ? parseFloat((v.totalKm / v.totalLiter).toFixed(2)) : 0,
        servisCount: (vehicleServisCount[v.noPolisi.toUpperCase()] || {}).servisCount || 0
      }))
      .sort((a, b) => b.totalLiter - a.totalLiter)
      .slice(0, 10);

    const topParts = Object.values(partFreqMap)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return {
      success: true,
      summary: {
        totalKm: Math.round(totalKm),
        totalLiter: parseFloat(totalLiter.toFixed(1)),
        avgRasio: (totalLiter > 0 && totalKm > 0) ? parseFloat((totalKm / totalLiter).toFixed(2)) : 0,
        totalBbmTx: totalBbmTx,
        totalServisEvents: totalServisEvents,
        totalMogokEvents: totalMogokEvents,
        anomalyCount: anomalies.length
      },
      branchBreakdown: branchBreakdown,
      monthlyTrend: monthlyTrend,
      anomalies: anomalies.slice(0, 50),
      topVehicles: topVehiclesByLiter,
      topParts: topParts
    };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}

function authorizeTriggerAccess() {
  const jumlah = ScriptApp.getProjectTriggers().length;
  return "Izin trigger berhasil. Jumlah trigger saat ini: " + jumlah + ". Sisa kuota email: " + MailApp.getRemainingDailyQuota();
}

/**
 * =========================================================
 * PANEL DETAIL KENDARAAN (VEHICLE 360° MODAL)
 * Mengembalikan tren 10 BBM terakhir, 5 servis & part terakhir,
 * daftar PR terkait, serta status mogok & dokumen STNK/KIR/Asuransi.
 * =========================================================
 */
function getVehicle360Detail(token, noPolisi) {
  try {
    const sessionUser = requireAuth_(token, null);
    const targetRaw = (noPolisi || '').toString().trim();
    if (!targetRaw) throw new Error("Nomor Polisi tidak valid.");
    const targetUpper = targetRaw.toUpperCase();

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const masterSheet = ss.getSheetByName('Master_Kendaraan');
    if (!masterSheet || masterSheet.getLastRow() < 2) {
      throw new Error("Data Master_Kendaraan kosong.");
    }

    const cfgBundle = loadConfigBundle_(ss.getSheetByName('Config'));
    const todayYMD = toYMD_(new Date());
    const mRows = masterSheet.getRange(2, 1, masterSheet.getLastRow() - 1, 18).getValues();
    let vRow = null;
    for (let i = 0; i < mRows.length; i++) {
      if ((mRows[i][0] || '').toString().trim().toUpperCase() === targetUpper) {
        vRow = mRows[i];
        break;
      }
    }
    if (!vRow) throw new Error("Armada '" + targetRaw + "' tidak ditemukan.");

    const exactNoPol = (vRow[0] || '').toString().trim();
    const jenis = (vRow[1] || '').toString().trim();
    const lokasi = (vRow[2] || '').toString().trim();
    if (!canAccessLocation_(sessionUser, lokasi)) {
      throw new Error("Akses ditolak untuk armada cabang " + (lokasi || '-') + ".");
    }

    const interval = parseFloat(vRow[3]) || 5000;
    const kmTerakhir = parseFloat(vRow[4]) || 0;
    const tglTerakhirYMD = toYMD_(vRow[5]);
    const sisaServis = (vRow[6] !== '' && vRow[6] !== null && !isNaN(parseFloat(vRow[6])))
      ? parseFloat(vRow[6])
      : interval;
    const totalKm = parseFloat(vRow[11]) || 0;
    const totalLiter = parseFloat(vRow[12]) || 0;
    const rasioKeseluruhan = (totalLiter > 0 && totalKm > 0)
      ? parseFloat((totalKm / totalLiter).toFixed(2))
      : (parseFloat(vRow[7]) || 0);
    const thresholds = getVehicleNotifThresholds_(cfgBundle.notifRules, exactNoPol, jenis);
    const status = getServiceStatus_(sisaServis, thresholds.segeraKm, thresholds.terlambatKm);
    const tglMogokYMD = toYMD_(vRow[9]);
    const ketMogok = (vRow[10] || '').toString().trim();
    const tglStnkYMD = toYMD_(vRow[15]);
    const tglKirYMD = toYMD_(vRow[16]);
    const tglAsuransiYMD = toYMD_(vRow[17]);
    const docAlerts = buildVehicleDocAlerts_(tglStnkYMD, tglKirYMD, tglAsuransiYMD, todayYMD);

    const vehicle = {
      noPolisi: exactNoPol,
      jenis: jenis || '-',
      lokasi: lokasi || '-',
      interval: interval,
      kmTerakhir: kmTerakhir,
      tglTerakhir: tglTerakhirYMD ? formatYMDToDMY_(tglTerakhirYMD) : '-',
      sisaServis: sisaServis,
      totalKm: totalKm,
      totalLiter: totalLiter,
      rasioKeseluruhan: rasioKeseluruhan,
      status: status,
      totalTelatServis: Math.max(0, parseInt(vRow[13], 10) || 0),
      tglTelatTerakhir: toYMD_(vRow[14]) ? formatYMDToDMY_(toYMD_(vRow[14])) : '',
      isMogok: (tglMogokYMD !== '' || ketMogok !== ''),
      tglMogok: tglMogokYMD ? formatYMDToDMY_(tglMogokYMD) : '',
      ketMogok: ketMogok,
      tglPajakStnkYMD: tglStnkYMD,
      tglPajakStnk: tglStnkYMD ? formatYMDToDMY_(tglStnkYMD) : '',
      tglKirYMD: tglKirYMD,
      tglKir: tglKirYMD ? formatYMDToDMY_(tglKirYMD) : '',
      tglAsuransiYMD: tglAsuransiYMD,
      tglAsuransi: tglAsuransiYMD ? formatYMDToDMY_(tglAsuransiYMD) : '',
      docAlerts: docAlerts
    };

    const arsipBbm = [];
    const arsipServis = [];
    const arsipPR = [];
    ss.getSheets().forEach(sh => {
      const nm = sh.getName();
      if (sh.getLastRow() < 2) return;
      if (nm.indexOf('Arsip_BBM_') === 0) arsipBbm.push(sh);
      else if (nm.indexOf('Arsip_Servis_') === 0) arsipServis.push(sh);
      else if (nm.indexOf('Arsip_PR_') === 0) arsipPR.push(sh);
    });
    arsipBbm.sort((a, b) => b.getName().localeCompare(a.getName()));
    arsipServis.sort((a, b) => b.getName().localeCompare(a.getName()));
    arsipPR.sort((a, b) => b.getName().localeCompare(a.getName()));

    // 1. 10 pengisian BBM terakhir
    const bbmMatches = [];
    const collectBbm = (sh) => {
      if (!sh || sh.getLastRow() < 2) return;
      const cols = Math.min(Math.max(sh.getLastColumn(), 8), 9);
      const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if ((r[2] || '').toString().trim().toUpperCase() !== targetUpper) continue;
        const ymd = toYMD_(r[1]);
        const kmAwal = parseFloat(r[4]) || 0;
        const kmAkhir = parseFloat(r[5]) || 0;
        const liter = parseFloat(r[6]) || 0;
        const jarak = Math.max(0, kmAkhir - kmAwal);
        const rasio = (liter > 0 && jarak > 0) ? parseFloat((jarak / liter).toFixed(2)) : (parseFloat(r[7]) || 0);
        bbmMatches.push({
          tanggalYMD: ymd,
          tanggal: ymd ? formatYMDToDMY_(ymd) : '-',
          kmAwal: kmAwal,
          kmAkhir: kmAkhir,
          jarak: jarak,
          liter: liter,
          rasio: rasio,
          keterangan: (r[8] || '').toString().trim(),
          seq: i
        });
      }
    };
    collectBbm(ss.getSheetByName('Log_BBM'));
    if (bbmMatches.length < 10) {
      for (let s = 0; s < arsipBbm.length && bbmMatches.length < 10; s++) {
        collectBbm(arsipBbm[s]);
      }
    }
    bbmMatches.sort((a, b) => {
      const cmp = (a.tanggalYMD || '').localeCompare(b.tanggalYMD || '');
      if (cmp !== 0) return cmp;
      if (a.kmAkhir !== b.kmAkhir) return a.kmAkhir - b.kmAkhir;
      return a.seq - b.seq;
    });
    const bbmTrend = bbmMatches.slice(-10);

    // 2. 5 servis & part terakhir
    const servisEventMap = {};
    const collectServis = (sh, prefixTag) => {
      if (!sh || sh.getLastRow() < 2) return;
      const cols = Math.min(Math.max(sh.getLastColumn(), 9), 11);
      const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if ((r[2] || '').toString().trim().toUpperCase() !== targetUpper) continue;
        const ymd = toYMD_(r[1]);
        const kmServis = parseFloat(r[4]) || 0;
        const jenisPekerjaan = (r[5] || '').toString().trim() || '-';
        const idServis = (r[0] || '').toString().trim();
        const evKey = idServis || (prefixTag + '|' + ymd + '|' + kmServis + '|' + jenisPekerjaan);
        if (!servisEventMap[evKey]) {
          servisEventMap[evKey] = {
            idServis: idServis || evKey,
            tanggalYMD: ymd,
            tanggal: ymd ? formatYMDToDMY_(ymd) : '-',
            kmServis: kmServis,
            jenisPekerjaan: jenisPekerjaan,
            statusServis: (r[9] || '').toString().trim() || '-',
            selisihTelatKm: parseFloat(r[10]) || 0,
            keterangan: (r[8] || '').toString().trim(),
            parts: []
          };
        }
        const detPart = (r[7] || '').toString().trim();
        const katPart = (r[6] || '').toString().trim();
        if (detPart && detPart !== '-') {
          servisEventMap[evKey].parts.push({
            category: katPart && katPart !== '-' ? katPart : 'Part',
            name: detPart
          });
        }
      }
    };
    collectServis(ensureLogServisSchema_(ss, false), 'LOG');
    if (Object.keys(servisEventMap).length < 5) {
      for (let s = 0; s < arsipServis.length && Object.keys(servisEventMap).length < 5; s++) {
        collectServis(arsipServis[s], 'ARS' + s);
      }
    }
    const servisHistory = Object.values(servisEventMap)
      .sort((a, b) => {
        const cmp = (b.tanggalYMD || '').localeCompare(a.tanggalYMD || '');
        if (cmp !== 0) return cmp;
        return b.kmServis - a.kmServis;
      })
      .slice(0, 5);

    // 3. Daftar PR terkait
    const prMatches = [];
    const collectPR = (sh) => {
      if (!sh || sh.getLastRow() < 2) return;
      const cols = Math.min(Math.max(sh.getLastColumn(), 9), 11);
      const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if ((r[4] || '').toString().trim().toUpperCase() !== targetUpper) continue;
        let items = [];
        let purpose = (r[6] || '').toString().trim();
        if (r[7]) {
          try {
            const pObj = JSON.parse(r[7]);
            items = Array.isArray(pObj) ? pObj : (pObj.items || []);
            if (pObj && !Array.isArray(pObj) && pObj.purpose) purpose = pObj.purpose;
          } catch (e) {}
        }
        let rawStatus = (r[8] || '').toString().trim();
        if (rawStatus === 'Diajukan') rawStatus = 'Menunggu Approval';
        const ymd = toYMD_(r[1]);
        prMatches.push({
          noPR: (r[0] || '').toString().trim(),
          tanggalYMD: ymd,
          tanggal: ymd ? formatYMDToDMY_(ymd) : '-',
          requestor: (r[2] || '').toString().trim() || '-',
          kategori: (r[5] || '').toString().trim() || '-',
          status: rawStatus || '-',
          purpose: purpose,
          itemsCount: items.length,
          itemsSummary: items.map(it => it.nama + ' (' + it.qty + ' ' + it.satuan + ')').join(', ')
        });
      }
    };
    collectPR(ensureLogPRSchema_(ss, false));
    for (let s = 0; s < arsipPR.length && prMatches.length < 15; s++) {
      collectPR(arsipPR[s]);
    }
    prMatches.sort((a, b) => {
      const cmp = (b.tanggalYMD || '').localeCompare(a.tanggalYMD || '');
      if (cmp !== 0) return cmp;
      return (b.noPR || '').localeCompare(a.noPR || '');
    });

    return {
      success: true,
      vehicle: vehicle,
      bbmTrend: bbmTrend,
      servisHistory: servisHistory,
      prList: prMatches.slice(0, 15)
    };
  } catch (error) {
    return { success: false, authError: !!error.isAuthError, message: error.message };
  }
}
