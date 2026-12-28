/**
 * MyCloudOffice × LINE 工作收件橋接（Google Apps Script - 取後即焚版）
 *
 * 請使用「工作專用 Google 帳號」建立一份空白 Google 試算表，
 * 點選「擴充功能 → Apps Script」，將本檔案完整貼上並部署為「網頁應用程式」。
 *
 * 安全設計：
 * 1. 只接收你本人 LINE ID 轉傳的訊息（可傳「/綁定 你的暗號」自動鎖定）。
 * 2. MyCloudOffice 拉取並確認寫入本機後，會呼叫 ack 將雲端暫存徹底刪除（取後即焚）。
 * 3. 本腳本只處理你主動轉傳的單則訊息，絕不會讀取你的私人聊天室。
 */

// ==================== 必填設定區 ====================
const LINE_CHANNEL_ACCESS_TOKEN = ''; // 貼上 LINE Developers 的 Channel access token (long-lived)
const SECRET_TOKEN = '請改成你自己的專屬暗號'; // 自訂英數字暗號（與 MyCloudOffice 設定頁填相同內容）
const ALLOWED_LINE_USER_ID = ''; // 可留空！部署後在 LINE 傳「/綁定 你的暗號」即會自動鎖定本人 ID

// ==================== 預設名稱（不需修改） ====================
const QUEUE_SHEET_NAME = 'InboxQueue';
const TEMP_IMAGE_FOLDER_NAME = 'MCO_Temp_Images';
const LOCKED_USER_PROP_KEY = 'LOCKED_LINE_USER_ID';
const TEMP_PUSH_FILES_PROP_KEY = 'TEMP_PUSH_FILES';
const PUSH_IMAGE_TTL_MS = 30 * 60 * 1000; // 30 分鐘後自動刪除雲端暫存推播圖
const PUSH_IMAGE_PREFIX = 'mco_push_';
const CLOUD_SYNC_FOLDER_NAME = 'MCO_Cloud_Sync';
const CLOUD_SYNC_FILE_NAME = 'state_sync.json';
const CLOUD_SYNC_FILE_ID_PROP = 'CLOUD_SYNC_FILE_ID';
const CLOUD_SYNC_REV_PROP = 'CLOUD_SYNC_REV';
const CLOUD_SYNC_UPDATED_PROP = 'CLOUD_SYNC_UPDATED_AT';
const MAX_CLOUD_STATE_CHARS = 10000000;
const WORKLOG_FOLDER_NAMES = ['mco', 'MCO', 'Mco'];
const WORKLOG_FILE_ID_PROP = 'MCO_WORKLOG_FILE_ID';
const MAX_WORKLOG_CHARS = 120000;
const HEADERS = ['id', 'receivedAt', 'type', 'priority', 'text', 'imageDataUrl', 'driveFileId'];
const MAX_CELL_DATAURL_LEN = 44000; // Google Sheets 單格上限 50,000 字元，留安全緩衝
const MAX_IMAGE_BYTES = 1500000;    // 單張暫存圖片上限約 1.5 MB
const MAX_PUSH_TEXT_LEN = 4500;     // LINE 單則推播文字安全上限

/* ==================== 工具函式 ==================== */
function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateQueueSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(QUEUE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(QUEUE_SHEET_NAME);
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  return sheet;
}

