(function () {
  const S = window.MCO.Storage;
  const AI = window.MCO.AI;
  const FS = window.MCO.FolderSync;
  const LS = window.MCO.LineSync;
  const _verMeta = document.querySelector('meta[name="mco-version"]');
  const APP_VERSION = (_verMeta && _verMeta.content ? _verMeta.content.trim() : '') || 'V3.0.1';
  const INBOX_DRAFT_KEY = 'mco_inbox_draft_v1';
  const WORKLOG_EDIT_DRAFT_KEY = 'mco_worklog_edit_draft_v1';

  let state = S.loadState();
  let activeTab = 'today';
  let activeSource = '手動';
  let boardProjectFilter = 'all';
  let boardStaleOnly = false;
  let boardSearch = '';
  let mobileStatusFilter = 'todo';
  let pendingInboxImage = '';
  let pendingLineSendImage = '';
  let draggingTaskId = '';
  let settleTaskId = '';
  let recognition = null;
  let isRecording = false;
  let wasVoiceInput = false;
  let overlayStack = [];
  let isHandlingPop = false;
  let ignorePopCount = 0;
  let processingTaskIds = new Set();
  let folderHasUpdates = false;
  let folderSaveTimer = null;
  let isSyncingFolder = false;
  let linePendingCount = 0;
  let lastLinePingAt = 0;
  let isPingingLine = false;
  let linePollTimer = null;
  let swRegistration = null;
  let swReloading = false;
  let swUpdatePending = false;
  let lastSwCheckAt = 0;
  let isSyncingCloud = false;
  let cloudSaveTimer = null;
  let cloudSyncUiState = 'idle';
  let lastCloudAutoSyncAt = 0;
  let diskPollTimer = null;
  let remindedFolderReconnect = false;
  let isSyncingWorkLog = false;
  let worklogShowAll = false;
  let activeInboxProject = 'auto';
  let isManagingTags = false;
  let worklogGroupBy = 'date';
  let activeBoardViewId = 'v_status';
  let isManagingBoardViews = false;
  let tableSortBy = 'default';
  let tableSortDir = 'asc';
  let pendingAiGuard = null;
  let batchAiCandidates = [];
  // V3.0.0 State
  let selectedLogDate = S.todayStr();
  let recordToSelectedDate = false;
  let focusDrawerOpen = false;
  let highlightedLogId = '';
  let pendingTaskFromLogId = '';
  let globalSearchFilter = 'all';
  let globalSearchTimer = null;
  let syncInFlight = null;
  let pendingSyncOpts = null;
  let lastSyncReport = { at: '', ok: true, summary: '尚未同步', steps: {} };
  let isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  let pendingUndos = new Map();
  let deferredAutoSyncTimer = null;
  let boardPopoverOpen = false;

  const HELP_CONTENT = {
    briefing: {
      title: '每日簡報',
      items: [
        '每天早上開啟 App，自動盤點逾期、今日到期與等待超過 3 天的項目。',
        '有新訊息或任務更新後，按「更新簡報」即可重新產生 30 秒重點。'
      ]
    },
    inbox: {
      title: '萬用投遞箱',
      items: [
        '先點選來源標籤與歸屬專案膠囊（選「自動歸類」則依前綴/關鍵字判斷），避免相關紀錄分散在「一般紀錄」。',
        '快速標籤支援手動「+ 標籤」、點「管理」刪除，在文字框輸入新的 #標籤 送出時也會自動收錄並跨裝置同步。',
        '按「記日誌」（或 Ctrl+Enter）原封不動存入原稿日誌（logs/YYYY-MM.md），不強迫建看板卡片。',
        '按「AI 整理」（或 Ctrl+Shift+Enter）會同時保留原稿日誌，並產生提案卡等你確認。'
      ]
    },
    worklogs: {
      title: '原稿日誌（文檔 A）',
      items: [
        '支援「依專案 / 依時間 / 依標籤」三種觀察角度，預設依專案把相關紀錄聚在同一張群組卡裡，右上角可一鍵「追加」。',
        '每一筆原始紀錄一字不改、按日期自動歸檔到公司 OneDrive 的 logs/YYYY-MM.md（冷資料）。',
        '熱資料（此刻最新狀態）留在看板與 BOARD.md，舊月份自動隔離，避免 AI 新舊資訊搞混。',
        '篩選列會自動同步你的自訂 #標籤，支援秒搜與「轉任務」交給 AI 整理。'
      ]
    },
    proposals: {
      title: '待確認提案',
      items: [
        '落實「AI 提案、人一秒拍板」，避免 AI 誤改你的正式任務清單。',
        '按「核准」直接寫入看板；按「微調」先改標題或日期；按「略過」直接移除。'
      ]
    },
    board: {
      title: '人機接力看板',
      items: [
        '內建 6 大視角：依狀態、輕重緩急（2×2 四象限）、依時間（支援切換 到期 / 更新 / 建立 / 完成）、依專案、依閉環、依對象；只有「依狀態 + 卡片」模式可拖曳改狀態。',
        '自由新增與刪除視角：點視角列「+」可自建篩選視角（含催辦總表、高優清單、專案總表、本週戰績範本）；點「管理」可刪除或「還原預設」，設定會隨 OneDrive 與跨裝置同步。',
        '右上角可切換「卡片 / 表格」：表格模式在桌機支援欄位排序與行內改狀態，在手機自動排成免橫向捲動的雙層易讀列。',
        '「輕重緩急」視角以高優先為「重要」、3 天內到期 / 逾期 / 久候 3 天以上為「緊急」自動排入四象限；點卡片或表格的「★」即可一鍵切換重要度。',
        '按「交給 AI」若卡片的目標與摘要全空，會溫和提醒一句可選補充重點或直接送出，避免 AI 資訊不足卻不卡住流程。',
        '批次派工：當目前畫面有「待處理」任務時，點工具列「批次交給 AI」可一次勾選多張任務、寫一句共同說明並合併寫入 AI_QUEUE.md（一次貼給 Claude Code）。',
        '「依閉環」自動分成缺結案 / 量化、缺等待追蹤、缺目標 / 排程、閉環齊全 4 欄，點缺漏膠囊直跳該欄位補寫（選填、不阻擋存檔）。',
        '「依對象」依等待對象分組，方便打一通電話一次清完同一位窗口的所有待辦。'
      ]
    },
    report: {
      title: '報告中心',
      items: [
        '「今日日報」：自動抓取當日原稿日誌與任務進度，整理成 LINE 群習慣的 1 / 2 / 3 以上格式，編輯後可按「傳到 LINE」或「複製純文字」。',
        '「例會週報」：自動彙整四段式例會草稿，並支援「濃縮重點 / 改得委婉 / 補上日期」快速潤飾。',
        '「考核回顧」：彙整平時標記的 #成果、#異常、#決策 與已完成任務，並主動提醒缺少量化數字的成果，方便試用期與年度考核。',
        '頂部可收合的「報告閉環提醒」只做選填提示，點擊膠囊可直跳補寫，不補也不影響產生報告。',
        '開會時可按「提詞模式」放大全螢幕照著報，或按「複製給 AI」請 Claude Code 檢查與補上量化亮點。'
      ]
    },
    playbook: {
      title: 'AI 職場手冊',
      items: [
        '用白話文寫下你的報告格式、語氣偏好與內部簡稱對照。',
        'AI 每次整理訊息、寫草稿或生週報都會自動遵循這份手冊，越用越懂你。'
      ]
    },
    engine: {
      title: 'AI 引擎說明',
      items: [
        '預設為「內建試玩模式」，免設定金鑰就能完整體驗所有流程。',
        '填入自己的 Gemini API Key 並儲存，即可升級為即時雲端 AI，且支援截圖多模態辨識。',
        '切換為「公司 Claude Code」派工模式後，按「交給 AI」只會把任務寫入 AI_QUEUE.md 並複製指令，完全不呼叫外部 API。',
        'API Key 僅儲存在你自己的瀏覽器本機中，不會寫入 OneDrive 資料夾或上傳給第三方。'
      ]
    },
    folderSync: {
      title: '資料夾同步說明',
      items: [
        '用 Edge 或 Chrome 直接連結公司本機已同步的 OneDrive 資料夾，免 IT 授權、不經任何外部伺服器，所有任務資料只留在你的公司環境裡。',
        '採冷熱分離：state.json / BOARD.md / AI_QUEUE.md 存放此刻最新狀態；logs/YYYY-MM.md 按月自動保存 100% 原始原稿（文檔 A）。API Key 絕對不會寫入資料夾。',
        '首次連結或升級後，可點「交接指令」複製給公司版 Claude Code；每週週報前可點「收斂指令」讓 Claude Code 自動整理分散原稿與同義詞。',
        '可搭配微軟 Power Automate 將標記的 Outlook 信件或 Teams 訊息自動存進 inbox/，回到網頁按「同步收件匣」就會轉成待確認提案卡。'
      ]
    },
    lineSync: {
      title: 'LINE 雙向橋接說明',
      items: [
        '在「工作專用 Google 帳號」部署 integrations/line-gas/Code.gs，並接上個人專屬的免費 LINE 官方帳號（步驟見 SETUP.md）。',
        '手機 → 電腦：私人 LINE 長按轉傳公事或截圖給機器人（支援 #緊急 標記），回到網頁按「收 LINE」寫入公司資料夾後立即清空雲端暫存（取後即焚）。',
        '電腦 → 手機：在萬用投遞箱、任務詳情、例會報告或設定按「傳到 LINE」，即可輸入文字或直接 Ctrl+V 貼上電腦截圖傳回手機 LINE（文字不寫入試算表；截圖暫存雲端 30 分鐘後自動刪除；免費方案每月 200 則主動推播）。',
        'GAS 網址與專屬暗號只存在這個瀏覽器本機，絕對不會寫進公司 OneDrive 資料夾。'
      ]
    },
    cloudSync: {
      title: '跨裝置雙向同步',
      items: [
        '共用上方工作專用 Google Apps Script 與專屬暗號，將進度存為你工作 Google Drive 裡的私密檔（MCO_Cloud_Sync/state_sync.json，預設完全不公開，且不含任何 API Key 或暗號）。',
        '升級工作 Google 帳號的 Code.gs 至 V2.16 後，會自動偵測 mco/work log 的新內容，免貼上即補進原稿日誌，並保守比對近 3 天進度自動更新相關任務摘要與狀態（亦可點「同步日誌檔」）。',
        '手機改完會自動推送到雲端；公司筆電收到後會自動寫進 OneDrive 的 22_MyCloudOffice/，讓 Claude Code 同步讀到最新進度；Claude Code 改完也會反向推回手機。',
        '採用項目級智慧合併（含 90 天刪除紀錄保護與假資料防護），兩邊同時編輯也不會互相蓋掉。'
      ]
    },
    sop: {
      title: '新手 SOP',
      isSop: true
    }
  };

  /* ==================== Utilities ==================== */
  function $(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, type, opts) {
    const container = $('toast-container');
    if (!container) return;
    const options = opts || {};
    const durationMs = Number(options.durationMs) || (options.actionLabel ? 5000 : 2800);
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    const textSpan = document.createElement('span');
    textSpan.className = 'toast-msg';
    textSpan.textContent = msg;
    el.appendChild(textSpan);

    let removed = false;
    const dismiss = () => {
      if (removed) return;
      removed = true;
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s';
      setTimeout(() => el.remove(), 220);
    };

    if (options.actionLabel && typeof options.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = options.actionLabel;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        dismiss();
        options.onAction();
      });
      el.appendChild(btn);
    }

    container.appendChild(el);
    setTimeout(dismiss, durationMs);
  }

  function scheduleUndoableAction(cfg) {
    const id = String((cfg && cfg.id) || S.genId('undo'));
    if (pendingUndos.has(id)) {
      const prev = pendingUndos.get(id);
      clearTimeout(prev.timer);
      if (typeof prev.commitFinal === 'function') prev.commitFinal();
      pendingUndos.delete(id);
    }
    if (typeof cfg.applyLocal === 'function') cfg.applyLocal();
    const timer = setTimeout(() => {
      pendingUndos.delete(id);
      if (typeof cfg.commitFinal === 'function') cfg.commitFinal();
    }, 5000);
    pendingUndos.set(id, { timer, commitFinal: cfg.commitFinal });
    showToast(cfg.label || '已執行', cfg.type || '', {
      actionLabel: '復原',
      durationMs: 5000,
      onAction: () => {
        const entry = pendingUndos.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pendingUndos.delete(id);
        if (typeof cfg.revertLocal === 'function') cfg.revertLocal();
        showToast('已復原', 'success');
      }
    });
  }

  function flushPendingUndos() {
    if (pendingUndos.size === 0) return;
    const entries = Array.from(pendingUndos.values());
    pendingUndos.clear();
    entries.forEach((entry) => {
      clearTimeout(entry.timer);
      if (typeof entry.commitFinal === 'function') entry.commitFinal();
    });
  }

  function safeReloadWithBreaker(msg) {
    try {
      const last = Number(sessionStorage.getItem('mco_last_reload_at') || 0);
      if (last && Date.now() - last < 15000) {
        swReloading = false;
        showToast('新版已就緒，請手動重新整理頁面');
        return;
      }
      sessionStorage.setItem('mco_last_reload_at', String(Date.now()));
    } catch (err) {
      // Ignore sessionStorage errors
    }
    swReloading = true;
    showToast(msg || '已偵測到新版本，正在重新載入...', 'success');
    setTimeout(() => window.location.reload(), 250);
  }

  function copyToClipboard(text, successMsg) {
    const value = String(text || '');
    if (!value) {
      showToast('目前沒有可複製的內容', 'error');
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(
        () => showToast(successMsg || '已複製到剪貼簿', 'success'),
        () => fallbackCopy(value, successMsg)
      );
    } else {
      fallbackCopy(value, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg || '已複製到剪貼簿', 'success');
    } catch (err) {
      showToast('複製失敗，請手動選取文字', 'error');
    }
    ta.remove();
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 900;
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
          try {
            resolve(canvas.toDataURL('image/jpeg', 0.68));
          } catch (err) {
            resolve(String(reader.result));
          }
        };
        img.onerror = () => reject(new Error('圖片讀取失敗'));
        img.src = String(reader.result);
      };
      reader.onerror = () => reject(new Error('檔案讀取失敗'));
      reader.readAsDataURL(file);
    });
  }

  async function writeToFolderAutoMerge() {
    if (!FS || !FS.isConnected()) return { ok: false, reason: 'not_connected' };
    const res = await FS.writeStateToFolder(state);
    if (res && res.conflict) {
      const syncRes = await FS.syncFromFolder(state, buildInboxProposalFromFile);
      if (syncRes && syncRes.ok && syncRes.state) {
        state = syncRes.state;
        S.saveState(state);
        renderToday();
        renderBoard();
        renderSettings();
        updateGlobalBadges();
        scheduleCloudPush(600);
        folderHasUpdates = false;
        updateFolderSyncUI();
        return { ok: true, mergedConflict: true };
      }
      folderHasUpdates = true;
      updateFolderSyncUI();
      return { ok: false, conflict: true };
    }
    if (res && res.ok) {
      folderHasUpdates = false;
      updateFolderSyncUI();
      return { ok: true, mergedConflict: false };
    }
    return res || { ok: false };
  }

  function persist(opts) {
    const options = opts || {};
    const ok = S.saveState(state);
    if (!ok) {
      showToast('本機空間已滿，建議先匯出備份或減少截圖附件', 'error');
    }
    if (FS && FS.isConnected() && !options.skipFolder) {
      clearTimeout(folderSaveTimer);
      folderSaveTimer = setTimeout(async () => {
        const res = await writeToFolderAutoMerge();
        if (res && res.mergedConflict) {
          showToast('已自動合併 Claude Code 最新更動並同步！', 'success');
        } else if (res && res.conflict) {
          showToast('資料夾已有外部更新，請先點「同步資料夾」', 'error');
        }
      }, 250);
    }
    if (!options.skipCloud) {
      scheduleCloudPush(1200);
    }
  }

  function applyTheme(theme, options) {
    const opts = options || {};
    const nextTheme = theme === 'light' ? 'light' : 'dark';
    if (nextTheme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    const meta = $('meta-theme-color');
    if (meta) meta.setAttribute('content', nextTheme === 'light' ? '#F6F8FB' : '#0B1120');
    const themeBtn = $('settings-theme-btn');
    if (themeBtn) {
      themeBtn.textContent = nextTheme === 'light' ? '切換深色' : '切換淺色';
    }
    try {
      localStorage.setItem('mco_theme', nextTheme);
    } catch (err) {
      // Ignore storage errors
    }
    if (!state.settings) state.settings = {};
    state.settings.theme = nextTheme;
    if (opts.save) {
      S.saveState(state);
    }
  }

  function isClaudeMode() {
    return Boolean(state.settings && state.settings.aiMode === 'claude_code');
  }

  function formatSyncTime(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    } catch (err) {
      return '';
    }
  }

  function updateFolderSyncUI() {
    if (!FS) return;
    const st = FS.getStatus();
    const pill = $('folder-status-btn');
    const inboxBtn = $('inbox-sync-folder-btn');
    const tag = $('folder-settings-tag');
    const meta = $('folder-settings-meta');
    const connectBtn = $('folder-connect-btn');
    const syncBtn = $('folder-sync-btn');
    const copyBtn = $('folder-copy-claude-btn');
    const disconnectBtn = $('folder-disconnect-btn');

    if (pill) {
      pill.classList.remove('connected', 'needs-auth', 'has-updates');
      if (st.permissionState === 'connected') {
        if (folderHasUpdates) {
          pill.classList.add('has-updates');
          pill.textContent = '有新更新';
        } else {
          pill.classList.add('connected');
          pill.textContent = st.folderName ? '同步中' : '已連結';
        }
        pill.title = '已連結：' + (st.folderName || '') + '（點擊同步）';
      } else if (st.permissionState === 'needs_permission') {
        pill.classList.add('needs-auth');
        pill.textContent = '重連權限';
        pill.title = '點擊重新授權資料夾：' + (st.folderName || '');
      } else {
        pill.textContent = '連結資料夾';
        pill.title = st.supported ? '連結公司 OneDrive 本機資料夾' : '請用 Edge / Chrome 透過 https 或 localhost 開啟';
      }
    }

    if (inboxBtn) {
      inboxBtn.hidden = st.permissionState !== 'connected';
    }

    if (tag) {
      tag.classList.remove('live', 'warn');
      if (st.permissionState === 'connected') {
        tag.textContent = folderHasUpdates ? '待同步' : '已連結';
        tag.classList.add(folderHasUpdates ? 'warn' : 'live');
      } else if (st.permissionState === 'needs_permission') {
        tag.textContent = '待重新授權';
        tag.classList.add('warn');
      } else {
        tag.textContent = st.supported ? '未連結' : '不支援';
      }
    }

    if (meta) {
      if (!st.supported) {
        meta.textContent = '目前瀏覽器或網址協定不支援直連資料夾，請改用 Chrome / Edge 透過 https:// 或 http://localhost 開啟。';
      } else if (st.permissionState === 'connected') {
        const timeStr = st.lastSyncAt ? '｜上次同步 ' + formatSyncTime(st.lastSyncAt) : '';
        meta.textContent = '已連結資料夾「' + st.folderName + '」' + timeStr + (folderHasUpdates ? '（偵測到外部更新，請點同步）' : '');
      } else if (st.permissionState === 'needs_permission') {
        meta.textContent = '已記住資料夾「' + st.folderName + '」，請點「重新授權」恢復雙向同步。';
      } else {
        meta.textContent = '將資料存在公司 OneDrive 本機資料夾，與 Claude Code 共用（API Key 絕不寫入資料夾）。';
      }
    }

    if (connectBtn) {
      if (st.permissionState === 'connected') {
        connectBtn.textContent = '更換資料夾';
      } else if (st.permissionState === 'needs_permission') {
        connectBtn.textContent = '重新授權';
      } else {
        connectBtn.textContent = '連結資料夾';
      }
    }
    if (syncBtn) syncBtn.hidden = st.permissionState !== 'connected';
    if (copyBtn) copyBtn.hidden = st.permissionState !== 'connected';
    if (disconnectBtn) disconnectBtn.hidden = st.permissionState === 'disconnected';
  }

  /* ==================== Navigation & History Back Stack ==================== */
  function pushHistoryMarker(marker) {
    try {
      history.pushState(marker, '');
    } catch (err) {
      // Ignore in restricted file:// contexts
    }
  }

  function syncTopTabUI() {
    document.querySelectorAll('.nav-tab, .mobile-nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });
    document.querySelectorAll('.view').forEach((sec) => {
      sec.classList.toggle('active', sec.id === 'view-' + activeTab);
    });
  }

  function switchTab(tab, opts) {
    const options = opts || {};
    if (!['today', 'board', 'settings'].includes(tab)) tab = 'today';
    const changed = tab !== activeTab;
    activeTab = tab;
    closeBoardPopover();
    syncTopTabUI();

    if (tab === 'today') renderToday();
    if (tab === 'board') renderBoard();
    if (tab === 'settings') renderSettings();

    if (changed && !options.fromPop) {
      pushHistoryMarker({ type: 'tab', tab });
    }
    if (!options.keepScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function openOverlay(id, opts) {
    const options = opts || {};
    const el = $(id);
    if (!el) return;
    el.hidden = false;
    if (!overlayStack.includes(id)) {
      overlayStack.push(id);
      if (!isHandlingPop && !options.skipPush) {
        pushHistoryMarker({ type: 'overlay', id });
      }
    }
  }

  function switchOverlayClean(fromId, toId, openFn) {
    const fromEl = $(fromId);
    if (fromEl) fromEl.hidden = true;
    const idx = overlayStack.lastIndexOf(fromId);
    if (idx !== -1) overlayStack.splice(idx, 1);
    if (typeof openFn === 'function') openFn();
    try {
      history.replaceState({ type: 'overlay', id: toId }, '');
    } catch (err) {
      // Ignore
    }
  }

  function closeOverlay(id, opts) {
    const options = opts || {};
    const el = $(id);
    if (!el || el.hidden) return;
    el.hidden = true;
    const idx = overlayStack.lastIndexOf(id);
    if (idx !== -1) overlayStack.splice(idx, 1);
    if (id === 'worklog-modal') {
      clearWorklogEditDraft();
    }

    if (!options.fromPop && !options.skipHistoryBack) {
      try {
        if (history.state && history.state.type === 'overlay' && history.state.id === id) {
          ignorePopCount += 1;
          history.back();
        }
      } catch (err) {
        if (ignorePopCount > 0) ignorePopCount -= 1;
      }
    }
    flushPendingSwReloadIfSafe();
  }

  function handlePopState(event) {
    if (ignorePopCount > 0) {
      ignorePopCount -= 1;
      return;
    }
    isHandlingPop = true;
    // Priority: Lightbox -> top modal/teleprompter -> previous tab -> today
    if (overlayStack.length > 0) {
      const topId = overlayStack[overlayStack.length - 1];
      closeOverlay(topId, { fromPop: true });
      isHandlingPop = false;
      return;
    }
    const targetTab = (event.state && event.state.type === 'tab' && event.state.tab)
      ? event.state.tab
      : 'today';
    switchTab(targetTab, { fromPop: true, keepScroll: false });
    isHandlingPop = false;
  }

  /* ==================== Badges & Engine Status ==================== */
  function updateGlobalBadges() {
    const proposalCount = (state.proposals || []).length;
    const pendingLine = (LS && LS.isConfigured(state.settings)) ? linePendingCount : 0;
    const todayTotal = proposalCount + pendingLine;
    const reviewCount = (state.tasks || []).filter((t) => t.status === 'review').length;

    ['badge-today-desktop', 'badge-today-mobile'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.hidden = todayTotal === 0;
      el.textContent = String(todayTotal);
    });

    ['badge-board-desktop', 'badge-board-mobile'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.hidden = reviewCount === 0;
      el.textContent = String(reviewCount);
    });

    const claudeMode = isClaudeMode();
    const live = AI.hasLiveKey(state.settings);
    const tag = $('settings-engine-tag');
    if (tag) {
      tag.classList.remove('live', 'claude');
      if (claudeMode) {
        tag.textContent = 'Claude 協作';
        tag.classList.add('claude');
      } else if (live) {
        tag.textContent = 'Gemini 雲端';
        tag.classList.add('live');
      } else {
        tag.textContent = '內建試玩';
      }
    }
    updateFolderSyncUI();
    updateLineSyncUI();
    updateCloudSyncUI();
    updateSyncStatusButtonUI();
    updateStorageMeter();
  }

  function updateSyncStatusButtonUI() {
    const btn = $('sync-status-btn');
    const dot = $('sync-status-dot');
    const label = $('sync-status-label');
    const badge = $('sync-status-badge');
    const accTag = $('sync-acc-tag');
    const folderSt = FS ? FS.getStatus() : { permissionState: 'disconnected' };
    const lineCfg = Boolean(LS && LS.isConfigured(state.settings));
    const cloudOn = Boolean(lineCfg && state.settings && state.settings.cloudSyncEnabled);
    const pendingLine = lineCfg ? linePendingCount : 0;
    const syncing = Boolean(syncInFlight || isSyncingFolder || isSyncingCloud || isSyncingWorkLog);

    let dotCls = 'ok';
    let text = '同步';
    let btnCls = '';
    let accText = '正常';
    let accCls = 'live';

    if (!isOnline) {
      dotCls = 'offline';
      text = '離線';
      accText = '離線中';
      accCls = '';
    } else if (syncing) {
      dotCls = 'syncing';
      text = '同步中';
      accText = '同步中';
      accCls = 'warn';
    } else if (cloudSyncUiState === 'error') {
      dotCls = 'error';
      text = '異常';
      btnCls = 'has-error';
      accText = '異常';
      accCls = 'warn';
    } else if (folderSt.permissionState === 'needs_permission') {
      dotCls = 'warn';
      text = '需授權';
      btnCls = 'has-alert';
      accText = '待授權';
      accCls = 'warn';
    } else if (folderHasUpdates || pendingLine > 0) {
      dotCls = 'warn';
      text = '有更新';
      btnCls = 'has-alert';
      accText = pendingLine > 0 ? 'LINE ' + pendingLine : '有更新';
      accCls = 'warn';
    } else if (!cloudOn && folderSt.permissionState === 'disconnected' && !lineCfg) {
      dotCls = 'offline';
      text = '本機';
      accText = '未連線';
      accCls = '';
    }

    if (dot) dot.className = 'sync-dot ' + dotCls;
    if (label) label.textContent = text;
    if (btn) {
      btn.classList.remove('has-alert', 'has-error');
      if (btnCls) btn.classList.add(btnCls);
    }
    if (badge) {
      badge.hidden = pendingLine === 0;
      badge.textContent = String(pendingLine);
    }
    if (accTag) {
      accTag.classList.remove('live', 'warn');
      if (accCls) accTag.classList.add(accCls);
      accTag.textContent = accText;
    }
  }

  function updateLineSyncUI() {
    if (!LS) return;
    const configured = LS.isConfigured(state.settings);
    const hasPending = configured && linePendingCount > 0;
    const pullBtn = $('inbox-pull-line-btn');
    const settingsPullBtn = $('settings-pull-line-btn');
    const inboxBadge = $('inbox-line-badge');
    const settingsBadge = $('settings-line-badge');
    const tag = $('line-settings-tag');

    if (pullBtn) {
      pullBtn.hidden = !configured;
      pullBtn.classList.toggle('btn-line-alert', hasPending);
    }
    if (settingsPullBtn) {
      settingsPullBtn.hidden = !configured;
      settingsPullBtn.classList.toggle('btn-line-alert', hasPending);
    }
    ['inbox-send-line-btn', 'settings-send-line-btn', 'task-send-line-btn', 'daily-modal-line-btn'].forEach((id) => {
      const btn = $(id);
      if (btn) btn.hidden = !configured;
    });
    if (inboxBadge) {
      inboxBadge.hidden = !hasPending;
      inboxBadge.textContent = String(linePendingCount);
    }
    if (settingsBadge) {
      settingsBadge.hidden = !hasPending;
      settingsBadge.textContent = String(linePendingCount);
    }
    if (tag) {
      tag.classList.remove('live', 'warn', 'claude');
      if (hasPending) {
        tag.textContent = '待收 ' + linePendingCount + ' 則';
        tag.classList.add('warn');
      } else if (configured) {
        tag.textContent = '已啟用';
        tag.classList.add('live');
      } else {
        tag.textContent = '未設定';
      }
    }
  }

  async function refreshLinePending(opts) {
    const options = opts || {};
    if (!LS || !LS.isConfigured(state.settings) || isPingingLine) return;
    const now = Date.now();
    if (!options.force && lastLinePingAt && now - lastLinePingAt < 10000) return;

    isPingingLine = true;
    lastLinePingAt = now;
    try {
      const res = await LS.checkPending(state.settings);
      if (res && res.ok) {
        const prev = linePendingCount;
        linePendingCount = Number(res.pendingCount || 0);
        updateGlobalBadges();
        if (options.notifyOnIncrease && linePendingCount > prev) {
          showToast('📩 LINE 有 ' + linePendingCount + ' 則新訊息，點「收 LINE」即可匯入');
        }
        if (
          state.settings &&
          state.settings.cloudSyncEnabled &&
          res.canCloudSync &&
          Number(res.cloudRev || 0) > Number(state.settings.cloudSyncRev || 0) &&
          !isSyncingCloud
        ) {
          syncWithCloud({ mode: 'auto', silent: true });
        }
      }
    } finally {
      isPingingLine = false;
    }
  }

  function updateProjectDatalist() {
    const dl = $('project-datalist');
    if (!dl) return;
    const list = typeof S.getAllProjects === 'function' ? S.getAllProjects(state) : S.getProjects(state);
    dl.innerHTML = list
      .map((p) => '<option value="' + esc(p) + '"></option>')
      .join('');
  }

  /* ==================== Render: Today View (V3.0.0) ==================== */
  function formatPagerDateLabel(dateStr) {
    const today = S.todayStr();
    const yesterday = S.offsetDate(-1);
    const parts = String(dateStr || today).split('-');
    const short = parts.length === 3 ? Number(parts[1]) + '/' + Number(parts[2]) : dateStr;
    if (dateStr === today) return short + ' 今天';
    if (dateStr === yesterday) return short + ' 昨天';
    const d = new Date(dateStr + 'T12:00:00');
    const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
    return isNaN(d.getTime()) ? short : short + ' 週' + weekNames[d.getDay()];
  }

  function renderBriefing() {
    // Kept as no-op alias for legacy callers; V3 uses compact expandable focus bar
    renderTodayFocus();
  }

  function renderProposals() {
    const sec = $('proposals-section');
    const list = $('proposals-list');
    const countEl = $('proposals-count');
    const proposals = state.proposals || [];
    if (countEl) countEl.textContent = String(proposals.length);
    if (sec) sec.hidden = proposals.length === 0;
    if (!list) return;

    if (proposals.length === 0) {
      list.innerHTML = '';
      return;
    }

    list.innerHTML = proposals.map((p) => {
      const actionBadge = p.actionType === 'update_task'
        ? '<span class="tag tag-violet">更新進度</span>'
        : '<span class="tag tag-blue">新增任務</span>';
      const prioTag = p.priority === 'high' ? '<span class="tag tag-rose">高優先</span>' : '';
      const imgHtml = p.imageDataUrl
        ? '<img src="' + esc(p.imageDataUrl) + '" alt="截圖附件" class="proposal-thumb" data-lightbox-src="' + esc(p.imageDataUrl) + '">'
        : '';

      return (
        '<article class="proposal-card" data-proposal-id="' + esc(p.id) + '">' +
          '<div class="proposal-meta">' +
            actionBadge +
            '<span class="tag tag-teal">' + esc(p.project || '未分類') + '</span>' +
            prioTag +
          '</div>' +
          '<h3 class="proposal-title">' + esc(p.title) + '</h3>' +
          '<p class="proposal-summary">' + esc(p.summary) + '</p>' +
          (p.dueDate ? '<div class="field-note">建議到期：' + esc(p.dueDate) + '</div>' : '') +
          imgHtml +
          '<div class="proposal-actions">' +
            '<button type="button" class="btn btn-primary btn-sm" data-proposal-approve="' + esc(p.id) + '">核准</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-proposal-edit="' + esc(p.id) + '">微調</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-proposal-skip="' + esc(p.id) + '">略過</button>' +
          '</div>' +
        '</article>'
      );
    }).join('');
  }

  function renderTodayFocus() {
    const info = AI.generateMorningBriefing(state);
    const toggleBtn = $('focus-bar-toggle');
    const summaryEl = $('focus-summary-text');
    const drawer = $('today-focus-drawer');
    const list = $('today-focus-list');

    const parts = [];
    if (info.dueCount > 0) parts.push('逾期/今日 ' + info.dueCount);
    if (info.reviewCount > 0) parts.push('待拍板 ' + info.reviewCount);
    if (info.waitingLongCount > 0) parts.push('久候 ' + info.waitingLongCount);
    const pendingLine = (LS && LS.isConfigured(state.settings)) ? linePendingCount : 0;
    if (pendingLine > 0) parts.push('LINE ' + pendingLine);

    if (summaryEl) {
      summaryEl.textContent = parts.length > 0 ? '📌 ' + parts.join(' · ') : '📌 今日無緊急待辦';
    }
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', focusDrawerOpen ? 'true' : 'false');
    if (drawer) drawer.hidden = !focusDrawerOpen;
    if (!list) return;

    const today = S.todayStr();
    const focus = (state.tasks || []).filter((t) => {
      if (t.status === 'done') return false;
      if (t.status === 'review') return true;
      if (t.dueDate && t.dueDate <= today) return true;
      if (t.status === 'waiting' && S.daysSince(t.waitingSince) >= 3) return true;
      return t.priority === 'high';
    }).slice(0, 8);

    if (focus.length === 0) {
      list.innerHTML = '<div class="empty-state">今日暫無緊急焦點項目。</div>';
      return;
    }

    list.innerHTML = focus.map((t) => {
      const meta = S.STATUS_META[t.status] || S.STATUS_META.todo;
      const waitDays = t.status === 'waiting' ? S.daysSince(t.waitingSince) : 0;
      const dueNote = t.status === 'waiting' && waitDays > 0
        ? '已等 ' + waitDays + ' 天'
        : (t.dueDate ? (t.dueDate < today ? '逾期 ' + t.dueDate : '到期 ' + t.dueDate) : '未定');

      return (
        '<div class="focus-row-v3">' +
          '<button type="button" class="focus-row-main" data-open-task="' + esc(t.id) + '">' +
            '<span class="focus-row-title">' + esc(t.title) + '</span>' +
            '<span class="focus-row-meta">' + esc(meta.label) + ' · ' + esc(t.project || '未分類') + ' · ' + esc(dueNote) + '</span>' +
          '</button>' +
          '<button type="button" class="focus-done-btn" data-quick-done="' + esc(t.id) + '" title="標記完成" aria-label="標記完成">✓</button>' +
        '</div>'
      );
    }).join('');
  }

  function renderInboxProjectPills() {
    const sel = $('inbox-project-select');
    const projects = typeof S.getAllProjects === 'function' ? S.getAllProjects(state) : S.getProjects(state);
    const list = projects.slice();
    if (activeInboxProject !== 'auto' && !list.includes(activeInboxProject)) {
      list.unshift(activeInboxProject);
    }
    if (sel) {
      sel.innerHTML = '<option value="auto">自動歸類</option>' +
        list.map((p) => '<option value="' + esc(p) + '">' + esc(p) + '</option>').join('');
      sel.value = activeInboxProject || 'auto';
    }
    renderInboxBadgesRow();
  }

  function renderInboxBadgesRow() {
    const row = $('inbox-badges-row');
    const lockedChip = $('inbox-locked-project');
    const lockedName = $('inbox-locked-project-name');
    const dateGuard = $('inbox-date-guard');
    const dateGuardText = $('inbox-date-guard-text');
    const dateToggle = $('inbox-target-date-toggle');
    const recordBtn = $('inbox-record-btn');

    const isLocked = activeInboxProject && activeInboxProject !== 'auto';
    const isPastDate = selectedLogDate && selectedLogDate !== S.todayStr();

    if (lockedChip) lockedChip.hidden = !isLocked;
    if (lockedName && isLocked) lockedName.textContent = '📌 ' + activeInboxProject;

    if (dateGuard) dateGuard.hidden = !isPastDate;
    if (isPastDate) {
      const short = formatPagerDateLabel(selectedLogDate);
      if (dateGuardText) dateGuardText.textContent = recordToSelectedDate ? '將補記到 ' + short : '正檢視 ' + short;
      if (dateToggle) dateToggle.textContent = recordToSelectedDate ? '改記今天' : '改記這天';
    }
    if (recordBtn) {
      if (isPastDate && recordToSelectedDate) {
        const parts = selectedLogDate.split('-');
        recordBtn.textContent = '記到 ' + Number(parts[1]) + '/' + Number(parts[2]);
      } else {
        recordBtn.textContent = '記錄';
      }
    }
    if (row) row.hidden = !isLocked && !isPastDate;
  }

  function renderInboxTagChips() {
    const wrap = $('inbox-tag-chips');
    if (!wrap) return;
    const tags = typeof S.getLogTags === 'function' ? S.getLogTags(state) : ['異常', '決策', '成果', '待確認'];
    const parts = tags.map((t) => {
      if (isManagingTags) {
        return (
          '<span class="tag-chip tag-chip-manage">' +
            '<span>#' + esc(t) + '</span>' +
            '<button type="button" class="tag-chip-del" data-delete-tag="' + esc(t) + '" aria-label="刪除標籤 ' + esc(t) + '">×</button>' +
          '</span>'
        );
      }
      return '<button type="button" class="tag-chip" data-insert-tag="#' + esc(t) + '">#' + esc(t) + '</button>';
    });
    parts.push('<button type="button" class="tag-chip tag-chip-action" data-open-add-tag="1">+</button>');
    parts.push('<button type="button" class="tag-chip tag-chip-action ' + (isManagingTags ? 'active' : '') + '" data-toggle-manage-tags="1">' + (isManagingTags ? '完成' : '管理') + '</button>');
    wrap.innerHTML = parts.join('');
  }

  function autoRegisterTagsFromText(text) {
    if (!S || typeof S.extractTagsFromText !== 'function' || typeof S.getLogTags !== 'function') return [];
    const found = S.extractTagsFromText(text);
    if (found.length === 0) return [];
    const current = S.getLogTags(state);
    const added = [];
    found.forEach((raw) => {
      const t = typeof S.normalizeTagName === 'function' ? S.normalizeTagName(raw) : raw;
      if (t && !current.includes(t)) {
        current.push(t);
        added.push(t);
      }
    });
    if (added.length > 0) {
      state.customTags = current;
      state.customTagsUpdatedAt = new Date().toISOString();
    }
    return added;
  }

  function addCustomLogTag(raw) {
    const t = typeof S.normalizeTagName === 'function' ? S.normalizeTagName(raw) : String(raw || '').trim().replace(/^#+/, '');
    if (!t) {
      showToast('請輸入有效的標籤名稱（中英文或數字）', 'error');
      return false;
    }
    const current = typeof S.getLogTags === 'function' ? S.getLogTags(state) : [];
    if (current.includes(t)) {
      showToast('標籤 #' + t + ' 已經存在');
      return false;
    }
    current.push(t);
    state.customTags = current;
    state.customTagsUpdatedAt = new Date().toISOString();
    persist();
    renderInboxTagChips();
    renderWorkLogs();
    showToast('已新增標籤 #' + t, 'success');
    return true;
  }

  function renderToday() {
    updateGlobalBadges();
    renderBriefing();
    renderInboxProjectPills();
    renderInboxTagChips();
    renderProposals();
    renderTodayFocus();
    renderWorkLogs();
  }

  function appendWorkLog(entry) {
    if (!Array.isArray(state.workLogs)) state.workLogs = [];
    const text = String((entry && entry.text) || '').trim();
    const imageDataUrl = (entry && entry.imageDataUrl) || '';
    if (!text && !imageDataUrl) return null;
    const date = (entry && entry.date) || S.todayStr();
    const time = (entry && entry.time) || S.nowTimeStr();
    const source = (entry && entry.source) || activeSource || '手動';
    const tags = (entry && Array.isArray(entry.tags)) ? entry.tags : S.extractTagsFromText(text);
    const knownProjects = typeof S.getAllProjects === 'function' ? S.getAllProjects(state) : S.getProjects(state);
    const chosenProj = (entry && entry.project) || (activeInboxProject && activeInboxProject !== 'auto' ? activeInboxProject : '');
    const project = chosenProj || S.detectProjectFromText(text, knownProjects);
    const log = {
      id: S.genId('log'),
      date,
      time,
      project,
      source,
      tags,
      text,
      imageDataUrl,
      createdAt: new Date().toISOString()
    };
    state.workLogs.unshift(log);
    return log;
  }

  function renderSingleWorkLogItem(log, opts) {
    const options = opts || {};
    const tags = Array.isArray(log.tags) ? log.tags : [];
    const tagHtml = tags.map((t) => {
      const cls = t === '異常' ? 'tag-rose' : (t === '待確認' ? 'tag-amber' : (t === '成果' ? 'tag-emerald' : 'tag-violet'));
      return '<span class="tag ' + cls + '">#' + esc(t) + '</span>';
    }).join('');
    const imgHtml = log.imageDataUrl
      ? '<img src="' + esc(log.imageDataUrl) + '" alt="日誌附圖" class="proposal-thumb" data-lightbox-src="' + esc(log.imageDataUrl) + '">'
      : '';
    const projBadge = options.hideProject
      ? ''
      : '<span class="tag tag-blue">' + esc(log.project || '一般紀錄') + '</span>';
    const linkedTask = log.linkedTaskId ? (state.tasks || []).find((t) => t && t.id === log.linkedTaskId) : null;
    const linkedHtml = linkedTask
      ? '<button type="button" class="worklog-linked-pill" data-open-task="' + esc(linkedTask.id) + '">已轉任務</button>'
      : '<button type="button" class="btn btn-soft btn-sm" data-log-to-task="' + esc(log.id) + '">轉任務</button>';
    const hlClass = highlightedLogId && highlightedLogId === log.id ? ' worklog-highlight' : '';
    return (
      '<article class="worklog-item' + hlClass + '" data-log-id="' + esc(log.id) + '">' +
        '<div class="worklog-head">' +
          '<div class="worklog-meta">' +
            '<span class="worklog-time">' + esc(log.time || '') + '</span>' +
            projBadge +
            tagHtml +
          '</div>' +
          '<div class="worklog-actions">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-log-edit="' + esc(log.id) + '">編輯</button>' +
            linkedHtml +
            '<button type="button" class="btn btn-danger-ghost btn-sm" data-log-delete="' + esc(log.id) + '">刪除</button>' +
          '</div>' +
        '</div>' +
        (log.text ? '<div class="worklog-text">' + esc(log.text) + '</div>' : '') +
        imgHtml +
      '</article>'
    );
  }

  function renderWorkLogs() {
    const list = $('worklogs-list');
    const dateBtn = $('worklog-date-btn');
    const datePicker = $('worklog-date-picker');
    const nextBtn = $('worklog-date-next');
    const today = S.todayStr();
    if (!selectedLogDate) selectedLogDate = today;
    if (selectedLogDate > today) selectedLogDate = today;

    if (dateBtn) dateBtn.textContent = formatPagerDateLabel(selectedLogDate);
    if (datePicker) {
      datePicker.value = selectedLogDate;
      datePicker.max = today;
    }
    if (nextBtn) nextBtn.disabled = selectedLogDate >= today;
    renderInboxBadgesRow();

    if (!list) return;

    document.querySelectorAll('#worklogs-dim-switch .pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.worklogGroup === worklogGroupBy);
    });

    const filtered = (Array.isArray(state.workLogs) ? state.workLogs : [])
      .filter((log) => log && log.date === selectedLogDate)
      .sort((a, b) => String(b.createdAt || b.time || '').localeCompare(String(a.createdAt || a.time || '')));

    if (filtered.length === 0) {
      const latestLog = (Array.isArray(state.workLogs) ? state.workLogs : [])
        .filter((l) => l && l.date)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
      const jumpBtn = (latestLog && latestLog.date !== selectedLogDate)
        ? '<div style="margin-top:10px;"><button type="button" class="btn btn-soft btn-sm" id="jump-latest-log-btn" data-jump-date="' + esc(latestLog.date) + '">跳到最近紀錄（' + esc(formatPagerDateLabel(latestLog.date)) + '）</button></div>'
        : '';
      list.innerHTML = '<div class="empty-state">' + esc(formatPagerDateLabel(selectedLogDate)) + ' 尚無紀錄' + jumpBtn + '</div>';
      return;
    }

    if (worklogGroupBy === 'project') {
      const groupsMap = new Map();
      filtered.forEach((log) => {
        const key = log.project || '一般紀錄';
        if (!groupsMap.has(key)) groupsMap.set(key, []);
        groupsMap.get(key).push(log);
      });
      const keys = Array.from(groupsMap.keys()).sort((a, b) => {
        if (a === '一般紀錄') return 1;
        if (b === '一般紀錄') return -1;
        return a.localeCompare(b, 'zh-Hant');
      });
      list.innerHTML = keys.map((key) => {
        const items = groupsMap.get(key);
        return (
          '<section class="worklog-group">' +
            '<div class="worklog-group-head">' +
              '<div class="worklog-group-title-wrap">' +
                '<h3 class="worklog-group-title">' + esc(key) + '</h3>' +
                '<span class="col-count">' + items.length + '</span>' +
              '</div>' +
              '<button type="button" class="btn btn-soft btn-sm" data-append-project="' + esc(key) + '">追加</button>' +
            '</div>' +
            '<div class="worklog-group-body">' +
              items.map((l) => renderSingleWorkLogItem(l, { hideProject: true })).join('') +
            '</div>' +
          '</section>'
        );
      }).join('');
      return;
    }

    list.innerHTML = filtered.map((l) => renderSingleWorkLogItem(l, { hideProject: false })).join('');
  }

  /* ==================== Render: Kanban Board ==================== */
  function getActiveBoardView() {
    const views = typeof S.getBoardViews === 'function' ? S.getBoardViews(state) : [];
    const found = views.find((v) => v.id === activeBoardViewId);
    if (found) return found;
    if (views.length > 0) {
      activeBoardViewId = views[0].id;
      return views[0];
    }
    return {
      id: 'v_status',
      name: '依狀態',
      groupBy: 'status',
      layout: 'card',
      filters: { project: 'all', priority: 'all', status: 'all' }
    };
  }

  function applyViewFilters(tasks, view) {
    const f = (view && view.filters) || {};
    return tasks.filter((t) => {
      if (f.project && f.project !== 'all' && t.project !== f.project) return false;
      if (f.priority === 'high' && t.priority !== 'high') return false;
      if (f.priority === 'medium_low' && t.priority === 'high') return false;
      if (f.status && f.status !== 'all') {
        if (f.status === 'active' && t.status === 'done') return false;
        else if (f.status === 'stale' && !(t.status === 'waiting' && S.daysSince(t.waitingSince) >= 3)) return false;
        else if (f.status === 'incomplete') {
          const hint = typeof S.getTaskClosureHints === 'function' ? S.getTaskClosureHints(t) : { complete: true };
          if (hint.complete) return false;
        } else if (['todo', 'ai_working', 'review', 'waiting', 'done'].includes(f.status) && t.status !== f.status) {
          return false;
        }
      }
      return true;
    });
  }

  function describeViewFilters(view) {
    const f = (view && view.filters) || {};
    const statusMap = {
      active: '未完成',
      todo: '待處理',
      ai_working: '交給 AI',
      review: '待我拍板',
      waiting: '等對方回覆',
      stale: '久候 ≥3 天',
      incomplete: '尚缺閉環',
      done: '已完成'
    };
    const parts = [];
    if (f.project && f.project !== 'all') parts.push(f.project);
    if (f.priority === 'high') parts.push('僅高優先');
    else if (f.priority === 'medium_low') parts.push('中低優先');
    if (f.status && f.status !== 'all' && statusMap[f.status]) parts.push(statusMap[f.status]);
    return parts.join(' · ');
  }

  function isTaskUrgent(t, urgentCutoff) {
    if (t.dueDate && t.dueDate <= urgentCutoff) return true;
    if (t.status === 'waiting' && S.daysSince(t.waitingSince) >= 3) return true;
    return false;
  }

  function getTaskTimeDate(t, timeField) {
    if (!t) return '';
    if (timeField === 'updated') return S.toLocalDateStr(t.updatedAt || t.createdAt);
    if (timeField === 'created') return S.toLocalDateStr(t.createdAt);
    if (timeField === 'completed') return S.toLocalDateStr(t.completedAt || (t.status === 'done' ? t.updatedAt : ''));
    return String(t.dueDate || '');
  }

  function formatTaskTimeDisplay(t, today, timeField) {
    if (timeField === 'updated') {
      const d = getTaskTimeDate(t, 'updated');
      return '<span class="task-due">' + esc(d ? '更新 ' + d : '未記錄') + '</span>';
    }
    if (timeField === 'created') {
      const d = getTaskTimeDate(t, 'created');
      return '<span class="task-due">' + esc(d ? '建立 ' + d : '未記錄') + '</span>';
    }
    if (timeField === 'completed') {
      const d = getTaskTimeDate(t, 'completed');
      return '<span class="task-due">' + esc(d ? '完成 ' + d : '未完成') + '</span>';
    }
    if (t.dueDate && t.dueDate < today && t.status !== 'done') {
      return '<span class="task-due overdue">逾期 ' + esc(t.dueDate) + '</span>';
    }
    if (t.status === 'done' && t.completedAt) {
      return '<span class="task-due">完成 ' + esc(t.completedAt) + '</span>';
    }
    return '<span class="task-due">' + esc(t.dueDate || '未定') + '</span>';
  }

  function renderTimeFieldBar(activeView) {
    const bar = $('board-time-field-bar');
    if (!bar) return;
    if (!activeView || activeView.groupBy !== 'time') {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    const current = activeView.timeField || 'due';
    const defs = [
      { key: 'due', label: '到期' },
      { key: 'updated', label: '更新' },
      { key: 'created', label: '建立' },
      { key: 'completed', label: '完成' }
    ];
    bar.hidden = false;
    bar.innerHTML =
      '<span class="time-field-label">時間基準</span>' +
      '<div class="view-dim-switch">' +
        defs.map((d) =>
          '<button type="button" class="pill ' + (current === d.key ? 'active' : '') + '" data-time-field="' + d.key + '">' + d.label + '</button>'
        ).join('') +
      '</div>';
  }

  function sortTasksForTable(list, activeTimeField) {
    if (tableSortBy === 'default') return list;
    const prioRank = { high: 0, medium: 1, low: 2 };
    const statusOrderMap = { todo: 0, ai_working: 1, review: 2, waiting: 3, done: 4 };
    const mult = tableSortDir === 'desc' ? -1 : 1;
    const tf = activeTimeField || 'due';
    return list.slice().sort((a, b) => {
      let cmp = 0;
      if (tableSortBy === 'priority') {
        const pa = prioRank[a.priority] != null ? prioRank[a.priority] : 1;
        const pb = prioRank[b.priority] != null ? prioRank[b.priority] : 1;
        cmp = pa - pb;
      } else if (tableSortBy === 'title') {
        cmp = String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hant');
      } else if (tableSortBy === 'project') {
        cmp = String(a.project || '').localeCompare(String(b.project || ''), 'zh-Hant');
      } else if (tableSortBy === 'status') {
        const sa = statusOrderMap[a.status] != null ? statusOrderMap[a.status] : 9;
        const sb = statusOrderMap[b.status] != null ? statusOrderMap[b.status] : 9;
        cmp = sa - sb;
      } else if (tableSortBy === 'dueDate') {
        const da = getTaskTimeDate(a, tf) || '9999-99-99';
        const db = getTaskTimeDate(b, tf) || '9999-99-99';
        cmp = da.localeCompare(db);
      }
      if (cmp !== 0) return cmp * mult;
      return String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
    });
  }

  function closeBoardPopover() {
    boardPopoverOpen = false;
    const pop = $('board-more-popover');
    const btn = $('board-more-views-btn');
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function renderBoardViewsBar(views, activeId) {
    const wrap = $('board-dim-switch');
    const pop = $('board-more-popover');
    const moreBtn = $('board-more-views-btn');
    const coreIds = ['v_status', 'v_matrix', 'v_person'];
    const shortLabels = { v_status: '狀態', v_matrix: '緩急', v_person: '對象' };

    const coreViews = coreIds.map((cid) => views.find((v) => v.id === cid)).filter(Boolean);
    const extraViews = views.filter((v) => !coreIds.includes(v.id));
    const activeInExtra = extraViews.find((v) => v.id === activeId);

    if (wrap) {
      wrap.innerHTML = coreViews.map((v) => {
        const lbl = shortLabels[v.id] || v.name;
        return '<button type="button" class="pill ' + (v.id === activeId ? 'active' : '') + '" data-board-view="' + esc(v.id) + '">' + esc(lbl) + '</button>';
      }).join('');
    }
    if (moreBtn) {
      moreBtn.classList.toggle('active', Boolean(activeInExtra));
      moreBtn.textContent = (activeInExtra ? activeInExtra.name : '更多') + ' ▾';
      moreBtn.setAttribute('aria-expanded', boardPopoverOpen ? 'true' : 'false');
    }
    if (pop) {
      const itemsHtml = extraViews.map((v) => {
        const delBtn = isManagingBoardViews
          ? '<button type="button" class="popover-del-btn" data-delete-view="' + esc(v.id) + '" aria-label="刪除視角">×</button>'
          : '';
        return (
          '<div class="popover-item-row">' +
            '<button type="button" class="popover-item ' + (v.id === activeId ? 'active' : '') + '" data-board-view="' + esc(v.id) + '">' + esc(v.name) + '</button>' +
            delBtn +
          '</div>'
        );
      }).join('');
      const staleCount = (state.tasks || []).filter((t) => t && t.status === 'waiting' && S.daysSince(t.waitingSince) >= 3).length;
      const staleItem = staleCount > 0
        ? '<button type="button" class="popover-item ' + (boardStaleOnly ? 'active' : '') + '" id="board-stale-filter-btn">只看久候（' + staleCount + '）</button>'
        : '';
      pop.innerHTML =
        itemsHtml +
        staleItem +
        '<div class="popover-divider"></div>' +
        '<button type="button" class="popover-item" data-open-add-view="1">+ 新增視角</button>' +
        '<button type="button" class="popover-item ' + (isManagingBoardViews ? 'active' : '') + '" data-toggle-manage-views="1">' + (isManagingBoardViews ? '完成管理' : '管理視角') + '</button>' +
        '<button type="button" class="popover-item" data-reset-views="1">還原預設</button>';
      pop.hidden = !boardPopoverOpen;
    }
  }

  function renderBoardTable(board, buckets, today, activeView, hiddenDoneCount, activeTimeField, hiddenActiveCount) {
    const tf = activeTimeField || 'due';
    const timeHeaderMap = {
      due: '到期 / 等待',
      updated: '更新時間',
      created: '建立時間',
      completed: '完成時間'
    };
    const timeSortLabelMap = {
      due: '到期',
      updated: '更新',
      created: '建立',
      completed: '完成'
    };
    const buildBottomNote = () => {
      if (activeView.groupBy === 'matrix' && hiddenDoneCount > 0) {
        return '<div class="matrix-done-note">已完成任務 ' + hiddenDoneCount + ' 筆已自動隱藏（可切到「依狀態」檢視）</div>';
      }
      if (activeView.groupBy === 'time' && tf === 'completed' && hiddenActiveCount > 0) {
        return '<div class="matrix-done-note">另有 ' + hiddenActiveCount + ' 筆未完成任務（可切回「到期」或「依狀態」檢視）</div>';
      }
      return '';
    };

    const totalCount = buckets.reduce((acc, b) => acc + b.tasks.length, 0);
    if (totalCount === 0) {
      board.innerHTML = '<div class="empty-state">目前沒有符合篩選條件的任務。</div>' + buildBottomNote();
      return;
    }

    const mobileSortDefs = [
      { key: 'default', label: '預設' },
      { key: 'priority', label: '重要' },
      { key: 'dueDate', label: timeSortLabelMap[tf] || '到期' },
      { key: 'status', label: '狀態' }
    ];
    const mobileSortBar =
      '<div class="table-mobile-sort-bar" role="group" aria-label="表格排序">' +
        '<span class="field-note" style="flex-shrink:0;">排序：</span>' +
        mobileSortDefs.map((s) => {
          const isActive = tableSortBy === s.key;
          const arrow = isActive && s.key !== 'default' ? (tableSortDir === 'desc' ? ' ↓' : ' ↑') : '';
          return '<button type="button" class="pill ' + (isActive ? 'active' : '') + '" data-table-sort="' + s.key + '">' + s.label + arrow + '</button>';
        }).join('') +
      '</div>';

    const sortHeader = (key, label) => {
      const isActive = tableSortBy === key;
      const arrow = isActive ? (tableSortDir === 'desc' ? ' ↓' : ' ↑') : '';
      return '<button type="button" class="table-sort-btn ' + (isActive ? 'active' : '') + '" data-table-sort="' + key + '">' + label + arrow + '</button>';
    };

    const visibleBuckets = activeView.groupBy === 'none'
      ? buckets
      : buckets.filter((b) => b.tasks.length > 0);

    const groupsHtml = visibleBuckets.map((b) => {
      const rows = sortTasksForTable(b.tasks, tf).map((t) => {
        const isHigh = t.priority === 'high';
        const isRunningAI = processingTaskIds.has(t.id);
        const isQueuedClaude = t.status === 'ai_working' && !isRunningAI;
        const agingDays = t.status === 'waiting' ? S.daysSince(t.waitingSince) : 0;
        const agingClass = t.status === 'waiting'
          ? (agingDays >= 7 ? 'aging-stale' : (agingDays >= 3 ? 'aging-warn' : ''))
          : '';

        const dueHtml = formatTaskTimeDisplay(t, today, tf);

        let waitHtml = '';
        if (t.status === 'waiting') {
          const wCls = agingDays >= 7 ? 'tag-rose' : (agingDays >= 3 ? 'tag-amber' : 'tag-teal');
          waitHtml = '<span class="tag ' + wCls + '">等 ' + agingDays + ' 天</span>';
        }

        const closureHint = typeof S.getTaskClosureHints === 'function'
          ? S.getTaskClosureHints(t)
          : { missing: [], complete: true, cardTag: '' };
        let inlineTagsHtml = '';
        if (b.showAllClosureChips) {
          if (closureHint.complete) {
            inlineTagsHtml = '<div class="table-inline-tags"><span class="tag tag-emerald">閉環齊全</span></div>';
          } else {
            inlineTagsHtml = '<div class="table-inline-tags">' +
              closureHint.missing.map((m) =>
                '<button type="button" class="closure-card-chip" data-closure-task="' + esc(t.id) + '" data-closure-field="' + esc(m.fieldId) + '">' + esc(m.label) + '</button>'
              ).join('') +
            '</div>';
          }
        } else if (closureHint.cardTag) {
          inlineTagsHtml = '<div class="table-inline-tags"><span class="tag tag-hint">' + esc(closureHint.cardTag) + '</span></div>';
        }

        let relayBtn = '';
        if (t.status === 'todo') {
          relayBtn = '<button type="button" class="relay-btn ai" data-relay-ai="' + esc(t.id) + '">交給 AI</button>';
        } else if (isQueuedClaude) {
          relayBtn = '<button type="button" class="relay-btn ai" data-copy-claude-cmd="1">複製指令</button>';
        } else if (t.status === 'review') {
          relayBtn = '<button type="button" class="relay-btn review" data-open-task="' + esc(t.id) + '">檢視拍板</button>';
        } else if (t.status === 'waiting') {
          relayBtn = '<button type="button" class="relay-btn wait" data-relay-followup="' + esc(t.id) + '">草擬催辦</button>';
        }

        const statusOptionsHtml = S.STATUS_ORDER.map((sid) =>
          '<option value="' + sid + '"' + (t.status === sid ? ' selected' : '') + '>' + esc(S.STATUS_META[sid].label) + '</option>'
        ).join('');

        return (
          '<tr class="task-table-row ' + agingClass + '" data-task-id="' + esc(t.id) + '">' +
            '<td class="tcell-star">' +
              '<button type="button" class="prio-star-btn ' + (isHigh ? 'is-high' : '') + '" data-toggle-priority="' + esc(t.id) + '" title="' + (isHigh ? '取消高優先' : '標記高優先（重要）') + '" aria-label="切換重要度">' + (isHigh ? '★' : '☆') + '</button>' +
            '</td>' +
            '<td class="tcell-title">' +
              '<div class="table-task-title">' + esc(t.title) + '</div>' +
              (t.summary ? '<div class="table-task-sub">' + esc(t.summary) + '</div>' : '') +
              inlineTagsHtml +
            '</td>' +
            '<td class="tcell-project"><span class="tag tag-blue">' + esc(t.project || '未分類') + '</span></td>' +
            '<td class="tcell-status">' +
              '<select class="table-status-select status-' + esc(t.status) + '" data-inline-status="' + esc(t.id) + '" aria-label="任務狀態">' +
                statusOptionsHtml +
              '</select>' +
            '</td>' +
            '<td class="tcell-due"><div class="tcell-due-wrap">' + dueHtml + waitHtml + '</div></td>' +
            '<td class="tcell-action"><div class="tcell-action-wrap">' +
              (t.waitingOn ? '<span class="table-waiting-on" title="' + esc(t.waitingOn) + '">' + esc(t.waitingOn) + '</span>' : '') +
              relayBtn +
            '</div></td>' +
          '</tr>'
        );
      }).join('');

      const groupHead = activeView.groupBy === 'none'
        ? ''
        : (
          '<div class="task-table-group-head">' +
            '<div class="col-title-wrap">' +
              '<span class="col-dot ' + esc(b.dotClass) + '"></span>' +
              '<h2 class="col-title">' + esc(b.label) + '</h2>' +
              (b.subhint ? '<span class="col-subhint">' + esc(b.subhint) + '</span>' : '') +
            '</div>' +
            '<span class="col-count">' + b.tasks.length + '</span>' +
          '</div>'
        );

      return (
        '<section class="task-table-group">' +
          groupHead +
          '<table class="task-table">' +
            '<thead><tr>' +
              '<th class="th-star">' + sortHeader('priority', '重要') + '</th>' +
              '<th>' + sortHeader('title', '任務') + '</th>' +
              '<th>' + sortHeader('project', '專案') + '</th>' +
              '<th>' + sortHeader('status', '狀態') + '</th>' +
              '<th>' + sortHeader('dueDate', timeHeaderMap[tf] || '到期 / 等待') + '</th>' +
              '<th>對象 / 操作</th>' +
            '</tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</section>'
      );
    }).join('');

    board.innerHTML = mobileSortBar + groupsHtml + buildBottomNote();
  }

  function renderBoard() {
    updateGlobalBadges();
    updateProjectDatalist();

    const views = typeof S.getBoardViews === 'function' ? S.getBoardViews(state) : [];
    const activeView = getActiveBoardView();
    const boardViewBy = activeView.groupBy || 'status';
    const isTable = activeView.layout === 'table';

    const projects = S.getProjects(state);
    if (boardProjectFilter !== 'all' && !projects.includes(boardProjectFilter)) {
      boardProjectFilter = 'all';
    }

    const staleWaitingCount = (state.tasks || []).filter((t) =>
      t && t.status === 'waiting' && S.daysSince(t.waitingSince) >= 3
    ).length;
    if (staleWaitingCount === 0 && boardStaleOnly) {
      boardStaleOnly = false;
    }

    renderBoardViewsBar(views, activeView.id);
    renderTimeFieldBar(activeView);

    const layoutBtn = $('board-layout-toggle');
    if (layoutBtn) {
      layoutBtn.textContent = isTable ? '卡片' : '表格';
      layoutBtn.dataset.boardLayout = isTable ? 'card' : 'table';
    }

    const projSel = $('board-project-select');
    if (projSel) {
      projSel.innerHTML = '<option value="all">全部專案</option>' +
        projects.map((p) => '<option value="' + esc(p) + '">' + esc(p) + '</option>').join('');
      projSel.value = boardProjectFilter;
    }

    const filtered = applyViewFilters(getFilteredTasks(), activeView);
    const todoVisible = filtered.filter((t) => t.status === 'todo');
    const batchAiBtn = $('batch-ai-btn');
    if (batchAiBtn) {
      if (todoVisible.length > 0) {
        batchAiBtn.hidden = false;
        batchAiBtn.textContent = '批次 (' + todoVisible.length + ')';
      } else {
        batchAiBtn.hidden = true;
      }
    }
    const activeTimeField = boardViewBy === 'time' ? (activeView.timeField || 'due') : 'due';
    const today = S.todayStr();
    const weekEnd = S.offsetDate(7);
    const urgentCutoff = S.offsetDate(3);
    const statusRank = { review: 0, waiting: 1, ai_working: 2, todo: 3, done: 4 };
    let buckets = [];
    let hiddenDoneCount = 0;
    let hiddenActiveCount = 0;

    if (boardViewBy === 'status') {
      buckets = S.STATUS_ORDER.map((statusId) => {
        const meta = S.STATUS_META[statusId];
        const colTasks = filtered.filter((t) => t.status === statusId);
        if (statusId === 'waiting') {
          colTasks.sort((a, b) => S.daysSince(b.waitingSince) - S.daysSince(a.waitingSince));
        }
        return {
          id: statusId,
          label: meta.label,
          dotClass: meta.dot,
          tasks: colTasks,
          droppable: !isTable,
          showStatusBadge: false,
          hideProjectBadge: false,
          showAllClosureChips: false,
          showStarToggle: false
        };
      });
    } else if (boardViewBy === 'matrix') {
      const unfinished = filtered.filter((t) => t.status !== 'done');
      hiddenDoneCount = filtered.length - unfinished.length;
      const byUrgentSort = (a, b) => {
        const cmpDue = String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
        if (cmpDue !== 0) return cmpDue;
        return S.daysSince(b.waitingSince) - S.daysSince(a.waitingSince);
      };
      const q1 = [];
      const q2 = [];
      const q3 = [];
      const q4 = [];
      unfinished.forEach((t) => {
        const isHigh = t.priority === 'high';
        const isUrg = isTaskUrgent(t, urgentCutoff);
        if (isHigh && isUrg) q1.push(t);
        else if (isHigh) q2.push(t);
        else if (isUrg) q3.push(t);
        else q4.push(t);
      });
      q1.sort(byUrgentSort);
      q2.sort(byUrgentSort);
      q3.sort(byUrgentSort);
      q4.sort(byUrgentSort);
      buckets = [
        {
          id: 'matrix_q1',
          label: '重要且緊急',
          subhint: '立刻處理',
          dotClass: 'overdue',
          tasks: q1,
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: false,
          showStarToggle: true
        },
        {
          id: 'matrix_q2',
          label: '重要不緊急',
          subhint: '排時間推進',
          dotClass: 'project',
          tasks: q2,
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: false,
          showStarToggle: true
        },
        {
          id: 'matrix_q3',
          label: '緊急不重要',
          subhint: '交給 AI',
          dotClass: 'review',
          tasks: q3,
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: false,
          showStarToggle: true
        },
        {
          id: 'matrix_q4',
          label: '不急不重',
          subhint: '先放著',
          dotClass: 'todo',
          tasks: q4,
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: false,
          showStarToggle: true
        }
      ];
    } else if (boardViewBy === 'time') {
      const days3Ago = S.offsetDate(-2);
      const days7Ago = S.offsetDate(-6);
      const monthStart = today.slice(0, 7) + '-01';

      if (activeTimeField === 'updated') {
        const byUpdDesc = (a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
        const byStale = (a, b) => {
          const aDone = a.status === 'done' ? 1 : 0;
          const bDone = b.status === 'done' ? 1 : 0;
          if (aDone !== bDone) return aDone - bDone;
          return String(a.updatedAt || a.createdAt || '').localeCompare(String(b.updatedAt || b.createdAt || ''));
        };
        buckets = [
          {
            id: 'upd_today',
            label: '今天更新',
            dotClass: 'done',
            tasks: filtered.filter((t) => getTaskTimeDate(t, 'updated') === today).sort(byUpdDesc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'upd_3d',
            label: '近 3 天',
            dotClass: 'week',
            tasks: filtered.filter((t) => {
              const d = getTaskTimeDate(t, 'updated');
              return d && d >= days3Ago && d < today;
            }).sort(byUpdDesc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'upd_7d',
            label: '本週內',
            dotClass: 'review',
            tasks: filtered.filter((t) => {
              const d = getTaskTimeDate(t, 'updated');
              return d && d >= days7Ago && d < days3Ago;
            }).sort(byUpdDesc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'upd_stale',
            label: '超過 7 天未動',
            dotClass: 'overdue',
            tasks: filtered.filter((t) => {
              const d = getTaskTimeDate(t, 'updated');
              return !d || d < days7Ago;
            }).sort(byStale),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          }
        ];
      } else if (activeTimeField === 'created') {
        const byCrtDesc = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        buckets = [
          {
            id: 'crt_today',
            label: '今天建立',
            dotClass: 'done',
            tasks: filtered.filter((t) => getTaskTimeDate(t, 'created') === today).sort(byCrtDesc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'crt_week',
            label: '近 7 天',
            dotClass: 'week',
            tasks: filtered.filter((t) => {
              const d = getTaskTimeDate(t, 'created');
              return d && d >= days7Ago && d < today;
            }).sort(byCrtDesc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'crt_month',
            label: '本月新增',
            dotClass: 'project',
            tasks: filtered.filter((t) => {
              const d = getTaskTimeDate(t, 'created');
              return d && d >= monthStart && d < days7Ago;
            }).sort(byCrtDesc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'crt_older',
            label: '較早建立',
            dotClass: 'todo',
            tasks: filtered.filter((t) => {
              const d = getTaskTimeDate(t, 'created');
              return !d || d < Math.min(monthStart, days7Ago);
            }).sort(byCrtDesc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          }
        ];
      } else if (activeTimeField === 'completed') {
        const doneTasks = filtered.filter((t) => t.status === 'done');
        hiddenActiveCount = filtered.length - doneTasks.length;
        const byCmpDesc = (a, b) => getTaskTimeDate(b, 'completed').localeCompare(getTaskTimeDate(a, 'completed'));
        buckets = [
          {
            id: 'cmp_today',
            label: '今天完成',
            dotClass: 'done',
            tasks: doneTasks.filter((t) => getTaskTimeDate(t, 'completed') === today).sort(byCmpDesc),
            droppable: false,
            showStatusBadge: false,
            hideProjectBadge: false
          },
          {
            id: 'cmp_week',
            label: '近 7 天完成',
            dotClass: 'week',
            tasks: doneTasks.filter((t) => {
              const d = getTaskTimeDate(t, 'completed');
              return d && d >= days7Ago && d < today;
            }).sort(byCmpDesc),
            droppable: false,
            showStatusBadge: false,
            hideProjectBadge: false
          },
          {
            id: 'cmp_month',
            label: '本月完成',
            dotClass: 'project',
            tasks: doneTasks.filter((t) => {
              const d = getTaskTimeDate(t, 'completed');
              return d && d >= monthStart && d < days7Ago;
            }).sort(byCmpDesc),
            droppable: false,
            showStatusBadge: false,
            hideProjectBadge: false
          },
          {
            id: 'cmp_older',
            label: '更早完成',
            dotClass: 'todo',
            tasks: doneTasks.filter((t) => {
              const d = getTaskTimeDate(t, 'completed');
              return !d || d < Math.min(monthStart, days7Ago);
            }).sort(byCmpDesc),
            droppable: false,
            showStatusBadge: false,
            hideProjectBadge: false
          }
        ];
      } else {
        const doneTasks = filtered.filter((t) => t.status === 'done')
          .sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')));
        const activeTasks = filtered.filter((t) => t.status !== 'done');
        const byDueAsc = (a, b) => String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
        buckets = [
          {
            id: 'overdue',
            label: '已逾期',
            dotClass: 'overdue',
            tasks: activeTasks.filter((t) => t.dueDate && t.dueDate < today).sort(byDueAsc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'today',
            label: '今天到期',
            dotClass: 'review',
            tasks: activeTasks.filter((t) => t.dueDate === today).sort(byDueAsc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'week',
            label: '本週內',
            dotClass: 'week',
            tasks: activeTasks.filter((t) => t.dueDate && t.dueDate > today && t.dueDate <= weekEnd).sort(byDueAsc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'later',
            label: '較遠 / 未定',
            dotClass: 'todo',
            tasks: activeTasks.filter((t) => !t.dueDate || t.dueDate > weekEnd).sort(byDueAsc),
            droppable: false,
            showStatusBadge: true,
            hideProjectBadge: false
          },
          {
            id: 'done',
            label: '已完成',
            dotClass: 'done',
            tasks: doneTasks,
            droppable: false,
            showStatusBadge: false,
            hideProjectBadge: false
          }
        ];
      }
    } else if (boardViewBy === 'closure') {
      const hintOf = (t) => typeof S.getTaskClosureHints === 'function'
        ? S.getTaskClosureHints(t)
        : { missing: [], complete: true, cardTag: '' };
      const doneIncomplete = [];
      const waitIncomplete = [];
      const activeIncomplete = [];
      const completeList = [];

      filtered.forEach((t) => {
        const hint = hintOf(t);
        if (hint.complete) {
          completeList.push(t);
        } else if (t.status === 'done') {
          doneIncomplete.push({ task: t, hint });
        } else if (t.status === 'waiting') {
          waitIncomplete.push({ task: t, hint });
        } else {
          activeIncomplete.push({ task: t, hint });
        }
      });

      doneIncomplete.sort((a, b) => {
        const aKeys = a.hint.missing.map((m) => m.key);
        const bKeys = b.hint.missing.map((m) => m.key);
        const aTop = (aKeys.includes('summary') || aKeys.includes('metric')) ? 0 : 1;
        const bTop = (bKeys.includes('summary') || bKeys.includes('metric')) ? 0 : 1;
        if (aTop !== bTop) return aTop - bTop;
        return String(b.task.completedAt || '').localeCompare(String(a.task.completedAt || ''));
      });

      waitIncomplete.sort((a, b) => {
        const aMissWho = a.hint.missing.some((m) => m.key === 'waitingOn') ? 0 : 1;
        const bMissWho = b.hint.missing.some((m) => m.key === 'waitingOn') ? 0 : 1;
        if (aMissWho !== bMissWho) return aMissWho - bMissWho;
        return S.daysSince(b.task.waitingSince) - S.daysSince(a.task.waitingSince);
      });

      activeIncomplete.sort((a, b) => {
        const aUrg = (a.task.priority === 'high' || (a.task.dueDate && a.task.dueDate < today)) ? 0 : 1;
        const bUrg = (b.task.priority === 'high' || (b.task.dueDate && b.task.dueDate < today)) ? 0 : 1;
        if (aUrg !== bUrg) return aUrg - bUrg;
        return String(a.task.dueDate || '9999-99-99').localeCompare(String(b.task.dueDate || '9999-99-99'));
      });

      completeList.sort((a, b) => {
        const ra = statusRank[a.status] != null ? statusRank[a.status] : 9;
        const rb = statusRank[b.status] != null ? statusRank[b.status] : 9;
        if (ra !== rb) return ra - rb;
        return String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
      });

      buckets = [
        {
          id: 'closure_done',
          label: '缺結案 / 量化',
          dotClass: 'overdue',
          tasks: doneIncomplete.map((x) => x.task),
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: true
        },
        {
          id: 'closure_wait',
          label: '缺等待追蹤',
          dotClass: 'waiting',
          tasks: waitIncomplete.map((x) => x.task),
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: true
        },
        {
          id: 'closure_active',
          label: '缺目標 / 排程',
          dotClass: 'review',
          tasks: activeIncomplete.map((x) => x.task),
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: true
        },
        {
          id: 'closure_ok',
          label: '閉環齊全',
          dotClass: 'done',
          tasks: completeList,
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: true
        }
      ];
    } else if (boardViewBy === 'person') {
      const personRank = { waiting: 0, review: 1, ai_working: 2, todo: 3, done: 4 };
      const pMap = new Map();
      filtered.forEach((t) => {
        const key = String(t.waitingOn || '').trim() || '未指定對象';
        if (!pMap.has(key)) pMap.set(key, []);
        pMap.get(key).push(t);
      });
      const pKeys = Array.from(pMap.keys()).sort((a, b) => {
        if (a === '未指定對象') return 1;
        if (b === '未指定對象') return -1;
        const aList = pMap.get(a);
        const bList = pMap.get(b);
        const aWait = aList.filter((x) => x.status === 'waiting');
        const bWait = bList.filter((x) => x.status === 'waiting');
        if (bWait.length !== aWait.length) return bWait.length - aWait.length;
        const aMaxWait = aWait.reduce((m, x) => Math.max(m, S.daysSince(x.waitingSince)), 0);
        const bMaxWait = bWait.reduce((m, x) => Math.max(m, S.daysSince(x.waitingSince)), 0);
        if (bMaxWait !== aMaxWait) return bMaxWait - aMaxWait;
        const aActive = aList.filter((x) => x.status !== 'done').length;
        const bActive = bList.filter((x) => x.status !== 'done').length;
        if (bActive !== aActive) return bActive - aActive;
        return bList.length - aList.length;
      });
      buckets = pKeys.map((pKey) => {
        const colTasks = pMap.get(pKey).slice().sort((a, b) => {
          const ra = personRank[a.status] != null ? personRank[a.status] : 9;
          const rb = personRank[b.status] != null ? personRank[b.status] : 9;
          if (ra !== rb) return ra - rb;
          if (a.status === 'waiting' && b.status === 'waiting') {
            const dw = S.daysSince(b.waitingSince) - S.daysSince(a.waitingSince);
            if (dw !== 0) return dw;
          }
          return String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
        });
        return {
          id: 'person_' + pKey,
          label: pKey,
          dotClass: pKey === '未指定對象' ? 'todo' : 'person',
          tasks: colTasks,
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: false
        };
      });
    } else if (boardViewBy === 'none') {
      buckets = [
        {
          id: 'all_flat',
          label: activeView.name,
          dotClass: 'project',
          tasks: filtered.slice().sort((a, b) => {
            const ra = statusRank[a.status] != null ? statusRank[a.status] : 9;
            const rb = statusRank[b.status] != null ? statusRank[b.status] : 9;
            if (ra !== rb) return ra - rb;
            return String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
          }),
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: false,
          showAllClosureChips: false,
          showStarToggle: false
        }
      ];
    } else {
      const pMap = new Map();
      filtered.forEach((t) => {
        const key = t.project || '一般工作';
        if (!pMap.has(key)) pMap.set(key, []);
        pMap.get(key).push(t);
      });
      const pKeys = Array.from(pMap.keys()).sort((a, b) => {
        const aActive = pMap.get(a).filter((x) => x.status !== 'done').length;
        const bActive = pMap.get(b).filter((x) => x.status !== 'done').length;
        if (bActive !== aActive) return bActive - aActive;
        return pMap.get(b).length - pMap.get(a).length;
      });
      buckets = pKeys.map((pKey) => {
        const colTasks = pMap.get(pKey).slice().sort((a, b) => {
          const ra = statusRank[a.status] != null ? statusRank[a.status] : 9;
          const rb = statusRank[b.status] != null ? statusRank[b.status] : 9;
          if (ra !== rb) return ra - rb;
          return String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
        });
        return {
          id: 'proj_' + pKey,
          label: pKey,
          dotClass: 'project',
          tasks: colTasks,
          droppable: false,
          showStatusBadge: true,
          hideProjectBadge: true,
          showAllClosureChips: false,
          showStarToggle: false
        };
      });
    }

    if (buckets.length > 0 && !buckets.some((b) => b.id === mobileStatusFilter)) {
      const firstNonEmpty = buckets.find((b) => b.tasks.length > 0);
      mobileStatusFilter = firstNonEmpty ? firstNonEmpty.id : buckets[0].id;
    }

    const mobileStrip = $('mobile-status-strip');
    if (mobileStrip) {
      mobileStrip.hidden = isTable || buckets.length <= 1;
      if (!mobileStrip.hidden) {
        mobileStrip.innerHTML = buckets.map((b) =>
          '<button type="button" class="pill ' + (mobileStatusFilter === b.id ? 'active' : '') + '" data-mobile-status="' + esc(b.id) + '">' +
            esc(b.label) + ' (' + b.tasks.length + ')' +
          '</button>'
        ).join('');
      }
    }

    const board = $('kanban-board');
    if (!board) return;
    const isFourCol = boardViewBy === 'closure' || (boardViewBy === 'time' && activeTimeField !== 'due');
    board.classList.toggle('board-layout-table', isTable);
    board.classList.toggle('board-dim-project', !isTable && (boardViewBy === 'project' || boardViewBy === 'person' || boardViewBy === 'none'));
    board.classList.toggle('board-dim-closure', !isTable && isFourCol);
    board.classList.toggle('board-dim-matrix', !isTable && boardViewBy === 'matrix');

    if (isTable) {
      renderBoardTable(board, buckets, today, activeView, hiddenDoneCount, activeTimeField, hiddenActiveCount);
      return;
    }

    if (buckets.length === 0) {
      board.innerHTML = '<div class="empty-state">目前沒有符合篩選條件的任務。</div>';
      return;
    }

    let doneNote = '';
    if (boardViewBy === 'matrix' && hiddenDoneCount > 0) {
      doneNote = '<div class="matrix-done-note">已完成任務 ' + hiddenDoneCount + ' 筆已自動隱藏（可切到「依狀態」檢視）</div>';
    } else if (boardViewBy === 'time' && activeTimeField === 'completed' && hiddenActiveCount > 0) {
      doneNote = '<div class="matrix-done-note">另有 ' + hiddenActiveCount + ' 筆未完成任務（可切回「到期」或「依狀態」檢視）</div>';
    }

    board.innerHTML = buckets.map((b) => {
      const emptyLabel = b.droppable ? '拖曳任務至此' : '目前無項目';
      const cardsHtml = b.tasks.length === 0
        ? '<div class="empty-state" style="padding:18px 12px;font-size:0.88rem;">' + emptyLabel + '</div>'
        : b.tasks.map((t) => renderTaskCard(t, today, {
            draggable: b.droppable,
            showStatusBadge: b.showStatusBadge,
            hideProjectBadge: b.hideProjectBadge,
            showAllClosureChips: Boolean(b.showAllClosureChips),
            showStarToggle: Boolean(b.showStarToggle),
            timeField: activeTimeField
          })).join('');

      return (
        '<div class="kanban-column ' + (mobileStatusFilter === b.id ? 'mobile-active' : '') + '" data-status="' + esc(b.id) + '">' +
          '<div class="col-head">' +
            '<div class="col-title-wrap">' +
              '<span class="col-dot ' + esc(b.dotClass) + '"></span>' +
              '<h2 class="col-title">' + esc(b.label) + '</h2>' +
            '</div>' +
            '<div class="col-title-wrap">' +
              (b.subhint ? '<span class="col-subhint">' + esc(b.subhint) + '</span>' : '') +
              '<span class="col-count">' + b.tasks.length + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="col-cards">' + cardsHtml + '</div>' +
        '</div>'
      );
    }).join('') + doneNote;

    if (boardViewBy === 'status') {
      bindKanbanDragDrop();
    }
  }

  function getFilteredTasks() {
    const kw = boardSearch.trim().toLowerCase();
    return (state.tasks || []).filter((t) => {
      if (boardStaleOnly) {
        if (t.status !== 'waiting' || S.daysSince(t.waitingSince) < 3) return false;
      } else if (boardProjectFilter !== 'all' && t.project !== boardProjectFilter) {
        return false;
      }
      if (kw) {
        const blob = [
          t.title,
          t.project,
          t.summary,
          t.goal,
          t.waitingOn,
          (t.sources || []).join(' '),
          t.rawSource
        ].join(' ').toLowerCase();
        if (!blob.includes(kw)) return false;
      }
      return true;
    });
  }

  function renderTaskCard(t, today, opts) {
    const options = opts || {};
    const isRunningAI = processingTaskIds.has(t.id);
    const isQueuedClaude = t.status === 'ai_working' && !isRunningAI;
    const statusMeta = S.STATUS_META[t.status] || S.STATUS_META.todo;
    const statusBadge = options.showStatusBadge
      ? '<span class="tag ' + statusMeta.tagClass + '">' + esc(statusMeta.label) + '</span>'
      : '';
    const projectBadge = options.hideProjectBadge
      ? ''
      : '<span class="tag tag-blue">' + esc(t.project || '未分類') + '</span>';
    const isDraggable = options.draggable !== false;
    const sourceTags = (t.sources || []).slice(0, 2).map((src) =>
      '<span class="tag tag-slate">' + esc(src) + '</span>'
    ).join('');

    let waitBadge = '';
    let agingClass = '';
    if (t.status === 'waiting') {
      const days = S.daysSince(t.waitingSince);
      if (days >= 7) {
        agingClass = 'aging-stale';
        waitBadge = '<span class="tag tag-rose">已等 ' + days + ' 天</span>';
      } else if (days >= 3) {
        agingClass = 'aging-warn';
        waitBadge = '<span class="tag tag-amber">已等 ' + days + ' 天</span>';
      } else {
        waitBadge = '<span class="tag tag-teal">已等 ' + days + ' 天</span>';
      }
    }

    let prioBadge = '';
    if (t.priority === 'high' && t.status !== 'done') {
      prioBadge = '<span class="tag tag-rose">高優先</span>';
    }

    const dueHtml = formatTaskTimeDisplay(t, today, options.timeField || 'due');

    let relayBtn = '';
    if (t.status === 'todo') {
      relayBtn = '<button type="button" class="relay-btn ai" data-relay-ai="' + esc(t.id) + '">交給 AI</button>';
    } else if (isQueuedClaude) {
      relayBtn = '<button type="button" class="relay-btn ai" data-copy-claude-cmd="1">複製指令</button>';
    } else if (t.status === 'review') {
      relayBtn = '<button type="button" class="relay-btn review" data-open-task="' + esc(t.id) + '">檢視拍板</button>';
    } else if (t.status === 'waiting') {
      relayBtn = '<button type="button" class="relay-btn wait" data-relay-followup="' + esc(t.id) + '">草擬催辦</button>';
    }

    let bodyHtml = '<p class="task-card-summary">' + esc(t.summary || t.goal || '點擊補充任務脈絡') + '</p>';
    if (isRunningAI) {
      bodyHtml = '<div class="ai-working-badge">AI 整理中…</div>';
    } else if (isQueuedClaude) {
      bodyHtml = '<div class="claude-queue-badge">待 Claude 處理</div>';
    }

    const closureHint = typeof S.getTaskClosureHints === 'function'
      ? S.getTaskClosureHints(t)
      : { missing: [], complete: true, cardTag: '' };
    let hintBadge = '';
    let closureChipsHtml = '';
    if (options.showAllClosureChips) {
      if (closureHint.complete) {
        hintBadge = '<span class="tag tag-emerald">閉環齊全</span>';
      } else if (closureHint.missing.length > 0) {
        closureChipsHtml =
          '<div class="closure-card-chips">' +
            closureHint.missing.map((m) =>
              '<button type="button" class="closure-card-chip" data-closure-task="' + esc(t.id) + '" data-closure-field="' + esc(m.fieldId) + '">' + esc(m.label) + '</button>'
            ).join('') +
          '</div>';
      }
    } else if (closureHint.cardTag) {
      hintBadge = '<span class="tag tag-hint">' + esc(closureHint.cardTag) + '</span>';
    }

    const isHigh = t.priority === 'high';
    const titleHtml = options.showStarToggle
      ? (
        '<div class="task-card-title-row">' +
          '<h3 class="task-card-title">' + esc(t.title) + '</h3>' +
          '<button type="button" class="prio-star-btn ' + (isHigh ? 'is-high' : '') + '" data-toggle-priority="' + esc(t.id) + '" title="' + (isHigh ? '取消高優先' : '標記高優先（重要）') + '" aria-label="切換重要度">' + (isHigh ? '★' : '☆') + '</button>' +
        '</div>'
      )
      : '<h3 class="task-card-title">' + esc(t.title) + '</h3>';

    return (
      '<article class="task-card ' + (isRunningAI ? 'card-ai-loading ' : '') + agingClass + '" draggable="' + (isDraggable ? 'true' : 'false') + '" data-task-id="' + esc(t.id) + '">' +
        '<div class="task-card-tags">' +
          statusBadge +
          projectBadge +
          sourceTags +
          prioBadge +
          waitBadge +
          hintBadge +
        '</div>' +
        titleHtml +
        bodyHtml +
        closureChipsHtml +
        '<div class="task-card-foot">' +
          dueHtml +
          relayBtn +
        '</div>' +
      '</article>'
    );
  }

  function bindKanbanDragDrop() {
    document.querySelectorAll('.task-card').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        draggingTaskId = card.dataset.taskId;
        card.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', draggingTaskId);
        }
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        document.querySelectorAll('.kanban-column').forEach((c) => c.classList.remove('drag-over'));
      });
    });

    document.querySelectorAll('.kanban-column').forEach((col) => {
      col.addEventListener('dragover', (e) => {
        e.preventDefault();
        col.classList.add('drag-over');
      });
      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) {
          col.classList.remove('drag-over');
        }
      });
      col.addEventListener('drop', (e) => {
        e.preventDefault();
        col.classList.remove('drag-over');
        const id = draggingTaskId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : '');
        const newStatus = col.dataset.status;
        if (id && newStatus) {
          moveTaskStatus(id, newStatus);
        }
        draggingTaskId = '';
      });
    });
  }

  /* ==================== AI State-Driven Task Transitions ==================== */
  function needsAiDispatchGuard(task) {
    return Boolean(task && !String(task.goal || '').trim() && !String(task.summary || '').trim());
  }

  function openAiGuardModal(task, keepModalOpen) {
    pendingAiGuard = { taskId: task.id, keepModalOpen: Boolean(keepModalOpen) };
    const descEl = $('ai-guard-desc');
    if (descEl) {
      descEl.textContent = '「' + (task.title || '未命名任務') + '」尚未填寫目標或進度摘要，補一句交辦重點會讓 AI 更準確；也可以直接送出。';
    }
    const noteEl = $('ai-guard-note');
    if (noteEl) noteEl.value = '';
    openOverlay('ai-guard-modal');
    setTimeout(() => {
      if (noteEl) noteEl.focus();
    }, 60);
  }

  function updateBatchAiSummary() {
    const listEl = $('batch-ai-list');
    const summaryEl = $('batch-ai-summary');
    const confirmBtn = $('batch-ai-confirm-btn');
    if (!listEl) return;
    const checked = Array.from(listEl.querySelectorAll('input[type="checkbox"]:checked'));
    const checkedIds = new Set(checked.map((c) => c.value));
    const missingCount = batchAiCandidates.filter((t) => checkedIds.has(t.id) && needsAiDispatchGuard(t)).length;
    if (summaryEl) {
      let msg = '已勾選 ' + checked.length + ' / ' + batchAiCandidates.length + ' 項待處理任務';
      if (missingCount > 0) {
        msg += '（其中 ' + missingCount + ' 項尚缺目標/摘要，可直接派工或在下方補充）';
      }
      summaryEl.textContent = msg;
    }
    if (confirmBtn) {
      confirmBtn.disabled = checked.length === 0;
      confirmBtn.textContent = checked.length === 0 ? '確認派工' : '派工 (' + checked.length + ')';
    }
  }

  function openBatchAiModal() {
    const list = applyViewFilters(getFilteredTasks(), getActiveBoardView()).filter((t) => t.status === 'todo');
    if (list.length === 0) {
      showToast('目前畫面沒有「待處理」任務', 'error');
      return;
    }
    batchAiCandidates = list;
    const listEl = $('batch-ai-list');
    if (listEl) {
      listEl.innerHTML = list.map((t) => {
        const missingTag = needsAiDispatchGuard(t)
          ? '<span class="tag tag-hint">尚缺目標/摘要</span>'
          : '';
        const dueTag = t.dueDate ? '<span class="tag tag-slate">到期 ' + esc(t.dueDate) + '</span>' : '';
        return (
          '<label class="batch-ai-item">' +
            '<input type="checkbox" value="' + esc(t.id) + '" checked>' +
            '<div class="batch-ai-item-body">' +
              '<div class="batch-ai-item-title">' + esc(t.title || '未命名任務') + '</div>' +
              '<div class="batch-ai-item-meta">' +
                '<span class="tag tag-blue">' + esc(t.project || '未分類') + '</span>' +
                dueTag +
                missingTag +
              '</div>' +
            '</div>' +
          '</label>'
        );
      }).join('');
    }
    if ($('batch-ai-note')) $('batch-ai-note').value = '';
    updateBatchAiSummary();
    openOverlay('batch-ai-modal');
  }

  function buildBatchContextPack(tasks, sharedNote) {
    const lines = [
      '# MyCloudOffice 批次派工脈絡包（共 ' + tasks.length + ' 項）',
      '',
      '- **派工日期**：' + S.todayStr()
    ];
    if (sharedNote) {
      lines.push('', '## 本次共同交辦說明', sharedNote);
    }
    lines.push('', '## 任務清單');
    tasks.forEach((t, idx) => {
      lines.push(
        '',
        '### ' + (idx + 1) + '. ' + (t.title || '未命名任務'),
        '- **專案**：' + (t.project || '未分類') + '｜**優先級**：' + (t.priority || 'medium') + '｜**到期日**：' + (t.dueDate || '未定'),
        '- **目標**：' + (t.goal || '尚未填寫'),
        '- **背景限制**：' + (t.context || '尚未填寫'),
        '- **進度摘要**：' + (t.summary || '尚未填寫'),
        '- **阻塞點**：' + (t.blocker || '無')
      );
      if (t.rawSource) lines.push('- **來源脈絡**：' + t.rawSource);
    });
    if (Array.isArray(state.playbook) && state.playbook.length > 0) {
      lines.push('', '## 個人 AI 職場手冊');
      state.playbook.forEach((rule) => lines.push('- ' + rule));
    }
    lines.push('', '請依上述脈絡與職場手冊，逐項產出草稿與建議行動方案。');
    return lines.join('\n');
  }

  async function executeBatchAiDispatch(selectedIds, sharedNote) {
    const idSet = new Set(selectedIds || []);
    const targets = state.tasks.filter((t) => idSet.has(t.id) && t.status === 'todo');
    if (targets.length === 0) return;

    const nowIso = new Date().toISOString();
    targets.forEach((t) => {
      if (sharedNote && !String(t.goal || '').trim()) {
        t.goal = sharedNote;
      }
      t.status = 'ai_working';
      t.updatedAt = nowIso;
    });

    if (isClaudeMode()) {
      mobileStatusFilter = 'ai_working';
      clearTimeout(folderSaveTimer);
      S.saveState(state);
      scheduleCloudPush(500);

      if (FS && FS.isConnected()) {
        const res = await writeToFolderAutoMerge();
        if (res && res.conflict) {
          showToast('資料夾已有外部更新，請先點「同步資料夾」', 'error');
        } else {
          const prompt = FS.getClaudePrompt() + (sharedNote ? '\n\n本次補充要求：' + sharedNote : '');
          copyToClipboard(
            prompt,
            res && res.mergedConflict
              ? '已合併外部更動，並將 ' + targets.length + ' 項任務寫入 AI_QUEUE.md！'
              : '已將 ' + targets.length + ' 項任務寫入 AI_QUEUE.md 並複製合併指令！'
          );
        }
      } else {
        copyToClipboard(
          buildBatchContextPack(targets, sharedNote),
          '已將 ' + targets.length + ' 項任務移至「交給 AI」並複製合併脈絡包！'
        );
      }

      renderBoard();
      renderToday();
      return;
    }

    targets.forEach((t) => processingTaskIds.add(t.id));
    mobileStatusFilter = 'ai_working';
    persist();
    renderBoard();

    let doneCount = 0;
    let hadFallback = false;
    for (const t of targets) {
      const startTime = Date.now();
      const result = await AI.processTaskForAI(t, state.playbook, state.settings);
      const elapsed = Date.now() - startTime;
      if (!AI.hasLiveKey(state.settings) && elapsed < 350) {
        await new Promise((r) => setTimeout(r, 350 - elapsed));
      }
      processingTaskIds.delete(t.id);
      t.aiDraft = result.aiDraft || t.aiDraft;
      t.aiOptions = Array.isArray(result.aiOptions) ? result.aiOptions : [];
      if (result.summary) t.summary = result.summary;
      t.status = 'review';
      t.updatedAt = new Date().toISOString();
      if (result.fallbackReason) hadFallback = true;
      doneCount += 1;
      renderBoard();
    }

    mobileStatusFilter = 'review';
    persist();
    renderBoard();
    renderToday();
    showToast(
      hadFallback
        ? '已完成 ' + doneCount + ' 項草稿（部分改用內建引擎）'
        : '已完成 ' + doneCount + ' 項 AI 草稿，移至「待我拍板」',
      hadFallback ? 'error' : 'success'
    );
  }

  function moveTaskStatus(taskId, newStatus) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.status === newStatus && newStatus !== 'ai_working') return;

    if (newStatus === 'ai_working') {
      if (needsAiDispatchGuard(task)) {
        renderBoard();
        openAiGuardModal(task, false);
        return;
      }
      task.status = 'ai_working';
      task.updatedAt = new Date().toISOString();
      persist();
      renderBoard();
      triggerAIForTask(task.id, false, { skipGuard: true });
      return;
    }

    const prevStatus = task.status;
    task.status = newStatus;
    task.updatedAt = new Date().toISOString();

    if (newStatus === 'waiting' && !task.waitingSince) {
      task.waitingSince = S.todayStr();
    }
    if (newStatus === 'done') {
      task.completedAt = S.todayStr();
      persist();
      renderBoard();
      renderToday();
      openSettleModal(task);
      return;
    }

    if (prevStatus === 'done' && newStatus !== 'done') {
      task.completedAt = '';
    }
    persist();
    renderBoard();
    renderToday();
    showToast('已移至「' + S.STATUS_META[newStatus].label + '」');
  }

  async function triggerAIForTask(taskId, keepModalOpen, opts) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    if (keepModalOpen && !$('task-modal').hidden && $('task-id').value === task.id) {
      const liveGoal = $('task-goal') ? $('task-goal').value.trim() : '';
      const liveSummary = $('task-summary') ? $('task-summary').value.trim() : '';
      if (liveGoal && !task.goal) task.goal = liveGoal;
      if (liveSummary && !task.summary) task.summary = liveSummary;
    }

    if (!(opts && opts.skipGuard) && needsAiDispatchGuard(task)) {
      openAiGuardModal(task, Boolean(keepModalOpen));
      return;
    }

    if (isClaudeMode()) {
      task.status = 'ai_working';
      task.updatedAt = new Date().toISOString();
      mobileStatusFilter = 'ai_working';
      clearTimeout(folderSaveTimer);
      S.saveState(state);
      scheduleCloudPush(500);

      if (FS && FS.isConnected()) {
        const res = await writeToFolderAutoMerge();
        if (res && res.conflict) {
          showToast('資料夾已有外部更新，請先點「同步資料夾」', 'error');
        } else {
          copyToClipboard(
            FS.getClaudePrompt(),
            res && res.mergedConflict
              ? '已自動合併外部更動、寫入 AI_QUEUE.md 並複製指令！'
              : '已寫入 AI_QUEUE.md 並複製指令，請貼給 Claude Code'
          );
        }
      } else {
        copyToClipboard(
          S.buildTaskContextPack(task, state.playbook),
          state.settings && state.settings.cloudSyncEnabled
            ? '已移至「交給 AI」、複製脈絡包並自動同步至雲端'
            : '已移至「交給 AI」並複製脈絡包給 Claude Code'
        );
      }

      renderBoard();
      renderToday();
      if (keepModalOpen && !$('task-modal').hidden && $('task-id').value === task.id) {
        populateTaskModal(task);
      }
      return;
    }

    if (!keepModalOpen) {
      task.status = 'ai_working';
    } else if (task.status !== 'ai_working') {
      task.status = 'ai_working';
    }
    processingTaskIds.add(task.id);
    mobileStatusFilter = 'ai_working';
    persist();
    renderBoard();

    const startTime = Date.now();
    const result = await AI.processTaskForAI(task, state.playbook, state.settings);
    const elapsed = Date.now() - startTime;
    if (!AI.hasLiveKey(state.settings) && elapsed < 650) {
      await new Promise((r) => setTimeout(r, 650 - elapsed));
    }

    processingTaskIds.delete(task.id);
    task.aiDraft = result.aiDraft || task.aiDraft;
    task.aiOptions = Array.isArray(result.aiOptions) ? result.aiOptions : [];
    if (result.summary) task.summary = result.summary;
    task.status = 'review';
    task.updatedAt = new Date().toISOString();
    mobileStatusFilter = 'review';

    persist();
    renderBoard();
    renderToday();

    if (result.fallbackReason) {
      showToast('雲端 AI 暫時異常，已改用內建引擎完成草稿', 'error');
    } else {
      showToast('AI 已完成草稿，移至「待我拍板」', 'success');
    }

    if (keepModalOpen && !$('task-modal').hidden && $('task-id').value === task.id) {
      populateTaskModal(task);
    }
  }

  async function triggerFollowUp(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    showToast('正在草擬催辦訊息...');
    const res = await AI.generateFollowUpDraft(task, state.playbook, state.settings);
    task.aiDraft = res.draft;
    task.updatedAt = new Date().toISOString();
    persist();
    openTaskModal(task.id);
    const panel = $('task-ai-panel');
    if (panel) setTimeout(() => panel.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    if (res.fallbackReason) {
      showToast('已用內建模板產生催辦草稿', 'error');
    } else {
      showToast('催辦草稿已就緒', 'success');
    }
  }

  /* ==================== Render: Report View ==================== */
  function getReportMode() {
    const mode = state.reportDraft && state.reportDraft.mode;
    if (mode === 'weekly' || mode === 'review') return mode;
    return 'daily';
  }

  function renderReviewStats(summary) {
    const row = $('review-stats-row');
    const hint = $('review-metrics-hint');
    if (row && summary) {
      row.innerHTML =
        '<span class="tag tag-slate">原稿 ' + summary.totalLogs + ' 筆</span>' +
        '<span class="tag tag-emerald">成果/結案 ' + summary.achievementCount + '</span>' +
        '<span class="tag tag-rose">異常 ' + summary.incidentCount + '</span>' +
        '<span class="tag tag-violet">決策 ' + summary.decisionCount + '</span>';
    }
    if (hint && summary) {
      if (summary.missingMetricsCount > 0) {
        hint.classList.add('review-hint-warn');
        hint.textContent = '提醒：有 ' + summary.missingMetricsCount + ' 筆成果未包含數字，建議補上時間 / 數量 / 良率 / 風險。';
      } else {
        hint.classList.remove('review-hint-warn');
        hint.textContent = '自動彙整 #成果、#異常、#決策 與已完成任務（可直接交給 AI 潤飾）。';
      }
    }
  }

  function renderReportClosureBanner() {
    const banner = $('report-closure-banner');
    const titleEl = $('report-closure-title');
    const chipsEl = $('report-closure-chips');
    const toggleBtn = $('report-closure-toggle-btn');
    if (!banner || !titleEl || !chipsEl || !toggleBtn || typeof S.getReportClosureAudit !== 'function') return;

    const project = getReportMode() === 'weekly'
      ? ((state.reportDraft && state.reportDraft.project) || 'all')
      : 'all';
    const audit = S.getReportClosureAudit(state, { project });

    if (audit.totalIncomplete === 0) {
      banner.hidden = true;
      return;
    }

    banner.hidden = false;
    titleEl.textContent = '報告閉環提醒（' + audit.totalIncomplete + ' 項可補）';
    toggleBtn.textContent = reportClosureCollapsed ? '展開' : '收合';
    chipsEl.hidden = reportClosureCollapsed;

    const topItems = audit.items.slice(0, 5);
    const chipsHtml = topItems.map((item) => {
      const rawTitle = String(item.title || '未命名任務');
      const shortTitle = rawTitle.length > 14 ? rawTitle.slice(0, 14) + '…' : rawTitle;
      return (
        '<button type="button" class="closure-jump-chip" data-closure-task="' + esc(item.taskId) + '" data-closure-field="' + esc(item.primaryFieldId) + '">' +
          '<span>' + esc(shortTitle) + '</span>' +
          '<span class="closure-jump-meta">' + esc(item.primaryLabel) + '</span>' +
        '</button>'
      );
    }).join('');
    const moreHtml = audit.totalIncomplete > 5
      ? '<span class="field-note">另有 ' + (audit.totalIncomplete - 5) + ' 項</span>'
      : '';
    chipsEl.innerHTML = chipsHtml + moreHtml;
  }

  async function renderReport() {
    updateGlobalBadges();
    renderReportClosureBanner();

    const mode = getReportMode();
    const dailyModeBtn = $('report-mode-daily');
    const weeklyModeBtn = $('report-mode-weekly');
    const reviewModeBtn = $('report-mode-review');
    const dailyControls = $('report-daily-controls');
    const weeklyControls = $('report-weekly-controls');
    const reviewControls = $('report-review-controls');
    const dailyPanel = $('report-daily-panel');
    const weeklyPanel = $('report-blocks');
    const reviewPanel = $('report-review-panel');

    if (dailyModeBtn) dailyModeBtn.classList.toggle('active', mode === 'daily');
    if (weeklyModeBtn) weeklyModeBtn.classList.toggle('active', mode === 'weekly');
    if (reviewModeBtn) reviewModeBtn.classList.toggle('active', mode === 'review');
    if (dailyControls) dailyControls.hidden = mode !== 'daily';
    if (weeklyControls) weeklyControls.hidden = mode !== 'weekly';
    if (reviewControls) reviewControls.hidden = mode !== 'review';
    if (dailyPanel) dailyPanel.hidden = mode !== 'daily';
    if (weeklyPanel) weeklyPanel.hidden = mode !== 'weekly';
    if (reviewPanel) reviewPanel.hidden = mode !== 'review';

    if (mode === 'daily') {
      const dateInput = $('daily-report-date');
      const targetDate = (state.reportDraft && state.reportDraft.dailyDate) || S.todayStr();
      if (dateInput) dateInput.value = targetDate;
      if (!state.reportDraft.dailyText) {
        state.reportDraft.dailyText = S.buildDailyReportText(state, targetDate);
        state.reportDraft.dailyDate = targetDate;
      }
      const dailyTa = $('daily-report-text');
      if (dailyTa) dailyTa.value = state.reportDraft.dailyText || '';
      return;
    }

    if (mode === 'review') {
      const rangeSelect = $('review-range');
      const rKey = (state.reportDraft && state.reportDraft.reviewRange) || 'quarter';
      if (rangeSelect) rangeSelect.value = rKey;
      const summary = S.buildReviewSummary(state, rKey);
      renderReviewStats(summary);
      if (!state.reportDraft.reviewText) {
        state.reportDraft.reviewText = summary.text;
      }
      const reviewTa = $('review-report-text');
      if (reviewTa) reviewTa.value = state.reportDraft.reviewText || '';
      return;
    }

    const projSelect = $('report-project');
    if (projSelect) {
      const current = state.reportDraft.project || 'all';
      const projects = S.getProjects(state);
      projSelect.innerHTML =
        '<option value="all">全部專案</option>' +
        projects.map((p) => '<option value="' + esc(p) + '">' + esc(p) + '</option>').join('');
      projSelect.value = projects.includes(current) ? current : 'all';
    }

    const rangeSelect = $('report-range');
    if (rangeSelect) {
      rangeSelect.value = state.reportDraft.range || 'week';
    }

    const hasDraft = Boolean(
      state.reportDraft.done ||
      state.reportDraft.inProgress ||
      state.reportDraft.blocked ||
      state.reportDraft.nextWeek
    );
    if (!hasDraft) {
      const generated = await AI.generateMeetingReport(state, {
        range: state.reportDraft.range || 'week',
        project: state.reportDraft.project || 'all'
      });
      state.reportDraft.done = generated.done;
      state.reportDraft.inProgress = generated.inProgress;
      state.reportDraft.blocked = generated.blocked;
      state.reportDraft.nextWeek = generated.nextWeek;
      state.reportDraft.updatedAt = new Date().toISOString();
      persist();
    }

    $('report-done').value = state.reportDraft.done || '';
    $('report-inProgress').value = state.reportDraft.inProgress || '';
    $('report-blocked').value = state.reportDraft.blocked || '';
    $('report-nextWeek').value = state.reportDraft.nextWeek || '';
  }

  function getPlainReportText() {
    const r = state.reportDraft || {};
    const mode = getReportMode();
    if (mode === 'daily') {
      const dateStr = r.dailyDate || S.todayStr();
      return r.dailyText || S.buildDailyReportText(state, dateStr);
    }
    if (mode === 'review') {
      const rKey = r.reviewRange || 'quarter';
      return r.reviewText || S.buildReviewSummary(state, rKey).text;
    }
    return [
      '【MyCloudOffice 例會報告】（' + S.todayStr() + '）',
      '',
      '■ 已完成成果',
      r.done || '（尚無內容）',
      '',
      '■ 進行中進度',
      r.inProgress || '（尚無內容）',
      '',
      '■ 卡關與待協調',
      r.blocked || '（尚無內容）',
      '',
      '■ 下週工作計畫',
      r.nextWeek || '（尚無內容）'
    ].join('\n');
  }

  function renderTeleprompter() {
    const r = state.reportDraft || {};
    const content = $('teleprompter-content');
    if (!content) return;
    content.style.fontSize = teleprompterFontRem + 'rem';
    if (getReportMode() === 'daily') {
      const dateStr = r.dailyDate || S.todayStr();
      const text = r.dailyText || S.buildDailyReportText(state, dateStr);
      content.innerHTML = '<div class="tp-section"><h2>今日日報（' + esc(dateStr) + '）</h2><p>' + esc(text) + '</p></div>';
      return;
    }
    if (getReportMode() === 'review') {
      const rKey = r.reviewRange || 'quarter';
      const text = r.reviewText || S.buildReviewSummary(state, rKey).text;
      content.innerHTML = '<div class="tp-section"><h2>考核回顧／防呆素材</h2><p>' + esc(text) + '</p></div>';
      return;
    }
    content.innerHTML =
      '<div class="tp-section"><h2>1. 已完成成果</h2><p>' + esc(r.done || '（尚無內容）') + '</p></div>' +
      '<div class="tp-section"><h2>2. 進行中進度</h2><p>' + esc(r.inProgress || '（尚無內容）') + '</p></div>' +
      '<div class="tp-section"><h2>3. 卡關與待協調</h2><p>' + esc(r.blocked || '（尚無內容）') + '</p></div>' +
      '<div class="tp-section"><h2>4. 下週工作計畫</h2><p>' + esc(r.nextWeek || '（尚無內容）') + '</p></div>';
  }

  /* ==================== Render: Settings View ==================== */
  function renderSettings() {
    updateGlobalBadges();

    const list = $('playbook-list');
    if (list) {
      const rules = state.playbook || [];
      if (rules.length === 0) {
        list.innerHTML = '<div class="empty-state">尚未設定規則，新增一條讓 AI 更懂你的風格！</div>';
      } else {
        list.innerHTML = rules.map((rule, idx) =>
          '<div class="playbook-item">' +
            '<div class="playbook-text">' + esc(rule) + '</div>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm" data-delete-rule="' + idx + '">刪除</button>' +
          '</div>'
        ).join('');
      }
    }

    const modeSelect = $('ai-dispatch-mode');
    if (modeSelect) modeSelect.value = state.settings.aiMode || 'auto';
    $('gemini-api-key').value = state.settings.apiKey || '';
    $('gemini-model').value = state.settings.model || 'gemini-2.5-flash';
    const lineUrlEl = $('line-gas-url');
    const lineTokenEl = $('line-gas-token');
    if (lineUrlEl) lineUrlEl.value = state.settings.lineGasUrl || '';
    if (lineTokenEl) lineTokenEl.value = state.settings.lineGasToken || '';
    const verTag = $('app-version-tag');
    if (verTag) verTag.textContent = APP_VERSION;
    const claudeTag = $('claude-acc-tag');
    if (claudeTag) claudeTag.textContent = isClaudeMode() ? 'Claude' : '自動';
    const themeBtn = $('settings-theme-btn');
    if (themeBtn) {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      themeBtn.textContent = isLight ? '切換深色' : '切換淺色';
    }
    updateFolderSyncUI();
    updateLineSyncUI();
    updateCloudSyncUI();
    updateSyncStatusButtonUI();
    updateStorageMeter();
  }

  function updateStorageMeter() {
    if (!S || typeof S.getStorageUsage !== 'function') return;
    const usage = S.getStorageUsage();
    const tag = $('storage-usage-tag');
    const fill = $('storage-meter-fill');
    const note = $('storage-usage-note');
    const mbStr = usage.mb.toFixed(2);
    if (tag) {
      tag.classList.remove('live', 'warn');
      tag.textContent = mbStr + ' MB / 約 5 MB';
      if (usage.percent >= 75) tag.classList.add('warn');
      else tag.classList.add('live');
    }
    if (fill) {
      fill.style.width = Math.max(2, usage.percent) + '%';
      fill.classList.remove('warn', 'danger');
      if (usage.percent >= 85) fill.classList.add('danger');
      else if (usage.percent >= 65) fill.classList.add('warn');
    }
    if (note) {
      if (usage.percent >= 75) {
        note.textContent = '本機空間已用 ' + usage.percent + '%，存檔時會自動瘦身舊截圖（文字 100% 保留），亦可點「清理舊圖」。';
      } else {
        note.textContent = '目前本機已用 ' + usage.percent + '%（約 ' + mbStr + ' MB）；達 75% 自動瘦身舊截圖，文字 100% 保留。';
      }
    }
  }

  function openWorkLogEditModal(logId) {
    const log = (state.workLogs || []).find((x) => x.id === logId);
    if (!log) return;
    updateProjectDatalist();
    $('worklog-edit-id').value = log.id;
    $('worklog-edit-date').value = log.date || S.todayStr();
    $('worklog-edit-time').value = log.time || S.nowTimeStr();
    $('worklog-edit-project').value = log.project || '';
    $('worklog-edit-source').value = log.source || '手動';
    $('worklog-edit-text').value = log.text || '';
    openOverlay('worklog-modal');
  }

  function updateTaskModalClosureHint() {
    const hintEl = $('task-closure-hint');
    if (!hintEl || typeof S.getTaskClosureHints !== 'function') return;
    const draftTask = {
      status: $('task-status').value || 'todo',
      title: $('task-title').value || '',
      dueDate: $('task-due-date').value || '',
      waitingOn: $('task-waiting-on').value || '',
      waitingSince: $('task-waiting-since').value || '',
      goal: $('task-goal').value || '',
      summary: $('task-summary').value || '',
      blocker: $('task-blocker').value || ''
    };
    const hint = S.getTaskClosureHints(draftTask);
    if (hint.complete) {
      hintEl.className = 'task-closure-hint is-complete';
      hintEl.textContent = '✓ 報告閉環齊全（可直接用於週報與考核）';
      return;
    }
    hintEl.className = 'task-closure-hint has-missing';
    hintEl.innerHTML =
      '<span class="closure-hint-label">可順手補齊（選填）：</span>' +
      hint.missing.map((m) =>
        '<button type="button" class="closure-field-chip" data-focus-field="' + esc(m.fieldId) + '">' + esc(m.label) + '</button>'
      ).join('');
  }

  /* ==================== Modals ==================== */
  function populateTaskModal(task) {
    $('task-modal-title').textContent = task.id ? '任務詳情' : '新增任務';
    $('task-id').value = task.id || '';
    $('task-title').value = task.title || '';
    $('task-project').value = task.project || '';
    $('task-status').value = task.status || 'todo';
    $('task-priority').value = task.priority || 'medium';
    $('task-due-date').value = task.dueDate || S.offsetDate(3);
    $('task-waiting-on').value = task.waitingOn || '';
    $('task-waiting-since').value = task.waitingSince || '';
    $('task-goal').value = task.goal || '';
    $('task-context').value = task.context || '';
    $('task-summary').value = task.summary || '';
    $('task-blocker').value = task.blocker || '';
    $('task-raw-source').value = task.rawSource || '';
    $('task-ai-draft').value = task.aiDraft || '';

    const imgSec = $('task-image-section');
    const imgEl = $('task-image-thumb');
    if (task.imageDataUrl) {
      imgSec.hidden = false;
      imgEl.src = task.imageDataUrl;
    } else {
      imgSec.hidden = true;
      imgEl.src = '';
    }

    const optWrap = $('task-ai-options');
    const opts = Array.isArray(task.aiOptions) ? task.aiOptions : [];
    optWrap.innerHTML = opts.map((opt) =>
      '<button type="button" class="ai-option-btn" data-use-option="' + esc(opt) + '">' + esc(opt) + '</button>'
    ).join('');

    $('task-delete-btn').hidden = !task.id;
    $('task-run-ai-btn').hidden = !task.id;
    updateTaskModalClosureHint();
  }

  function openTaskModal(taskId, focusFieldId, opts) {
    updateProjectDatalist();
    if (!taskId) {
      populateTaskModal({
        id: '',
        status: 'todo',
        priority: 'medium',
        dueDate: S.offsetDate(3),
        project: boardProjectFilter !== 'all' ? boardProjectFilter : (S.getProjects(state)[0] || '一般工作')
      });
    } else {
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) return;
      populateTaskModal(task);
    }
    openOverlay('task-modal', opts);
    if (focusFieldId) {
      setTimeout(() => {
        const target = $(focusFieldId);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.focus();
        }
      }, 60);
    }
  }

  function saveTaskFromModal() {
    const id = $('task-id').value.trim();
    const title = $('task-title').value.trim();
    if (!title) {
      showToast('請填寫任務標題', 'error');
      $('task-title').focus();
      return;
    }

    const newStatus = $('task-status').value;
    const payload = {
      title,
      project: $('task-project').value.trim() || '一般工作',
      status: newStatus,
      priority: $('task-priority').value,
      dueDate: $('task-due-date').value,
      waitingOn: $('task-waiting-on').value.trim(),
      waitingSince: $('task-waiting-since').value || (newStatus === 'waiting' ? S.todayStr() : ''),
      goal: $('task-goal').value.trim(),
      context: $('task-context').value.trim(),
      summary: $('task-summary').value.trim(),
      blocker: $('task-blocker').value.trim(),
      rawSource: $('task-raw-source').value.trim(),
      aiDraft: $('task-ai-draft').value.trim(),
      updatedAt: new Date().toISOString()
    };

    let becameDoneTask = null;
    let shouldTriggerAI = null;

    if (id) {
      const task = state.tasks.find((t) => t.id === id);
      if (task) {
        const wasDone = task.status === 'done';
        const wasAI = task.status === 'ai_working';
        Object.assign(task, payload);
        if (newStatus === 'done' && !wasDone) {
          task.completedAt = S.todayStr();
          becameDoneTask = task;
        }
        if (newStatus !== 'done') task.completedAt = '';
        if (newStatus === 'ai_working' && !wasAI) {
          shouldTriggerAI = task.id;
        }
      }
      showToast('已更新任務', 'success');
    } else {
      const newTask = Object.assign({
        id: S.genId('t'),
        sources: ['手動'],
        imageDataUrl: '',
        aiOptions: [],
        createdAt: new Date().toISOString(),
        completedAt: newStatus === 'done' ? S.todayStr() : ''
      }, payload);
      state.tasks.unshift(newTask);
      if (pendingTaskFromLogId) {
        const srcLog = (state.workLogs || []).find((x) => x && x.id === pendingTaskFromLogId);
        if (srcLog) {
          srcLog.linkedTaskId = newTask.id;
          srcLog.updatedAt = new Date().toISOString();
        }
        pendingTaskFromLogId = '';
      }
      if (newStatus === 'ai_working') shouldTriggerAI = newTask.id;
      showToast('已新增任務', 'success');
    }

    persist();
    closeOverlay('task-modal');
    renderBoard();
    renderToday();

    if (becameDoneTask) {
      setTimeout(() => openSettleModal(becameDoneTask), 120);
    } else if (shouldTriggerAI) {
      triggerAIForTask(shouldTriggerAI);
    }
  }

  function openProposalEditModal(proposalId) {
    const p = state.proposals.find((x) => x.id === proposalId);
    if (!p) return;
    updateProjectDatalist();
    $('proposal-id').value = p.id;
    $('proposal-title').value = p.title || '';
    $('proposal-project').value = p.project || '';
    $('proposal-due-date').value = p.dueDate || S.offsetDate(3);
    $('proposal-summary').value = p.summary || '';
    $('proposal-goal').value = p.goal || '';
    openOverlay('proposal-modal');
  }

  function approveProposal(proposalId, overrides) {
    const idx = state.proposals.findIndex((p) => p.id === proposalId);
    if (idx === -1) return;
    const p = Object.assign({}, state.proposals[idx], overrides || {});

    if (p.actionType === 'update_task' && p.targetTaskId) {
      const target = state.tasks.find((t) => t.id === p.targetTaskId);
      if (target) {
        target.summary = (target.summary ? target.summary + '\n' : '') + '【更新】' + (p.summary || p.title);
        if (p.dueDate && (!target.dueDate || p.dueDate < target.dueDate)) {
          target.dueDate = p.dueDate;
        }
        if (p.source && !(target.sources || []).includes(p.source)) {
          target.sources = (target.sources || []).concat([p.source]);
        }
        if (p.rawSource) {
          target.rawSource = (target.rawSource ? target.rawSource + '\n' : '') + p.rawSource;
        }
        if (p.imageDataUrl && !target.imageDataUrl) {
          target.imageDataUrl = p.imageDataUrl;
        }
        target.updatedAt = new Date().toISOString();
        if (typeof S.recordDeletion === 'function') S.recordDeletion(state, p.id);
        state.proposals.splice(idx, 1);
        persist();
        renderToday();
        showToast('已更新任務「' + target.title + '」', 'success');
        return;
      }
    }

    const newTask = {
      id: S.genId('t'),
      title: p.title || '新工作任務',
      project: p.project || '一般工作',
      status: 'todo',
      priority: p.priority || 'medium',
      dueDate: p.dueDate || S.offsetDate(3),
      sources: [p.source || 'LINE'],
      waitingOn: '',
      waitingSince: '',
      goal: p.goal || '',
      context: p.context || '',
      summary: p.summary || '',
      blocker: p.blocker || '',
      rawSource: p.rawSource || '',
      imageDataUrl: p.imageDataUrl || '',
      aiDraft: '',
      aiOptions: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedAt: ''
    };
    state.tasks.unshift(newTask);
    if (typeof S.recordDeletion === 'function') S.recordDeletion(state, p.id);
    state.proposals.splice(idx, 1);
    persist();
    renderToday();
    showToast('已核准加入看板「待處理」', 'success');
  }

  function openSettleModal(task) {
    settleTaskId = task.id;
    $('settle-task-label').textContent = '已完成「' + task.title + '」。要留下一句經驗給未來的 AI 參考嗎？';
    $('settle-lesson-input').value =
      '處理「' + (task.project || '此類案件') + '」時，建議提早確認' + (task.blocker ? '「' + task.blocker + '」' : '關鍵規格與交付時程') + '。';
    openOverlay('settle-modal');
  }

  function openHelpModal(key) {
    const info = HELP_CONTENT[key] || HELP_CONTENT.sop;
    $('help-modal-title').textContent = info.title;
    const body = $('help-modal-body');

    if (info.isSop) {
      body.innerHTML =
        '<div class="sop-step">' +
          '<h3>1. 秒記不遺漏（收件）</h3>' +
          '<p>收到訊息直接打字、語音或貼截圖，按「記錄」立即存好並高亮在下方。需要轉成待辦時點「轉任務」即可。</p>' +
        '</div>' +
        '<div class="sop-step">' +
          '<h3>2. 找紀錄與看進度（🔍 ＋ 看板）</h3>' +
          '<p>忘記記在哪就點頂部「🔍」一次搜任務與日誌；點「‹ 今天 ›」直接翻看前幾天紀錄。看板收斂為 2 排工具列，進階視角在「更多 ▾」。</p>' +
        '</div>' +
        '<div class="sop-step">' +
          '<h3>3. 出日報與交給 Claude Code</h3>' +
          '<p>下班點「日報」預覽後一鍵複製或傳 LINE；深度週報與考核統一交給 Claude Code（指令在「設定 → Claude 協作」一鍵複製）。</p>' +
        '</div>';
    } else {
      body.innerHTML = '<ul class="help-list">' + info.items.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    }
    openOverlay('help-modal');
  }

  function openLightbox(src) {
    if (!src) return;
    $('lightbox-img').src = src;
    openOverlay('lightbox-overlay');
  }

  /* ==================== Voice Input ==================== */
  function toggleVoiceInput() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = $('inbox-voice-btn');
    const statusEl = $('voice-status');

    if (!SpeechRec) {
      showToast('此瀏覽器不支援語音辨識，建議使用 Chrome 或 Edge', 'error');
      return;
    }

    if (isRecording && recognition) {
      recognition.stop();
      return;
    }

    recognition = new SpeechRec();
    recognition.lang = 'zh-TW';
    recognition.continuous = true;
    recognition.interimResults = true;

    const baseText = $('inbox-text').value;

    recognition.onstart = () => {
      isRecording = true;
      wasVoiceInput = true;
      if (btn) {
        btn.classList.add('recording');
        btn.textContent = '⏹';
        btn.title = '停止錄音';
      }
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = '正在聆聽中…（請直接口述）';
      }
      setInboxSource('口述');
    };

    recognition.onresult = (event) => {
      const finalParts = [];
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = (res && res[0] && res[0].transcript ? String(res[0].transcript) : '').trim();
        if (!transcript) continue;
        if (res.isFinal) {
          const prev = finalParts.length > 0 ? finalParts[finalParts.length - 1] : '';
          if (prev) {
            if (transcript === prev || prev.endsWith(transcript)) {
              continue;
            }
            if (transcript.startsWith(prev)) {
              finalParts[finalParts.length - 1] = transcript;
              continue;
            }
          }
          finalParts.push(transcript);
        } else {
          interim += transcript;
        }
      }
      const finalText = finalParts.join('');
      const cleanInterim = interim && !finalText.endsWith(interim.trim()) ? interim : '';
      const sep = baseText && !baseText.endsWith('\n') ? '\n' : '';
      $('inbox-text').value = baseText + sep + finalText + cleanInterim;
      saveInboxDraft();
    };

    recognition.onerror = (event) => {
      showToast('語音辨識異常：' + (event.error || '請確認麥克風權限'), 'error');
    };

    recognition.onend = () => {
      isRecording = false;
      if (btn) {
        btn.classList.remove('recording');
        btn.textContent = '🎤';
        btn.title = '語音輸入';
      }
      if (statusEl) {
        statusEl.hidden = true;
        statusEl.textContent = '';
      }
    };

    try {
      recognition.start();
    } catch (err) {
      isRecording = false;
      showToast('無法啟動麥克風', 'error');
    }
  }

  function saveInboxDraft() {
    const ta = $('inbox-text');
    if (!ta) return;
    const text = ta.value || '';
    try {
      if (!text.trim()) {
        localStorage.removeItem(INBOX_DRAFT_KEY);
      } else {
        localStorage.setItem(INBOX_DRAFT_KEY, JSON.stringify({
          text,
          source: activeSource,
          project: activeInboxProject,
          savedAt: new Date().toISOString()
        }));
      }
    } catch (err) {
      // Ignore storage errors
    }
  }

  function clearInboxDraft() {
    try {
      localStorage.removeItem(INBOX_DRAFT_KEY);
    } catch (err) {
      // Ignore storage errors
    }
  }

  function restoreInboxDraft() {
    const ta = $('inbox-text');
    if (!ta) return false;
    try {
      const raw = localStorage.getItem(INBOX_DRAFT_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.text === 'string' && parsed.text.trim()) {
        ta.value = parsed.text;
        if (parsed.source) setInboxSource(parsed.source);
        if (parsed.project) {
          activeInboxProject = parsed.project;
          renderInboxProjectPills();
        }
        return true;
      }
    } catch (err) {
      // Ignore malformed draft
    }
    return false;
  }

  function saveWorklogEditDraft() {
    const modal = $('worklog-modal');
    const idEl = $('worklog-edit-id');
    if (!modal || modal.hidden || !idEl || !idEl.value) return;
    try {
      localStorage.setItem(WORKLOG_EDIT_DRAFT_KEY, JSON.stringify({
        id: idEl.value,
        date: $('worklog-edit-date').value || '',
        time: $('worklog-edit-time').value || '',
        project: $('worklog-edit-project').value || '',
        source: $('worklog-edit-source').value || '手動',
        text: $('worklog-edit-text').value || '',
        savedAt: new Date().toISOString()
      }));
    } catch (err) {
      // Ignore storage errors
    }
  }

  function clearWorklogEditDraft() {
    try {
      localStorage.removeItem(WORKLOG_EDIT_DRAFT_KEY);
    } catch (err) {
      // Ignore storage errors
    }
  }

  function restoreWorklogEditDraft() {
    try {
      const raw = localStorage.getItem(WORKLOG_EDIT_DRAFT_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.id) return false;
      const exists = (state.workLogs || []).some((x) => x && x.id === parsed.id);
      if (!exists) {
        clearWorklogEditDraft();
        return false;
      }
      openWorkLogEditModal(parsed.id);
      if (parsed.date) $('worklog-edit-date').value = parsed.date;
      if (parsed.time) $('worklog-edit-time').value = parsed.time;
      if (typeof parsed.project === 'string') $('worklog-edit-project').value = parsed.project;
      if (parsed.source) $('worklog-edit-source').value = parsed.source;
      if (typeof parsed.text === 'string') $('worklog-edit-text').value = parsed.text;
      return true;
    } catch (err) {
      return false;
    }
  }

  function hasActiveUnsavedDraft() {
    const ta = $('inbox-text');
    return Boolean((ta && ta.value.trim()) || overlayStack.length > 0);
  }

  function flushPendingSwReloadIfSafe() {
    if (swUpdatePending && !swReloading && !hasActiveUnsavedDraft()) {
      safeReloadWithBreaker('正在套用最新版本...');
    }
  }

  function setInboxSource(source) {
    activeSource = source || '手動';
  }

  function setInboxImage(dataUrl) {
    pendingInboxImage = dataUrl || '';
    const strip = $('inbox-image-preview');
    const img = $('inbox-preview-img');
    if (pendingInboxImage) {
      img.src = pendingInboxImage;
      strip.hidden = false;
    } else {
      img.src = '';
      strip.hidden = true;
    }
  }

  /* ==================== Event Bindings ==================== */
  function bindEvents() {
    // Brand home always returns to Today & resets date pager to today
    $('brand-home-btn').addEventListener('click', () => {
      closeBoardPopover();
      while (overlayStack.length > 0) {
        closeOverlay(overlayStack[overlayStack.length - 1], { skipHistoryBack: true });
      }
      selectedLogDate = S.todayStr();
      recordToSelectedDate = false;
      switchTab('today');
    });

    const settingsThemeBtn = $('settings-theme-btn');
    if (settingsThemeBtn) {
      settingsThemeBtn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        const next = current === 'light' ? 'dark' : 'light';
        applyTheme(next, { save: true });
        showToast(next === 'light' ? '已切換為淺色模式' : '已切換為深色模式');
      });
    }

    // Header 3 icons: Sync Status, Global Search, SOP
    const syncStatusBtn = $('sync-status-btn');
    if (syncStatusBtn) {
      syncStatusBtn.addEventListener('click', () => {
        const folderSt = FS ? FS.getStatus() : { permissionState: 'disconnected' };
        if (!isOnline || cloudSyncUiState === 'error' || folderSt.permissionState === 'needs_permission') {
          openSyncStatusModal();
        } else {
          syncAll({ trigger: 'manual', silent: false });
        }
      });
    }
    const globalSearchBtn = $('global-search-btn');
    if (globalSearchBtn) {
      globalSearchBtn.addEventListener('click', openGlobalSearchModal);
    }
    const syncModalRunBtn = $('sync-modal-run-btn');
    if (syncModalRunBtn) {
      syncModalRunBtn.addEventListener('click', () => {
        closeOverlay('sync-status-modal');
        syncAll({ trigger: 'manual', silent: false });
      });
    }
    const syncModalReconnectBtn = $('sync-modal-reconnect-btn');
    if (syncModalReconnectBtn) {
      syncModalReconnectBtn.addEventListener('click', async () => {
        closeOverlay('sync-status-modal');
        await handleReconnectFolder();
      });
    }
    const settingsSyncAllBtn = $('settings-sync-all-btn');
    if (settingsSyncAllBtn) {
      settingsSyncAllBtn.addEventListener('click', () => syncAll({ trigger: 'manual', silent: false }));
    }

    // Focus bar toggle
    const focusBarToggle = $('focus-bar-toggle');
    if (focusBarToggle) {
      focusBarToggle.addEventListener('click', () => {
        focusDrawerOpen = !focusDrawerOpen;
        renderTodayFocus();
      });
    }

    // Global Search modal controls
    const gSearchInput = $('global-search-input');
    if (gSearchInput) {
      gSearchInput.addEventListener('input', () => {
        clearTimeout(globalSearchTimer);
        globalSearchTimer = setTimeout(renderGlobalSearchResults, 120);
      });
    }
    const gSearchFilters = $('global-search-filters');
    if (gSearchFilters) {
      gSearchFilters.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-search-filter]');
        if (!btn) return;
        globalSearchFilter = btn.dataset.searchFilter || 'all';
        gSearchFilters.querySelectorAll('.pill').forEach((p) => p.classList.toggle('active', p === btn));
        renderGlobalSearchResults();
      });
    }

    // Date Pager & Daily Report Modal
    const prevDateBtn = $('worklog-date-prev');
    if (prevDateBtn) {
      prevDateBtn.addEventListener('click', () => {
        selectedLogDate = shiftDateStr(selectedLogDate, -1);
        recordToSelectedDate = false;
        renderWorkLogs();
      });
    }
    const nextDateBtn = $('worklog-date-next');
    if (nextDateBtn) {
      nextDateBtn.addEventListener('click', () => {
        const next = shiftDateStr(selectedLogDate, 1);
        const today = S.todayStr();
        selectedLogDate = next > today ? today : next;
        if (selectedLogDate === today) recordToSelectedDate = false;
        renderWorkLogs();
      });
    }
    const dateBtn = $('worklog-date-btn');
    const datePicker = $('worklog-date-picker');
    if (dateBtn && datePicker) {
      dateBtn.addEventListener('click', () => {
        if (typeof datePicker.showPicker === 'function') {
          try { datePicker.showPicker(); return; } catch (err) { /* fallback */ }
        }
        datePicker.click();
      });
      datePicker.addEventListener('change', (e) => {
        const v = e.target.value || S.todayStr();
        const today = S.todayStr();
        selectedLogDate = v > today ? today : v;
        recordToSelectedDate = false;
        renderWorkLogs();
      });
    }
    const openDailyBtn = $('open-daily-report-btn');
    if (openDailyBtn) {
      openDailyBtn.addEventListener('click', () => openDailyReportModal(selectedLogDate));
    }
    const dailyModalDate = $('daily-modal-date');
    const dailyModalText = $('daily-modal-text');
    if (dailyModalDate && dailyModalText) {
      dailyModalDate.addEventListener('change', (e) => {
        const d = e.target.value || S.todayStr();
        dailyModalText.value = S.buildDailyReportText(state, d);
      });
    }
    const dailyModalRegen = $('daily-modal-regen-btn');
    if (dailyModalRegen && dailyModalDate && dailyModalText) {
      dailyModalRegen.addEventListener('click', () => {
        dailyModalText.value = S.buildDailyReportText(state, dailyModalDate.value || S.todayStr());
        showToast('已重新彙整日報', 'success');
      });
    }
    const dailyModalCopy = $('daily-modal-copy-btn');
    if (dailyModalCopy && dailyModalText) {
      dailyModalCopy.addEventListener('click', () => {
        copyToClipboard(dailyModalText.value, '已複製今日日報');
      });
    }
    const dailyModalLine = $('daily-modal-line-btn');
    if (dailyModalLine && dailyModalText) {
      dailyModalLine.addEventListener('click', () => {
        const text = dailyModalText.value;
        switchOverlayClean('daily-report-modal', 'line-send-modal', () => {
          openLineSendModal(text, '', { skipPush: true });
        });
      });
    }

    // Inbox project select & guard badges
    const inboxProjSel = $('inbox-project-select');
    if (inboxProjSel) {
      inboxProjSel.addEventListener('change', (e) => {
        activeInboxProject = e.target.value || 'auto';
        renderInboxBadgesRow();
        if ($('inbox-text') && $('inbox-text').value.trim()) saveInboxDraft();
      });
    }
    const unlockProjBtn = $('inbox-unlock-project-btn');
    if (unlockProjBtn) {
      unlockProjBtn.addEventListener('click', () => {
        activeInboxProject = 'auto';
        renderInboxProjectPills();
        if ($('inbox-text') && $('inbox-text').value.trim()) saveInboxDraft();
      });
    }
    const dateToggleBtn = $('inbox-target-date-toggle');
    if (dateToggleBtn) {
      dateToggleBtn.addEventListener('click', () => {
        recordToSelectedDate = !recordToSelectedDate;
        renderInboxBadgesRow();
      });
    }
    const backTodayBtn = $('inbox-back-today-btn');
    if (backTodayBtn) {
      backTodayBtn.addEventListener('click', () => {
        selectedLogDate = S.todayStr();
        recordToSelectedDate = false;
        renderWorkLogs();
      });
    }

    // Kanban More popover (pure local state, never pushState)
    const moreViewsBtn = $('board-more-views-btn');
    if (moreViewsBtn) {
      moreViewsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        boardPopoverOpen = !boardPopoverOpen;
        const pop = $('board-more-popover');
        if (pop) pop.hidden = !boardPopoverOpen;
        moreViewsBtn.setAttribute('aria-expanded', boardPopoverOpen ? 'true' : 'false');
      });
    }
    const boardProjSel = $('board-project-select');
    if (boardProjSel) {
      boardProjSel.addEventListener('change', (e) => {
        boardStaleOnly = false;
        boardProjectFilter = e.target.value || 'all';
        renderBoard();
      });
    }
    const boardLayoutToggle = $('board-layout-toggle');
    if (boardLayoutToggle) {
      boardLayoutToggle.addEventListener('click', () => {
        const nextLayout = boardLayoutToggle.dataset.boardLayout === 'table' ? 'table' : 'card';
        const views = typeof S.getBoardViews === 'function' ? S.getBoardViews(state) : [];
        const target = views.find((v) => v.id === activeBoardViewId);
        if (target && target.layout !== nextLayout) {
          target.layout = nextLayout;
          state.boardViews = views;
          state.boardViewsUpdatedAt = new Date().toISOString();
          persist();
        }
        renderBoard();
      });
    }

    // Primary nav tabs (desktop & mobile)
    document.querySelectorAll('.nav-tab, .mobile-nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // SOP & Help buttons
    $('open-sop-btn').addEventListener('click', () => openHelpModal('sop'));
    document.addEventListener('click', (e) => {
      if (boardPopoverOpen && !e.target.closest('.popover-wrap')) {
        closeBoardPopover();
      }

      const quickDoneBtn = e.target.closest('[data-quick-done]');
      if (quickDoneBtn) {
        e.stopPropagation();
        const tid = quickDoneBtn.dataset.quickDone;
        const task = (state.tasks || []).find((x) => x && x.id === tid);
        if (task) {
          const prevStatus = task.status;
          const prevCompleted = task.completedAt || '';
          const prevUpd = task.updatedAt || '';
          scheduleUndoableAction({
            id: 'done_' + tid,
            label: '已完成「' + (task.title || '').slice(0, 14) + '」',
            type: 'success',
            applyLocal: () => {
              task.status = 'done';
              task.completedAt = S.todayStr();
              task.updatedAt = new Date().toISOString();
              renderTodayFocus();
              renderBoard();
              updateGlobalBadges();
            },
            revertLocal: () => {
              task.status = prevStatus;
              task.completedAt = prevCompleted;
              task.updatedAt = prevUpd;
              renderTodayFocus();
              renderBoard();
              updateGlobalBadges();
            },
            commitFinal: () => {
              persist();
            }
          });
        }
        return;
      }

      const jumpDateBtn = e.target.closest('[data-jump-date]');
      if (jumpDateBtn) {
        selectedLogDate = jumpDateBtn.dataset.jumpDate || S.todayStr();
        recordToSelectedDate = false;
        renderWorkLogs();
        return;
      }

      const searchLogBtn = e.target.closest('[data-search-open-log]');
      if (searchLogBtn) {
        const lid = searchLogBtn.dataset.searchOpenLog;
        const log = (state.workLogs || []).find((x) => x && x.id === lid);
        closeOverlay('global-search-modal');
        if (log) {
          selectedLogDate = log.date || S.todayStr();
          recordToSelectedDate = false;
          highlightedLogId = log.id;
          switchTab('today', { keepScroll: true });
          setTimeout(() => {
            const el = document.querySelector('[data-log-id="' + log.id.replace(/"/g, '\\"') + '"]');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
          setTimeout(() => {
            if (highlightedLogId === log.id) {
              highlightedLogId = '';
              renderWorkLogs();
            }
          }, 2200);
        }
        return;
      }

      const searchTaskBtn = e.target.closest('[data-search-open-task]');
      if (searchTaskBtn) {
        const tid = searchTaskBtn.dataset.searchOpenTask;
        switchOverlayClean('global-search-modal', 'task-modal', () => {
          openTaskModal(tid, '', { skipPush: true });
        });
        return;
      }

      const helpBtn = e.target.closest('[data-help]');
      if (helpBtn) {
        openHelpModal(helpBtn.dataset.help);
        return;
      }

      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        closeOverlay(closeBtn.dataset.closeModal);
        return;
      }

      const lbImg = e.target.closest('[data-lightbox-src]');
      if (lbImg) {
        openLightbox(lbImg.dataset.lightboxSrc);
        return;
      }

      const approveBtn = e.target.closest('[data-proposal-approve]');
      if (approveBtn) {
        approveProposal(approveBtn.dataset.proposalApprove);
        return;
      }

      const editPropBtn = e.target.closest('[data-proposal-edit]');
      if (editPropBtn) {
        openProposalEditModal(editPropBtn.dataset.proposalEdit);
        return;
      }

      const skipPropBtn = e.target.closest('[data-proposal-skip]');
      if (skipPropBtn) {
        const id = skipPropBtn.dataset.proposalSkip;
        const idx = (state.proposals || []).findIndex((p) => p && p.id === id);
        if (idx === -1) return;
        const backup = state.proposals[idx];
        scheduleUndoableAction({
          id: 'del_p_' + id,
          label: '已略過提案',
          applyLocal: () => {
            state.proposals = (state.proposals || []).filter((p) => p && p.id !== id);
            renderToday();
            updateGlobalBadges();
          },
          revertLocal: () => {
            if (!state.proposals.some((p) => p && p.id === id)) {
              state.proposals.splice(Math.min(idx, state.proposals.length), 0, backup);
            }
            renderToday();
            updateGlobalBadges();
          },
          commitFinal: () => {
            if (typeof S.recordDeletion === 'function') S.recordDeletion(state, id);
            persist();
          }
        });
        return;
      }

      const relayAIBtn = e.target.closest('[data-relay-ai]');
      if (relayAIBtn) {
        e.stopPropagation();
        moveTaskStatus(relayAIBtn.dataset.relayAi, 'ai_working');
        return;
      }

      const copyClaudeBtn = e.target.closest('[data-copy-claude-cmd]');
      if (copyClaudeBtn) {
        e.stopPropagation();
        copyToClipboard(FS ? FS.getClaudePrompt() : '', '已複製指令，請貼給公司 Claude Code');
        return;
      }

      const relayFollowBtn = e.target.closest('[data-relay-followup]');
      if (relayFollowBtn) {
        e.stopPropagation();
        triggerFollowUp(relayFollowBtn.dataset.relayFollowup);
        return;
      }

      const openTaskBtn = e.target.closest('[data-open-task]');
      if (openTaskBtn) {
        e.stopPropagation();
        openTaskModal(openTaskBtn.dataset.openTask);
        return;
      }

      const focusFieldBtn = e.target.closest('[data-focus-field]');
      if (focusFieldBtn) {
        const field = $(focusFieldBtn.dataset.focusField);
        if (field) {
          field.scrollIntoView({ behavior: 'smooth', block: 'center' });
          field.focus();
        }
        return;
      }

      const closureJumpBtn = e.target.closest('[data-closure-task]');
      if (closureJumpBtn) {
        openTaskModal(closureJumpBtn.dataset.closureTask, closureJumpBtn.dataset.closureField);
        return;
      }

      const starBtn = e.target.closest('[data-toggle-priority]');
      if (starBtn) {
        e.stopPropagation();
        const tid = starBtn.dataset.togglePriority;
        const t = state.tasks.find((x) => x.id === tid);
        if (t) {
          t.priority = t.priority === 'high' ? 'medium' : 'high';
          t.updatedAt = new Date().toISOString();
          persist();
          renderBoard();
          renderToday();
          showToast(t.priority === 'high' ? '已標記為高優先（重要）' : '已調整為中優先');
        }
        return;
      }

      const tableRow = e.target.closest('.task-table-row');
      if (tableRow && !e.target.closest('button, select, input, a, option')) {
        openTaskModal(tableRow.dataset.taskId);
        return;
      }

      const cardEl = e.target.closest('.task-card');
      if (cardEl && !e.target.closest('button')) {
        openTaskModal(cardEl.dataset.taskId);
        return;
      }

      const staleBtn = e.target.closest('#board-stale-filter-btn');
      if (staleBtn) {
        boardStaleOnly = !boardStaleOnly;
        if (boardStaleOnly) {
          mobileStatusFilter = 'waiting';
        }
        closeBoardPopover();
        renderBoard();
        return;
      }

      const projBtn = e.target.closest('[data-proj-filter]');
      if (projBtn) {
        boardStaleOnly = false;
        boardProjectFilter = projBtn.dataset.projFilter;
        renderBoard();
        return;
      }

      const mobStatBtn = e.target.closest('[data-mobile-status]');
      if (mobStatBtn) {
        mobileStatusFilter = mobStatBtn.dataset.mobileStatus;
        renderBoard();
        return;
      }

      const boardViewBtn = e.target.closest('[data-board-view]');
      if (boardViewBtn) {
        activeBoardViewId = boardViewBtn.dataset.boardView || 'v_status';
        tableSortBy = 'default';
        tableSortDir = 'asc';
        closeBoardPopover();
        renderBoard();
        return;
      }

      const boardLayoutBtn = e.target.closest('[data-board-layout]');
      if (boardLayoutBtn) {
        const nextLayout = boardLayoutBtn.dataset.boardLayout === 'table' ? 'table' : 'card';
        const views = typeof S.getBoardViews === 'function' ? S.getBoardViews(state) : [];
        const target = views.find((v) => v.id === activeBoardViewId);
        if (target && target.layout !== nextLayout) {
          target.layout = nextLayout;
          state.boardViews = views;
          state.boardViewsUpdatedAt = new Date().toISOString();
          persist();
        }
        renderBoard();
        return;
      }

      const timeFieldBtn = e.target.closest('[data-time-field]');
      if (timeFieldBtn) {
        const nextField = timeFieldBtn.dataset.timeField || 'due';
        const views = typeof S.getBoardViews === 'function' ? S.getBoardViews(state) : [];
        const target = views.find((v) => v.id === activeBoardViewId);
        if (target && target.timeField !== nextField) {
          target.timeField = nextField;
          state.boardViews = views;
          state.boardViewsUpdatedAt = new Date().toISOString();
          persist();
        }
        renderBoard();
        return;
      }

      const openAddViewBtn = e.target.closest('[data-open-add-view]');
      if (openAddViewBtn) {
        closeBoardPopover();
        const projSel = $('view-filter-project');
        if (projSel) {
          const allProj = S.getProjects(state);
          projSel.innerHTML = '<option value="all">全部專案</option>' +
            allProj.map((p) => '<option value="' + esc(p) + '">' + esc(p) + '</option>').join('');
          projSel.value = 'all';
        }
        if ($('view-name')) $('view-name').value = '';
        if ($('view-group-by')) $('view-group-by').value = 'status';
        if ($('view-layout')) $('view-layout').value = 'table';
        if ($('view-time-field')) $('view-time-field').value = 'due';
        if ($('view-time-field-wrap')) $('view-time-field-wrap').hidden = true;
        if ($('view-filter-status')) $('view-filter-status').value = 'all';
        if ($('view-filter-priority')) $('view-filter-priority').value = 'all';
        openOverlay('view-modal');
        setTimeout(() => {
          if ($('view-name')) $('view-name').focus();
        }, 60);
        return;
      }

      const presetBtn = e.target.closest('[data-view-preset]');
      if (presetBtn) {
        const pKey = presetBtn.dataset.viewPreset;
        if (pKey === 'followup') {
          if ($('view-name')) $('view-name').value = '催辦總表';
          if ($('view-group-by')) $('view-group-by').value = 'person';
          if ($('view-layout')) $('view-layout').value = 'table';
          if ($('view-time-field')) $('view-time-field').value = 'due';
          if ($('view-filter-status')) $('view-filter-status').value = 'waiting';
          if ($('view-filter-priority')) $('view-filter-priority').value = 'all';
        } else if (pKey === 'high') {
          if ($('view-name')) $('view-name').value = '高優清單';
          if ($('view-group-by')) $('view-group-by').value = 'matrix';
          if ($('view-layout')) $('view-layout').value = 'card';
          if ($('view-time-field')) $('view-time-field').value = 'due';
          if ($('view-filter-status')) $('view-filter-status').value = 'active';
          if ($('view-filter-priority')) $('view-filter-priority').value = 'high';
        } else if (pKey === 'flat') {
          if ($('view-name')) $('view-name').value = '專案總表';
          if ($('view-group-by')) $('view-group-by').value = 'none';
          if ($('view-layout')) $('view-layout').value = 'table';
          if ($('view-time-field')) $('view-time-field').value = 'due';
          if ($('view-filter-status')) $('view-filter-status').value = 'active';
          if ($('view-filter-priority')) $('view-filter-priority').value = 'all';
        } else if (pKey === 'wins') {
          if ($('view-name')) $('view-name').value = '本週戰績';
          if ($('view-group-by')) $('view-group-by').value = 'time';
          if ($('view-layout')) $('view-layout').value = 'table';
          if ($('view-time-field')) $('view-time-field').value = 'completed';
          if ($('view-filter-status')) $('view-filter-status').value = 'done';
          if ($('view-filter-priority')) $('view-filter-priority').value = 'all';
        }
        if ($('view-time-field-wrap') && $('view-group-by')) {
          $('view-time-field-wrap').hidden = $('view-group-by').value !== 'time';
        }
        return;
      }

      const toggleManageViewsBtn = e.target.closest('[data-toggle-manage-views]');
      if (toggleManageViewsBtn) {
        isManagingBoardViews = !isManagingBoardViews;
        renderBoard();
        return;
      }

      const delViewBtn = e.target.closest('[data-delete-view]');
      if (delViewBtn) {
        const delId = delViewBtn.dataset.deleteView;
        const views = typeof S.getBoardViews === 'function' ? S.getBoardViews(state) : [];
        if (views.length <= 1) {
          showToast('至少需保留一個視角', 'error');
          return;
        }
        const removed = views.find((v) => v.id === delId);
        const nextViews = views.filter((v) => v.id !== delId);
        state.boardViews = nextViews;
        state.boardViewsUpdatedAt = new Date().toISOString();
        if (activeBoardViewId === delId) activeBoardViewId = nextViews[0].id;
        persist();
        renderBoard();
        showToast('已刪除視角「' + ((removed && removed.name) || '') + '」');
        return;
      }

      const resetViewsBtn = e.target.closest('[data-reset-views]');
      if (resetViewsBtn) {
        closeBoardPopover();
        state.boardViews = S.DEFAULT_BOARD_VIEWS.map((v) => Object.assign({}, v, { filters: Object.assign({}, v.filters) }));
        state.boardViewsUpdatedAt = new Date().toISOString();
        activeBoardViewId = 'v_status';
        isManagingBoardViews = false;
        persist();
        renderBoard();
        showToast('已還原預設 6 個視角', 'success');
        return;
      }

      const sortBtn = e.target.closest('[data-table-sort]');
      if (sortBtn) {
        const col = sortBtn.dataset.tableSort || 'default';
        if (col === 'default') {
          tableSortBy = 'default';
          tableSortDir = 'asc';
        } else if (tableSortBy === col) {
          tableSortDir = tableSortDir === 'asc' ? 'desc' : 'asc';
        } else {
          tableSortBy = col;
          tableSortDir = 'asc';
        }
        renderBoard();
        return;
      }

      const inboxProjBtn = e.target.closest('[data-inbox-project]');
      if (inboxProjBtn) {
        activeInboxProject = inboxProjBtn.dataset.inboxProject || 'auto';
        renderInboxProjectPills();
        if ($('inbox-text') && $('inbox-text').value.trim()) saveInboxDraft();
        return;
      }

      const addTagOpenBtn = e.target.closest('[data-open-add-tag]');
      if (addTagOpenBtn) {
        const row = $('inbox-tag-add-row');
        const input = $('inbox-new-tag-input');
        if (row) row.hidden = false;
        if (input) {
          input.value = '';
          input.focus();
        }
        return;
      }

      const toggleManageBtn = e.target.closest('[data-toggle-manage-tags]');
      if (toggleManageBtn) {
        isManagingTags = !isManagingTags;
        renderInboxTagChips();
        return;
      }

      const delTagBtn = e.target.closest('[data-delete-tag]');
      if (delTagBtn) {
        const targetTag = delTagBtn.dataset.deleteTag;
        const current = typeof S.getLogTags === 'function' ? S.getLogTags(state) : [];
        state.customTags = current.filter((t) => t !== targetTag);
        state.customTagsUpdatedAt = new Date().toISOString();
        persist();
        renderInboxTagChips();
        renderWorkLogs();
        showToast('已刪除標籤 #' + targetTag);
        return;
      }

      const wlGroupBtn = e.target.closest('[data-worklog-group]');
      if (wlGroupBtn) {
        worklogGroupBy = wlGroupBtn.dataset.worklogGroup || 'project';
        renderWorkLogs();
        return;
      }

      const appendProjBtn = e.target.closest('[data-append-project]');
      if (appendProjBtn) {
        const proj = appendProjBtn.dataset.appendProject || 'auto';
        activeInboxProject = proj === '一般紀錄' ? 'auto' : proj;
        renderInboxProjectPills();
        const dzEl = $('inbox-dropzone');
        if (dzEl) dzEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const ta = $('inbox-text');
        if (ta) setTimeout(() => ta.focus(), 180);
        showToast(proj === '一般紀錄' ? '已回到投遞箱' : '已鎖定「' + proj + '」，可直接追加日誌');
        return;
      }

      const delRuleBtn = e.target.closest('[data-delete-rule]');
      if (delRuleBtn) {
        const idx = Number(delRuleBtn.dataset.deleteRule);
        state.playbook.splice(idx, 1);
        state.playbookUpdatedAt = new Date().toISOString();
        persist();
        renderSettings();
        showToast('已刪除規則');
        return;
      }

      const useOptBtn = e.target.closest('[data-use-option]');
      if (useOptBtn) {
        const draftEl = $('task-ai-draft');
        const current = draftEl.value.trim();
        const opt = useOptBtn.dataset.useOption;
        draftEl.value = (current ? current + '\n\n' : '') + '【預計採用】' + opt;
        showToast('已將方案加入草稿區', 'success');
        return;
      }

      const tagChipBtn = e.target.closest('[data-insert-tag]');
      if (tagChipBtn) {
        const tag = tagChipBtn.dataset.insertTag;
        const ta = $('inbox-text');
        if (ta && tag) {
          const cur = ta.value;
          if (!cur.includes(tag)) {
            const prefix = cur && !/\s$/.test(cur) ? ' ' : '';
            ta.value = cur + prefix + tag + ' ';
            saveInboxDraft();
          }
          ta.focus();
        }
        return;
      }

      const logEditBtn = e.target.closest('[data-log-edit]');
      if (logEditBtn) {
        openWorkLogEditModal(logEditBtn.dataset.logEdit);
        return;
      }

      const logToTaskBtn = e.target.closest('[data-log-to-task]');
      if (logToTaskBtn) {
        openTaskModalFromLog(logToTaskBtn.dataset.logToTask);
        return;
      }

      const logDelBtn = e.target.closest('[data-log-delete]');
      if (logDelBtn) {
        const id = logDelBtn.dataset.logDelete;
        const idx = (state.workLogs || []).findIndex((x) => x && x.id === id);
        if (idx === -1) return;
        const backup = state.workLogs[idx];
        scheduleUndoableAction({
          id: 'del_log_' + id,
          label: '已刪除紀錄',
          applyLocal: () => {
            state.workLogs = (state.workLogs || []).filter((x) => x && x.id !== id);
            renderWorkLogs();
          },
          revertLocal: () => {
            if (!state.workLogs.some((x) => x && x.id === id)) {
              state.workLogs.splice(Math.min(idx, state.workLogs.length), 0, backup);
            }
            renderWorkLogs();
          },
          commitFinal: () => {
            if (typeof S.recordDeletion === 'function') S.recordDeletion(state, id);
            persist();
          }
        });
        return;
      }
    });

    // Backdrop click closes modal
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) closeOverlay(bd.id);
      });
    });

    // Lightbox close
    $('lightbox-close-btn').addEventListener('click', () => closeOverlay('lightbox-overlay'));
    $('lightbox-overlay').addEventListener('click', (e) => {
      if (e.target === $('lightbox-overlay')) closeOverlay('lightbox-overlay');
    });
    $('inbox-preview-img').addEventListener('click', () => {
      if (pendingInboxImage) openLightbox(pendingInboxImage);
    });
    $('task-image-thumb').addEventListener('click', () => {
      const src = $('task-image-thumb').src;
      if (src) openLightbox(src);
    });

    // Inbox controls (no source pills in V3.0.0)
    $('inbox-image-btn').addEventListener('click', () => $('inbox-file-input').click());
    $('inbox-file-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const compressed = await compressImageFile(file);
        setInboxImage(compressed);
        showToast('已附加截圖，按「記錄」立即存檔', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
      e.target.value = '';
    });

    $('inbox-remove-img-btn').addEventListener('click', () => setInboxImage(''));

    // Ctrl+V screenshot paste in Inbox
    $('inbox-dropzone').addEventListener('paste', async (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            try {
              const compressed = await compressImageFile(file);
              setInboxImage(compressed);
              showToast('已貼上截圖！', 'success');
            } catch (err) {
              showToast('貼上截圖失敗', 'error');
            }
          }
          break;
        }
      }
    });

    // Drag-drop image file into Inbox
    const dz = $('inbox-dropzone');
    dz.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
        dz.classList.add('drag-over');
      }
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz.addEventListener('drop', async (e) => {
      dz.classList.remove('drag-over');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file && file.type.startsWith('image/')) {
        e.preventDefault();
        try {
          const compressed = await compressImageFile(file);
          setInboxImage(compressed);
          showToast('已放入截圖！', 'success');
        } catch (err) {
          showToast('讀取圖片失敗', 'error');
        }
      }
    });

    $('inbox-voice-btn').addEventListener('click', toggleVoiceInput);

    const newTagSaveBtn = $('inbox-new-tag-save-btn');
    const newTagCancelBtn = $('inbox-new-tag-cancel-btn');
    const newTagInput = $('inbox-new-tag-input');
    const newTagRow = $('inbox-tag-add-row');
    if (newTagSaveBtn && newTagInput && newTagRow) {
      newTagSaveBtn.addEventListener('click', () => {
        if (addCustomLogTag(newTagInput.value)) {
          newTagInput.value = '';
          newTagRow.hidden = true;
        }
      });
    }
    if (newTagCancelBtn && newTagInput && newTagRow) {
      newTagCancelBtn.addEventListener('click', () => {
        newTagInput.value = '';
        newTagRow.hidden = true;
      });
    }
    if (newTagInput && newTagRow) {
      newTagInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (addCustomLogTag(newTagInput.value)) {
            newTagInput.value = '';
            newTagRow.hidden = true;
          }
        } else if (e.key === 'Escape') {
          newTagInput.value = '';
          newTagRow.hidden = true;
        }
      });
    }

    const inboxTextEl = $('inbox-text');
    if (inboxTextEl) {
      inboxTextEl.addEventListener('input', () => saveInboxDraft());
      inboxTextEl.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          handleSmartRecord();
        }
      });
    }

    ['worklog-edit-date', 'worklog-edit-time', 'worklog-edit-project', 'worklog-edit-source', 'worklog-edit-text'].forEach((fid) => {
      const fel = $(fid);
      if (!fel) return;
      fel.addEventListener('input', saveWorklogEditDraft);
      fel.addEventListener('change', saveWorklogEditDraft);
    });

    const worklogSaveBtn = $('worklog-save-btn');
    if (worklogSaveBtn) {
      worklogSaveBtn.addEventListener('click', () => {
        const id = $('worklog-edit-id').value;
        const log = (state.workLogs || []).find((x) => x.id === id);
        if (!log) return;
        const nextText = $('worklog-edit-text').value.trim();
        if (!nextText && !log.imageDataUrl) {
          showToast('原稿內容不可為空', 'error');
          $('worklog-edit-text').focus();
          return;
        }
        log.date = $('worklog-edit-date').value || log.date || S.todayStr();
        log.time = $('worklog-edit-time').value || log.time || S.nowTimeStr();
        log.source = $('worklog-edit-source').value || log.source || '手動';
        log.text = nextText;
        log.tags = S.extractTagsFromText(nextText);
        const addedTags = autoRegisterTagsFromText(nextText);
        const manualProj = $('worklog-edit-project').value.trim();
        log.project = manualProj || S.detectProjectFromText(nextText, typeof S.getAllProjects === 'function' ? S.getAllProjects(state) : S.getProjects(state));
        log.updatedAt = new Date().toISOString();
        persist();
        clearWorklogEditDraft();
        closeOverlay('worklog-modal');
        renderInboxProjectPills();
        renderInboxTagChips();
        renderWorkLogs();
        showToast(addedTags.length ? '已更新原稿日誌（新增標籤 #' + addedTags.join(' #') + '）' : '已更新原稿日誌', 'success');
      });
    }

    const recordBtn = $('inbox-record-btn');
    if (recordBtn) {
      recordBtn.addEventListener('click', handleSmartRecord);
    }

    // Board controls
    $('add-task-btn').addEventListener('click', () => openTaskModal(''));
    const batchAiBtn = $('batch-ai-btn');
    if (batchAiBtn) batchAiBtn.addEventListener('click', openBatchAiModal);
    const batchAiList = $('batch-ai-list');
    if (batchAiList) batchAiList.addEventListener('change', updateBatchAiSummary);
    const batchSelectAllBtn = $('batch-ai-select-all-btn');
    if (batchSelectAllBtn) {
      batchSelectAllBtn.addEventListener('click', () => {
        if (!batchAiList) return;
        batchAiList.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = true; });
        updateBatchAiSummary();
      });
    }
    const batchClearAllBtn = $('batch-ai-clear-all-btn');
    if (batchClearAllBtn) {
      batchClearAllBtn.addEventListener('click', () => {
        if (!batchAiList) return;
        batchAiList.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
        updateBatchAiSummary();
      });
    }
    const batchConfirmBtn = $('batch-ai-confirm-btn');
    if (batchConfirmBtn) {
      batchConfirmBtn.addEventListener('click', () => {
        if (!batchAiList) return;
        const ids = Array.from(batchAiList.querySelectorAll('input[type="checkbox"]:checked')).map((cb) => cb.value);
        if (ids.length === 0) return;
        const note = $('batch-ai-note') ? $('batch-ai-note').value.trim() : '';
        closeOverlay('batch-ai-modal');
        executeBatchAiDispatch(ids, note);
      });
    }

    // Inline table status change
    document.addEventListener('change', (e) => {
      const sel = e.target && e.target.closest ? e.target.closest('[data-inline-status]') : null;
      if (!sel) return;
      moveTaskStatus(sel.dataset.inlineStatus, sel.value);
    });

    // Custom Board View modal controls
    function saveNewBoardView() {
      const nameInput = $('view-name');
      const name = nameInput ? nameInput.value.trim().slice(0, 12) : '';
      if (!name) {
        showToast('請先輸入視角名稱', 'error');
        if (nameInput) nameInput.focus();
        return;
      }
      const views = typeof S.getBoardViews === 'function' ? S.getBoardViews(state) : [];
      const newView = {
        id: S.genId('v'),
        name,
        groupBy: ($('view-group-by') && $('view-group-by').value) || 'status',
        layout: ($('view-layout') && $('view-layout').value) || 'table',
        timeField: ($('view-time-field') && $('view-time-field').value) || 'due',
        filters: {
          project: ($('view-filter-project') && $('view-filter-project').value) || 'all',
          status: ($('view-filter-status') && $('view-filter-status').value) || 'all',
          priority: ($('view-filter-priority') && $('view-filter-priority').value) || 'all'
        }
      };
      views.push(newView);
      state.boardViews = views;
      state.boardViewsUpdatedAt = new Date().toISOString();
      activeBoardViewId = newView.id;
      isManagingBoardViews = false;
      tableSortBy = 'default';
      persist();
      closeOverlay('view-modal');
      renderBoard();
      showToast('已建立視角「' + name + '」', 'success');
    }

    const viewSaveBtn = $('view-save-btn');
    if (viewSaveBtn) viewSaveBtn.addEventListener('click', saveNewBoardView);
    const viewNameEl = $('view-name');
    if (viewNameEl) {
      viewNameEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveNewBoardView();
        }
      });
    }
    const viewGroupByEl = $('view-group-by');
    if (viewGroupByEl) {
      viewGroupByEl.addEventListener('change', () => {
        if ($('view-time-field-wrap')) {
          $('view-time-field-wrap').hidden = viewGroupByEl.value !== 'time';
        }
      });
    }
    const aiGuardSendNowBtn = $('ai-guard-send-now-btn');
    if (aiGuardSendNowBtn) {
      aiGuardSendNowBtn.addEventListener('click', () => {
        const info = pendingAiGuard;
        pendingAiGuard = null;
        closeOverlay('ai-guard-modal');
        if (info && info.taskId) {
          triggerAIForTask(info.taskId, info.keepModalOpen, { skipGuard: true });
        }
      });
    }
    const aiGuardSaveSendBtn = $('ai-guard-save-send-btn');
    if (aiGuardSaveSendBtn) {
      aiGuardSaveSendBtn.addEventListener('click', () => {
        const info = pendingAiGuard;
        pendingAiGuard = null;
        const note = $('ai-guard-note') ? $('ai-guard-note').value.trim() : '';
        if (info && info.taskId && note) {
          const t = state.tasks.find((x) => x.id === info.taskId);
          if (t) {
            t.goal = note;
            t.updatedAt = new Date().toISOString();
            if (info.keepModalOpen && $('task-goal')) $('task-goal').value = note;
            persist();
          }
        }
        closeOverlay('ai-guard-modal');
        if (info && info.taskId) {
          triggerAIForTask(info.taskId, info.keepModalOpen, { skipGuard: true });
        }
      });
    }
    const viewResetBtn = $('view-reset-defaults-btn');
    if (viewResetBtn) {
      viewResetBtn.addEventListener('click', () => {
        state.boardViews = S.DEFAULT_BOARD_VIEWS.map((v) => Object.assign({}, v, { filters: Object.assign({}, v.filters) }));
        state.boardViewsUpdatedAt = new Date().toISOString();
        activeBoardViewId = 'v_status';
        isManagingBoardViews = false;
        persist();
        closeOverlay('view-modal');
        renderBoard();
        showToast('已還原預設 6 個視角', 'success');
      });
    }

    // Task modal buttons & live closure hints
    ['task-title', 'task-status', 'task-due-date', 'task-waiting-on', 'task-waiting-since', 'task-goal', 'task-summary', 'task-blocker'].forEach((fid) => {
      const el = $(fid);
      if (!el) return;
      el.addEventListener('input', updateTaskModalClosureHint);
      el.addEventListener('change', updateTaskModalClosureHint);
    });
    $('task-save-btn').addEventListener('click', saveTaskFromModal);
    $('task-delete-btn').addEventListener('click', () => {
      const id = $('task-id').value;
      if (!id) return;
      const idx = (state.tasks || []).findIndex((t) => t && t.id === id);
      if (idx === -1) return;
      const backup = state.tasks[idx];
      closeOverlay('task-modal');
      scheduleUndoableAction({
        id: 'del_t_' + id,
        label: '已刪除任務「' + (backup.title || '').slice(0, 14) + '」',
        applyLocal: () => {
          state.tasks = (state.tasks || []).filter((t) => t && t.id !== id);
          renderBoard();
          renderToday();
          updateGlobalBadges();
        },
        revertLocal: () => {
          if (!state.tasks.some((t) => t && t.id === id)) {
            state.tasks.splice(Math.min(idx, state.tasks.length), 0, backup);
          }
          renderBoard();
          renderToday();
          updateGlobalBadges();
        },
        commitFinal: () => {
          if (typeof S.recordDeletion === 'function') S.recordDeletion(state, id);
          persist();
        }
      });
    });
    $('task-run-ai-btn').addEventListener('click', () => {
      const id = $('task-id').value;
      if (id) triggerAIForTask(id, true);
    });
    $('task-copy-draft-btn').addEventListener('click', () => {
      copyToClipboard($('task-ai-draft').value, '已複製 AI 草稿');
    });
    $('task-copy-ai-btn').addEventListener('click', () => {
      const id = $('task-id').value;
      const task = state.tasks.find((t) => t.id === id) || {
        title: $('task-title').value,
        project: $('task-project').value,
        status: $('task-status').value,
        dueDate: $('task-due-date').value,
        goal: $('task-goal').value,
        context: $('task-context').value,
        summary: $('task-summary').value,
        blocker: $('task-blocker').value,
        rawSource: $('task-raw-source').value,
        aiDraft: $('task-ai-draft').value,
        sources: []
      };
      copyToClipboard(S.buildTaskContextPack(task, state.playbook), '已複製完整脈絡包給 AI');
    });

    // Proposal edit modal approve
    $('proposal-approve-edited-btn').addEventListener('click', () => {
      const id = $('proposal-id').value;
      const overrides = {
        title: $('proposal-title').value.trim() || '新工作任務',
        project: $('proposal-project').value.trim() || '一般工作',
        dueDate: $('proposal-due-date').value,
        summary: $('proposal-summary').value.trim(),
        goal: $('proposal-goal').value.trim()
      };
      closeOverlay('proposal-modal');
      approveProposal(id, overrides);
    });

    // Settle reflection modal
    $('settle-save-btn').addEventListener('click', () => {
      const lesson = $('settle-lesson-input').value.trim();
      if (lesson) {
        state.playbook.push(lesson);
        state.playbookUpdatedAt = new Date().toISOString();
        persist();
        showToast('已存進你的 AI 職場手冊', 'success');
      }
      settleTaskId = '';
      closeOverlay('settle-modal');
    });

    // Settings: Playbook
    $('playbook-add-btn').addEventListener('click', addPlaybookRule);
    $('playbook-new-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') addPlaybookRule();
    });

    // Folder Sync controls
    $('folder-connect-btn').addEventListener('click', () => {
      if (!FS) return;
      const st = FS.getStatus();
      if (st.permissionState === 'needs_permission') {
        handleReconnectFolder();
      } else {
        handleConnectFolder();
      }
    });
    $('inbox-send-line-btn').addEventListener('click', () => {
      openLineSendModal(($('inbox-text').value || '').trim(), pendingInboxImage);
    });
    $('settings-send-line-btn').addEventListener('click', () => {
      openLineSendModal('', '');
    });
    $('task-send-line-btn').addEventListener('click', () => {
      const id = $('task-id').value;
      const task = state.tasks.find((t) => t.id === id);
      const draft = ($('task-ai-draft').value || '').trim();
      const title = ($('task-title').value || '').trim();
      const summary = ($('task-summary').value || '').trim();
      const fallback = [title, summary].filter(Boolean).join('\n');
      openLineSendModal(draft || fallback, (task && task.imageDataUrl) || '');
    });
    $('line-send-image-btn').addEventListener('click', () => $('line-send-file-input').click());
    $('line-send-file-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const compressed = await compressImageFile(file);
        setLineSendImage(compressed);
        showToast('已附加截圖，按「立即傳送」即可送到手機 LINE', 'success');
      } catch (err) {
        showToast((err && err.message) || '圖片讀取失敗', 'error');
      }
      e.target.value = '';
    });
    $('line-send-remove-img-btn').addEventListener('click', () => setLineSendImage(''));
    $('line-send-preview-img').addEventListener('click', () => {
      if (pendingLineSendImage) openLightbox(pendingLineSendImage);
    });
    const lineSendDialog = $('line-send-dialog');
    if (lineSendDialog) {
      lineSendDialog.addEventListener('paste', async (e) => {
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (const item of items) {
          if (item.type && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              try {
                const compressed = await compressImageFile(file);
                setLineSendImage(compressed);
                showToast('已貼上截圖！', 'success');
              } catch (err) {
                showToast('貼上截圖失敗', 'error');
              }
            }
            break;
          }
        }
      });
      lineSendDialog.addEventListener('dragover', (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
          e.preventDefault();
          lineSendDialog.classList.add('drag-over');
        }
      });
      lineSendDialog.addEventListener('dragleave', () => lineSendDialog.classList.remove('drag-over'));
      lineSendDialog.addEventListener('drop', async (e) => {
        lineSendDialog.classList.remove('drag-over');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file && file.type.startsWith('image/')) {
          e.preventDefault();
          try {
            const compressed = await compressImageFile(file);
            setLineSendImage(compressed);
            showToast('已放入截圖！', 'success');
          } catch (err) {
            showToast('讀取圖片失敗', 'error');
          }
        }
      });
    }
    $('line-send-text').addEventListener('input', (e) => {
      const counter = $('line-send-count');
      if (counter) counter.textContent = (e.target.value || '').length + ' / 4500';
    });
    $('line-send-text').addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSendLineMessage();
      }
    });
    $('line-send-submit-btn').addEventListener('click', handleSendLineMessage);
    $('save-line-settings-btn').addEventListener('click', () => {
      const url = ($('line-gas-url').value || '').trim();
      const token = ($('line-gas-token').value || '').trim();
      state.settings.lineGasUrl = url;
      state.settings.lineGasToken = token;
      persist({ skipCloud: true });
      if (LS && LS.isConfigured(state.settings)) {
        updateGlobalBadges();
        refreshLinePending({ force: true, notifyOnIncrease: false });
        showToast('已啟用 LINE 收件橋接', 'success');
      } else {
        linePendingCount = 0;
        updateGlobalBadges();
        showToast('已儲存 LINE 設定（目前未啟用）', 'success');
      }
      updateCloudSyncUI();
    });
    $('clear-line-settings-btn').addEventListener('click', () => {
      state.settings.lineGasUrl = '';
      state.settings.lineGasToken = '';
      state.settings.cloudSyncEnabled = false;
      clearTimeout(cloudSaveTimer);
      cloudSyncUiState = 'idle';
      linePendingCount = 0;
      $('line-gas-url').value = '';
      $('line-gas-token').value = '';
      $('line-test-result').hidden = true;
      persist({ skipCloud: true });
      updateGlobalBadges();
      updateCloudSyncUI();
      showToast('已清除 LINE 收件橋接設定');
    });
    $('test-line-btn').addEventListener('click', async () => {
      if (!LS) return;
      const url = ($('line-gas-url').value || '').trim();
      const token = ($('line-gas-token').value || '').trim();
      const out = $('line-test-result');
      out.hidden = false;
      out.className = 'test-result';
      out.textContent = '測試連線中…';
      const res = await LS.testConnection(url, token);
      out.className = 'test-result ' + (res.ok ? 'ok' : 'err');
      out.textContent = res.message;
    });
    $('folder-copy-claude-btn').addEventListener('click', () => {
      if (!FS) return;
      copyToClipboard(FS.getClaudePrompt(), '已複製指令，請貼給公司 Claude Code');
    });
    $('folder-copy-handoff-btn').addEventListener('click', () => {
      if (!FS || typeof FS.getClaudeHandoffPrompt !== 'function') return;
      copyToClipboard(FS.getClaudeHandoffPrompt(), '已複製 Claude Code 交接指令');
    });
    const weeklyBtn = $('folder-copy-weekly-btn');
    if (weeklyBtn) {
      weeklyBtn.addEventListener('click', () => {
        if (!FS || typeof FS.getClaudeWeeklyConsolidationPrompt !== 'function') return;
        copyToClipboard(FS.getClaudeWeeklyConsolidationPrompt(), '已複製週報指令，請貼給公司 Claude Code');
      });
    }
    const reviewBtn = $('folder-copy-review-btn');
    if (reviewBtn) {
      reviewBtn.addEventListener('click', () => {
        if (!FS || typeof FS.getClaudeReviewPrompt !== 'function') return;
        copyToClipboard(FS.getClaudeReviewPrompt(), '已複製考核指令，請貼給公司 Claude Code');
      });
    }
    $('folder-disconnect-btn').addEventListener('click', async () => {
      if (!FS) return;
      clearTimeout(folderSaveTimer);
      await FS.disconnectFolder();
      folderHasUpdates = false;
      updateFolderSyncUI();
      showToast('已中斷資料夾連結（OneDrive 檔案仍完整保留）');
    });

    // Settings: AI Engine
    $('ai-dispatch-mode').addEventListener('change', (e) => {
      state.settings.aiMode = e.target.value === 'claude_code' ? 'claude_code' : 'auto';
      persist();
      updateGlobalBadges();
      showToast(isClaudeMode() ? '已切換為公司 Claude Code 協作模式' : '已切換為內建試玩 / Gemini 模式', 'success');
    });

    $('save-ai-settings-btn').addEventListener('click', () => {
      state.settings.aiMode = $('ai-dispatch-mode').value === 'claude_code' ? 'claude_code' : 'auto';
      state.settings.apiKey = $('gemini-api-key').value.trim();
      state.settings.model = $('gemini-model').value || 'gemini-2.5-flash';
      persist();
      updateGlobalBadges();
      if (isClaudeMode()) {
        showToast('已儲存設定（目前為公司 Claude Code 協作模式）', 'success');
      } else {
        showToast(AI.hasLiveKey(state.settings) ? '已啟用 Gemini 雲端 AI' : '已切換回內建試玩模式', 'success');
      }
    });

    $('clear-ai-key-btn').addEventListener('click', () => {
      $('gemini-api-key').value = '';
      state.settings.apiKey = '';
      persist();
      updateGlobalBadges();
      $('ai-test-result').hidden = true;
      showToast('已清除金鑰並切回試玩模式');
    });

    $('test-ai-btn').addEventListener('click', async () => {
      const key = $('gemini-api-key').value.trim();
      const model = $('gemini-model').value || 'gemini-2.5-flash';
      const out = $('ai-test-result');
      out.hidden = false;
      out.className = 'test-result';
      out.textContent = '測試連線中…';
      const res = await AI.testGeminiConnection(key, model);
      out.className = 'test-result ' + (res.ok ? 'ok' : 'err');
      out.textContent = res.message;
    });

    // Backup & Export
    $('export-json-btn').addEventListener('click', () => {
      const filename = 'MyCloudOffice-backup-' + S.todayStr() + '.json';
      downloadFile(filename, JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
      showToast('已下載 JSON 備份檔', 'success');
    });

    const checkUpdateBtn = $('check-update-btn');
    if (checkUpdateBtn) {
      checkUpdateBtn.addEventListener('click', handleCheckAppUpdate);
    }

    const syncWorkLogBtn = $('sync-worklog-btn');
    if (syncWorkLogBtn) {
      syncWorkLogBtn.addEventListener('click', () => {
        syncWorkLogFromDrive({ silent: false, force: true });
      });
    }

    const pruneImagesBtn = $('prune-images-btn');
    if (pruneImagesBtn) {
      pruneImagesBtn.addEventListener('click', () => {
        if (typeof S.pruneOldImages !== 'function') return;
        let res = S.pruneOldImages(state, { mode: 'manual' });
        if (res.count === 0) {
          const totalImgs = (state.workLogs || []).filter((l) => l && l.imageDataUrl).length +
            (state.tasks || []).filter((t) => t && t.imageDataUrl).length +
            (state.proposals || []).filter((p) => p && p.imageDataUrl).length;
          if (totalImgs === 0) {
            showToast('目前沒有內嵌截圖需要清理');
            return;
          }
          if (!window.confirm('目前沒有超過 14～30 天的舊截圖。要改清理全部 ' + totalImgs + ' 張內嵌截圖以釋放空間嗎？（文字與進度 100% 保留）')) {
            return;
          }
          res = S.pruneOldImages(state, { mode: 'all' });
        }
        persist();
        renderSettings();
        renderToday();
        renderBoard();
        const mbFreed = (res.freedBytes / (1024 * 1024)).toFixed(2);
        showToast('已清理 ' + res.count + ' 張截圖（約 ' + mbFreed + ' MB），文字 100% 保留！', 'success');
      });
    }

    $('import-json-btn').addEventListener('click', () => $('import-json-input').click());
    $('import-json-input').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state = S.importJSON(String(reader.result));
          renderToday();
          renderBoard();
          renderSettings();
          showToast('已匯入備份資料！', 'success');
        } catch (err) {
          showToast(err.message || '匯入失敗', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('export-md-btn').addEventListener('click', () => {
      const md = S.exportMarkdownSSOT(state);
      downloadFile('MyCloudOffice-SSOT-' + S.todayStr() + '.md', md, 'text/markdown;charset=utf-8');
      showToast('已匯出 Markdown 總表', 'success');
    });

    $('reset-demo-btn').addEventListener('click', () => {
      const currentTheme = (state.settings && state.settings.theme) || (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
      state = S.resetDemoData();
      applyTheme(currentTheme, { save: true });
      boardProjectFilter = 'all';
      boardSearch = '';
      selectedLogDate = S.todayStr();
      renderToday();
      renderBoard();
      renderSettings();
      showToast('已重置為示範資料', 'success');
    });

    const clearDataBtn = $('clear-data-btn');
    if (clearDataBtn) {
      clearDataBtn.addEventListener('click', () => {
        if (!window.confirm('確定要清空本機所有任務、提案與原稿日誌嗎？（GAS 設定、暗號與深淺色偏好會保留，且會同步清空雲端）')) {
          return;
        }
        flushPendingUndos();
        const prevDeleted = Object.assign({}, state.deletedIds || {});
        const nowIso = new Date().toISOString();
        ['tasks', 'proposals', 'workLogs'].forEach((key) => {
          (state[key] || []).forEach((item) => {
            if (item && item.id) prevDeleted[String(item.id)] = nowIso;
          });
        });
        state = S.createEmptyState(state.settings);
        state.deletedIds = prevDeleted;
        S.saveState(state);
        boardProjectFilter = 'all';
        boardStaleOnly = false;
        boardSearch = '';
        selectedLogDate = S.todayStr();
        persist();
        renderToday();
        renderBoard();
        renderSettings();
        updateGlobalBadges();
        showToast('已清空資料（設定已保留）', 'success');
      });
    }

    const cloudPill = $('cloud-sync-pill');
    if (cloudPill) {
      cloudPill.addEventListener('click', () => syncWithCloud({ mode: 'manual', silent: false }));
    }
    const cloudNowBtn = $('cloud-sync-now-btn');
    if (cloudNowBtn) {
      cloudNowBtn.addEventListener('click', () => syncWithCloud({ mode: 'manual', silent: false }));
    }
    const cloudToggleBtn = $('cloud-sync-toggle-btn');
    if (cloudToggleBtn) {
      cloudToggleBtn.addEventListener('click', () => {
        const nextEnabled = !(state.settings && state.settings.cloudSyncEnabled);
        if (nextEnabled) {
          if (!LS || !LS.isConfigured(state.settings)) {
            showToast('請先在上方填妥 GAS 網址與專屬暗號', 'error');
            return;
          }
          state.settings.cloudSyncEnabled = true;
          S.saveState(state);
          updateCloudSyncUI();
          syncWithCloud({ mode: 'manual', silent: false, force: true });
        } else {
          state.settings.cloudSyncEnabled = false;
          clearTimeout(cloudSaveTimer);
          cloudSyncUiState = 'idle';
          S.saveState(state);
          updateCloudSyncUI();
          showToast('已關閉此裝置的跨裝置同步');
        }
      });
    }

    // Online/offline listeners & Android soft keyboard avoidance
    window.addEventListener('online', () => {
      isOnline = true;
      updateSyncStatusButtonUI();
      showToast('網路已恢復，正在自動同步…', 'success');
      syncAll({ trigger: 'online', silent: true });
    });
    window.addEventListener('offline', () => {
      isOnline = false;
      updateSyncStatusButtonUI();
      showToast('目前離線，紀錄會先安全存在本機');
    });

    const updateKeyboardOpenState = () => {
      const active = document.activeElement;
      const isText = Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'));
      const vv = window.visualViewport;
      const shrunk = vv ? (vv.height < window.innerHeight * 0.78) : false;
      const mobile = window.innerWidth <= 768;
      document.body.classList.toggle('keyboard-open', mobile && (isText || shrunk));
    };
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateKeyboardOpenState);
    }
    document.addEventListener('focusin', updateKeyboardOpenState);
    document.addEventListener('focusout', () => setTimeout(updateKeyboardOpenState, 120));

    // Auto-detect external folder changes when returning to tab & persist unsent drafts when leaving
    window.addEventListener('focus', checkFolderUpdatesOnFocus);
    window.addEventListener('pagehide', () => {
      flushPendingUndos();
      saveInboxDraft();
      saveWorklogEditDraft();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        saveInboxDraft();
        saveWorklogEditDraft();
      } else {
        checkFolderUpdatesOnFocus();
      }
    });

    // Popstate, Ctrl+K Global Search & ESC
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openGlobalSearchModal();
        return;
      }
      if (e.key === 'Escape') {
        if (boardPopoverOpen) {
          closeBoardPopover();
          return;
        }
        if (overlayStack.length > 0) {
          closeOverlay(overlayStack[overlayStack.length - 1]);
        }
      }
    });
  }

  function addPlaybookRule() {
    const input = $('playbook-new-input');
    const text = input.value.trim();
    if (!text) return;
    state.playbook.push(text);
    state.playbookUpdatedAt = new Date().toISOString();
    input.value = '';
    persist();
    renderSettings();
    showToast('已新增規則', 'success');
  }

  async function handleRefineReportBlock(blockKey, action, btn) {
    const ta = $('report-' + blockKey);
    if (!ta) return;
    const origText = ta.value.trim();
    if (!origText) {
      showToast('此段落目前沒有文字', 'error');
      return;
    }
    const prevLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '處理中…';
    const res = await AI.refineReportBlock(blockKey, origText, action, state.playbook, state.settings);
    ta.value = res.text;
    state.reportDraft[blockKey] = res.text;
    state.reportDraft.updatedAt = new Date().toISOString();
    persist();
    btn.disabled = false;
    btn.textContent = prevLabel;
    showToast('已完成潤飾', 'success');
  }

  function setLineSendImage(dataUrl) {
    pendingLineSendImage = dataUrl || '';
    const strip = $('line-send-image-preview');
    const img = $('line-send-preview-img');
    if (strip && img) {
      if (pendingLineSendImage) {
        img.src = pendingLineSendImage;
        strip.hidden = false;
      } else {
        img.src = '';
        strip.hidden = true;
      }
    }
  }

  /* ==================== V3.0.0 Smart Record, Search, Daily Modal & Sync Status ==================== */
  function shiftDateStr(dateStr, deltaDays) {
    const parts = String(dateStr || S.todayStr()).split('-').map(Number);
    const d = parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date();
    d.setDate(d.getDate() + deltaDays);
    return S.toLocalDateStr(d);
  }

  function handleSmartRecord() {
    const ta = $('inbox-text');
    const text = ta ? ta.value.trim() : '';
    if (!text && !pendingInboxImage) {
      showToast('請先輸入內容或貼上截圖', 'error');
      if (ta) ta.focus();
      return;
    }
    const targetDate = (recordToSelectedDate && selectedLogDate) ? selectedLogDate : S.todayStr();
    const addedTags = autoRegisterTagsFromText(text);
    const src = wasVoiceInput ? '口述' : '手動';
    const log = appendWorkLog({
      date: targetDate,
      text,
      source: src,
      imageDataUrl: pendingInboxImage
    });
    wasVoiceInput = false;
    activeSource = '手動';
    if (ta) ta.value = '';
    clearInboxDraft();
    setInboxImage('');
    if (log) {
      selectedLogDate = log.date;
      recordToSelectedDate = false;
      highlightedLogId = log.id;
    }
    persist();
    renderToday();
    if (log) {
      const parts = String(log.date || '').split('-');
      const shortDate = parts.length === 3 ? Number(parts[1]) + '/' + Number(parts[2]) : log.date;
      const tagNote = addedTags.length ? '（#' + addedTags.join(' #') + '）' : '';
      showToast('已記到 ' + shortDate + tagNote, 'success', {
        actionLabel: '轉任務',
        durationMs: 4500,
        onAction: () => openTaskModalFromLog(log.id)
      });
      setTimeout(() => {
        if (highlightedLogId === log.id) {
          highlightedLogId = '';
          renderWorkLogs();
        }
      }, 2200);
    }
    flushPendingSwReloadIfSafe();
  }

  function openTaskModalFromLog(logId) {
    const log = (state.workLogs || []).find((x) => x && x.id === logId);
    if (!log) return;
    updateProjectDatalist();
    pendingTaskFromLogId = log.id;
    const raw = String(log.text || '').trim();
    const firstLine = raw.split(/\r?\n/)[0] || '待辦事項';
    populateTaskModal({
      id: '',
      title: firstLine.slice(0, 32),
      project: (log.project && log.project !== '一般紀錄') ? log.project : (S.getProjects(state)[0] || '一般工作'),
      status: 'todo',
      priority: /緊急|異常|漏水|故障|NG/i.test(raw) ? 'high' : 'medium',
      dueDate: S.offsetDate(3),
      summary: raw.slice(0, 200),
      rawSource: '[' + (log.date || S.todayStr()) + ' ' + (log.time || '') + '] ' + raw,
      imageDataUrl: log.imageDataUrl || ''
    });
    openOverlay('task-modal');
    setTimeout(() => {
      const titleEl = $('task-title');
      if (titleEl) titleEl.focus();
    }, 60);
  }

  function highlightMatch(text, terms) {
    let html = esc(text || '');
    terms.forEach((term) => {
      if (!term) return;
      const safe = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      try {
        html = html.replace(new RegExp('(' + safe + ')', 'gi'), '<mark class="search-hl">$1</mark>');
      } catch (err) {
        // Ignore regex errors
      }
    });
    return html;
  }

  function openGlobalSearchModal() {
    globalSearchFilter = 'all';
    const filters = $('global-search-filters');
    if (filters) {
      filters.querySelectorAll('.pill').forEach((p) => {
        p.classList.toggle('active', p.dataset.searchFilter === 'all');
      });
    }
    const input = $('global-search-input');
    if (input) input.value = '';
    renderGlobalSearchResults();
    openOverlay('global-search-modal');
    setTimeout(() => {
      if (input) input.focus();
    }, 60);
  }

  function renderGlobalSearchResults() {
    const wrap = $('global-search-results');
    const input = $('global-search-input');
    if (!wrap) return;
    const rawQ = input ? input.value.trim().toLowerCase() : '';
    const terms = rawQ ? rawQ.split(/\s+/).filter(Boolean) : [];
    const matchAll = (blob) => terms.every((t) => blob.includes(t));

    const wantLogs = globalSearchFilter === 'all' || globalSearchFilter === 'logs';
    const wantTasks = globalSearchFilter === 'all' || globalSearchFilter === 'tasks';

    const matchedLogs = wantLogs
      ? (state.workLogs || []).filter((l) => {
          if (!l) return false;
          if (terms.length === 0) return true;
          const blob = [l.date, l.time, l.project, l.source, (l.tags || []).map((t) => '#' + t).join(' '), l.text].join(' ').toLowerCase();
          return matchAll(blob);
        }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, terms.length ? 30 : 8)
      : [];

    const matchedTasks = wantTasks
      ? (state.tasks || []).filter((t) => {
          if (!t) return false;
          if (terms.length === 0) return t.status !== 'done';
          const blob = [t.title, t.project, t.summary, t.goal, t.blocker, t.waitingOn, t.rawSource].join(' ').toLowerCase();
          return matchAll(blob);
        }).slice(0, terms.length ? 25 : 6)
      : [];

    const blocks = [];
    if (wantTasks && matchedTasks.length > 0) {
      blocks.push(
        '<div>' +
          '<div class="search-group-title">📋 相關任務（' + matchedTasks.length + '）</div>' +
          matchedTasks.map((t) => {
            const meta = S.STATUS_META[t.status] || S.STATUS_META.todo;
            return (
              '<button type="button" class="search-result-item" data-search-open-task="' + esc(t.id) + '">' +
                '<div class="search-result-head">' +
                  '<span>' + esc(t.project || '未分類') + '</span>' +
                  '<span>' + esc(meta.label) + '</span>' +
                '</div>' +
                '<div class="search-result-title">' + highlightMatch(t.title, terms) + '</div>' +
                (t.summary ? '<div class="field-note">' + highlightMatch(t.summary.slice(0, 80), terms) + '</div>' : '') +
              '</button>'
            );
          }).join('') +
        '</div>'
      );
    }
    if (wantLogs && matchedLogs.length > 0) {
      blocks.push(
        '<div>' +
          '<div class="search-group-title">📝 歷史紀錄（' + matchedLogs.length + '）</div>' +
          matchedLogs.map((l) => (
            '<button type="button" class="search-result-item" data-search-open-log="' + esc(l.id) + '">' +
              '<div class="search-result-head">' +
                '<span>' + esc(l.date || '') + ' ' + esc(l.time || '') + '</span>' +
                '<span>' + esc(l.project || '一般紀錄') + '</span>' +
              '</div>' +
              '<div class="search-result-title">' + highlightMatch((l.text || '（圖片紀錄）').slice(0, 90), terms) + '</div>' +
            '</button>'
          )).join('') +
        '</div>'
      );
    }

    if (blocks.length === 0) {
      wrap.innerHTML = '<div class="empty-state">找不到符合「' + esc(rawQ) + '」的任務或紀錄</div>';
      return;
    }
    wrap.innerHTML = blocks.join('');
  }

  function openDailyReportModal(dateStr) {
    const d = dateStr || S.todayStr();
    const dateEl = $('daily-modal-date');
    const textEl = $('daily-modal-text');
    const lineBtn = $('daily-modal-line-btn');
    if (dateEl) dateEl.value = d;
    if (textEl) textEl.value = S.buildDailyReportText(state, d);
    if (lineBtn) lineBtn.hidden = !(LS && LS.isConfigured(state.settings));
    openOverlay('daily-report-modal');
  }

  function openSyncStatusModal() {
    const body = $('sync-modal-body');
    const reconBtn = $('sync-modal-reconnect-btn');
    const folderSt = FS ? FS.getStatus() : { permissionState: 'disconnected', supported: false };
    const lineCfg = Boolean(LS && LS.isConfigured(state.settings));
    const cloudOn = Boolean(lineCfg && state.settings && state.settings.cloudSyncEnabled);

    if (reconBtn) reconBtn.hidden = folderSt.permissionState !== 'needs_permission';
    if (!body) return;

    const row = (name, tag, tagCls, detail) =>
      '<div class="sync-status-row">' +
        '<div>' +
          '<div class="sync-status-name">' + esc(name) + '</div>' +
          '<div class="sync-status-detail">' + esc(detail) + '</div>' +
        '</div>' +
        '<span class="status-tag ' + tagCls + '">' + esc(tag) + '</span>' +
      '</div>';

    const fTag = folderSt.permissionState === 'connected' ? (folderHasUpdates ? '待同步' : '已連線') : (folderSt.permissionState === 'needs_permission' ? '待授權' : '未連結');
    const fCls = folderSt.permissionState === 'connected' ? (folderHasUpdates ? 'warn' : 'live') : (folderSt.permissionState === 'needs_permission' ? 'warn' : '');
    const lTag = !isOnline ? '離線' : (lineCfg ? (linePendingCount > 0 ? '待收 ' + linePendingCount : '正常') : '未設定');
    const lCls = !isOnline ? '' : (linePendingCount > 0 ? 'warn' : (lineCfg ? 'live' : ''));
    const cTag = !isOnline ? '離線' : (cloudOn ? (cloudSyncUiState === 'error' ? '異常' : '開啟') : '關閉');
    const cCls = !isOnline ? '' : (cloudSyncUiState === 'error' ? 'warn' : (cloudOn ? 'live' : ''));
    const wlAt = state.settings && state.settings.workLogLastModified ? formatSyncTime(state.settings.workLogLastModified) : '';

    body.innerHTML =
      row('網路狀態', isOnline ? '連線中' : '離線中', isOnline ? 'live' : 'warn', isOnline ? '可即時跨裝置同步' : '紀錄安全保存在本機，恢復連線後自動補推') +
      row('OneDrive / Claude Code', fTag, fCls, folderSt.folderName ? '資料夾：' + folderSt.folderName + (folderSt.lastSyncAt ? ' · ' + formatSyncTime(folderSt.lastSyncAt) : '') : '手機端透過雲端同步與電腦互通') +
      row('跨裝置雲端同步', cTag, cCls, cloudOn ? ('版本 #' + Number(state.settings.cloudSyncRev || 0) + (state.settings.cloudSyncAt ? ' · ' + formatSyncTime(state.settings.cloudSyncAt) : '')) : '可於設定 → 同步與連線開啟') +
      row('mco/work log（單向）', lineCfg ? '自動' : '未設定', lineCfg ? 'live' : '', wlAt ? '上次檔案異動 ' + wlAt : '使用者維護，單向匯入 MCO') +
      row('LINE 收件橋接', lTag, lCls, lineCfg ? (linePendingCount > 0 ? '有 ' + linePendingCount + ' 則新訊息待收' : '無待收訊息（取後即焚）') : '可於設定 → 同步與連線設定') +
      (lastSyncReport && lastSyncReport.at ? '<div class="field-note" style="margin-top:10px;">上次執行：' + esc(formatSyncTime(lastSyncReport.at)) + ' — ' + esc(lastSyncReport.summary) + '</div>' : '');

    openOverlay('sync-status-modal');
  }

  function openLineSendModal(initialText, initialImageDataUrl, opts) {
    if (!LS || !LS.isConfigured(state.settings)) {
      showToast('請先到「設定 → LINE 收件橋接」完成設定', 'error');
      return;
    }
    const ta = $('line-send-text');
    const counter = $('line-send-count');
    const text = String(initialText || '');
    if (ta) ta.value = text;
    if (counter) counter.textContent = text.length + ' / 4500';
    setLineSendImage(initialImageDataUrl || '');
    openOverlay('line-send-modal', opts);
    setTimeout(() => {
      if (ta) ta.focus();
    }, 60);
  }

  async function handleSendLineMessage() {
    if (!LS || !LS.isConfigured(state.settings)) {
      showToast('請先到「設定 → LINE 收件橋接」完成設定', 'error');
      return;
    }
    const ta = $('line-send-text');
    const btn = $('line-send-submit-btn');
    const text = ta ? ta.value.trim() : '';
    if (!text && !pendingLineSendImage) {
      showToast('請先輸入文字或貼上截圖', 'error');
      if (ta) ta.focus();
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = '傳送中…';
    }
    try {
      const res = await LS.pushMessage(state.settings, text, pendingLineSendImage);
      if (res && res.ok) {
        if (ta) ta.value = '';
        const counter = $('line-send-count');
        if (counter) counter.textContent = '0 / 4500';
        setLineSendImage('');
        closeOverlay('line-send-modal');
        showToast(res.message || '已傳送到你的手機 LINE！', 'success');
      } else {
        showToast((res && res.message) || '傳送到 LINE 失敗', 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '立即傳送';
      }
    }
  }

  /* ==================== LINE Bridge Pull & Burn ==================== */
  async function handlePullLine(isSilent) {
    if (!LS || !LS.isConfigured(state.settings)) {
      if (!isSilent) showToast('請先到「設定 → LINE 收件橋接」完成設定', 'error');
      return;
    }
    const inboxBtn = $('inbox-pull-line-btn');
    const settingsBtn = $('settings-pull-line-btn');
    const inboxLabel = inboxBtn ? inboxBtn.querySelector('.btn-label') : null;
    const settingsLabel = settingsBtn ? settingsBtn.querySelector('.btn-label') : null;
    if (inboxBtn) inboxBtn.disabled = true;
    if (settingsBtn) settingsBtn.disabled = true;
    if (inboxLabel) inboxLabel.textContent = '收取中…';
    if (settingsLabel) settingsLabel.textContent = '收取中…';

    try {
      const res = await LS.pullMessages(state.settings);
      if (!res.ok) {
        if (!isSilent) showToast(res.message || '收取 LINE 訊息失敗', 'error');
        return;
      }
      await syncAll({ trigger: isSilent ? 'auto' : 'manual', silent: isSilent });
      return;
      const items = res.items || [];
      if (items.length === 0) {
        linePendingCount = 0;
        updateGlobalBadges();
        if (!isSilent) showToast('目前沒有待收的 LINE 訊息');
        return;
      }

      const newProposals = [];
      const ackIds = [];
      const defaultProject = (state.tasks[0] && state.tasks[0].project) || '一般工作';

      for (const item of items) {
        const rawText = String(item.text || '').trim();
        const compressedImg = item.imageDataUrl ? await LS.compressDataUrl(item.imageDataUrl) : '';
        const itemDate = item.receivedAt ? item.receivedAt.slice(0, 10) : S.todayStr();
        appendWorkLog({
          date: itemDate,
          text: rawText || '（LINE 轉傳截圖）',
          source: 'LINE',
          imageDataUrl: compressedImg
        });
        let proposalPayload;

        if (isClaudeMode()) {
          const title = rawText.replace(/^\[LINE[^\]]*\]\s*/, '').slice(0, 28) || 'LINE 轉傳截圖';
          proposalPayload = {
            actionType: 'create_task',
            targetTaskId: '',
            title,
            project: defaultProject,
            source: 'LINE',
            priority: item.priority === 'high' ? 'high' : 'medium',
            dueDate: S.offsetDate(3),
            goal: '確認此 LINE 轉傳訊息的後續處理。',
            context: '由手機 LINE 工作收件機器人轉傳',
            summary: rawText.slice(0, 180) || '（含圖片附件，請點擊預覽）',
            blocker: '',
            rawSource: '[LINE · ' + (item.receivedAt ? item.receivedAt.slice(0, 10) : S.todayStr()) + '] ' + rawText,
            imageDataUrl: compressedImg
          };
        } else {
          proposalPayload = await AI.parseInboxInput({
            text: rawText || '請檢視附件截圖',
            source: 'LINE',
            imageDataUrl: compressedImg,
            tasks: state.tasks,
            playbook: state.playbook,
            settings: state.settings
          });
          if (item.priority === 'high') {
            proposalPayload.priority = 'high';
          }
          if (compressedImg && !proposalPayload.imageDataUrl) {
            proposalPayload.imageDataUrl = compressedImg;
          }
        }

        newProposals.push(Object.assign({
          id: S.genId('p'),
          createdAt: new Date().toISOString()
        }, proposalPayload));
        if (item.id) ackIds.push(item.id);
      }

      state.proposals = newProposals.concat(state.proposals || []);
      const savedLocal = S.saveState(state);
      let safeToAck = savedLocal;

      if (savedLocal && FS && FS.isConnected()) {
        clearTimeout(folderSaveTimer);
        const fsRes = await FS.writeStateToFolder(state);
        if (fsRes && fsRes.conflict) {
          folderHasUpdates = true;
          updateFolderSyncUI();
          showToast('已收進本機，但資料夾有外部更新，請先同步再確認雲端清除', 'error');
          safeToAck = false;
        } else if (!fsRes || !fsRes.ok) {
          showToast('已收進本機，寫入資料夾失敗（已保留雲端暫存避免遺失）', 'error');
          safeToAck = false;
        }
      }

      renderToday();
      renderBoard();
      updateGlobalBadges();

      if (safeToAck && ackIds.length > 0) {
        const ackRes = await LS.ackMessages(state.settings, ackIds);
        if (ackRes.ok) {
          linePendingCount = 0;
          updateGlobalBadges();
          showToast('已收進 ' + newProposals.length + ' 則 LINE 訊息（雲端暫存已清空）', 'success');
        } else {
          showToast('已收進 ' + newProposals.length + ' 則 LINE 訊息（雲端清除稍後再試）', 'success');
        }
      } else if (newProposals.length > 0 && savedLocal) {
        showToast('已收進 ' + newProposals.length + ' 則 LINE 訊息', 'success');
      }
      if (savedLocal) {
        scheduleCloudPush(500);
      }
    } finally {
      if (inboxBtn) inboxBtn.disabled = false;
      if (settingsBtn) settingsBtn.disabled = false;
      if (inboxLabel) inboxLabel.textContent = '收 LINE';
      if (settingsLabel) settingsLabel.textContent = '立即收取';
    }
  }

  /* ==================== Folder Sync Handlers ==================== */
  async function buildInboxProposalFromFile(fileInfo) {
    if (isClaudeMode()) {
      const title = fileInfo.subject || fileInfo.filename.replace(/\.[^.]+$/, '');
      const defaultProject = (state.tasks[0] && state.tasks[0].project) || '一般工作';
      return {
        actionType: 'create_task',
        targetTaskId: '',
        title,
        project: defaultProject,
        source: fileInfo.source || 'Outlook',
        priority: 'medium',
        dueDate: S.offsetDate(3),
        goal: '確認此收件訊息後續處理方式。',
        context: fileInfo.from ? '來源窗口：' + fileInfo.from : '匯入自資料夾 inbox/' + fileInfo.filename,
        summary: (fileInfo.text || '').slice(0, 180),
        blocker: '',
        rawSource: '[' + (fileInfo.source || 'Outlook') + ' · ' + fileInfo.filename + '] ' + (fileInfo.text || '').slice(0, 600),
        imageDataUrl: ''
      };
    }
    return await AI.parseInboxInput({
      text: fileInfo.text,
      source: fileInfo.source || 'Outlook',
      imageDataUrl: '',
      tasks: state.tasks,
      playbook: state.playbook,
      settings: state.settings
    });
  }

  /* ==================== Unified 5-Stage syncAll() Pipeline (V3.0.0) ==================== */
  async function writeOneDriveWithCAS(maxRetries) {
    if (!FS || !FS.isConnected()) return { ok: false, skipped: true };
    let retries = typeof maxRetries === 'number' ? maxRetries : 2;
    let mergedExternal = false;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const res = await FS.writeStateToFolder(state);
      if (res && res.ok) {
        folderHasUpdates = false;
        return { ok: true, mergedExternal };
      }
      if (res && res.conflict && attempt < retries) {
        const diskRes = await FS.syncFromFolder(state, buildInboxProposalFromFile);
        if (diskRes && diskRes.ok && diskRes.state) {
          const merged = S.mergeStates(state, diskRes.state);
          if (!S.statesContentEqual(state, merged)) {
            state = merged;
            S.saveState(state);
            mergedExternal = true;
          }
          continue;
        }
      }
      if (res && res.conflict) {
        folderHasUpdates = true;
        return { ok: false, conflict: true, mergedExternal };
      }
      return { ok: false, message: (res && res.message) || '寫入 OneDrive 失敗', mergedExternal };
    }
    return { ok: false, conflict: true, mergedExternal };
  }

  async function syncAll(opts) {
    const options = opts || {};
    const trigger = options.trigger || 'manual';
    const silent = Boolean(options.silent);

    if (trigger === 'auto' && pendingUndos.size > 0) {
      if (!deferredAutoSyncTimer) {
        deferredAutoSyncTimer = setTimeout(() => {
          deferredAutoSyncTimer = null;
          syncAll({ trigger: 'auto', silent: true });
        }, 5500);
      }
      return;
    }

    if (trigger === 'manual') {
      flushPendingUndos();
    }

    if (syncInFlight) {
      pendingSyncOpts = {
        trigger: trigger === 'manual' ? 'manual' : ((pendingSyncOpts && pendingSyncOpts.trigger) || trigger),
        silent: Boolean(silent && (!pendingSyncOpts || pendingSyncOpts.silent))
      };
      return syncInFlight;
    }

    clearTimeout(folderSaveTimer);
    clearTimeout(cloudSaveTimer);

    syncInFlight = (async () => {
      updateSyncStatusButtonUI();
      const notes = [];
      const errors = [];
      let anyDataChanged = false;
      let pendingAckIds = [];
      let cloudPushOk = false;
      let diskWriteOk = false;
      let diskAttempted = false;
      const folderStatus = FS ? FS.getStatus() : { permissionState: 'disconnected' };
      const folderConnected = Boolean(FS && FS.isConnected());
      const folderNeedsAuth = folderStatus.permissionState === 'needs_permission';
      const lineCfg = Boolean(LS && LS.isConfigured(state.settings));
      const cloudOn = Boolean(lineCfg && state.settings && state.settings.cloudSyncEnabled);
      const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      isOnline = online;

      try {
        // Step 1: OneDrive Read & Merge (no write yet)
        if (folderConnected && !isSyncingFolder) {
          isSyncingFolder = true;
          try {
            const diskRes = await FS.syncFromFolder(state, buildInboxProposalFromFile);
            if (diskRes && diskRes.ok && diskRes.state) {
              const mergedDisk = S.mergeStates(state, diskRes.state);
              if (!S.statesContentEqual(state, mergedDisk)) {
                state = mergedDisk;
                anyDataChanged = true;
                notes.push('已合併 OneDrive');
              }
              if (diskRes.inboxImported > 0) {
                notes.push('匯入收件匣 ' + diskRes.inboxImported);
                anyDataChanged = true;
              }
              folderHasUpdates = false;
            }
          } catch (err) {
            errors.push('OneDrive 讀取失敗');
          } finally {
            isSyncingFolder = false;
          }
        }

        // Step 2: mco/work log one-way pull
        if (online && lineCfg && typeof LS.pullWorkLog === 'function' && typeof S.syncWorkLogDocIntoState === 'function') {
          isSyncingWorkLog = true;
          try {
            const since = trigger === 'manual' ? '' : String((state.settings && state.settings.workLogLastModified) || '');
            const wlRes = await LS.pullWorkLog(state.settings, since);
            if (wlRes && wlRes.ok && wlRes.found && wlRes.changed && wlRes.text) {
              const wr = S.syncWorkLogDocIntoState(state, wlRes.text);
              if (!state.settings) state.settings = {};
              state.settings.workLogLastModified = wlRes.updatedAt || new Date().toISOString();
              if (wr.addedLogs > 0 || (wr.updatedLogs && wr.updatedLogs > 0) || wr.updatedTasks.length > 0) {
                anyDataChanged = true;
                const msgParts = [];
                if (wr.addedLogs > 0) msgParts.push('新增 ' + wr.addedLogs);
                if (wr.updatedLogs > 0) msgParts.push('更新 ' + wr.updatedLogs);
                if (wr.updatedTasks.length > 0) msgParts.push('任務 ' + wr.updatedTasks.length);
                notes.push('work log ' + msgParts.join('/'));
              }
            }
          } catch (err) {
            errors.push('work log 讀取失敗');
          } finally {
            isSyncingWorkLog = false;
          }
        }

        // Step 3: LINE pull with deterministic idempotent IDs (NO ack yet!)
        if (online && lineCfg && typeof LS.pullMessages === 'function') {
          try {
            const pullRes = await LS.pullMessages(state.settings);
            if (pullRes && pullRes.ok) {
              const items = pullRes.items || [];
              let addedLine = 0;
              const defaultProject = (state.tasks[0] && state.tasks[0].project) || '一般工作';
              for (const item of items) {
                const rawText = String(item.text || '').trim();
                const itemDate = item.receivedAt ? item.receivedAt.slice(0, 10) : S.todayStr();
                const cleanId = String(item.id || (typeof S.hashShort === 'function' ? S.hashShort(rawText + itemDate) : S.genId('l'))).replace(/[^a-zA-Z0-9_-]/g, '');
                const logId = 'log_line_' + cleanId;
                const propId = 'p_line_' + cleanId;
                const deletedMap = state.deletedIds || {};
                const hasLog = (state.workLogs || []).some((l) => l && l.id === logId) || Boolean(deletedMap[logId]);
                const hasProp = (state.proposals || []).some((p) => p && p.id === propId) || Boolean(deletedMap[propId]);

                if (!hasLog || !hasProp) {
                  const compressedImg = item.imageDataUrl ? await LS.compressDataUrl(item.imageDataUrl) : '';
                  if (!hasLog) {
                    if (!Array.isArray(state.workLogs)) state.workLogs = [];
                    state.workLogs.unshift({
                      id: logId,
                      date: itemDate,
                      time: S.nowTimeStr(),
                      project: S.detectProjectFromText(rawText, typeof S.getAllProjects === 'function' ? S.getAllProjects(state) : S.getProjects(state)),
                      source: 'LINE',
                      tags: S.extractTagsFromText(rawText),
                      text: rawText || '（LINE 轉傳截圖）',
                      imageDataUrl: compressedImg,
                      createdAt: new Date().toISOString()
                    });
                    addedLine += 1;
                    anyDataChanged = true;
                  }
                  if (!hasProp) {
                    let payload;
                    if (isClaudeMode()) {
                      payload = {
                        actionType: 'create_task',
                        targetTaskId: '',
                        title: rawText.replace(/^\[LINE[^\]]*\]\s*/, '').slice(0, 28) || 'LINE 轉傳截圖',
                        project: defaultProject,
                        source: 'LINE',
                        priority: item.priority === 'high' ? 'high' : 'medium',
                        dueDate: S.offsetDate(3),
                        goal: '確認此 LINE 轉傳訊息後續處理。',
                        context: '由手機 LINE 工作收件機器人轉傳',
                        summary: rawText.slice(0, 180) || '（含圖片附件）',
                        blocker: '',
                        rawSource: '[LINE · ' + itemDate + '] ' + rawText,
                        imageDataUrl: compressedImg
                      };
                    } else {
                      payload = await AI.parseInboxInput({
                        text: rawText || '請檢視附件截圖',
                        source: 'LINE',
                        imageDataUrl: compressedImg,
                        tasks: state.tasks,
                        playbook: state.playbook,
                        settings: state.settings
                      });
                      if (item.priority === 'high') payload.priority = 'high';
                      if (compressedImg && !payload.imageDataUrl) payload.imageDataUrl = compressedImg;
                    }
                    state.proposals.unshift(Object.assign({ id: propId, createdAt: new Date().toISOString() }, payload));
                    anyDataChanged = true;
                  }
                }
                if (item.id) pendingAckIds.push(item.id);
              }
              if (addedLine > 0) notes.push('LINE ' + addedLine + ' 則');
              else if (items.length === 0) linePendingCount = 0;
            }
          } catch (err) {
            errors.push('LINE 拉取失敗');
          }
        }

        // Step 4: Cloud Sync pull/merge/push
        if (online && cloudOn) {
          isSyncingCloud = true;
          cloudSyncUiState = 'syncing';
          try {
            const cPull = await LS.pullCloudState(state.settings);
            if (!cPull || !cPull.ok) {
              cloudSyncUiState = 'error';
              errors.push('雲端讀取失敗');
            } else if (!cPull.exists || !cPull.state) {
              if (!S.isPureDemoState(state) || trigger === 'manual') {
                const initPush = await LS.pushCloudState(state.settings, state, 0);
                if (initPush && initPush.ok) {
                  state.settings.cloudSyncRev = Number(initPush.rev || 1);
                  state.settings.cloudSyncAt = initPush.updatedAt || new Date().toISOString();
                  cloudPushOk = true;
                  cloudSyncUiState = 'synced';
                } else {
                  cloudSyncUiState = 'error';
                  errors.push('雲端初始化失敗');
                }
              } else {
                cloudPushOk = true;
                cloudSyncUiState = 'synced';
              }
            } else {
              const merged = S.mergeStates(state, cPull.state);
              if (!S.statesContentEqual(state, merged)) {
                state = merged;
                anyDataChanged = true;
                notes.push('雲端已合併');
              }
              const remoteNeedsUpdate = !S.statesContentEqual(cPull.state, merged);
              if (remoteNeedsUpdate) {
                let pRes = await LS.pushCloudState(state.settings, state, cPull.rev);
                if (pRes && pRes.conflict) {
                  state = S.mergeStates(state, pRes.state);
                  anyDataChanged = true;
                  pRes = await LS.pushCloudState(state.settings, state, pRes.rev);
                }
                if (pRes && pRes.ok && !pRes.conflict) {
                  state.settings.cloudSyncRev = Number(pRes.rev || cPull.rev || 0);
                  state.settings.cloudSyncAt = pRes.updatedAt || new Date().toISOString();
                  cloudPushOk = true;
                  cloudSyncUiState = 'synced';
                } else {
                  cloudSyncUiState = 'error';
                  errors.push('雲端寫入衝突');
                }
              } else {
                state.settings.cloudSyncRev = Number(cPull.rev || state.settings.cloudSyncRev || 0);
                state.settings.cloudSyncAt = cPull.updatedAt || new Date().toISOString();
                cloudPushOk = true;
                cloudSyncUiState = 'synced';
              }
            }
            lastCloudAutoSyncAt = Date.now();
          } catch (err) {
            cloudSyncUiState = 'error';
            errors.push('雲端同步異常');
          } finally {
            isSyncingCloud = false;
          }
        }

        // Step 5: Atomic Local Save + OneDrive CAS Write + Strict safeToAck
        const localSaved = S.saveState(state);
        if (folderConnected) {
          diskAttempted = true;
          const casRes = await writeOneDriveWithCAS(2);
          diskWriteOk = Boolean(casRes && casRes.ok);
          if (casRes && casRes.mergedExternal) {
            anyDataChanged = true;
            notes.push('已合併 Claude 新更動');
            if (online && cloudOn) {
              const fp = await LS.pushCloudState(state.settings, state, state.settings.cloudSyncRev || 0);
              if (fp && fp.ok && !fp.conflict) {
                state.settings.cloudSyncRev = Number(fp.rev || state.settings.cloudSyncRev || 0);
                state.settings.cloudSyncAt = fp.updatedAt || new Date().toISOString();
                S.saveState(state);
              }
            }
          }
          if (!diskWriteOk && !casRes.skipped) {
            errors.push(casRes.conflict ? 'OneDrive 寫入衝突' : (casRes.message || 'OneDrive 寫入失敗'));
          }
        }

        let safeToAck = false;
        if (folderConnected) {
          safeToAck = localSaved && diskWriteOk;
        } else if (folderNeedsAuth) {
          safeToAck = localSaved && cloudOn && cloudPushOk;
        } else {
          safeToAck = localSaved && (!cloudOn || cloudPushOk);
        }

        if (safeToAck && pendingAckIds.length > 0 && online && lineCfg) {
          const ackRes = await LS.ackMessages(state.settings, pendingAckIds);
          if (ackRes && ackRes.ok) linePendingCount = 0;
        }

        const summary = errors.length > 0
          ? '部分失敗：' + errors.join('、')
          : (notes.length > 0 ? notes.join('、') : '已是最新');
        lastSyncReport = { at: new Date().toISOString(), ok: errors.length === 0, summary };

        const activeTag = document.activeElement && document.activeElement.tagName;
        const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
        if (anyDataChanged && !isTyping) {
          renderToday();
          renderBoard();
          renderSettings();
        } else {
          updateGlobalBadges();
        }

        if (!online && !silent) {
          showToast('目前離線，待恢復網路後自動同步');
        } else if (errors.length > 0 && !silent) {
          showToast(summary, 'error');
        } else if (!silent) {
          showToast('全部同步完成：' + summary, 'success');
        } else if (anyDataChanged && notes.length > 0) {
          showToast('已自動同步：' + notes.join('、'), 'success');
        }
        if (folderNeedsAuth && !remindedFolderReconnect && (anyDataChanged || trigger === 'manual')) {
          remindedFolderReconnect = true;
          showToast('請點頂部同步燈「重連權限」以寫回 OneDrive', 'error');
        }
      } finally {
        syncInFlight = null;
        updateSyncStatusButtonUI();
        if (pendingSyncOpts) {
          const next = pendingSyncOpts;
          pendingSyncOpts = null;
          setTimeout(() => syncAll(next), 150);
        }
      }
    })();

    return syncInFlight;
  }

  function applySyncedState(nextState, opts) {
    const options = opts || {};
    state = nextState;
    S.saveState(state);
    renderToday();
    renderBoard();
    renderSettings();
    updateGlobalBadges();
    if (!options.fromCloud) {
      if (options.triggerAutoCloud && LS && LS.isConfigured(state.settings) && state.settings.cloudSyncEnabled) {
        lastCloudAutoSyncAt = Date.now();
        syncAll({ trigger: 'auto', silent: true });
      } else if (!options.skipCloudPush) {
        scheduleCloudPush(800);
      }
    }
  }

  function updateCloudSyncUI() {
    const enabled = Boolean(state.settings && state.settings.cloudSyncEnabled);
    const configured = Boolean(LS && LS.isConfigured(state.settings));
    const pill = $('cloud-sync-pill');
    const tag = $('cloud-sync-tag');
    const meta = $('cloud-sync-meta');
    const toggleBtn = $('cloud-sync-toggle-btn');
    const nowBtn = $('cloud-sync-now-btn');

    if (pill) {
      pill.hidden = !enabled;
      pill.classList.remove('connected', 'syncing', 'error');
      if (cloudSyncUiState === 'syncing') {
        pill.classList.add('syncing');
        pill.textContent = '同步中';
      } else if (cloudSyncUiState === 'error') {
        pill.classList.add('error');
        pill.textContent = '同步異常';
      } else if (enabled && configured) {
        pill.classList.add('connected');
        pill.textContent = '雲端同步';
      } else {
        pill.textContent = '雲端同步';
      }
      pill.title = enabled ? '點擊立即執行跨裝置雙向同步' : '';
    }

    if (tag) {
      tag.classList.remove('live', 'warn');
      if (!enabled) {
        tag.textContent = '未開啟';
      } else if (cloudSyncUiState === 'syncing') {
        tag.textContent = '同步中';
        tag.classList.add('warn');
      } else if (cloudSyncUiState === 'error') {
        tag.textContent = '異常';
        tag.classList.add('warn');
      } else {
        tag.textContent = '已開啟';
        tag.classList.add('live');
      }
    }

    if (meta) {
      if (!configured) {
        meta.textContent = '請先完成上方「LINE 收件橋接」設定，即可啟用手機 ↔ 公司電腦雙向同步（私密檔、不含金鑰）。';
      } else if (!enabled) {
        meta.textContent = '共用上方工作專用 GAS 暗號，在手機與公司電腦間自動雙向同步（私密檔、不含金鑰）。';
      } else {
        const rev = Number(state.settings.cloudSyncRev || 0);
        const ts = state.settings.cloudSyncAt ? formatSyncTime(state.settings.cloudSyncAt) : '';
        meta.textContent = '已啟用雙向自動同步' + (rev > 0 ? '｜版本 #' + rev : '') + (ts ? '｜上次同步 ' + ts : '') + (FS && FS.isConnected() ? '（與 OneDrive / Claude Code 連動中）' : '（手機端雲端模式）');
      }
    }

    if (toggleBtn) {
      toggleBtn.textContent = enabled ? '關閉同步' : '開啟同步';
      toggleBtn.className = enabled ? 'btn btn-ghost' : 'btn btn-primary';
    }
    if (nowBtn) {
      nowBtn.hidden = !enabled;
    }
    const wlBtn = $('sync-worklog-btn');
    if (wlBtn) {
      wlBtn.hidden = !configured;
    }
  }

  async function syncWorkLogFromDrive(opts) {
    const options = opts || {};
    const silent = Boolean(options.silent);
    const force = Boolean(options.force);
    if (!LS || !LS.isConfigured(state.settings) || typeof LS.pullWorkLog !== 'function') return;
    if (typeof S.syncWorkLogDocIntoState !== 'function') return;
    if (isSyncingWorkLog) return;

    isSyncingWorkLog = true;
    const btn = $('sync-worklog-btn');
    if (btn && !silent) {
      btn.disabled = true;
      btn.textContent = '同步中…';
    }
    try {
      const since = force ? '' : String((state.settings && state.settings.workLogLastModified) || '');
      const res = await LS.pullWorkLog(state.settings, since);
      if (!res || !res.ok) {
        if (!silent) {
          showToast((res && res.message) || '同步 mco/work log 失敗', 'error');
        }
        return;
      }
      if (!res.found) {
        if (!silent) showToast('在工作 Google 雲端找不到 mco/work log 檔案', 'error');
        return;
      }
      if (!res.changed || !res.text) {
        if (!silent) showToast('mco/work log 已是最新（自上次後無變更）', 'success');
        return;
      }
      const r = S.syncWorkLogDocIntoState(state, res.text);
      if (!state.settings) state.settings = {};
      state.settings.workLogLastModified = res.updatedAt || new Date().toISOString();
      if (r.addedLogs > 0 || r.updatedTasks.length > 0) {
        persist();
        renderToday();
        renderBoard();
        renderSettings();
        const extra = r.updatedTasks.length > 0 ? '、更新 ' + r.updatedTasks.length + ' 項任務' : '';
        showToast('已從 work log 同步 ' + r.addedLogs + ' 筆日誌' + extra + '！', 'success');
      } else {
        S.saveState(state);
        if (!silent) showToast('mco/work log 已掃描，無新增日誌', 'success');
      }
    } finally {
      isSyncingWorkLog = false;
      if (btn && !silent) {
        btn.disabled = false;
        btn.textContent = '同步日誌檔';
      }
    }
  }

  function scheduleCloudPush(delayMs) {
    if (!LS || !LS.isConfigured(state.settings)) return;
    if (!state.settings || !state.settings.cloudSyncEnabled) return;
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(() => {
      syncWithCloud({ mode: 'push', silent: true });
    }, typeof delayMs === 'number' ? delayMs : 1200);
  }

  async function writeMergedToOneDriveIfConnected() {
    if (FS && FS.isConnected()) {
      await writeOneDriveWithCAS(2);
      updateFolderSyncUI();
    }
  }

  async function syncWithCloud(opts) {
    const options = opts || {};
    const mode = options.mode || 'auto';
    const silent = Boolean(options.silent);
    const force = Boolean(options.force);

    if (!LS || !LS.isConfigured(state.settings)) {
      if (!silent) showToast('請先完成上方「LINE 收件橋接」設定', 'error');
      return;
    }
    if (!state.settings.cloudSyncEnabled && !force) return;
    if (isSyncingCloud) return;

    isSyncingCloud = true;
    cloudSyncUiState = 'syncing';
    updateCloudSyncUI();
    try {
      let diskMergedIntoLocal = false;
      // On PC with OneDrive connected, pull any fresh Claude Code changes before syncing with cloud
      if (FS && FS.isConnected() && !isSyncingFolder) {
        try {
          const diff = await FS.checkExternalChanges();
          if (diff && diff.stateChanged) {
            const diskRes = await FS.syncFromFolder(state, buildInboxProposalFromFile);
            if (diskRes && diskRes.ok && diskRes.state) {
              const mergedDisk = S.mergeStates(state, diskRes.state);
              if (!S.statesContentEqual(state, mergedDisk)) {
                state = mergedDisk;
                S.saveState(state);
                diskMergedIntoLocal = true;
              }
            }
          }
        } catch (diskErr) {
          // Proceed with cloud sync even if OneDrive check fails
        }
      }

      if (mode === 'push') {
        let res = await LS.pushCloudState(state.settings, state, state.settings.cloudSyncRev || 0);
        if (!res.ok) {
          cloudSyncUiState = 'error';
          if (!silent) showToast(res.message || '雲端同步失敗', 'error');
          return;
        }
        if (res.conflict) {
          const merged = S.mergeStates(state, res.state);
          state = merged;
          S.saveState(state);
          renderToday();
          renderBoard();
          renderSettings();
          updateGlobalBadges();
          await writeMergedToOneDriveIfConnected();
          res = await LS.pushCloudState(state.settings, state, res.rev);
          if (!res.ok || res.conflict) {
            cloudSyncUiState = 'error';
            if (!silent) showToast((res && res.message) || '雲端同步衝突，請稍後再試', 'error');
            return;
          }
        } else if (diskMergedIntoLocal) {
          await writeMergedToOneDriveIfConnected();
        }
        state.settings.cloudSyncRev = Number(res.rev || state.settings.cloudSyncRev || 0);
        state.settings.cloudSyncAt = res.updatedAt || new Date().toISOString();
        lastCloudAutoSyncAt = Date.now();
        S.saveState(state);
        cloudSyncUiState = 'synced';
        return;
      }

      // mode: 'auto' | 'manual'
      const pullRes = await LS.pullCloudState(state.settings);
      if (!pullRes.ok) {
        cloudSyncUiState = 'error';
        if (!silent) showToast(pullRes.message || '讀取雲端進度失敗', 'error');
        return;
      }

      if (!pullRes.exists || !pullRes.state) {
        if (!S.isPureDemoState(state) || mode === 'manual') {
          const initPush = await LS.pushCloudState(state.settings, state, 0);
          if (!initPush.ok) {
            cloudSyncUiState = 'error';
            if (!silent) showToast(initPush.message || '初始化雲端失敗', 'error');
            return;
          }
          state.settings.cloudSyncRev = Number(initPush.rev || 1);
          state.settings.cloudSyncAt = initPush.updatedAt || new Date().toISOString();
          lastCloudAutoSyncAt = Date.now();
          S.saveState(state);
          cloudSyncUiState = 'synced';
          if (!silent) showToast('已將本機進度初始化至雲端！', 'success');
        } else {
          cloudSyncUiState = 'synced';
          lastCloudAutoSyncAt = Date.now();
          if (!silent) showToast('雲端尚無資料，開始新增工作後會自動同步', 'success');
        }
        return;
      }

      const merged = S.mergeStates(state, pullRes.state);
      const localChanged = !S.statesContentEqual(state, merged);
      const remoteNeedsUpdate = !S.statesContentEqual(pullRes.state, merged);
      let finalRev = Number(pullRes.rev || 0);
      let finalAt = pullRes.updatedAt || new Date().toISOString();

      if (localChanged || diskMergedIntoLocal) {
        state = merged;
        S.saveState(state);
        renderToday();
        renderBoard();
        renderSettings();
        updateGlobalBadges();
        await writeMergedToOneDriveIfConnected();
      } else if (mode === 'manual' && FS && FS.isConnected()) {
        await writeMergedToOneDriveIfConnected();
      }

      if (remoteNeedsUpdate) {
        const pushRes = await LS.pushCloudState(state.settings, state, pullRes.rev);
        if (pushRes.ok && !pushRes.conflict) {
          finalRev = Number(pushRes.rev || finalRev);
          finalAt = pushRes.updatedAt || finalAt;
        }
      }

      state.settings.cloudSyncRev = finalRev;
      state.settings.cloudSyncAt = finalAt;
      lastCloudAutoSyncAt = Date.now();
      S.saveState(state);
      cloudSyncUiState = 'synced';

      if (!silent) {
        showToast(
          localChanged ? '已完成跨裝置雙向同步（已更新最新進度）' : '跨裝置同步完成，目前已是最新',
          'success'
        );
      } else if (localChanged) {
        showToast('☁️ 已自動同步其他裝置的最新進度', 'success');
      }

      if ((localChanged || mode === 'manual') && FS && FS.getStatus().permissionState === 'needs_permission' && !remindedFolderReconnect) {
        remindedFolderReconnect = true;
        showToast('已同步雲端！請點上方「重連權限」才會寫入 OneDrive 給 Claude Code', 'error');
      }

      if (mode === 'auto' || mode === 'manual') {
        syncWorkLogFromDrive({ silent: mode !== 'manual', force: mode === 'manual' });
      }
    } finally {
      isSyncingCloud = false;
      updateCloudSyncUI();
    }
  }

  async function handleConnectFolder() {
    if (!FS) return;
    const res = await FS.connectFolder(state);
    if (res.cancelled) return;
    if (!res.ok) {
      showToast(res.message || '無法連結資料夾', 'error');
      updateFolderSyncUI();
      return;
    }
    folderHasUpdates = false;
    remindedFolderReconnect = false;
    if (res.mode === 'loaded') {
      applySyncedState(res.state, { triggerAutoCloud: true });
      showToast('已載入「' + res.folderName + '」既有資料！', 'success');
    } else {
      updateFolderSyncUI();
      showToast('已建立同步檔於「' + res.folderName + '」（含 CLAUDE.md）', 'success');
    }
  }

  async function handleReconnectFolder() {
    if (!FS) return;
    const res = await FS.reconnectSavedHandle(state, buildInboxProposalFromFile);
    if (!res.ok) {
      showToast(res.message || '重新授權失敗', 'error');
      updateFolderSyncUI();
      return;
    }
    folderHasUpdates = false;
    remindedFolderReconnect = false;
    applySyncedState(res.state, { triggerAutoCloud: true });
    const extra = res.inboxImported > 0 ? '，並匯入 ' + res.inboxImported + ' 筆新訊息' : '';
    showToast('已重新連線並完成同步' + extra, 'success');
  }

  async function handleSyncFolder(isAuto) {
    if (!FS || !FS.isConnected() || isSyncingFolder) return;
    isSyncingFolder = true;
    clearTimeout(folderSaveTimer);
    try {
      const res = await FS.syncFromFolder(state, buildInboxProposalFromFile);
      if (!res.ok) {
        if (!isAuto) showToast(res.message || '同步失敗', 'error');
        return;
      }
      folderHasUpdates = false;
      applySyncedState(res.state, { triggerAutoCloud: true });
      if (res.inboxImported > 0) {
        showToast('已同步並匯入 ' + res.inboxImported + ' 筆收件匣新訊息！', 'success');
      } else if (isAuto) {
        showToast('已自動同步資料夾最新進度', 'success');
      } else {
        showToast('已完成資料夾雙向同步', 'success');
      }
    } finally {
      isSyncingFolder = false;
      updateFolderSyncUI();
    }
  }

  async function checkFolderUpdatesOnFocus() {
    checkSwUpdateThrottled();
    if (isOnline && LS && LS.isConfigured(state.settings)) {
      refreshLinePending({ notifyOnIncrease: true });
      if (state.settings && state.settings.cloudSyncEnabled && !syncInFlight && (Date.now() - lastCloudAutoSyncAt >= 20000)) {
        lastCloudAutoSyncAt = Date.now();
        syncAll({ trigger: 'auto', silent: true });
      }
    }
    if (!FS || !FS.isConnected() || isSyncingFolder || syncInFlight) return;
    const diff = await FS.checkExternalChanges();
    if (!diff.stateChanged && diff.inboxCount === 0) return;

    const activeTag = document.activeElement && document.activeElement.tagName;
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
    if (overlayStack.length === 0 && !isTyping) {
      await syncAll({ trigger: 'auto', silent: true });
    } else {
      folderHasUpdates = true;
      updateFolderSyncUI();
      updateSyncStatusButtonUI();
      showToast('偵測到資料夾有新更新，請點頂部「同步」');
    }
  }

  /* ==================== Init ==================== */
  function checkSwUpdateThrottled() {
    if (!swRegistration) return;
    if (Date.now() - lastSwCheckAt < 60000) return;
    lastSwCheckAt = Date.now();
    swRegistration.update().catch(() => null);
  }

  async function handleCheckAppUpdate() {
    const btn = $('check-update-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '檢查中...';
    }
    let reloading = false;
    try {
      const res = await fetch('./sw.js?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      const match = text.match(/CACHE_NAME\s*=\s*['"]mycloudoffice-(v[\d.]+)['"]/i);
      const remoteVer = match ? match[1] : '';
      if (remoteVer && remoteVer.toUpperCase() !== APP_VERSION.toUpperCase()) {
        reloading = true;
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((key) => caches.delete(key)));
          }
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((reg) => reg.unregister()));
          }
        } catch (err) {
          // Proceed with reload even if cache cleanup partially fails
        }
        safeReloadWithBreaker('發現新版 ' + remoteVer.toUpperCase() + '，正在更新...');
      } else {
        if (swRegistration) swRegistration.update().catch(() => null);
        showToast('目前已是最新版（' + APP_VERSION + '）', 'success');
      }
    } catch (err) {
      showToast('目前離線，無法檢查更新（' + APP_VERSION + '）');
    } finally {
      if (btn && !reloading) {
        btn.disabled = false;
        btn.textContent = '檢查更新';
      }
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloading) return;
      saveInboxDraft();
      saveWorklogEditDraft();
      if (hasActiveUnsavedDraft()) {
        swUpdatePending = true;
        showToast('新版已就緒，等你送出目前內容後自動更新');
        return;
      }
      safeReloadWithBreaker('已偵測到新版本，正在重新載入...');
    });
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        swRegistration = reg;
        lastSwCheckAt = Date.now();
        reg.update().catch(() => null);
      })
      .catch(() => null);
  }

  async function init() {
    let savedTheme = 'dark';
    try {
      savedTheme = (state.settings && state.settings.theme) || localStorage.getItem('mco_theme') || 'dark';
    } catch (err) {
      savedTheme = (state.settings && state.settings.theme) || 'dark';
    }
    applyTheme(savedTheme);
    try {
      history.replaceState({ type: 'tab', tab: 'today' }, '');
    } catch (err) {
      // Ignore
    }
    bindEvents();
    renderToday();
    const restoredInbox = restoreInboxDraft();
    const restoredEdit = restoreWorklogEditDraft();
    if (restoredInbox || restoredEdit) {
      showToast('已自動還原未送出的草稿', 'success');
    }
    registerServiceWorker();

    if (FS) {
      const st = await FS.initSavedHandle();
      updateFolderSyncUI();
      if (st.permissionState === 'connected') {
        await handleSyncFolder(true);
      }
      if (diskPollTimer) clearInterval(diskPollTimer);
      diskPollTimer = setInterval(async () => {
        if (document.hidden || !FS.isConnected() || isSyncingFolder || isSyncingCloud || syncInFlight) return;
        const diff = await FS.checkExternalChanges();
        if (!diff || (!diff.stateChanged && diff.inboxCount === 0)) return;
        const activeTag = document.activeElement && document.activeElement.tagName;
        const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
        if (overlayStack.length === 0 && !isTyping) {
          await syncAll({ trigger: 'auto', silent: true });
        } else {
          folderHasUpdates = true;
          updateFolderSyncUI();
          updateSyncStatusButtonUI();
        }
      }, 15000);
    }

    if (LS) {
      if (LS.isConfigured(state.settings) && state.settings.cloudSyncEnabled) {
        syncAll({ trigger: 'init', silent: true });
      }
      refreshLinePending({ force: true, notifyOnIncrease: false });
      if (linePollTimer) clearInterval(linePollTimer);
      linePollTimer = setInterval(() => {
        if (!document.hidden && isOnline && LS.isConfigured(state.settings)) {
          refreshLinePending({ notifyOnIncrease: true });
          if (state.settings && state.settings.cloudSyncEnabled && !syncInFlight && (Date.now() - lastCloudAutoSyncAt >= 40000)) {
            lastCloudAutoSyncAt = Date.now();
            syncAll({ trigger: 'auto', silent: true });
          }
        }
      }, 45000);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
