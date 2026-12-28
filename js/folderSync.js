(function () {
  window.MCO = window.MCO || {};

  const DB_NAME = 'mco_fs_db';
  const STORE_NAME = 'handles';
  const HANDLE_KEY = 'workspace_dir';

  const STATE_FILE = 'state.json';
  const BOARD_FILE = 'BOARD.md';
  const QUEUE_FILE = 'AI_QUEUE.md';
  const CLAUDE_FILE = 'CLAUDE.md';
  const CLAUDE_SPEC_MARKER = '<!-- mco-claude-spec: v2.15.1 -->';
  const LOGS_DIR = 'logs';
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
    return '請閱讀本資料夾的 CLAUDE.md（V2.15.1 雙向同步），優先看 BOARD.md、state.json 與工作專用 Google 雲端硬碟的 mco/work log（最新日期段落）；把尚未收錄的日誌原稿去重補入 state.json（workLogs 與相關 tasks，更新各筆與頂層 updatedAt），同步更新 BOARD.md / logs/YYYY-MM.md，保留既有 deletedIds、customTags 與 boardViews，並處理 inbox/ 與 AI_QUEUE.md。';
  }

  function getClaudeHandoffPrompt() {
    return [
      '我們剛剛把 MyCloudOffice 升級到 V2.15.1（整合工作專用 Google 雲端硬碟 mco/work log ＋ 雙向同步強化），請幫我做一次無縫交接：',
      '1. 先重新閱讀 22_MyCloudOffice/CLAUDE.md（V2.15.1 規範）。',
      '2. 我的習慣原稿日誌持續累積在工作專用 Google 雲端硬碟的 mco/work log（雲端辦公室相關資料也都在 mco/ 資料夾裡）。以後每次叫你「更新進度」或「寫今日日報」，請先讀 mco/work log 最新日期段落。',
      '3. 把尚未收錄進 state.json 的最新原稿（保留原意、避免重複寫入）補進 state.json 的 workLogs 陣列，並同步更新相關 tasks 進度與各筆／頂層 updatedAt。',
      '4. 雙向同步鐵則：MyCloudOffice 網頁與手機只以 state.json 為唯一合併來源（不回讀 .md），請保留既有的 customTags、boardViews 與 deletedIds，並同步更新 BOARD.md 與 logs/YYYY-MM.md。',
      '5. 以後當我說「寫今日日報」請用我的 LINE 群精簡格式（M/D、按設備分類、1/2/3 條列、結尾「以上」）；當我說「整理週報 / 防呆清單 / 試用期或年度考核」再依對應月份讀 logs/，並順便提醒我補上可量化的成果或隱性價值。',
      '完成後請簡短條列回報：這次從 mco/work log 補齊了幾筆原稿、更新了幾筆任務、目前最新日誌日期到哪一天。'
    ].join('\n');
  }

  function getClaudeWeeklyConsolidationPrompt() {
    return [
      '請幫我做本週的 MyCloudOffice 資訊收斂整理（不要猜測、不編造數字、也絕不寫入廠商報價金額）：',
      '1. 先讀取 22_MyCloudOffice/CLAUDE.md、state.json、BOARD.md、本月 logs/YYYY-MM.md，並檢查工作專用 Google 雲端硬碟 mco/work log 與公司 20_inp/ 是否有本週新增內容。',
      '2. 先把 mco/work log 尚未收錄的紀錄去重補進 state.json（workLogs）與 logs/YYYY-MM.md。',
      '3. 檢視最近 7 天的原稿日誌（workLogs）：把歸在「一般紀錄」或專案名稱不一致（同義詞）的紀錄，統一校正專案歸屬，保留原始內容不刪改。',
      '4. 把分散在各天的相關進度依專案／任務串成最新時間線摘要，回寫更新 state.json 的 tasks（含 updatedAt）與 BOARD.md（熱資料）。',
      '5. 條列回報給我：本次整合了哪些分散事項、哪些任務在週報前還缺關鍵佐證／量化成果或等待確認，以及一份可直接用於例會的週報重點大綱。'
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
      '# MyCloudOffice × Claude Code 協作說明書（CLAUDE.md · V2.15.1 雙向同步）',
      '',
      '歡迎使用 **MyCloudOffice** 本機同步工作區。本資料夾由使用者透過公司 OneDrive 與 MyCloudOffice 網頁介面共同維護，所有機密資料皆留在本機與公司環境內。',
      '',
      '## 核心原則：冷熱分離（避免新舊資訊混淆）',
      '- **熱資料（此刻最新現況）**：`state.json`（`tasks` 陣列）與 `BOARD.md`。**回答「目前進度 / 待辦 / 卡關」時優先讀熱資料**，切勿把舊月份的過期紀錄當成最新狀態。',
      '- **冷資料（100% 原始原稿歷史）**：`logs/YYYY-MM.md` 與 `state.json`（`workLogs` 陣列），採**按月分檔、只增不改**。**只有需要查某天原話、寫今日日報、提煉月度防呆清單（Lesson Learned），或準備試用期／年度考核時，才翻閱對應月份的 `logs/`**。',
      '- **工作專用 Google Drive `mco/work log`（使用者習慣的持續累積原稿）**：使用者平日會在工作專用 Google 雲端硬碟的 `mco/` 資料夾持續寫入 `work log`（相關雲端辦公室資料也都在 `mco/` 內）。每次更新進度、寫日報或週收斂時，**請先讀取 `mco/work log` 最新日期段落**，把尚未收錄的內容（去重、保留原意）補寫進 `state.json`（`workLogs` 與相關 `tasks`，並更新各筆與頂層 `updatedAt`），再同步更新 `BOARD.md` 與 `logs/YYYY-MM.md`。',
      '',
      '## 資料夾結構',
      '- `state.json`：唯一事實來源（Single Source of Truth），由網頁與 Claude Code 雙向讀寫。',
      '- `BOARD.md`：給人快速閱讀的 Markdown 任務總表，每次更新 `state.json` 後請一併同步。',
      '- `AI_QUEUE.md`：目前所有狀態為 `ai_working` 的交辦任務摘要清單。',
      '- `logs/YYYY-MM.md`：按月自動歸檔的原稿日誌（等同使用者的文檔 A，例如 `logs/2026-12.md`）。',
      '- `inbox/`：外部進件區（例如 Power Automate 匯出的 Outlook / Teams 檔案、`.eml`、`.md`、`.txt`）。',
      '- `inbox/processed/`：已解析完畢並歸檔的收件匣原始檔。',
      '',
      '## `state.json` 資料格式',
      '頂層欄位必須維持合法 UTF-8 JSON（切勿寫入任何 API Key 或個人密碼）：',
      '- `version`: 固定為 `1`',
      '- `updatedAt`: ISO 時間字串（例如 `"2026-12-28T08:00:00.000Z"`）',
      '- `tasks`: 熱資料任務陣列，每筆包含：',
      '  - `id`（字串）、`title`（字串）、`project`（字串）',
      '  - `status`：僅限 `todo` | `ai_working` | `review` | `waiting` | `done`',
      '  - `priority`：僅限 `high` | `medium` | `low`',
      '  - `dueDate`（`YYYY-MM-DD`）、`sources`（字串陣列，如 `["Outlook"]`）',
      '  - `waitingOn`、`waitingSince`（`YYYY-MM-DD`）',
      '  - `goal`、`context`、`summary`、`blocker`、`rawSource`',
      '  - `aiDraft`（字串）、`aiOptions`（3 個應對方案的字串陣列）',
      '  - `createdAt`、`updatedAt`、`completedAt`',
      '- `proposals`: 待人工拍板的提案陣列，每筆包含：',
      '  - `id`、`actionType`（`create_task` | `update_task`）、`targetTaskId`',
      '  - `title`、`project`、`source`、`priority`、`dueDate`、`goal`、`context`、`summary`、`blocker`、`rawSource`、`imageDataUrl`、`createdAt`',
      '- `workLogs`: 冷資料原稿日誌陣列（與 `logs/YYYY-MM.md` 同步），每筆包含：',
      '  - `id`（字串）、`date`（`YYYY-MM-DD`）、`time`（`HH:MM`）',
      '  - `project`（設備或專案名，如 `老化機`、`COC`、`AOI`、`MES`）',
      '  - `source`（`LINE` | `Teams` | `Outlook` | `口述` | `共用資料夾` | `手動`）',
      '  - `tags`（字串陣列，不含 `#`；常用標籤：`異常`、`決策`、`成果`、`待確認`）',
      '  - `text`（100% 原始原稿內容，勿任意改寫原意）',
      '  - `imageDataUrl`（選填，圖片附件）、`createdAt`（ISO 時間字串）',
      '- `playbook`: 個人 AI 職場手冊規則（字串陣列）',
      '- `customTags` / `customTagsUpdatedAt`：使用者自訂的原稿 `#標籤` 清單（請原樣保留勿清空）',
      '- `boardViews` / `boardViewsUpdatedAt`：使用者自訂的看板視角與版面設定（請原樣保留勿清空）',
      '- `deletedIds`：跨裝置刪除紀錄表（請原樣保留勿清空，避免已刪項目復活）',
      '- `reportDraft`: 報告草稿物件（`mode`: `daily` | `weekly` | `review`、`dailyDate`、`dailyText`、`reviewRange`、`reviewText`、`done`、`inProgress`、`blocked`、`nextWeek`、`range`、`project`、`updatedAt`）',
      '',
      '## 標準作業流程',
      '### 1. 處理 `inbox/` 新訊息',
      '- 讀取 `inbox/` 中尚未處理的 `.json`、`.eml`、`.md`、`.txt` 檔案（忽略 `README.txt` 與隱藏檔）。',
      '- 分析每份內容屬於哪個專案、是否關聯既有任務、關鍵日期與阻塞點。',
      '- **重要：遵守人機拍板原則（Human-in-the-Loop）**，不要直接把新訊息寫死成正式任務或覆蓋使用者進度，請先在 `state.json` 的 `proposals` 陣列新增提案卡等待使用者在網頁核准。',
      '- 處理完成後，將原始檔案搬移至 `inbox/processed/` 並加上時間前綴避免檔名衝突。',
      '',
      '### 2. 處理 `ai_working` 交辦任務',
      '- 掃描 `state.json` 中 `status === "ai_working"` 的任務（也可搭配 `AI_QUEUE.md` 閱讀）。',
      '- 務必遵循 `playbook` 中的語氣、報告格式與稱呼對照規則。',
      '- 產出可直接對外使用的 `aiDraft`、3 個可選應對方案寫入 `aiOptions`，並更新簡短清晰的 `summary`。',
      '- 完成後將該任務的 `status` 改為 `"review"`（待我拍板），並更新 `updatedAt`。',
      '',
      '### 3. 產出報告（依對象轉換格式）',
      '- **LINE 群今日日報**（使用者最常用）：`M/D` 開頭，按設備／專案分類（如 `老化機:`、`AOI裝機進度:`），底下用 `1 `、`2 `、`3 ` 條列，結尾寫 `以上`；若有待追事項可另列 `待確認:`。',
      '- **週報 / 主管例會**：依 `tasks` 與 `playbook` 更新 `state.json` 的 `reportDraft`（`done`、`inProgress`、`blocked`、`nextWeek`）。',
      '- **月度防呆清單 / 試用期（3 月）與年度考核（7 月）**：跨月份讀取對應的 `logs/YYYY-MM.md`，提煉異常根因與防呆標準（Lesson Learned），並主動提醒使用者補充可量化的成果數字（時間、數量、良率、風險降低）與難以量化的協作價值。',
      '- 寫完後同步更新 `BOARD.md` 方便人眼瀏覽。',
      '',
      '## 安全與品質護欄',
      '- **絕對不要刪除**使用者既有的任務、原稿日誌或職場手冊規則，除非使用者明確指示。',
      '- **絕對不要捏造**未出現在檔案或脈絡中的日期、金額、人名或承諾。',
      '- **保持合法 UTF-8 JSON**：寫回 `state.json` 前請自我檢查 JSON 語法是否完整無尾逗號。',
      '- **跨裝置雙向同步鐵則（V2.15）**：網頁與手機**只以 `state.json` 為唯一合併來源（不回讀 `.md`）**。每次新增日誌或修改任務時，**務必同步寫入 `state.json`（含該筆 `updatedAt` 與頂層 `updatedAt` ISO 時間字串）**，再更新 `BOARD.md` 與 `logs/YYYY-MM.md`，否則網頁與手機不會看到你的更新！並請保留既有 `deletedIds`、`customTags` 與 `boardViews` 欄位勿清空。',
      '- 完成後請簡短條列回報：「新增幾張提案卡、完成幾筆 AI 任務草稿、補齊/歸檔幾筆原稿日誌」。',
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
    const sanitized = sanitizeStateForDisk(state);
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