function getOrCreateTempFolder() {
  const folders = DriveApp.getFoldersByName(TEMP_IMAGE_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(TEMP_IMAGE_FOLDER_NAME);
}

/* ==================== V2.8 Private Cloud Sync Snapshot ==================== */
function getOrCreateCloudSyncFolder() {
  const folders = DriveApp.getFoldersByName(CLOUD_SYNC_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(CLOUD_SYNC_FOLDER_NAME);
}

function findCloudSyncFile() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(CLOUD_SYNC_FILE_ID_PROP);
  if (savedId) {
    try {
      const f = DriveApp.getFileById(String(savedId));
      if (f && !f.isTrashed()) return f;
    } catch (err) {
      // Fall through to folder lookup
    }
  }
  try {
    const folders = DriveApp.getFoldersByName(CLOUD_SYNC_FOLDER_NAME);
    if (folders.hasNext()) {
      const files = folders.next().getFilesByName(CLOUD_SYNC_FILE_NAME);
      if (files.hasNext()) {
        const f = files.next();
        if (f && !f.isTrashed()) {
          props.setProperty(CLOUD_SYNC_FILE_ID_PROP, f.getId());
          return f;
        }
      }
    }
  } catch (err) {
    // Ignore lookup failure
  }
  return null;
}

function readCloudSyncSnapshot() {
  const props = PropertiesService.getScriptProperties();
  const file = findCloudSyncFile();
  if (!file) {
    return { exists: false, rev: 0, updatedAt: '', state: null };
  }
  try {
    const raw = file.getBlob().getDataAsString('UTF-8');
    if (!raw || !raw.trim()) {
      return { exists: false, rev: 0, updatedAt: '', state: null };
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.state && typeof parsed.state === 'object') {
      const rev = Number(parsed.rev || props.getProperty(CLOUD_SYNC_REV_PROP) || 1);
      const updatedAt = String(parsed.updatedAt || props.getProperty(CLOUD_SYNC_UPDATED_PROP) || '');
      const cleanState = JSON.parse(JSON.stringify(parsed.state));
      delete cleanState.settings;
      return { exists: true, rev: rev, updatedAt: updatedAt, state: cleanState };
    }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tasks)) {
      const revFallback = Number(props.getProperty(CLOUD_SYNC_REV_PROP) || 1);
      const cleanRaw = JSON.parse(JSON.stringify(parsed));
      delete cleanRaw.settings;
      return {
        exists: true,
        rev: revFallback,
        updatedAt: String(cleanRaw.updatedAt || ''),
        state: cleanRaw
      };
    }
    return { exists: false, rev: 0, updatedAt: '', state: null };
  } catch (err) {
    return { exists: false, rev: 0, updatedAt: '', state: null, parseError: String(err && err.message || err) };
  }
}

function writeCloudSyncSnapshot(rawState, baseRev) {
  if (!rawState || typeof rawState !== 'object' || !Array.isArray(rawState.tasks)) {
    return { ok: false, error: 'invalid_state' };
  }
  let safeState;
  try {
    safeState = JSON.parse(JSON.stringify(rawState));
  } catch (err) {
    return { ok: false, error: 'invalid_state' };
  }
  // Server-side safeguard: never persist device settings/secrets in cloud snapshot
  delete safeState.settings;

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const current = readCloudSyncSnapshot();
    const currentRev = current.exists ? Number(current.rev || 0) : 0;
    const expectedRev = Number(baseRev || 0);
    if (currentRev > 0 && expectedRev !== currentRev) {
      return {
        ok: true,
        conflict: true,
        rev: currentRev,
        updatedAt: current.updatedAt || '',
        state: current.state
      };
    }

    const newRev = currentRev + 1;
    const nowIso = new Date().toISOString();
    safeState.updatedAt = safeState.updatedAt || nowIso;
    const payload = JSON.stringify({
      rev: newRev,
      updatedAt: nowIso,
      state: safeState
    });
    if (payload.length > MAX_CLOUD_STATE_CHARS) {
      return { ok: false, error: 'payload_too_large' };
    }

    let file = findCloudSyncFile();
    if (file) {
      file.setContent(payload);
    } else {
      const folder = getOrCreateCloudSyncFolder();
      file = folder.createFile(CLOUD_SYNC_FILE_NAME, payload, MimeType.PLAIN_TEXT);
      try {
        file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      } catch (shareErr) {
        // Default newly created Drive file is already private
      }
    }

    const props = PropertiesService.getScriptProperties();
    props.setProperty(CLOUD_SYNC_FILE_ID_PROP, file.getId());
    props.setProperty(CLOUD_SYNC_REV_PROP, String(newRev));
    props.setProperty(CLOUD_SYNC_UPDATED_PROP, nowIso);

    return {
      ok: true,
      conflict: false,
      rev: newRev,
      updatedAt: nowIso
    };
  } catch (err) {
    return {
      ok: false,
      error: 'cloud_write_failed',
      detail: String(err && err.message || err).slice(0, 160)
    };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/* ==================== V2.16 Auto-Sync mco/work log ==================== */
function normalizeWorkLogFileName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\.(txt|md|doc|docx|rtf)$/i, '')
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findWorkLogFile() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(WORKLOG_FILE_ID_PROP);
  if (savedId) {
    try {
      const cached = DriveApp.getFileById(String(savedId));
      if (cached && !cached.isTrashed()) return cached;
    } catch (err) {
      // Fall through to folder search
    }
  }

  const wantedNames = ['work log', 'worklog', 'daily log', 'dailylog'];
  for (let i = 0; i < WORKLOG_FOLDER_NAMES.length; i++) {
    try {
      const folders = DriveApp.getFoldersByName(WORKLOG_FOLDER_NAMES[i]);
      while (folders.hasNext()) {
        const folder = folders.next();
        if (folder.isTrashed && folder.isTrashed()) continue;
        const files = folder.getFiles();
        let fallbackMatch = null;
        while (files.hasNext()) {
          const f = files.next();
          if (f.isTrashed && f.isTrashed()) continue;
          const norm = normalizeWorkLogFileName(f.getName());
          if (wantedNames.indexOf(norm) !== -1) {
            props.setProperty(WORKLOG_FILE_ID_PROP, f.getId());
            return f;
          }
          if (!fallbackMatch && (norm.indexOf('work log') !== -1 || norm.indexOf('worklog') !== -1)) {
            fallbackMatch = f;
          }
        }
        if (fallbackMatch) {
          props.setProperty(WORKLOG_FILE_ID_PROP, fallbackMatch.getId());
          return fallbackMatch;
        }
      }
    } catch (err) {
      // Ignore folder search errors
    }
  }

  const directNames = ['work log', 'work log.txt', 'Work Log', 'work_log.txt', 'work log.md'];
  for (let j = 0; j < directNames.length; j++) {
    try {
      const it = DriveApp.getFilesByName(directNames[j]);
      while (it.hasNext()) {
        const f = it.next();
        if (f && !(f.isTrashed && f.isTrashed())) {
          props.setProperty(WORKLOG_FILE_ID_PROP, f.getId());
          return f;
        }
      }
    } catch (err) {
      // Continue
    }
  }
  return null;
}

