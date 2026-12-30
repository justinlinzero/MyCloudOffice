(function () {
  window.MCO = window.MCO || {};

  const DB_NAME = 'mco_fs_db';
  const STORE_NAME = 'handles';
  const HANDLE_KEY = 'workspace_dir';

  const STATE_FILE = 'state.json';
  const BOARD_FILE = 'BOARD.md';
  const QUEUE_FILE = 'AI_QUEUE.md';
  const CLAUDE_FILE = 'CLAUDE.md';
  const CLAUDE_SPEC_MARKER = '<!-- mco-claude-spec: v3.0.0 -->';
  const LOGS_DIR = 'logs';
  const IMAGES_DIR = 'images';
  const REPORTS_DIR = 'reports';
  const INBOX_DIR = 'inbox';
  const PROCESSED_DIR = 'processed';
  const INBOX_README = 'README.txt';
  const SUPPORTED_EXT = ['.json', '.md', '.txt', '.eml'];

  let dirHandle = null;
  let folderName = '';
  let permissionState = 'disconnected'; // 'disconnected' | 'needs_permission' | 'connected'
  let lastLoadedMtime = 0;
  let lastSyncAt = '';

  function isSupported() {
    return typeof window.showDirectoryPicker === 'function' && Boolean(window.isSecureContext);
  }

  function isConnected() {
    return permissionState === 'connected' && Boolean(dirHandle);
  }

  function getStatus() {
    return {
      supported: isSupported(),
      permissionState,
      folderName,
      lastSyncAt
    };
  }

  function getClaudePrompt() {
    return '請閱讀本資料夾的 CLAUDE.md（V3.0.0），優先看 BOARD.md 與 state.json（若要讀 mco/work log，請僅單向讀取最新日期段落、絕不修改 work log，並依 wl_doc_ 去重）；同步更新 state.json（含各筆與頂層 updatedAt）、BOARD.md、logs/YYYY-MM.md，保留既有 deletedIds、customTags、boardViews 與 imageFile，並處理 inbox/ 與 AI_QUEUE.md。';
  }

  function getClaudeHandoffPrompt() {
    return [
      '我們已把 MyCloudOffice 升級到 V3.0.0（極簡三分頁＋單一「記錄」＋圖片外部化 images/＋單向 mco/work log＋雙向 OneDrive 同步），請幫我做一次無縫交接：',
      '1. 重新閱讀 22_MyCloudOffice/CLAUDE.md（V3.0.0 規範）。',
      '2. 分工定案：MyCloudOffice 負責秒記、看板、簡短 LINE 群日報與三方同步；深度週報、試用期考核與年度考核一律交由你產出，並存進 22_MyCloudOffice/reports/（例如 reports/YYYY-Www_週報.md、reports/YYYY-MM_考核回顧.md）。',
      '3. mco/work log 採「我本人維護、單向流進 MCO」：你絕對不要修改或回寫 Google 雲端的 mco/work log；若需要補漏，請先比對 state.json 的 workLogs（特別留意 wl_doc_ 開頭的已匯入 ID），避免重複寫入。',
      '4. state.json 已將截圖外部化至 images/<id>.jpg（欄位為 imageFile），讀起來極輕量；請保留既有的 imageFile、linkedTaskId、customTags、boardViews、reportDraft 與 deletedIds 勿清空。',
      '5. 雙向同步鐵則：網頁與手機只以 state.json 為唯一合併來源（不回讀 .md），每次修改務必同步更新該筆與頂層 updatedAt ISO 時間字串，再更新 BOARD.md 與 logs/YYYY-MM.md。',
      '完成後請簡短條列回報你讀到的目前最新日誌日期與任務總數。'
    ].join('\n');
  }

  function getClaudeWeeklyConsolidationPrompt() {
    return [
      '請幫我產出本週 MyCloudOffice 週報與資訊收斂（不猜測、不編造數字、絕不寫入廠商報價金額）：',
      '1. 讀取 22_MyCloudOffice/CLAUDE.md（V3.0.0）、state.json、BOARD.md 與本月 logs/YYYY-MM.md（若有需要參考圖片，請讀 images/ 對應檔案）。',
      '2. 檢視最近 7 天的 workLogs：把歸在「一般紀錄」或專案同義詞不一致的紀錄統一校正專案歸屬（保留原稿文字不刪改）。',
      '3. 把分散的相關進度串成最新摘要，更新 state.json 的 tasks（含 updatedAt）與 BOARD.md。',
      '4. 將本週例會週報輸出到 22_MyCloudOffice/reports/YYYY-Www_週報.md，包含：已完成成果、進行中進度、卡關與待協調、下週計畫，並附上「週報前尚缺量化數字或待確認事項」提醒清單。',
      '5. 不要修改我的 Google 雲端 mco/work log，也請保留 deletedIds / customTags / boardViews / imageFile。'
    ].join('\n');
  }

  function getClaudeReviewPrompt() {
    return [
      '請幫我彙整試用期／年度考核回顧素材（不猜測、不編造數字、絕不寫入廠商報價金額）：',
      '1. 讀取 22_MyCloudOffice/CLAUDE.md（V3.0.0）、state.json（tasks + workLogs）以及對應月份的 logs/YYYY-MM.md。',
      '2. 依 #成果、#異常、#決策 與已完成任務，整理出：關鍵專案里程碑、問題排查與防呆清單（Lesson Learned）、跨部門協作價值，以及尚未量化但值得補齊的指標清單。',
      '3. 將結果輸出至 22_MyCloudOffice/reports/YYYY-MM_考核回顧.md。',
      '4. 不要修改我的 Google 雲端 mco/work log。'
    ].join('\n');
  }

  /* ==================== IndexedDB Handle Storage ==================== */
  function openHandleDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('此瀏覽器不支援 IndexedDB'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('無法開啟本機句柄資料庫'));
    });
  }

  async function saveHandleToDB(handle) {
    const db = await openHandleDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('無法儲存資料夾句柄'));
      };
    });
  }

  async function loadHandleFromDB() {
    try {
      const db = await openHandleDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
        req.onsuccess = () => {
          db.close();
          resolve(req.result || null);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      });
    } catch (err) {
      return null;
    }
  }

  async function clearHandleFromDB() {
    try {
      const db = await openHandleDB();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      });
    } catch (err) {
      // Ignore cleanup errors
    }
  }

  /* ==================== File Helpers ==================== */
  async function getFileIfExists(directory, name) {
    try {
      const fh = await directory.getFileHandle(name);
      return await fh.getFile();
    } catch (err) {
      return null;
    }
  }

  async function writeTextFile(directory, name, content) {
    const fh = await directory.getFileHandle(name, { create: true });
    const writable = await fh.createWritable();
    await writable.write(content);
    await writable.close();
    const written = await fh.getFile();
    return written.lastModified || Date.now();
  }

  function dataUrlToBlob(dataUrl) {
    const str = String(dataUrl || '');
    const m = str.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!m) return null;
    const mime = m[1];
    const b64 = m[2];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve) => {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      } catch (err) {
        resolve('');
      }
    });
  }

  function safeImageFilename(itemId) {
    return String(itemId || 'img').replace(/[^a-zA-Z0-9_-]/g, '_') + '.jpg';
  }

  async function writeBinaryFileIfMissing(directory, name, blob) {
    try {
      const existing = await getFileIfExists(directory, name);
      if (existing) return true;
      const fh = await directory.getFileHandle(name, { create: true });
      const writable = await fh.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (err) {
      return false;
    }
  }

  async function externalizeImagesForDisk(directory, stateObj) {
    let imagesDir = null;
    const ensureImagesDir = async () => {
      if (!imagesDir) imagesDir = await directory.getDirectoryHandle(IMAGES_DIR, { create: true });
      return imagesDir;
    };

    const processArr = async (arr) => {
      if (!Array.isArray(arr)) return [];
      const out = [];
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (!item || typeof item !== 'object') continue;
        const clone = Object.assign({}, item);
        delete clone._imgEvicted;
        if (clone.imageDataUrl && String(clone.imageDataUrl).startsWith('data:image/')) {
          try {
            const blob = dataUrlToBlob(clone.imageDataUrl);
            if (blob) {
              const dir = await ensureImagesDir();
              const fname = safeImageFilename(clone.id);
              const ok = await writeBinaryFileIfMissing(dir, fname, blob);
              if (ok) {
                clone.imageFile = IMAGES_DIR + '/' + fname;
                clone.imageDataUrl = '';
              }
            }
          } catch (err) {
            // Keep inline fallback if binary write fails
          }
        }
        out.push(clone);
      }
      return out;
    };

    return Object.assign({}, stateObj, {
      tasks: await processArr(stateObj.tasks),
      proposals: await processArr(stateObj.proposals),
      workLogs: await processArr(stateObj.workLogs)
    });
  }

  async function hydrateImagesFromDisk(directory, diskState, localState) {
    const localMap = new Map();
    ['tasks', 'proposals', 'workLogs'].forEach((key) => {
      (Array.isArray(localState && localState[key]) ? localState[key] : []).forEach((item) => {
        if (item && item.id && item.imageDataUrl) {
          localMap.set(String(item.id), item.imageDataUrl);
        }
      });
    });

    let imagesDir = null;
    const getImagesDir = async () => {
      if (imagesDir === false) return null;
      if (imagesDir) return imagesDir;
      try {
        imagesDir = await directory.getDirectoryHandle(IMAGES_DIR);
        return imagesDir;
      } catch (err) {
        imagesDir = false;
        return null;
      }
    };

    const hydrateArr = async (arr) => {
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (!item || !item.id || item.imageDataUrl || !item.imageFile) continue;
        const localImg = localMap.get(String(item.id));
        if (localImg) {
          item.imageDataUrl = localImg;
          continue;
        }
        try {
          const dir = await getImagesDir();
          if (!dir) continue;
          const fname = String(item.imageFile).replace(/^images\//, '');
          const file = await getFileIfExists(dir, fname);
          if (file) {
            const url = await blobToDataUrl(file);
            if (url) item.imageDataUrl = url;
          }
        } catch (err) {
          // Ignore missing image files gracefully
        }
      }
    };

    await hydrateArr(diskState.tasks);
    await hydrateArr(diskState.proposals);
    await hydrateArr(diskState.workLogs);
  }

  function sanitizeStateForDisk(state) {
    // NEVER write settings or settings.apiKey to disk!
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      tasks: Array.isArray(state.tasks) ? state.tasks : [],
      proposals: Array.isArray(state.proposals) ? state.proposals : [],
      workLogs: Array.isArray(state.workLogs) ? state.workLogs : [],
      playbook: Array.isArray(state.playbook) ? state.playbook : [],
      playbookUpdatedAt: state.playbookUpdatedAt || '',
      customTags: window.MCO.Storage.getLogTags(state),
      customTagsUpdatedAt: state.customTagsUpdatedAt || '',
      boardViews: window.MCO.Storage.getBoardViews(state),
      boardViewsUpdatedAt: state.boardViewsUpdatedAt || '',
      deletedIds: (state.deletedIds && typeof state.deletedIds === 'object') ? state.deletedIds : {},
      reportDraft: Object.assign({
        mode: 'daily',
        dailyDate: window.MCO.Storage.todayStr(),
        dailyText: '',
        reviewRange: 'quarter',
        reviewText: '',
        done: '',
        inProgress: '',
        blocked: '',
        nextWeek: '',
        range: 'week',
        project: 'all',
        updatedAt: ''
      }, state.reportDraft || {})
    };
  }

  function mergeDiskStateWithLocalSettings(diskObj, localSettings) {
    const S = window.MCO.Storage;
    const seed = S.createSeedState();
    return {
      version: 1,
      updatedAt: diskObj.updatedAt || new Date().toISOString(),
      tasks: Array.isArray(diskObj.tasks) ? diskObj.tasks : seed.tasks,
      proposals: Array.isArray(diskObj.proposals) ? diskObj.proposals : [],
      workLogs: Array.isArray(diskObj.workLogs) ? diskObj.workLogs : [],
      playbook: Array.isArray(diskObj.playbook) ? diskObj.playbook : seed.playbook,
      playbookUpdatedAt: diskObj.playbookUpdatedAt || '',
      customTags: Array.isArray(diskObj.customTags) ? S.getLogTags(diskObj) : S.DEFAULT_LOG_TAGS.slice(),
      customTagsUpdatedAt: diskObj.customTagsUpdatedAt || '',
      boardViews: Array.isArray(diskObj.boardViews) ? S.getBoardViews(diskObj) : S.getBoardViews(null),
      boardViewsUpdatedAt: diskObj.boardViewsUpdatedAt || '',
      deletedIds: (diskObj.deletedIds && typeof diskObj.deletedIds === 'object') ? diskObj.deletedIds : {},
      reportDraft: Object.assign({}, seed.reportDraft, diskObj.reportDraft || {}),
      settings: Object.assign({}, seed.settings, localSettings || {})
    };
  }

  /* ==================== Markdown & Claude Instructions ==================== */
  function buildAIQueueMarkdown(state) {
    const S = window.MCO.Storage;
    const queue = (state && state.tasks ? state.tasks : []).filter((t) => t.status === 'ai_working');
    const lines = [
      '# MyCloudOffice AI 交辦清單（AI_QUEUE）',
      '',
      '> 更新時間：' + new Date().toISOString(),
      '> 待處理任務數：' + queue.length,
      ''
    ];

    if (queue.length === 0) {
      lines.push('目前沒有狀態為 `ai_working` 的交辦任務。', '');
    } else {
      lines.push('## 待處理任務', '');
      queue.forEach((t, idx) => {
        lines.push('### ' + (idx + 1) + '. ' + (t.title || '未命名任務'));
        lines.push('- **taskId**：`' + t.id + '`');
        lines.push('- **專案**：' + (t.project || '未分類'));
        lines.push('- **優先級**：' + (t.priority || 'medium'));
        lines.push('- **到期日**：' + (t.dueDate || '未定'));
        lines.push('- **來源**：' + ((t.sources || []).join('、') || '無'));
        if (t.waitingOn) {
          lines.push('- **等待對象**：' + t.waitingOn + (t.waitingSince ? '（已等 ' + S.daysSince(t.waitingSince) + ' 天）' : ''));
        }
        lines.push('- **任務目標 (goal)**：' + (t.goal || '尚未填寫'));
        lines.push('- **背景限制 (context)**：' + (t.context || '尚未填寫'));
        lines.push('- **最新進度摘要 (summary)**：' + (t.summary || '尚未填寫'));
        lines.push('- **下一步阻塞點 (blocker)**：' + (t.blocker || '無'));
        lines.push('- **原始來源脈絡 (rawSource)**：' + (t.rawSource || '無'));
        if (t.imageFile || t.imageDataUrl) {
          lines.push('- **附圖**：' + (t.imageFile || ('images/' + safeImageFilename(t.id))));
        }
        lines.push('');
      });
    }

    const rules = state && Array.isArray(state.playbook) ? state.playbook : [];
    if (rules.length > 0) {
      lines.push('## 個人 AI 職場手冊（Playbook）', '');
      rules.forEach((r) => lines.push('- ' + r));
      lines.push('');
    }

    lines.push(
      '## 給 Claude Code 的執行提醒',
      '- 請先閱讀同資料夾的 `CLAUDE.md`。',
      '- 完成上述任務草稿後，將結果寫回 `state.json`（填入 `aiDraft`、`aiOptions`、更新 `summary`，並將 `status` 改為 `"review"`）。',
      '- 同時檢查 `inbox/` 是否有尚未整理的新訊息，並同步更新 `BOARD.md`。',
      ''
    );

    return lines.join('\n');
  }

  function buildClaudeInstructionsMd() {
    return [
      CLAUDE_SPEC_MARKER,
      '# MyCloudOffice × Claude Code 協作說明書（CLAUDE.md · V3.0.0）',
      '',
      '歡迎使用 **MyCloudOffice V3.0.0** 本機同步工作區。本資料夾由使用者透過公司 OneDrive 與 MyCloudOffice 網頁／手機 App 共同維護，所有機密資料皆留在本機與公司環境內。',
      '',
      '## 分工鐵則',
      '- **MyCloudOffice（手機＋網頁）**：負責極速「記錄」、看板進度管理、全域搜尋、簡短 LINE 群日報與三方同步。',
      '- **Claude Code（公司電腦）**：負責深度週報、月度防呆清單、試用期（3 月）與年度（7 月）考核回顧，統一輸出至 **`reports/`** 資料夾（例：`reports/YYYY-Www_週報.md`、`reports/YYYY-MM_考核回顧.md`）。',
      '- **工作專用 Google Drive `mco/work log`（使用者個人原稿・嚴格單向）**：`mco/work log` 由使用者本人維護，**Claude Code 絕對不要修改或回寫 `mco/work log`**。網頁端會單向把新增與微調段落匯入 `state.json`（ID 前綴為 `wl_doc_`）；若需補漏，請先比對既有 `workLogs` 避免重複匯入。',
      '',
      '## 核心原則：冷熱分離 ＋ 圖文分離',
      '- **熱資料（此刻最新現況）**：`state.json`（`tasks` 陣列）與 `BOARD.md`。**回答「目前進度 / 待辦 / 卡關」時優先讀熱資料**，切勿把舊月份的過期紀錄當成最新狀態。',
      '- **冷資料（100% 原始原稿歷史）**：`logs/YYYY-MM.md` 與 `state.json`（`workLogs` 陣列），按月分檔、只增不改。寫週報或考核時才跨月翻閱對應 `logs/`。',
      '- **圖文分離（V3.0.0）**：網頁寫入 OneDrive 時會將截圖抽離至 **`images/<id>.jpg`**，並在 `state.json` 僅留輕量欄位 **`imageFile`**（如 `"images/log_abc.jpg"`），讓 `state.json` 維持數十 KB 純文字不吃光 Context。需要看截圖時再依 `imageFile` 讀檔。',
      '',
      '## 資料夾結構',
      '- `state.json`：唯一事實來源（Single Source of Truth），由網頁與 Claude Code 雙向讀寫。',
      '- `BOARD.md`：給人快速閱讀的 Markdown 任務總表，每次更新 `state.json` 後請一併同步。',
      '- `AI_QUEUE.md`：目前所有狀態為 `ai_working` 的交辦任務摘要清單。',
      '- `logs/YYYY-MM.md`：按月自動歸檔的原稿日誌。',
      '- `images/`：外部化儲存的截圖附件（避免 Base64 塞爆 `state.json`）。',
      '- `reports/`：Claude Code 產出的深度週報、防呆清單與考核回顧。',
      '- `inbox/` 與 `inbox/processed/`：外部收件匣與已歸檔原始檔。',
      '',
      '## `state.json` 資料格式',
      '頂層欄位必須維持合法 UTF-8 JSON（切勿寫入任何 API Key 或個人密碼）：',
      '- `version`: 固定為 `1`',
      '- `updatedAt`: ISO 時間字串（例如 `"2026-12-29T08:00:00.000Z"`）',
      '- `tasks`: 熱資料任務陣列（`id`、`title`、`project`、`status`: `todo|in_progress|done`（舊值 `ai_working|review|waiting` 網頁會自動歸入 `in_progress`）、`priority`: `high|medium|low`、`dueDate`、`sources`、`waitingOn`、`waitingSince`、`goal`、`context`、`summary`、`blocker`、`rawSource`、`aiDraft`、`aiOptions`、`imageFile`、`createdAt`、`updatedAt`、`completedAt`）',
      '- `proposals`: 待人工拍板的提案陣列（遵守 Human-in-the-Loop，新訊息先提案等待核准）',
      '- `workLogs`: 冷資料原稿日誌陣列（`id`、`date`、`time`、`project`、`source`、`tags`、`text`、`imageFile`、`linkedTaskId`、`createdAt`、`updatedAt`）',
      '- `playbook` / `playbookUpdatedAt`：個人 AI 職場手冊規則',
      '- `customTags` / `customTagsUpdatedAt`：自訂 `#標籤` 清單（請原樣保留勿清空）',
      '- `boardViews` / `boardViewsUpdatedAt`：自訂看板視角設定（請原樣保留勿清空）',
      '- `deletedIds`：90 天刪除墓碑紀錄表（請原樣保留勿清空，避免已刪項目復活）',
      '- `reportDraft`：向下相容保留欄位（請原樣保留）',
      '',
      '## 標準作業流程',
      '### 1. 處理 `inbox/` 新訊息',
      '- 讀取 `inbox/` 尚未處理的 `.json`、`.eml`、`.md`、`.txt` 檔案（忽略 `README.txt` 與隱藏檔），在 `state.json` 的 `proposals` 新增提案卡等待核准，並搬移原檔至 `inbox/processed/`。',
      '',
      '### 2. 處理 `ai_working` 交辦任務',
      '- 掃描 `state.json` 中 `status === "ai_working"` 的任務（可搭配 `AI_QUEUE.md` 與 `images/` 附圖閱讀），遵守 `playbook` 規範產出 `aiDraft`、`aiOptions`、`summary`，完成後改為 `"review"` 並更新 `updatedAt`。',
      '',
      '### 3. 產出報告（輸出至 `reports/`）',
      '- **LINE 群今日日報**：`M/D` 開頭，按設備分類、`1 / 2 / 3` 條列、結尾 `以上`。',
      '- **週報 / 主管例會**：輸出至 `reports/YYYY-Www_週報.md`，並提醒尚缺量化數字或待確認事項。',
      '- **試用期（3 月）與年度考核（7 月）**：跨月閱讀 `logs/YYYY-MM.md`，輸出至 `reports/YYYY-MM_考核回顧.md`。',
      '',
      '## 安全與品質護欄',
      '- **絕對不要刪除**使用者既有的任務、原稿日誌或職場手冊規則，也**絕不修改 `mco/work log`**。',
      '- **絕對不要捏造**日期、金額、人名或承諾；**廠商報價金額嚴禁寫入任何報告或檔案**。',
      '- **雙向同步鐵則（V3.0.0）**：網頁與手機**只以 `state.json` 為唯一合併來源（不回讀 `.md`）**。每次異動務必同步更新該筆 `updatedAt` 與頂層 `updatedAt`，保留既有 `deletedIds`、`customTags`、`boardViews`、`imageFile`、`linkedTaskId` 與 `reportDraft`，再同步更新 `BOARD.md` 與 `logs/YYYY-MM.md`。',
      '- 完成後簡短條列回報：「新增幾張提案卡、完成幾筆 AI 草稿、更新幾筆任務／日誌、報告儲存路徑」。',
      ''
    ].join('\n');
  }

  function buildInboxReadme() {
    return [
      'MyCloudOffice 收件匣（inbox/）使用說明',
      '====================================',
      '',
      '可將公司 Outlook / Teams 透過 Power Automate 匯出的檔案（.json / .eml / .txt / .md）放入此資料夾。',
      '',
      'Power Automate JSON 範例欄位：',
      '{',
      '  "source": "Outlook",',
      '  "subject": "主旨",',
      '  "from": "寄件者",',
      '  "body": "信件重點內容",',
      '  "receivedAt": "2026-12-26T10:00:00Z"',
      '}',
      '',
      '回到 MyCloudOffice 網頁點選「同步資料夾」或交給公司 Claude Code 處理後，',
      '已匯入的原始檔會自動歸檔到 inbox/processed/ 中。',
      ''
    ].join('\n');
  }

  /* ==================== Inbox File Parser ==================== */
  function detectSource(filename, text, jsonSource) {
    const allowed = ['LINE', 'Teams', 'Outlook', '口述', '共用資料夾'];
    if (jsonSource) {
      const normalized = String(jsonSource).trim();
      const lower = normalized.toLowerCase();
      if (allowed.includes(normalized)) return normalized;
      if (lower.includes('team')) return 'Teams';
      if (lower.includes('outlook') || lower.includes('mail') || lower.includes('email')) return 'Outlook';
      if (lower.includes('line')) return 'LINE';
      if (lower.includes('share') || lower.includes('folder') || lower.includes('資料夾')) return '共用資料夾';
      if (lower.includes('voice') || lower.includes('口述')) return '口述';
    }
    const lowerName = String(filename || '').toLowerCase();
    const lowerText = String(text || '').toLowerCase();
    if (lowerName.endsWith('.eml')) return 'Outlook';
    if (lowerName.includes('teams') || lowerText.includes('teams')) return 'Teams';
    if (lowerName.includes('line') || lowerText.includes('line 轉傳') || lowerText.includes('line：')) return 'LINE';
    if (lowerName.includes('share') || lowerName.includes('folder') || lowerName.includes('共用')) return '共用資料夾';
    return 'Outlook';
  }

  function decodeMimeHeaderValue(val) {
    const str = String(val || '').trim();
    if (!str) return '';
    return str.replace(/=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi, (_, charset, encoding, data) => {
      try {
        const enc = encoding.toUpperCase();
        if (enc === 'B') {
          const bin = atob(data.replace(/\s+/g, ''));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new TextDecoder(charset || 'utf-8').decode(bytes);
        }
        if (enc === 'Q') {
          const q = data.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (__, h) =>
            String.fromCharCode(parseInt(h, 16))
          );
          const bytes = new Uint8Array(q.length);
          for (let i = 0; i < q.length; i++) bytes[i] = q.charCodeAt(i);
          return new TextDecoder(charset || 'utf-8').decode(bytes);
        }
      } catch (err) {
        return data;
      }
      return data;
    });
  }

  function parseInboxFileContent(filename, rawText) {
    const name = String(filename || '');
    const lower = name.toLowerCase();
    const content = String(rawText || '').trim();

    if (lower.endsWith('.json')) {
      try {
        const obj = JSON.parse(content);
        if (obj && typeof obj === 'object') {
          const subject = String(obj.subject || obj.title || '').trim();
          const from = String(obj.from || obj.sender || '').trim();
          const body = String(obj.body || obj.text || obj.content || '').trim();
          const receivedAt = String(obj.receivedAt || obj.date || '').trim();
          const source = detectSource(name, subject + ' ' + body, obj.source);
          const parts = [];
          if (subject) parts.push('主旨：' + subject);
          if (from) parts.push('來源窗口：' + from);
          if (receivedAt) parts.push('時間：' + receivedAt);
          if (body) parts.push(body);
          return {
            source,
            subject,
            from,
            text: parts.join('\n').trim() || content
          };
        }
      } catch (err) {
        // Fall through to plain text parsing
      }
    }

    if (lower.endsWith('.eml')) {
      const sepMatch = content.match(/\r?\n\r?\n/);
      const headerPart = sepMatch ? content.slice(0, sepMatch.index) : content;
      const bodyPart = sepMatch ? content.slice(sepMatch.index + sepMatch[0].length) : '';
      const unfolded = headerPart.replace(/\r?\n[ \t]+/g, ' ');
      const subjMatch = unfolded.match(/^Subject:\s*(.+)$/im);
      const fromMatch = unfolded.match(/^From:\s*(.+)$/im);
      const subject = subjMatch ? decodeMimeHeaderValue(subjMatch[1]) : '';
      const from = fromMatch ? decodeMimeHeaderValue(fromMatch[1]) : '';
      const cleanBody = bodyPart
        .replace(/<[^>]+>/g, ' ')
        .replace(/\r?\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim()
        .slice(0, 1200);
      const parts = [];
      if (subject) parts.push('主旨：' + subject);
      if (from) parts.push('寄件者：' + from);
      if (cleanBody) parts.push(cleanBody);
      return {
        source: detectSource(name, subject + ' ' + cleanBody, 'Outlook'),
        subject,
        from,
        text: parts.join('\n').trim() || content.slice(0, 1200)
      };
    }

    const firstLine = content.split(/\r?\n/).find((l) => l.trim()) || '';
    const subject = firstLine.replace(/^#+\s*/, '').slice(0, 60);
    return {
      source: detectSource(name, content, ''),
      subject,
      from: '',
      text: content.slice(0, 2000)
    };
  }

  /* ==================== Workspace Directory Setup ==================== */
  async function ensureWorkspaceStructure(directory) {
    const inboxDir = await directory.getDirectoryHandle(INBOX_DIR, { create: true });
    await inboxDir.getDirectoryHandle(PROCESSED_DIR, { create: true });
    await directory.getDirectoryHandle(LOGS_DIR, { create: true });
    await directory.getDirectoryHandle(IMAGES_DIR, { create: true });
    await directory.getDirectoryHandle(REPORTS_DIR, { create: true });

    const claudeFile = await getFileIfExists(directory, CLAUDE_FILE);
    if (!claudeFile) {
      await writeTextFile(directory, CLAUDE_FILE, buildClaudeInstructionsMd());
    } else {
      const existingText = await claudeFile.text();
      if (!existingText.includes(CLAUDE_SPEC_MARKER)) {
        const customIdx = existingText.indexOf('\n## 自訂補充');
        const preserved = customIdx !== -1 ? '\n' + existingText.slice(customIdx).trimStart() : '';
        await writeTextFile(directory, CLAUDE_FILE, buildClaudeInstructionsMd() + preserved);
      }
    }

    let hasAnyInboxFile = false;
    for await (const entry of inboxDir.values()) {
      if (entry.kind === 'file' && !entry.name.startsWith('.')) {
        hasAnyInboxFile = true;
        break;
      }
    }
    if (!hasAnyInboxFile) {
      await writeTextFile(inboxDir, INBOX_README, buildInboxReadme());
    }
  }

  function isProcessableInboxEntry(entry) {
    if (!entry || entry.kind !== 'file') return false;
    const name = entry.name;
    if (name.startsWith('.') || name.toUpperCase() === INBOX_README.toUpperCase()) return false;
    const lower = name.toLowerCase();
    return SUPPORTED_EXT.some((ext) => lower.endsWith(ext));
  }

  async function writeCompanionFilesAndState(state) {
    const S = window.MCO.Storage;
    const sanitizedRaw = sanitizeStateForDisk(state);
    const sanitized = await externalizeImagesForDisk(dirHandle, sanitizedRaw);
    const mtime = await writeTextFile(dirHandle, STATE_FILE, JSON.stringify(sanitized, null, 2));
    await writeTextFile(dirHandle, BOARD_FILE, S.exportMarkdownSSOT(sanitized));
    await writeTextFile(dirHandle, QUEUE_FILE, buildAIQueueMarkdown(sanitized));

    // Write cold-data monthly markdown logs only for months present in workLogs
    const byMonth = {};
    (sanitized.workLogs || []).forEach((log) => {
      const m = String((log && log.date) || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) {
        if (!byMonth[m]) byMonth[m] = [];
        byMonth[m].push(log);
      }
    });
    const months = Object.keys(byMonth);
    if (months.length > 0 && typeof S.formatMonthLogsMarkdown === 'function') {
      const logsDir = await dirHandle.getDirectoryHandle(LOGS_DIR, { create: true });
      for (let i = 0; i < months.length; i++) {
        const mk = months[i];
        await writeTextFile(logsDir, mk + '.md', S.formatMonthLogsMarkdown(mk, byMonth[mk]));
      }
    }

    lastLoadedMtime = mtime;
    lastSyncAt = new Date().toISOString();
    return sanitized;
  }

  /* ==================== Public Operations ==================== */
  async function initSavedHandle() {
    if (!isSupported()) {
      permissionState = 'disconnected';
      return getStatus();
    }
    const handle = await loadHandleFromDB();
    if (!handle) {
      dirHandle = null;
      folderName = '';
      permissionState = 'disconnected';
      return getStatus();
    }
    dirHandle = handle;
    folderName = handle.name || '已連結資料夾';
    try {
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        permissionState = 'connected';
      } else if (perm === 'prompt') {
        permissionState = 'needs_permission';
      } else {
        permissionState = 'disconnected';
      }
    } catch (err) {
      permissionState = 'disconnected';
    }
    return getStatus();
  }

  async function connectFolder(currentState) {
    if (!isSupported()) {
      return {
        ok: false,
        reason: 'unsupported',
        message: '此瀏覽器或網址模式不支援直連資料夾，請用 Chrome / Edge 透過 http://localhost 或 https:// 開啟。'
      };
    }

    try {
      const handle = await window.showDirectoryPicker({
        id: 'mycloudoffice-workspace',
        mode: 'readwrite'
      });
      dirHandle = handle;
      folderName = handle.name || 'MyCloudOffice';
      permissionState = 'connected';
      await saveHandleToDB(handle);
      await ensureWorkspaceStructure(handle);

      const existing = await getFileIfExists(handle, STATE_FILE);
      if (existing) {
        const S = window.MCO.Storage;
        const text = await existing.text();
        const parsed = JSON.parse(text);
        const diskState = mergeDiskStateWithLocalSettings(parsed, currentState && currentState.settings);
        await hydrateImagesFromDisk(handle, diskState, currentState);
        const merged = S.mergeStates(currentState, diskState);
        if (!S.statesContentEqual(diskState, merged)) {
          await writeCompanionFilesAndState(merged);
        } else {
          lastLoadedMtime = existing.lastModified || Date.now();
          lastSyncAt = new Date().toISOString();
        }
        return {
          ok: true,
          mode: 'loaded',
          state: merged,
          folderName
        };
      }

      await writeCompanionFilesAndState(currentState);
      return {
        ok: true,
        mode: 'initialized',
        state: currentState,
        folderName
      };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, cancelled: true };
      }
      return {
        ok: false,
        message: (err && err.message) || '連結資料夾失敗'
      };
    }
  }

  async function reconnectSavedHandle(currentState, parseFn) {
    if (!dirHandle) {
      return connectFolder(currentState);
    }
    try {
      const perm = await dirHandle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        permissionState = 'needs_permission';
        return { ok: false, message: '未取得資料夾讀寫權限' };
      }
      permissionState = 'connected';
      await ensureWorkspaceStructure(dirHandle);
      return await syncFromFolder(currentState, parseFn);
    } catch (err) {
      return { ok: false, message: (err && err.message) || '重新授權失敗' };
    }
  }

  async function disconnectFolder() {
    dirHandle = null;
    folderName = '';
    permissionState = 'disconnected';
    lastLoadedMtime = 0;
    lastSyncAt = '';
    await clearHandleFromDB();
    return getStatus();
  }

  async function writeStateToFolder(state, opts) {
    if (!isConnected()) {
      return { ok: false, reason: 'not_connected' };
    }
    const force = Boolean(opts && opts.force);
    try {
      if (!force && lastLoadedMtime > 0) {
        const diskFile = await getFileIfExists(dirHandle, STATE_FILE);
        if (diskFile && diskFile.lastModified > lastLoadedMtime) {
          return { ok: false, conflict: true };
        }
      }
      await writeCompanionFilesAndState(state);
      return { ok: true, lastSyncAt };
    } catch (err) {
      return { ok: false, message: (err && err.message) || '寫入資料夾失敗' };
    }
  }

  async function syncFromFolder(currentState, parseFn) {
    if (!isConnected()) {
      return { ok: false, reason: 'not_connected', message: '尚未連結資料夾' };
    }
    try {
      await ensureWorkspaceStructure(dirHandle);
      const S = window.MCO.Storage;
      let nextState = currentState;
      let stateReloaded = false;
      let diskBehind = false;

      const stateFile = await getFileIfExists(dirHandle, STATE_FILE);
      if (stateFile) {
        const text = await stateFile.text();
        const diskObj = JSON.parse(text);
        const diskState = mergeDiskStateWithLocalSettings(diskObj, currentState && currentState.settings);
        await hydrateImagesFromDisk(dirHandle, diskState, currentState);
        nextState = S.mergeStates(currentState, diskState);
        diskBehind = !S.statesContentEqual(diskState, nextState);
        lastLoadedMtime = stateFile.lastModified || Date.now();
        stateReloaded = true;
      }

      const inboxDir = await dirHandle.getDirectoryHandle(INBOX_DIR, { create: true });
      const processedDir = await inboxDir.getDirectoryHandle(PROCESSED_DIR, { create: true });
      const pendingFiles = [];
      for await (const entry of inboxDir.values()) {
        if (isProcessableInboxEntry(entry)) {
          pendingFiles.push(entry);
        }
      }

      let inboxImported = 0;
      const newProposals = [];
      for (const entry of pendingFiles) {
        const file = await entry.getFile();
        const raw = await file.text();
        const parsedFile = parseInboxFileContent(entry.name, raw);

        let proposalPayload = null;
        if (typeof parseFn === 'function') {
          proposalPayload = await parseFn({
            filename: entry.name,
            source: parsedFile.source,
            subject: parsedFile.subject,
            from: parsedFile.from,
            text: parsedFile.text,
            tasks: nextState.tasks,
            playbook: nextState.playbook,
            settings: nextState.settings
          });
        }
        if (!proposalPayload) {
          proposalPayload = {
            actionType: 'create_task',
            targetTaskId: '',
            title: parsedFile.subject || entry.name.replace(/\.[^.]+$/, ''),
            project: (nextState.tasks[0] && nextState.tasks[0].project) || '一般工作',
            source: parsedFile.source,
            priority: 'medium',
            dueDate: S.offsetDate(3),
            goal: '確認此收件訊息後續處理方式。',
            context: parsedFile.from ? '來源窗口：' + parsedFile.from : '匯入自資料夾 inbox/' + entry.name,
            summary: parsedFile.text.slice(0, 180),
            blocker: '',
            rawSource: '[' + parsedFile.source + ' · ' + entry.name + '] ' + parsedFile.text.slice(0, 600),
            imageDataUrl: ''
          };
        }

        newProposals.push(Object.assign({
          id: S.genId('p'),
          createdAt: new Date().toISOString()
        }, proposalPayload));

        // Archive to inbox/processed/ and remove from inbox/
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const archiveName = ts + '_' + entry.name;
        await writeTextFile(processedDir, archiveName, raw);
        await inboxDir.removeEntry(entry.name);
        inboxImported += 1;
      }

      if (inboxImported > 0) {
        nextState.proposals = newProposals.concat(nextState.proposals || []);
        await writeCompanionFilesAndState(nextState);
      } else if (!stateFile || diskBehind) {
        await writeCompanionFilesAndState(nextState);
      } else {
        lastSyncAt = new Date().toISOString();
      }

      return {
        ok: true,
        state: nextState,
        inboxImported,
        stateReloaded,
        folderName,
        lastSyncAt
      };
    } catch (err) {
      return { ok: false, message: (err && err.message) || '同步資料夾失敗' };
    }
  }

  async function checkExternalChanges() {
    if (!isConnected()) {
      return { stateChanged: false, inboxCount: 0 };
    }
    try {
      let stateChanged = false;
      const stateFile = await getFileIfExists(dirHandle, STATE_FILE);
      if (stateFile && lastLoadedMtime > 0 && stateFile.lastModified > lastLoadedMtime) {
        stateChanged = true;
      }

      let inboxCount = 0;
      const inboxDir = await dirHandle.getDirectoryHandle(INBOX_DIR, { create: true });
      for await (const entry of inboxDir.values()) {
        if (isProcessableInboxEntry(entry)) inboxCount += 1;
      }
      return { stateChanged, inboxCount };
    } catch (err) {
      return { stateChanged: false, inboxCount: 0 };
    }
  }

  window.MCO.FolderSync = {
    isSupported,
    isConnected,
    getStatus,
    getClaudePrompt,
    getClaudeHandoffPrompt,
    getClaudeWeeklyConsolidationPrompt,
    getClaudeReviewPrompt,
    buildAIQueueMarkdown,
    buildClaudeInstructionsMd,
    parseInboxFileContent,
    initSavedHandle,
    connectFolder,
    reconnectSavedHandle,
    disconnectFolder,
    writeStateToFolder,
    syncFromFolder,
    checkExternalChanges
  };
})();
