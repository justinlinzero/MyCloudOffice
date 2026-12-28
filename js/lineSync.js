(function () {
  window.MCO = window.MCO || {};

  function normalizeUrl(url) {
    return String(url || '').trim();
  }

  function isConfigured(settings) {
    if (!settings) return false;
    return Boolean(normalizeUrl(settings.lineGasUrl) && String(settings.lineGasToken || '').trim());
  }

  function buildUrl(baseUrl, params) {
    const clean = normalizeUrl(baseUrl);
    const sep = clean.includes('?') ? '&' : '?';
    const query = Object.keys(params || {})
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
      .join('&');
    return clean + sep + query;
  }

  async function fetchGasJson(url) {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store'
    });
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch (err) {
      throw new Error('回傳格式不是 JSON，請確認部署網址為 /exec 結尾且權限為「所有人」');
    }
  }

  async function testConnection(gasUrl, token) {
    const url = normalizeUrl(gasUrl);
    const secret = String(token || '').trim();
    if (!url || !secret) {
      return { ok: false, message: '請先填入 GAS 網址與專屬暗號' };
    }
    try {
      const data = await fetchGasJson(buildUrl(url, { action: 'ping', token: secret }));
      if (!data || !data.ok) {
        if (data && data.error === 'unauthorized') {
          return { ok: false, message: '專屬暗號不正確，請確認與 Code.gs 的 SECRET_TOKEN 一致' };
        }
        return { ok: false, message: '連線異常：' + ((data && data.error) || '未知錯誤') };
      }
      const lockMsg = data.locked ? '已鎖定本人 LINE' : '尚未在 LINE 傳送 /綁定';
      const hasV25 = Boolean(data.canPushImage) || (data.version && Number(data.version) >= 2.5);
      const canCloudSync = Boolean(data.canCloudSync) || (data.version && Number(data.version) >= 2.8);
      let pushMsg = '';
      if (!data.version) {
        pushMsg = '｜更新 Code.gs 可啟用雙向圖文傳送';
      } else if (!data.canPush) {
        pushMsg = '｜請確認 Token 與 /綁定';
      } else if (hasV25 && canCloudSync) {
        pushMsg = '｜雙向圖文與跨裝置同步已就緒';
      } else if (hasV25) {
        pushMsg = '｜雙向圖文已就緒（更新 Code.gs 可開啟跨裝置同步）';
      } else {
        pushMsg = '｜已支援傳文字（更新 Code.gs 可傳截圖）';
      }
      return {
        ok: true,
        pendingCount: Number(data.pendingCount || 0),
        locked: Boolean(data.locked),
        canPush: Boolean(data.canPush),
        canPushImage: Boolean(data.canPushImage),
        canCloudSync,
        cloudRev: Number(data.cloudRev || 0),
        cloudUpdatedAt: String(data.cloudUpdatedAt || ''),
        version: data.version || '',
        message: '連線成功！（待收 ' + Number(data.pendingCount || 0) + ' 則｜' + lockMsg + pushMsg + '）'
      };
    } catch (err) {
      return { ok: false, message: '連線失敗：' + ((err && err.message) || '請確認網址與網路狀態') };
    }
  }

  async function pullMessages(settings) {
    if (!isConfigured(settings)) {
      return { ok: false, items: [], message: '尚未設定 LINE 收件橋接' };
    }
    try {
      const data = await fetchGasJson(buildUrl(settings.lineGasUrl, {
        action: 'pull',
        token: String(settings.lineGasToken || '').trim()
      }));
      if (!data || !data.ok) {
        if (data && data.error === 'unauthorized') {
          return { ok: false, items: [], message: '專屬暗號不正確' };
        }
        return { ok: false, items: [], message: (data && data.error) || '拉取失敗' };
      }
      return {
        ok: true,
        items: Array.isArray(data.items) ? data.items : []
      };
    } catch (err) {
      return { ok: false, items: [], message: (err && err.message) || '拉取 LINE 訊息失敗' };
    }
  }

  async function ackMessages(settings, ids) {
    if (!isConfigured(settings) || !Array.isArray(ids) || ids.length === 0) {
      return { ok: true, deleted: 0 };
    }
    try {
      const data = await fetchGasJson(buildUrl(settings.lineGasUrl, {
        action: 'ack',
        token: String(settings.lineGasToken || '').trim(),
        ids: ids.join(',')
      }));
      return {
        ok: Boolean(data && data.ok),
        deleted: Number((data && data.deleted) || 0)
      };
    } catch (err) {
      return { ok: false, deleted: 0 };
    }
  }

  function estimateDataUrlBytes(dataUrl) {
    const idx = dataUrl.indexOf(',');
    if (idx === -1) return 0;
    const b64Len = dataUrl.length - idx - 1;
    return Math.ceil((b64Len * 3) / 4);
  }

  function renderCanvasJpeg(img, maxW, quality) {
    const scale = img.width > maxW ? maxW / img.width : 1;
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  }

  function compressDataUrl(dataUrl, options) {
    const opts = options || {};
    const maxW = Number(opts.maxWidth) > 0 ? Number(opts.maxWidth) : 900;
    const initialQuality = Number(opts.quality) > 0 ? Number(opts.quality) : 0.68;
    const maxBytes = Number(opts.maxBytes) > 0 ? Number(opts.maxBytes) : 0;

    return new Promise((resolve) => {
      if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        resolve('');
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          let out = renderCanvasJpeg(img, maxW, initialQuality);
          if (maxBytes > 0) {
            const steps = [0.7, 0.58, 0.45];
            for (const q of steps) {
              if (estimateDataUrlBytes(out) <= maxBytes) break;
              if (q < initialQuality) {
                out = renderCanvasJpeg(img, maxW, q);
              }
            }
            if (estimateDataUrlBytes(out) > maxBytes) {
              const smallerW = Math.min(maxW, 960);
              for (const q of [0.65, 0.5, 0.4]) {
                out = renderCanvasJpeg(img, smallerW, q);
                if (estimateDataUrlBytes(out) <= maxBytes) break;
              }
            }
          }
          resolve(out);
        } catch (err) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  function compressForLinePush(dataUrl) {
    return compressDataUrl(dataUrl, {
      maxWidth: 1280,
      quality: 0.82,
      maxBytes: 950000
    });
  }

  async function checkPending(settings) {
    if (!isConfigured(settings)) {
      return { ok: false, pendingCount: 0 };
    }
    try {
      const data = await fetchGasJson(buildUrl(settings.lineGasUrl, {
        action: 'ping',
        token: String(settings.lineGasToken || '').trim()
      }));
      if (!data || !data.ok) {
        return { ok: false, pendingCount: 0 };
      }
      return {
        ok: true,
        pendingCount: Number(data.pendingCount || 0),
        canCloudSync: Boolean(data.canCloudSync) || (data.version && Number(data.version) >= 2.8),
        canWorkLogSync: Boolean(data.canWorkLogSync) || (data.version && Number(data.version) >= 2.16),
        cloudRev: Number(data.cloudRev || 0),
        cloudUpdatedAt: String(data.cloudUpdatedAt || '')
      };
    } catch (err) {
      return { ok: false, pendingCount: 0 };
    }
  }

  async function pushMessage(settings, text, imageDataUrl) {
    if (!isConfigured(settings)) {
      return { ok: false, message: '請先到「設定 → LINE 收件橋接」完成設定' };
    }
    const cleanText = String(text || '').trim();
    const rawImg = String(imageDataUrl || '').trim();
    if (!cleanText && !rawImg) {
      return { ok: false, message: '請先輸入文字或貼上截圖' };
    }
    const cleanImg = rawImg ? await compressForLinePush(rawImg) : '';
    try {
      const res = await fetch(normalizeUrl(settings.lineGasUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'push',
          token: String(settings.lineGasToken || '').trim(),
          text: cleanText,
          imageDataUrl: cleanImg
        }),
        redirect: 'follow',
        cache: 'no-store'
      });
      if (!res.ok) {
        return { ok: false, message: '傳送失敗（HTTP ' + res.status + '）' };
      }
      const raw = await res.text();
      let data = null;
      try {
        data = JSON.parse(raw);
      } catch (err) {
        return { ok: false, message: '回傳格式不是 JSON，請確認 GAS 部署網址與「所有人」權限' };
      }
      if (data && data.ok && data.pushed === true) {
        if (cleanImg && !data.hasImage) {
          return { ok: false, message: '文字已送出，但 GAS 尚未升級 V2.5（請更新 Code.gs 以支援傳截圖）' };
        }
        if (cleanImg) {
          return { ok: true, message: '已傳送截圖到你的手機 LINE（雲端暫存 30 分鐘後自動刪除）' };
        }
        return { ok: true, message: '已傳送到你的手機 LINE！' };
      }
      if (data && data.ok && !data.pushed) {
        return { ok: false, message: 'GAS 腳本尚未升級，請更新 Code.gs 並部署「新版本」以開啟傳送到 LINE' };
      }
      const errCode = data && data.error;
      if (errCode === 'unauthorized') {
        return { ok: false, message: '專屬暗號不正確，請確認與 Code.gs 的 SECRET_TOKEN 一致' };
      }
      if (errCode === 'not_bound') {
        return { ok: false, message: '尚未綁定本人 LINE，請先在手機傳送「/綁定 你的暗號」' };
      }
      if (errCode === 'missing_channel_token') {
        return { ok: false, message: 'Code.gs 尚未填入 LINE_CHANNEL_ACCESS_TOKEN' };
      }
      if (errCode === 'empty_text') {
        if (cleanImg && !cleanText) {
          return { ok: false, message: 'GAS 腳本尚未升級 V2.5，請更新 Code.gs 並部署「新版本」以支援傳截圖' };
        }
        return { ok: false, message: '請先輸入文字或貼上截圖' };
      }
      if (errCode === 'image_too_large') {
        return { ok: false, message: '圖片太大，請縮小範圍後再截圖' };
      }
      if (errCode === 'invalid_image') {
        return { ok: false, message: '圖片格式不支援，請重新貼上截圖' };
      }
      if (errCode === 'drive_share_failed') {
        return { ok: false, message: 'Google Drive 暫存權限設定失敗，請確認工作 Google 帳號允許建立暫存檔' };
      }
      if (errCode === 'quota_exceeded') {
        return { ok: false, message: '本月 LINE 免費推播額度已用完（每月 200 則）' };
      }
      return { ok: false, message: 'LINE 傳送失敗：' + ((data && (data.detail || data.error)) || '未知錯誤') };
    } catch (err) {
      return { ok: false, message: '傳送失敗：' + ((err && err.message) || '請確認網路連線') };
    }
  }

  async function pullCloudState(settings) {
    if (!isConfigured(settings)) {
      return { ok: false, message: '請先完成上方「LINE 收件橋接」設定' };
    }
    try {
      const data = await fetchGasJson(buildUrl(settings.lineGasUrl, {
        action: 'sync_pull',
        token: String(settings.lineGasToken || '').trim()
      }));
      if (!data || !data.ok) {
        const err = data && data.error;
        if (err === 'unauthorized') {
          return { ok: false, message: '專屬暗號不正確，請確認與 Code.gs 的 SECRET_TOKEN 一致' };
        }
        if (err === 'unknown_action') {
          return { ok: false, message: 'GAS 尚未升級 V2.8，請更新 Code.gs 並部署「新版本」' };
        }
        return { ok: false, message: (data && data.detail) || err || '讀取雲端進度失敗' };
      }
      return {
        ok: true,
        exists: Boolean(data.exists),
        rev: Number(data.rev || 0),
        updatedAt: String(data.updatedAt || ''),
        state: data.state || null
      };
    } catch (err) {
      return { ok: false, message: '讀取雲端進度失敗：' + ((err && err.message) || '請確認網路連線') };
    }
  }

  async function pushCloudState(settings, state, baseRev) {
    if (!isConfigured(settings)) {
      return { ok: false, message: '請先完成上方「LINE 收件橋接」設定' };
    }
    const S = window.MCO.Storage;
    const cleanState = S && typeof S.sanitizeStateForCloud === 'function'
      ? S.sanitizeStateForCloud(state)
      : state;
    try {
      const res = await fetch(normalizeUrl(settings.lineGasUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'sync_push',
          token: String(settings.lineGasToken || '').trim(),
          baseRev: Number(baseRev || 0),
          state: cleanState
        }),
        redirect: 'follow',
        cache: 'no-store'
      });
      if (!res.ok) {
        return { ok: false, message: '雲端寫入失敗（HTTP ' + res.status + '）' };
      }
      const raw = await res.text();
      let data = null;
      try {
        data = JSON.parse(raw);
      } catch (err) {
        return { ok: false, message: '回傳格式不是 JSON，請確認 GAS 部署網址與「所有人」權限' };
      }
      if (data && data.ok && typeof data.rev === 'undefined') {
        return { ok: false, message: 'GAS 尚未升級 V2.8，請更新 Code.gs 並部署「新版本」' };
      }
      if (!data || !data.ok) {
        const err = data && data.error;
        if (err === 'unauthorized') {
          return { ok: false, message: '專屬暗號不正確，請確認與 Code.gs 的 SECRET_TOKEN 一致' };
        }
        if (err === 'payload_too_large') {
          return { ok: false, message: '資料太大無法上傳雲端，建議先清理舊截圖附件' };
        }
        return { ok: false, message: '雲端寫入失敗：' + ((data && (data.detail || err)) || '未知錯誤') };
      }
      if (data.conflict) {
        return {
          ok: true,
          conflict: true,
          rev: Number(data.rev || 0),
          updatedAt: String(data.updatedAt || ''),
          state: data.state || null
        };
      }
      return {
        ok: true,
        conflict: false,
        rev: Number(data.rev || 0),
        updatedAt: String(data.updatedAt || '')
      };
    } catch (err) {
      return { ok: false, message: '雲端寫入失敗：' + ((err && err.message) || '請確認網路連線') };
    }
  }

  async function pullWorkLog(settings, sinceIso) {
    if (!isConfigured(settings)) {
      return { ok: false, message: '請先完成上方「LINE 收件橋接」設定' };
    }
    try {
      const data = await fetchGasJson(buildUrl(settings.lineGasUrl, {
        action: 'pull_worklog',
        token: String(settings.lineGasToken || '').trim(),
        since: String(sinceIso || '')
      }));
      if (!data || !data.ok) {
        const err = data && data.error;
        if (err === 'unauthorized') {
          return { ok: false, message: '專屬暗號不正確，請確認與 Code.gs 的 SECRET_TOKEN 一致' };
        }
        if (err === 'unknown_action') {
          return { ok: false, unsupported: true, message: 'GAS 腳本尚未升級至 V2.16，請更新 Code.gs 並部署新版本' };
        }
        return { ok: false, message: (data && data.detail) || err || '讀取 mco/work log 失敗' };
      }
      return {
        ok: true,
        found: Boolean(data.found),
        changed: Boolean(data.changed),
        updatedAt: String(data.updatedAt || ''),
        fileName: String(data.fileName || ''),
        text: String(data.text || '')
      };
    } catch (err) {
      return { ok: false, message: '讀取 mco/work log 失敗：' + ((err && err.message) || '請確認網路連線') };
    }
  }

  window.MCO.LineSync = {
    isConfigured,
    normalizeUrl,
    testConnection,
    checkPending,
    pullMessages,
    ackMessages,
    pushMessage,
    pullCloudState,
    pushCloudState,
    pullWorkLog,
    compressDataUrl,
    compressForLinePush
  };
})();