function readWorkLogSnapshot(sinceIso) {
  let file = null;
  try {
    file = findWorkLogFile();
  } catch (err) {
    return { ok: false, error: 'worklog_lookup_failed', detail: String(err && err.message || err).slice(0, 160) };
  }
  if (!file) {
    return { ok: true, found: false, changed: false, updatedAt: '', fileName: '', text: '' };
  }

  let updatedAt = '';
  try {
    updatedAt = file.getLastUpdated().toISOString();
  } catch (err) {
    updatedAt = new Date().toISOString();
  }
  const fileName = file.getName() || 'work log';
  if (sinceIso && updatedAt && updatedAt <= sinceIso) {
    return { ok: true, found: true, changed: false, updatedAt: updatedAt, fileName: fileName, text: '' };
  }

  let text = '';
  try {
    const mime = String(file.getMimeType() || '');
    if (mime === MimeType.GOOGLE_DOCS || mime === 'application/vnd.google-apps.document') {
      const exportUrl = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(file.getId()) + '/export?mimeType=text%2Fplain';
      const res = UrlFetchApp.fetch(exportUrl, {
        method: 'get',
        headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
        muteHttpExceptions: true
      });
      if (res.getResponseCode() !== 200) {
        return {
          ok: false,
          error: 'worklog_export_failed',
          detail: 'Google 文件匯出失敗（HTTP ' + res.getResponseCode() + '）'
        };
      }
      text = res.getContentText('UTF-8');
    } else {
      text = file.getBlob().getDataAsString('UTF-8');
    }
  } catch (err) {
    return { ok: false, error: 'worklog_read_failed', detail: String(err && err.message || err).slice(0, 160) };
  }

  text = String(text || '').replace(/^\uFEFF/, '');
  if (text.length > MAX_WORKLOG_CHARS) {
    text = text.slice(text.length - MAX_WORKLOG_CHARS);
  }
  return {
    ok: true,
    found: true,
    changed: true,
    updatedAt: updatedAt,
    fileName: fileName,
    text: text
  };
}

function getAllowedUserId() {
  if (ALLOWED_LINE_USER_ID && ALLOWED_LINE_USER_ID.trim()) {
    return ALLOWED_LINE_USER_ID.trim();
  }
  return PropertiesService.getScriptProperties().getProperty(LOCKED_USER_PROP_KEY) || '';
}

function getPendingCount(sheet) {
  const lastRow = sheet.getLastRow();
  return lastRow > 1 ? lastRow - 1 : 0;
}

