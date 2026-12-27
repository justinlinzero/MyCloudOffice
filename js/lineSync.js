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
      return {
        ok: true,
        pendingCount: Number(data.pendingCount || 0),
        locked: Boolean(data.locked),
        message: '連線成功！（待收 ' + Number(data.pendingCount || 0) + ' 則｜' + lockMsg + '）'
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

  function compressDataUrl(dataUrl) {
    return new Promise((resolve) => {
      if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        resolve('');
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 1000;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        } catch (err) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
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
        pendingCount: Number(data.pendingCount || 0)
      };
    } catch (err) {
      return { ok: false, pendingCount: 0 };
    }
  }

  window.MCO.LineSync = {
    isConfigured,
    normalizeUrl,
    testConnection,
    checkPending,
    pullMessages,
    ackMessages,
    compressDataUrl
  };
})();
