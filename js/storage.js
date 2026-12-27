(function () {
  window.MCO = window.MCO || {};

  const STORAGE_KEY = 'mco_state_v1';

  const STATUS_META = {
    todo: { id: 'todo', label: '待處理', dot: 'todo', tagClass: 'tag-slate' },
    ai_working: { id: 'ai_working', label: '交給 AI', dot: 'ai_working', tagClass: 'tag-violet' },
    review: { id: 'review', label: '待我拍板', dot: 'review', tagClass: 'tag-amber' },
    waiting: { id: 'waiting', label: '等對方回覆', dot: 'waiting', tagClass: 'tag-teal' },
    done: { id: 'done', label: '已完成', dot: 'done', tagClass: 'tag-emerald' }
  };

  const STATUS_ORDER = ['todo', 'ai_working', 'review', 'waiting', 'done'];

  const PRIORITY_META = {
    high: { label: '高優先', tagClass: 'tag-rose' },
    medium: { label: '中優先', tagClass: 'tag-blue' },
    low: { label: '低優先', tagClass: 'tag-slate' }
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDateStr(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function offsetDate(days) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + days);
    return toDateStr(d);
  }

  function todayStr() {
    return offsetDate(0);
  }

  function daysSince(dateStr) {
    if (!dateStr) return 0;
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return 0;
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const diff = Math.round((now.getTime() - target.getTime()) / 86400000);
    return Math.max(0, diff);
  }

  function genId(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function createSeedState() {
    const nowIso = new Date().toISOString();
    return {
      version: 1,
      updatedAt: nowIso,
      tasks: [
        {
          id: 't_demo_1',
          title: '整理 A 案三家供應商報價比較表',
          project: '年度設備更新',
          status: 'todo',
          priority: 'high',
          dueDate: offsetDate(2),
          sources: ['Outlook'],
          waitingOn: '',
          waitingSince: '',
          goal: '產出單頁規格與交期比較，方便主管週五拍板。',
          context: 'A 案＝年度設備更新案；預算上限 180 萬，保固需滿三年。',
          summary: '已收到兩家完整報價信，第三家預計明天補齊附件。',
          blocker: '尚未取得第三家保固條款確認。',
          rawSource: 'Outlook 信件主旨：Re: 2026 年度設備更新報價附件（含交期說明）。',
          imageDataUrl: '',
          aiDraft: '',
          aiOptions: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: ''
        },
        {
          id: 't_demo_2',
          title: '回覆業務部 Q1 交期調整說明',
          project: 'Q1 專案追蹤',
          status: 'review',
          priority: 'high',
          dueDate: offsetDate(0),
          sources: ['Teams'],
          waitingOn: '',
          waitingSince: '',
          goal: '用客觀中性語氣對齊 A 料件延後三天的配套時程。',
          context: '客戶端將於週五開對帳會，業務主管希望先確認內部對策。',
          summary: 'AI 已依職場手冊草擬好中性回覆與 3 個協調方案，待你核准後發出。',
          blocker: '等待你選定要採用的交期承諾版本。',
          rawSource: 'Teams 頻道 @你：業務部詢問 A 料件延後三天是否影響客戶週五驗收？',
          imageDataUrl: '',
          aiDraft: '各位好，針對 Q1 專案交期說明如下：目前 B 規格已於本週確認完成，A 料件因供應商排程調整預計延後 3 個工作天。為降低對週五對帳的影響，我們將先交付已完成檢驗的項目，並同步於週三前更新最終到貨時間。如有需優先配合的品項，再請回覆告知，謝謝。',
          aiOptions: [
            '方案 A（穩健推進）：分批交付已完成項目，A 料件延後 3 天補交，風險最低。',
            '方案 B（主動對齊）：先發書面說明並約 10 分鐘短會，直接跟業務窗口對齊客戶預期。',
            '方案 C（風險緩衝）：同時詢問備援廠商急件報價，作為週三前的替代選項。'
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: ''
        },
        {
          id: 't_demo_3',
          title: '等待採購部王經理核簽設備請購單',
          project: '年度設備更新',
          status: 'waiting',
          priority: 'high',
          dueDate: offsetDate(-1),
          sources: ['Outlook', 'LINE'],
          waitingOn: '王經理（採購部）',
          waitingSince: offsetDate(-4),
          goal: '取得請購單核簽，才能啟動後續下單作業。',
          context: '王經理為採購部窗口，超過 3 天未回建議禮貌提醒確認狀態。',
          summary: '4 天前已寄出簽核單，尚無回覆。',
          blocker: '卡在採購部核簽尚未回傳。',
          rawSource: 'Outlook 寄件備份：請購單 #PR-2026-0418 簽核申請。',
          imageDataUrl: '',
          aiDraft: '',
          aiOptions: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: ''
        },
        {
          id: 't_demo_4',
          title: '等資訊組確認共用資料夾唯讀權限',
          project: '部門例會改善',
          status: 'waiting',
          priority: 'medium',
          dueDate: offsetDate(3),
          sources: ['Teams'],
          waitingOn: '資訊組窗口',
          waitingSince: offsetDate(-2),
          goal: '確認部門共用資料夾索引清單與目錄權限。',
          context: '僅讀取檔名、路徑與更新時間，不搬動任何機密原檔。',
          summary: '已於兩天前在 Teams 送出申請單號，等待排程處理。',
          blocker: '待資訊組回覆開放時程。',
          rawSource: 'Teams 私訊：已開立權限確認單 #IT-892。',
          imageDataUrl: '',
          aiDraft: '',
          aiOptions: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: ''
        },
        {
          id: 't_demo_5',
          title: '完成部門週報四段式固定模板',
          project: '部門例會改善',
          status: 'done',
          priority: 'medium',
          dueDate: offsetDate(-2),
          sources: ['口述'],
          waitingOn: '',
          waitingSince: '',
          goal: '統一例會報告結構，縮短每週整理時間。',
          context: '主管偏好先講結論與成果，再列進度與風險。',
          summary: '已完成「已完成 / 進行中 / 卡關 / 下週」四段式模板並獲得主管同意。',
          blocker: '',
          rawSource: '口述筆記：上週例會後與主管確認新格式。',
          imageDataUrl: '',
          aiDraft: '',
          aiOptions: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: offsetDate(-1)
        },
        {
          id: 't_demo_6',
          title: '完成 B 規格驗收條件對照與歸檔',
          project: 'Q1 專案追蹤',
          status: 'done',
          priority: 'medium',
          dueDate: offsetDate(-3),
          sources: ['LINE', 'Outlook'],
          waitingOn: '',
          waitingSince: '',
          goal: '確認 B 規格全數通過並留存確認紀錄。',
          context: '需同步給業務與品保單位備查。',
          summary: '廠商已回傳確認簽章，文件已歸檔於部門資料夾。',
          blocker: '',
          rawSource: 'LINE 轉傳：品保確認 B 規格測試合格，可結案。',
          imageDataUrl: '',
          aiDraft: '',
          aiOptions: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: offsetDate(-2)
        }
      ],
      proposals: [
        {
          id: 'p_demo_1',
          actionType: 'create_task',
          targetTaskId: '',
          title: '確認小陳轉傳的供應商報價規格',
          project: '年度設備更新',
          source: 'LINE',
          priority: 'medium',
          dueDate: offsetDate(4),
          goal: '確認報價單內規格項目是否符合需求並回覆小陳。',
          context: '來自私人 LINE 工作群同事轉傳。',
          summary: '小陳提到下週二前需先過目最新版供應商報價單，確認規格無誤後再送簽。',
          blocker: '待比對規格差異。',
          rawSource: 'LINE 小陳：下週二供應商要最終版，可以先幫我過目一下這份規格跟報價嗎？',
          imageDataUrl: '',
          createdAt: nowIso
        },
        {
          id: 'p_demo_2',
          actionType: 'update_task',
          targetTaskId: 't_demo_1',
          title: '週五例會前補齊 A 案進度到簡報',
          project: '年度設備更新',
          source: 'Teams',
          priority: 'high',
          dueDate: offsetDate(3),
          goal: '在週五部門例會前將 A 案最新進度與風險補進共享簡報。',
          context: '主管在 Teams @你 提醒例會報告重點。',
          summary: '建議同步更新「整理 A 案三家供應商報價比較表」，並於週五前匯入報告。',
          blocker: '需先完成第三家報價確認。',
          rawSource: 'Teams 主管 @你：週五例會前記得把 A 案最新進度與待協助事項補進簡報喔。',
          imageDataUrl: '',
          createdAt: nowIso
        }
      ],
      playbook: [
        '開會報告先講結論與成果，再列進度與風險，語氣精簡不超過一頁。',
        '描述跨部門卡關時，只寫客觀等待日期與待確認事項，語氣中性不責怪。',
        '常用對照：王經理＝採購部窗口；A 案＝年度設備更新案。'
      ],
      reportDraft: {
        done: '',
        inProgress: '',
        blocked: '',
        nextWeek: '',
        range: 'week',
        project: 'all',
        updatedAt: ''
      },
      settings: {
        apiKey: '',
        model: 'gemini-2.5-flash',
        aiMode: 'auto',
        lineGasUrl: '',
        lineGasToken: '',
        theme: 'dark'
      }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createSeedState();
        saveState(seed);
        return seed;
      }
      const parsed = JSON.parse(raw);
      const fallback = createSeedState();
      return {
        version: 1,
        updatedAt: parsed.updatedAt || fallback.updatedAt,
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : fallback.tasks,
        proposals: Array.isArray(parsed.proposals) ? parsed.proposals : fallback.proposals,
        playbook: Array.isArray(parsed.playbook) ? parsed.playbook : fallback.playbook,
        reportDraft: Object.assign({}, fallback.reportDraft, parsed.reportDraft || {}),
        settings: Object.assign({}, fallback.settings, parsed.settings || {})
      };
    } catch (err) {
      return createSeedState();
    }
  }

  function saveState(state) {
    try {
      state.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      console.warn('localStorage save failed:', err);
      return false;
    }
  }

  function resetDemoData() {
    const seed = createSeedState();
    saveState(seed);
    return seed;
  }

  function getProjects(state) {
    const set = new Set();
    (state.tasks || []).forEach((t) => {
      if (t.project && t.project.trim()) set.add(t.project.trim());
    });
    return Array.from(set);
  }

  function buildTaskContextPack(task, playbook) {
    const statusLabel = (STATUS_META[task.status] && STATUS_META[task.status].label) || task.status;
    const lines = [
      '# 任務脈絡包：' + (task.title || '未命名任務'),
      '',
      '- **所屬專案**：' + (task.project || '未分類'),
      '- **目前狀態**：' + statusLabel,
      '- **到期日**：' + (task.dueDate || '未設定'),
      '- **訊息來源**：' + ((task.sources || []).join('、') || '無')
    ];
    if (task.waitingOn) {
      lines.push('- **等待對象**：' + task.waitingOn + (task.waitingSince ? '（已等 ' + daysSince(task.waitingSince) + ' 天）' : ''));
    }
    lines.push(
      '',
      '## 雙視角結構',
      '- **任務目標**：' + (task.goal || '尚未填寫'),
      '- **背景限制**：' + (task.context || '尚未填寫'),
      '- **最新進度摘要**：' + (task.summary || '尚未填寫'),
      '- **下一步阻塞點**：' + (task.blocker || '無'),
      '- **原始來源脈絡**：' + (task.rawSource || '無')
    );
    if (task.aiDraft) {
      lines.push('', '## 目前 AI 草稿', task.aiDraft);
    }
    if (Array.isArray(playbook) && playbook.length > 0) {
      lines.push('', '## 個人 AI 職場手冊');
      playbook.forEach((rule) => lines.push('- ' + rule));
    }
    lines.push('', '請依據上述背景與職場手冊，協助我推進下一步或產出可直接對外使用的內容。');
    return lines.join('\n');
  }

  function buildReportContextPack(state, projectFilter) {
    const report = state.reportDraft || {};
    const lines = [
      '# MyCloudOffice 例會報告脈絡包',
      '',
      '- **產生日期**：' + todayStr(),
      '- **專案篩選**：' + (projectFilter && projectFilter !== 'all' ? projectFilter : '全部專案'),
      '',
      '## 已完成成果',
      report.done || '（尚無內容）',
      '',
      '## 進行中進度',
      report.inProgress || '（尚無內容）',
      '',
      '## 卡關與待協調',
      report.blocked || '（尚無內容）',
      '',
      '## 下週工作計畫',
      report.nextWeek || '（尚無內容）'
    ];
    if (Array.isArray(state.playbook) && state.playbook.length > 0) {
      lines.push('', '## 個人 AI 職場手冊');
      state.playbook.forEach((rule) => lines.push('- ' + rule));
    }
    lines.push('', '請幫我檢查這份例會報告的邏輯清晰度，並整理成主管 1 分鐘內能看完的重點摘要與簡報大綱。');
    return lines.join('\n');
  }

  function exportMarkdownSSOT(state) {
    const lines = [
      '# MyCloudOffice 任務總表（SSOT）',
      '',
      '> 匯出日期：' + todayStr(),
      ''
    ];
    STATUS_ORDER.forEach((statusId) => {
      const label = STATUS_META[statusId].label;
      const items = (state.tasks || []).filter((t) => t.status === statusId);
      lines.push('## ' + label + '（' + items.length + '）', '');
      if (items.length === 0) {
        lines.push('- （無項目）', '');
        return;
      }
      items.forEach((t) => {
        lines.push('### ' + t.title);
        lines.push('- **專案**：' + (t.project || '未分類') + '｜**來源**：' + ((t.sources || []).join('、') || '無') + '｜**到期日**：' + (t.dueDate || '未定'));
        if (t.waitingOn) {
          lines.push('- **等待對象**：' + t.waitingOn + '（已等 ' + daysSince(t.waitingSince) + ' 天）');
        }
        if (t.goal) lines.push('- **目標**：' + t.goal);
        if (t.context) lines.push('- **背景限制**：' + t.context);
        if (t.summary) lines.push('- **進度摘要**：' + t.summary);
        if (t.blocker) lines.push('- **阻塞點**：' + t.blocker);
        if (t.rawSource) lines.push('- **來源脈絡**：' + t.rawSource);
        lines.push('');
      });
    });

    if ((state.playbook || []).length > 0) {
      lines.push('## AI 職場手冊', '');
      state.playbook.forEach((rule) => lines.push('- ' + rule));
      lines.push('');
    }
    return lines.join('\n');
  }

  function importJSON(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks)) {
      throw new Error('JSON 格式不符合 MyCloudOffice 備份檔');
    }
    const seed = createSeedState();
    const next = {
      version: 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      tasks: parsed.tasks,
      proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
      playbook: Array.isArray(parsed.playbook) ? parsed.playbook : seed.playbook,
      reportDraft: Object.assign({}, seed.reportDraft, parsed.reportDraft || {}),
      settings: Object.assign({}, seed.settings, parsed.settings || {})
    };
    saveState(next);
    return next;
  }

  window.MCO.Storage = {
    STORAGE_KEY,
    STATUS_META,
    STATUS_ORDER,
    PRIORITY_META,
    todayStr,
    offsetDate,
    daysSince,
    genId,
    createSeedState,
    loadState,
    saveState,
    resetDemoData,
    getProjects,
    buildTaskContextPack,
    buildReportContextPack,
    exportMarkdownSSOT,
    importJSON
  };
})();