function genItemId() {
  return 'line_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

function trashDriveFileSafe(fileId) {
  if (!fileId) return;
  try {
    const file = DriveApp.getFileById(String(fileId));
    try {
      file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    } catch (shareErr) {
      // 權限撤銷失敗不阻擋丟入垃圾桶
    }
    file.setTrashed(true);
  } catch (err) {
    // 檔案可能已被手動刪除，略過即可
  }
}

function readTempPushFiles() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(TEMP_PUSH_FILES_PROP_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (err) {
    return [];
  }
}

function writeTempPushFiles(list) {
  try {
    const props = PropertiesService.getScriptProperties();
    if (!Array.isArray(list) || list.length === 0) {
      props.deleteProperty(TEMP_PUSH_FILES_PROP_KEY);
    } else {
      props.setProperty(TEMP_PUSH_FILES_PROP_KEY, JSON.stringify(list));
    }
  } catch (err) {
    // 忽略屬性寫入例外，避免影響主流程
  }
}

function registerTempPushFile(fileId) {
  if (!fileId) return;
  const list = readTempPushFiles();
  list.push({
    id: String(fileId),
    expiresAt: Date.now() + PUSH_IMAGE_TTL_MS
  });
  writeTempPushFiles(list);
}

function schedulePushImageCleanup() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const exists = triggers.some(function (t) {
      return t.getHandlerFunction && t.getHandlerFunction() === 'cleanupExpiredPushFiles';
    });
    if (!exists) {
      ScriptApp.newTrigger('cleanupExpiredPushFiles')
        .timeBased()
        .after(PUSH_IMAGE_TTL_MS + 60000)
        .create();
    }
  } catch (err) {
    // 若尚未授權觸發條件，仍會由 MyCloudOffice 輪詢 ping 與下次 push 順便清理
  }
}

