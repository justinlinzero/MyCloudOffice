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
    DriveApp.getFileById(String(fileId)).setTrashed(true);
  } catch (err) {
    // 檔案可能已被手動刪除，略過即可
  }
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

function pushLineMessage(toUserId, text) {
  if (!LINE_CHANNEL_ACCESS_TOKEN || !LINE_CHANNEL_ACCESS_TOKEN.trim()) {
    return { ok: false, error: 'missing_channel_token' };
  }
  if (!toUserId) {
    return { ok: false, error: 'not_bound' };
  }
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return { ok: false, error: 'empty_text' };
  }
  const safeText = cleanText.length > MAX_PUSH_TEXT_LEN
    ? cleanText.slice(0, MAX_PUSH_TEXT_LEN - 1) + '…'
    : cleanText;
  try {
    const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + LINE_CHANNEL_ACCESS_TOKEN
      },
      payload: JSON.stringify({
        to: String(toUserId),
        messages: [{ type: 'text', text: safeText }]
      }),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code === 200) {
      return { ok: true, pushed: true };
    }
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

    // 支援 MyCloudOffice 主動推播文字到已綁定的本人 LINE（不寫入雲端試算表，零痕跡）
    if (body && body.action === 'push') {
      const token = String(body.token || '');
      if (!SECRET_TOKEN || token !== SECRET_TOKEN) {
        return jsonOutput({ ok: false, error: 'unauthorized' });
      }
      return jsonOutput(pushLineMessage(getAllowedUserId(), body.text));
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
            replyLineMessage(replyToken, '🗑️ 已清空暫存箱（共 ' + count + ' 則）');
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

  if (action === 'ping') {
    return jsonOutput({
      ok: true,
      pendingCount: getPendingCount(sheet),
      locked: Boolean(getAllowedUserId()),
      canPush: Boolean(LINE_CHANNEL_ACCESS_TOKEN && LINE_CHANNEL_ACCESS_TOKEN.trim() && getAllowedUserId()),
      version: '2.4'
    });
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