function cleanupExpiredPushFiles() {
  let lock = null;
  let hasLock = false;
  try {
    lock = LockService.getScriptLock();
    hasLock = lock.tryLock(5000);
    if (!hasLock) return;

    const now = Date.now();
    const list = readTempPushFiles();
    const remaining = [];
    const handledIds = {};

    list.forEach(function (entry) {
      if (!entry || !entry.id) return;
      const fid = String(entry.id);
      if (now >= Number(entry.expiresAt || 0)) {
        trashDriveFileSafe(fid);
        handledIds[fid] = true;
      } else {
        remaining.push({ id: fid, expiresAt: Number(entry.expiresAt) });
      }
    });

    // 額外掃描暫存資料夾，清除可能遺漏超過 TTL+5 分鐘的孤兒推播圖
    try {
      const folders = DriveApp.getFoldersByName(TEMP_IMAGE_FOLDER_NAME);
      if (folders.hasNext()) {
        const folder = folders.next();
        const files = folder.getFiles();
        const orphanCutoff = now - (PUSH_IMAGE_TTL_MS + 5 * 60 * 1000);
        while (files.hasNext()) {
          const f = files.next();
          const name = f.getName() || '';
          const fid = f.getId();
          if (name.indexOf(PUSH_IMAGE_PREFIX) === 0 && !handledIds[fid]) {
            const created = f.getDateCreated ? f.getDateCreated().getTime() : 0;
            if (created > 0 && created < orphanCutoff) {
              trashDriveFileSafe(fid);
            }
          }
        }
      }
    } catch (scanErr) {
      // 掃描失敗不影響主流程
    }

    writeTempPushFiles(remaining);

    // 重新整理一次性清理觸發器
    try {
      const triggers = ScriptApp.getProjectTriggers();
      triggers.forEach(function (t) {
        if (t.getHandlerFunction && t.getHandlerFunction() === 'cleanupExpiredPushFiles') {
          ScriptApp.deleteTrigger(t);
        }
      });
      if (remaining.length > 0) {
        let earliest = remaining[0].expiresAt;
        for (let i = 1; i < remaining.length; i++) {
          if (remaining[i].expiresAt < earliest) earliest = remaining[i].expiresAt;
        }
        const delayMs = Math.max(60000, earliest - now + 60000);
        ScriptApp.newTrigger('cleanupExpiredPushFiles')
          .timeBased()
          .after(delayMs)
          .create();
      }
    } catch (trigErr) {
      // 無觸發器權限時交由輪詢清理
    }
  } finally {
    if (hasLock && lock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function clearAllTempPushFiles() {
  const list = readTempPushFiles();
  list.forEach(function (entry) {
    if (entry && entry.id) trashDriveFileSafe(entry.id);
  });
  writeTempPushFiles([]);
}

function probePublicImageUrl(url) {
  try {
    const res = UrlFetchApp.fetch(url, {
      method: 'get',
      followRedirects: true,
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return false;
    const headers = res.getHeaders() || {};
    const ct = String(headers['Content-Type'] || headers['content-type'] || '').toLowerCase();
    return ct.indexOf('image/') === 0;
  } catch (err) {
    return false;
  }
}

function resolvePublicDriveImageUrls(fileId) {
  const candidates = [
    {
      originalContentUrl: 'https://lh3.googleusercontent.com/d/' + fileId + '=w1400',
      previewImageUrl: 'https://lh3.googleusercontent.com/d/' + fileId + '=w480'
    },
    {
      originalContentUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1400',
      previewImageUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w480'
    },
    {
      originalContentUrl: 'https://drive.usercontent.google.com/download?id=' + fileId + '&export=view',
      previewImageUrl: 'https://drive.usercontent.google.com/download?id=' + fileId + '&export=view'
    }
  ];

  // 等待 Google Drive 公開權限生效並實測匿名可讀取的圖片網址
  Utilities.sleep(500);
  for (let i = 0; i < candidates.length; i++) {
    if (probePublicImageUrl(candidates[i].originalContentUrl)) {
      return candidates[i];
    }
    if (i === 0) {
      Utilities.sleep(1000);
    }
  }
  return candidates[0];
}

function createTempPushImage(imageDataUrl) {
  const raw = String(imageDataUrl || '').trim();
  const match = raw.match(/^data:(image\/(?:jpeg|jpg|png));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return { ok: false, error: 'invalid_image' };
  }
  const rawMime = match[1].toLowerCase();
  const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = mime === 'image/png' ? 'png' : 'jpg';
  const cleanB64 = match[2].replace(/\s+/g, '');

  let bytes;
  try {
    bytes = Utilities.base64Decode(cleanB64);
  } catch (err) {
    return { ok: false, error: 'invalid_image' };
  }
  if (!bytes || bytes.length === 0) {
    return { ok: false, error: 'invalid_image' };
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'image_too_large' };
  }

  let file = null;
  try {
    const folder = getOrCreateTempFolder();
    const fileName = PUSH_IMAGE_PREFIX + Date.now() + '_' + Utilities.getUuid().slice(0, 8) + '.' + ext;
    const blob = Utilities.newBlob(bytes, mime, fileName);
    file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    if (file) trashDriveFileSafe(file.getId());
    return { ok: false, error: 'drive_share_failed', detail: String(err && err.message || err).slice(0, 160) };
  }

  const fileId = file.getId();
  const urls = resolvePublicDriveImageUrls(fileId);
  return {
    ok: true,
    fileId: fileId,
    originalContentUrl: urls.originalContentUrl,
    previewImageUrl: urls.previewImageUrl
  };
}

function replyLineMessage(replyToken, text) {
  if (!replyToken || !LINE_CHANNEL_ACCESS_TOKEN) return;
  try {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + LINE_CHANNEL_ACCESS_TOKEN
      },
      payload: JSON.stringify({
        replyToken: replyToken,
        messages: [{ type: 'text', text: String(text || '') }]
      }),
      muteHttpExceptions: true
    });
  } catch (err) {
    // 避免回覆失敗影響 webhook 回傳 200
  }
}

function pushLineMessage(toUserId, text, imageDataUrl) {
  if (!LINE_CHANNEL_ACCESS_TOKEN || !LINE_CHANNEL_ACCESS_TOKEN.trim()) {
    return { ok: false, error: 'missing_channel_token' };
  }
  if (!toUserId) {
    return { ok: false, error: 'not_bound' };
  }
  const cleanText = String(text || '').trim();
  const cleanImage = String(imageDataUrl || '').trim();
  if (!cleanText && !cleanImage) {
    return { ok: false, error: 'empty_text' };
  }

  const messages = [];
  if (cleanText) {
    const safeText = cleanText.length > MAX_PUSH_TEXT_LEN
      ? cleanText.slice(0, MAX_PUSH_TEXT_LEN - 1) + '…'
      : cleanText;
    messages.push({ type: 'text', text: safeText });
  }

  let tempFileId = '';
  if (cleanImage) {
    const imgRes = createTempPushImage(cleanImage);
    if (!imgRes.ok) {
      return imgRes;
    }
    tempFileId = imgRes.fileId;
    messages.push({
      type: 'image',
      originalContentUrl: imgRes.originalContentUrl,
      previewImageUrl: imgRes.previewImageUrl
    });
  }

  try {
    const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + LINE_CHANNEL_ACCESS_TOKEN
      },
      payload: JSON.stringify({
        to: String(toUserId),
        messages: messages
      }),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code === 200) {
      if (tempFileId) {
        registerTempPushFile(tempFileId);
        schedulePushImageCleanup();
      }
      return {
        ok: true,
        pushed: true,
        hasImage: Boolean(tempFileId),
        expiresMinutes: tempFileId ? 30 : 0
      };
    }
    if (tempFileId) trashDriveFileSafe(tempFileId);
    if (code === 429) {
      return { ok: false, error: 'quota_exceeded', status: 429 };
    }
    return {
      ok: false,
      error: 'line_api_error',
      status: code,
      detail: String(res.getContentText() || '').slice(0, 200)
    };
  } catch (err) {
    if (tempFileId) trashDriveFileSafe(tempFileId);
    return { ok: false, error: 'line_api_error', detail: String(err && err.message || err) };
  }
}

function fetchLineImage(messageId) {
  if (!messageId || !LINE_CHANNEL_ACCESS_TOKEN) {
    return { imageDataUrl: '', driveFileId: '', note: '' };
  }
  try {
    const res = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/message/' + encodeURIComponent(messageId) + '/content', {
      method: 'get',
      headers: {
        Authorization: 'Bearer ' + LINE_CHANNEL_ACCESS_TOKEN
      },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) {
      return { imageDataUrl: '', driveFileId: '', note: '（圖片下載失敗，HTTP ' + res.getResponseCode() + '）' };
    }
    const blob = res.getBlob();
    const bytes = blob.getBytes();
    if (bytes.length > MAX_IMAGE_BYTES) {
      return { imageDataUrl: '', driveFileId: '', note: '（圖片超過 1.5MB，建議截圖或壓縮後重傳）' };
    }
    const mime = blob.getContentType() || 'image/jpeg';
    const b64 = Utilities.base64Encode(bytes);
    const dataUrl = 'data:' + mime + ';base64,' + b64;
    if (dataUrl.length <= MAX_CELL_DATAURL_LEN) {
      return { imageDataUrl: dataUrl, driveFileId: '', note: '' };
    }
    const folder = getOrCreateTempFolder();
    const fileName = 'mco_' + Date.now() + '.jpg';
    const file = folder.createFile(blob.setName(fileName));
    return { imageDataUrl: '', driveFileId: file.getId(), note: '' };
  } catch (err) {
    return { imageDataUrl: '', driveFileId: '', note: '（圖片處理失敗）' };
  }
}

/* ==================== LINE Webhook (POST) ==================== */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOutput({ ok: true });
    }
    const body = JSON.parse(e.postData.contents);

    // 支援 MyCloudOffice 主動推播文字或截圖到已綁定的本人 LINE
    // （純文字不寫入試算表；截圖暫存雲端 30 分鐘後自動撤銷權限並刪除）
    if (body && body.action === 'push') {
      const token = String(body.token || '');
      if (!SECRET_TOKEN || token !== SECRET_TOKEN) {
        return jsonOutput({ ok: false, error: 'unauthorized' });
      }
      try { cleanupExpiredPushFiles(); } catch (cleanErr) {}
      return jsonOutput(pushLineMessage(getAllowedUserId(), body.text, body.imageDataUrl));
    }

    // 支援 MyCloudOffice V2.8 跨裝置雙向同步（存為工作 Google Drive 私密檔，強制剔除 settings）
    if (body && body.action === 'sync_push') {
      const token = String(body.token || '');
      if (!SECRET_TOKEN || token !== SECRET_TOKEN) {
        return jsonOutput({ ok: false, error: 'unauthorized' });
      }
      return jsonOutput(writeCloudSyncSnapshot(body.state, body.baseRev));
    }

    const events = Array.isArray(body.events) ? body.events : [];
    const sheet = getOrCreateQueueSheet();

    events.forEach(function (ev) {
      if (!ev || ev.type !== 'message' || !ev.message) return;
      const userId = (ev.source && ev.source.userId) ? String(ev.source.userId) : '';
      const replyToken = ev.replyToken || '';
      const msg = ev.message;

      // 支援「/綁定 暗號」自動鎖定本人 LINE ID
      if (msg.type === 'text') {
        const rawText = String(msg.text || '').trim();
        const bindMatch = rawText.match(/^\/(?:綁定|bind)\s+(.+)$/i);
        if (bindMatch) {
          const inputSecret = bindMatch[1].trim();
          if (SECRET_TOKEN && inputSecret === SECRET_TOKEN && userId) {
            PropertiesService.getScriptProperties().setProperty(LOCKED_USER_PROP_KEY, userId);
            replyLineMessage(replyToken, '✅ 已鎖定為你本人專屬收件匣！之後直接長按轉傳公事或圖片給我即可。');
          } else {
            replyLineMessage(replyToken, '⚠️ 暗號不正確，請確認與 Code.gs 的 SECRET_TOKEN 一致。');
          }
          return;
        }
      }

      // 檢查白名單
      const allowedId = getAllowedUserId();
      if (!allowedId) {
        replyLineMessage(replyToken, '🔒 尚未綁定本人帳號，請先傳送：\n/綁定 你的專屬暗號');
        return;
      }
      if (userId !== allowedId) {
        // 非本人一律靜默忽略，不儲存也不回覆
        return;
      }

      // 內建管理指令
      if (msg.type === 'text') {
        const trimmed = String(msg.text || '').trim();
        if (trimmed === '/狀態' || trimmed.toLowerCase() === '/status') {
          replyLineMessage(replyToken, '📦 目前待收箱共有 ' + getPendingCount(sheet) + ' 則訊息等待拉回 MyCloudOffice。');
          return;
        }
        if (trimmed === '/清空' || trimmed.toLowerCase() === '/clear') {
          const lock = LockService.getScriptLock();
          lock.waitLock(10000);
          try {
            const lastRow = sheet.getLastRow();
            const count = lastRow > 1 ? lastRow - 1 : 0;
            if (count > 0) {
              const rows = sheet.getRange(2, 1, count, HEADERS.length).getValues();
              rows.forEach(function (r) {
                trashDriveFileSafe(r[6]);
              });
              sheet.deleteRows(2, count);
            }
            clearAllTempPushFiles();
            replyLineMessage(replyToken, '🗑️ 已清空暫存箱（共 ' + count + ' 則，暫存推播圖亦已一併清除）');
          } finally {
            lock.releaseLock();
          }
          return;
        }

        const isUrgent = /(^|\s)#緊急\b|【急件】|急件[:：]/.test(trimmed);
        const cleanText = trimmed.replace(/(^|\s)#緊急\s*/g, ' ').trim() || trimmed;
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
          sheet.appendRow([
            genItemId(),
            new Date().toISOString(),
            'text',
            isUrgent ? 'high' : 'medium',
            cleanText,
            '',
            ''
          ]);
          const total = getPendingCount(sheet);
          const tag = isUrgent ? '【高優先】' : '';
          replyLineMessage(replyToken, '✅ ' + tag + '已收進 MyCloudOffice 待收箱（目前共 ' + total + ' 則）');
        } finally {
          lock.releaseLock();
        }
        return;
      }

      if (msg.type === 'image') {
        const imgRes = fetchLineImage(msg.id);
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
          sheet.appendRow([
            genItemId(),
            new Date().toISOString(),
            'image',
            'medium',
            '[LINE 圖片訊息]' + (imgRes.note ? ' ' + imgRes.note : ''),
            imgRes.imageDataUrl,
            imgRes.driveFileId
          ]);
          const total = getPendingCount(sheet);
          replyLineMessage(replyToken, '🖼️ 已收進圖片到待收箱（目前共 ' + total + ' 則）');
        } finally {
          lock.releaseLock();
        }
        return;
      }

      if (msg.type === 'file') {
        const fname = msg.fileName || '未命名檔案';
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
          sheet.appendRow([
            genItemId(),
            new Date().toISOString(),
            'file',
            'medium',
            '[LINE 檔案：' + fname + ']（請視需要補上重點或存進公司 OneDrive）',
            '',
            ''
          ]);
          const total = getPendingCount(sheet);
          replyLineMessage(replyToken, '📎 已記錄檔名到待收箱（目前共 ' + total + ' 則）');
        } finally {
          lock.releaseLock();
        }
        return;
      }

      if (msg.type === 'audio') {
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
          sheet.appendRow([
            genItemId(),
            new Date().toISOString(),
            'audio',
            'medium',
            '[LINE 語音訊息，建議直接用手機鍵盤語音轉文字]',
            '',
            ''
          ]);
          const total = getPendingCount(sheet);
          replyLineMessage(replyToken, '🎙️ 已收進語音提醒到待收箱（目前共 ' + total + ' 則）');
        } finally {
          lock.releaseLock();
        }
      }
    });

    return jsonOutput({ ok: true });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err && err.message || err) });
  }
}

/* ==================== MyCloudOffice Pull & Burn (GET) ==================== */
function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const token = String(params.token || '');
  if (!SECRET_TOKEN || token !== SECRET_TOKEN) {
    return jsonOutput({ ok: false, error: 'unauthorized' });
  }

  const action = String(params.action || 'ping');
  const sheet = getOrCreateQueueSheet();

  // 順便清除已超過 30 分鐘的暫存推播圖片（零觸發器權限備援機制）
  if (action === 'ping' || action === 'pull' || action === 'ack') {
    try { cleanupExpiredPushFiles(); } catch (cleanErr) {}
  }

  if (action === 'ping') {
    const canPush = Boolean(LINE_CHANNEL_ACCESS_TOKEN && LINE_CHANNEL_ACCESS_TOKEN.trim() && getAllowedUserId());
    const props = PropertiesService.getScriptProperties();
    return jsonOutput({
      ok: true,
      pendingCount: getPendingCount(sheet),
      locked: Boolean(getAllowedUserId()),
      canPush: canPush,
      canPushImage: canPush,
      canCloudSync: true,
      canWorkLogSync: true,
      cloudRev: Number(props.getProperty(CLOUD_SYNC_REV_PROP) || 0),
      cloudUpdatedAt: String(props.getProperty(CLOUD_SYNC_UPDATED_PROP) || ''),
      version: '2.16.1'
    });
  }

  if (action === 'sync_pull') {
    return jsonOutput(Object.assign({ ok: true }, readCloudSyncSnapshot()));
  }

  if (action === 'pull_worklog') {
    return jsonOutput(readWorkLogSnapshot(String(params.since || '')));
  }

  if (action === 'push') {
    return jsonOutput(pushLineMessage(getAllowedUserId(), params.text));
  }

  if (action === 'pull') {
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return jsonOutput({ ok: true, items: [] });
    }
    const rows = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    const items = rows.map(function (r) {
      let imageDataUrl = String(r[5] || '');
      const driveFileId = String(r[6] || '');
      if (!imageDataUrl && driveFileId) {
        try {
          const file = DriveApp.getFileById(driveFileId);
          const blob = file.getBlob();
          const bytes = blob.getBytes();
          if (bytes.length <= MAX_IMAGE_BYTES) {
            imageDataUrl = 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(bytes);
          }
        } catch (err) {
          imageDataUrl = '';
        }
      }
      return {
        id: String(r[0] || ''),
        receivedAt: String(r[1] || ''),
        type: String(r[2] || 'text'),
        priority: String(r[3] || 'medium'),
        text: String(r[4] || ''),
        imageDataUrl: imageDataUrl
      };
    }).filter(function (it) { return Boolean(it.id); });

    return jsonOutput({ ok: true, items: items });
  }

  if (action === 'ack') {
    const rawIds = String(params.ids || '');
    const idSet = {};
    rawIds.split(',').forEach(function (id) {
      const clean = id.trim();
      if (clean) idSet[clean] = true;
    });
    const keys = Object.keys(idSet);
    if (keys.length === 0) {
      return jsonOutput({ ok: true, deleted: 0 });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    let deleted = 0;
    try {
      const lastRow = sheet.getLastRow();
      if (lastRow > 1) {
        const rows = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
        // 由下往上刪除，避免列號位移
        for (let i = rows.length - 1; i >= 0; i--) {
          const rowId = String(rows[i][0] || '');
          if (idSet[rowId]) {
            trashDriveFileSafe(rows[i][6]);
            sheet.deleteRow(i + 2);
            deleted += 1;
          }
        }
      }
    } finally {
      lock.releaseLock();
    }
    return jsonOutput({ ok: true, deleted: deleted });
  }

  return jsonOutput({ ok: false, error: 'unknown_action' });
}
