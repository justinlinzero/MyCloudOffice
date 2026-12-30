(function () {
  window.MCO = window.MCO || {};

  const STORAGE_KEY = 'mco_state_v1';

  const STATUS_META = {
    todo: { id: 'todo', label: '待處理', dot: 'todo', tagClass: 'tag-slate' },
    in_progress: { id: 'in_progress', label: '進行中', dot: 'in_progress', tagClass: 'tag-blue' },
    done: { id: 'done', label: '已完成', dot: 'done', tagClass: 'tag-emerald' }
  };

  const STATUS_ORDER = ['todo', 'in_progress', 'done'];

  function normalizeStatus(status) {
    const s = String(status || '').trim();
    if (s === 'todo') return 'todo';
    if (s === 'done') return 'done';
    return 'in_progress';
  }

  const PRIORITY_META = {
    high: { label: '高優先', tagClass: 'tag-rose' },
    medium: { label: '中優先', tagClass: 'tag-blue' },
    low: { label: '低優先', tagClass: 'tag-slate' }
  };

  const DEFAULT_LOG_TAGS = ['異常', '決策', '成果', '待確認'];

  const DEFAULT_BOARD_VIEWS = [
    { id: 'v_status', name: '依狀態', groupBy: 'status', layout: 'card', timeField: 'due', filters: { project: 'all', priority: 'all', status: 'all' } },
    { id: 'v_matrix', name: '輕重緩急', groupBy: 'matrix', layout: 'card', timeField: 'due', filters: { project: 'all', priority: 'all', status: 'all' } },
    { id: 'v_time', name: '依時間', groupBy: 'time', layout: 'card', timeField: 'due', filters: { project: 'all', priority: 'all', status: 'all' } },
    { id: 'v_project', name: '依專案', groupBy: 'project', layout: 'card', timeField: 'due', filters: { project: 'all', priority: 'all', status: 'all' } },
    { id: 'v_closure', name: '依閉環', groupBy: 'closure', layout: 'card', timeField: 'due', filters: { project: 'all', priority: 'all', status: 'all' } },
    { id: 'v_person', name: '依對象', groupBy: 'person', layout: 'card', timeField: 'due', filters: { project: 'all', priority: 'all', status: 'all' } }
  ];

  const VALID_VIEW_GROUPS = ['status', 'matrix', 'time', 'project', 'closure', 'person', 'none'];
  const VALID_VIEW_TIME_FIELDS = ['due', 'updated', 'created', 'completed'];
  const VALID_VIEW_PRIORITIES = ['all', 'high', 'medium_low'];
  const VALID_VIEW_STATUSES = ['all', 'active', 'todo', 'in_progress', 'ai_working', 'review', 'waiting', 'stale', 'incomplete', 'done'];

  function cloneDefaultBoardViews() {
    return DEFAULT_BOARD_VIEWS.map((v) => ({
      id: v.id,
      name: v.name,
      groupBy: v.groupBy,
      layout: v.layout,
      timeField: v.timeField || 'due',
      filters: Object.assign({}, v.filters)
    }));
  }

  function normalizeBoardViews(rawViews) {
    if (!Array.isArray(rawViews) || rawViews.length === 0) {
      return cloneDefaultBoardViews();
    }
    const seen = new Set();
    const out = [];
    rawViews.forEach((raw) => {
      if (!raw || typeof raw !== 'object') return;
      const id = String(raw.id || '').trim();
      const name = String(raw.name || '').trim().slice(0, 12);
      if (!id || !name || seen.has(id)) return;
      seen.add(id);
      const groupBy = VALID_VIEW_GROUPS.includes(raw.groupBy) ? raw.groupBy : 'status';
      const layout = raw.layout === 'table' ? 'table' : 'card';
      const timeField = VALID_VIEW_TIME_FIELDS.includes(raw.timeField) ? raw.timeField : 'due';
      const rf = (raw.filters && typeof raw.filters === 'object') ? raw.filters : {};
      const project = String(rf.project || 'all').trim() || 'all';
      const priority = VALID_VIEW_PRIORITIES.includes(rf.priority) ? rf.priority : 'all';
      const status = VALID_VIEW_STATUSES.includes(rf.status) ? rf.status : 'all';
      out.push({
        id,
        name,
        groupBy,
        layout,
        timeField,
        filters: { project, priority, status }
      });
    });
    return out.length > 0 ? out : cloneDefaultBoardViews();
  }

  function getBoardViews(state) {
    if (!state || !Array.isArray(state.boardViews) || state.boardViews.length === 0) {
      return cloneDefaultBoardViews();
    }
    return normalizeBoardViews(state.boardViews);
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDateStr(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function toLocalDateStr(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.slice(0, 10);
    return toDateStr(d);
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

  function nowTimeStr() {
    const d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function extractTagsFromText(text) {
    const matches = String(text || '').match(/#([\u4e00-\u9fffA-Za-z0-9_]+)/g) || [];
    const seen = new Set();
    const out = [];
    matches.forEach((m) => {
      const tag = m.slice(1).trim();
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        out.push(tag);
      }
    });
    return out;
  }

  function normalizeTagName(raw) {
    const cleaned = String(raw || '').trim().replace(/^#+/, '').trim();
    if (!cleaned) return '';
    const m = cleaned.match(/[\u4e00-\u9fffA-Za-z0-9_]+/);
    return m ? m[0].slice(0, 20) : '';
  }

  function getLogTags(state) {
    if (!state || !Array.isArray(state.customTags)) {
      return DEFAULT_LOG_TAGS.slice();
    }
    const seen = new Set();
    const out = [];
    state.customTags.forEach((raw) => {
      const t = normalizeTagName(raw);
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    });
    return out;
  }

  function getAllProjects(state) {
    const seen = new Set();
    const out = [];
    (state && Array.isArray(state.tasks) ? state.tasks : []).forEach((t) => {
      const p = t && String(t.project || '').trim();
      if (p && !seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    });
    (state && Array.isArray(state.workLogs) ? state.workLogs : []).forEach((l) => {
      const p = l && String(l.project || '').trim();
      if (p && p !== '一般紀錄' && !seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    });
    return out;
  }

  function detectProjectFromText(text, existingProjects) {
    const raw = String(text || '').trim();
    if (!raw) return '一般紀錄';
    const firstLine = raw.split(/\r?\n/).find((l) => l.trim()) || '';
    const prefixMatch = firstLine.trim().match(/^([^:：\s#]{1,20})\s*[:：]/);
    if (prefixMatch) {
      const cand = prefixMatch[1].trim();
      if (cand && !/^https?$/i.test(cand)) return cand;
    }
    const list = Array.isArray(existingProjects) ? existingProjects.slice() : [];
    list.sort((a, b) => String(b).length - String(a).length);
    for (let i = 0; i < list.length; i++) {
      const p = String(list[i] || '').trim();
      if (p && raw.includes(p)) return p;
    }
    return '一般紀錄';
  }

  function formatMonthLogsMarkdown(monthKey, logs) {
    const list = Array.isArray(logs) ? logs.slice() : [];
    const byDate = {};
    list.forEach((log) => {
      const d = (log && log.date) || todayStr();
      if (!byDate[d]) byDate[d] = [];
      byDate[d].push(log);
    });
    const dates = Object.keys(byDate).sort((a, b) => b.localeCompare(a));
    const lines = [
      '# MyCloudOffice 原稿日誌（' + monthKey + '）',
      '',
      '> 自動同步自 MyCloudOffice，保留 100% 原始紀錄（冷資料）。',
      ''
    ];
    if (dates.length === 0) {
      lines.push('（本月尚無原稿紀錄）', '');
      return lines.join('\n');
    }
    dates.forEach((d) => {
      lines.push('## ' + d, '');
      const dayLogs = byDate[d].slice().sort((a, b) => {
        return String(a.createdAt || a.time || '').localeCompare(String(b.createdAt || b.time || ''));
      });
      dayLogs.forEach((log) => {
        const time = log.time || '00:00';
        const proj = log.project || '一般紀錄';
        const src = log.source || '手動';
        const tagStr = Array.isArray(log.tags) && log.tags.length > 0
          ? ' ' + log.tags.map((t) => '#' + t).join(' ')
          : '';
        lines.push('- [' + time + '] [' + proj + '] [' + src + ']' + tagStr);
        const body = String(log.text || (log.imageDataUrl ? '（圖片紀錄）' : '')).trim();
        body.split(/\r?\n/).forEach((line) => {
          lines.push('  ' + line);
        });
      });
      lines.push('');
    });
    return lines.join('\n');
  }

  function formatShortDateMD(dateStr) {
    const parts = String(dateStr || todayStr()).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return String(dateStr || todayStr());
    return parts[1] + '/' + parts[2];
  }

  function cleanDailyLine(text, project) {
    let out = String(text || '').trim().replace(/\s*\n\s*/g, ' / ');
    if (project) {
      const escaped = project.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp('^' + escaped + '\\s*[:：]\\s*'), '');
    }
    out = out.replace(/#([\u4e00-\u9fffA-Za-z0-9_]+)/g, '').replace(/\s{2,}/g, ' ').trim();
    return out;
  }

  function buildDailyReportText(state, dateStr) {
    const targetDate = dateStr || todayStr();
    const header = formatShortDateMD(targetDate);
    const logs = (state && Array.isArray(state.workLogs) ? state.workLogs : [])
      .filter((l) => l && l.date === targetDate)
      .sort((a, b) => String(a.createdAt || a.time || '').localeCompare(String(b.createdAt || b.time || '')));

    const groups = {};
    const groupOrder = [];
    const pendingItems = [];
    const mentionedText = [];

    function pushToGroup(proj, line) {
      if (!line) return;
      const key = proj || '一般工作';
      if (!groups[key]) {
        groups[key] = [];
        groupOrder.push(key);
      }
      if (!groups[key].includes(line)) {
        groups[key].push(line);
      }
    }

    logs.forEach((log) => {
      const raw = String(log.text || '').trim();
      if (raw) mentionedText.push(raw);
      const tags = Array.isArray(log.tags) ? log.tags : extractTagsFromText(raw);
      const proj = log.project || '一般工作';
      const cleaned = cleanDailyLine(raw, proj);
      const hasPending = tags.includes('待確認');
      const otherTags = tags.filter((t) => t !== '待確認');
      if (hasPending && otherTags.length === 0) {
        if (cleaned) pendingItems.push(cleaned);
        return;
      }
      if (cleaned) {
        pushToGroup(proj, cleaned);
      } else if (log.imageDataUrl) {
        pushToGroup(proj, '（附圖紀錄）');
      }
      if (hasPending && cleaned) {
        pendingItems.push(cleaned);
      }
    });

    const combinedMentioned = mentionedText.join('\n');
    const tasks = state && Array.isArray(state.tasks) ? state.tasks : [];
    tasks.forEach((t) => {
      if (!t) return;
      const isDoneToday = t.status === 'done' && t.completedAt === targetDate;
      const isUpdatedToday = t.status !== 'done' && t.updatedAt && String(t.updatedAt).slice(0, 10) === targetDate;
      if (!isDoneToday && !isUpdatedToday) return;
      if (t.title && combinedMentioned.includes(t.title)) return;
      const line = isDoneToday
        ? t.title + '（已完成）'
        : t.title + (t.summary ? '：' + t.summary.split(/\r?\n/)[0].slice(0, 60) : '');
      pushToGroup(t.project || '一般工作', line);
    });

    if (targetDate === todayStr()) {
      tasks.forEach((t) => {
        if (t && t.status === 'waiting' && daysSince(t.waitingSince) >= 3) {
          const item = (t.title || '') + (t.waitingOn ? '（等 ' + t.waitingOn + ' 已 ' + daysSince(t.waitingSince) + ' 天）' : '');
          if (item && !pendingItems.some((p) => p.includes(t.title))) {
            pendingItems.push(item);
          }
        }
      });
    }

    if (groupOrder.length === 0 && pendingItems.length === 0) {
      return header + '\n（今日尚無原稿日誌或進度更新，請先在「今日」投遞箱按「記日誌」記錄！）';
    }

    const lines = [header];
    if (groupOrder.length > 0) {
      groupOrder.forEach((proj) => {
        lines.push(proj + ':');
        groups[proj].forEach((item, idx) => {
          lines.push((idx + 1) + ' ' + item);
        });
      });
      lines.push('以上');
    }

    if (pendingItems.length > 0) {
      lines.push('');
      lines.push('待確認:');
      pendingItems.forEach((item) => {
        lines.push('- ' + item);
      });
    }

    return lines.join('\n');
  }

  function buildDailyReportContextPack(state, dateStr) {
    const targetDate = dateStr || todayStr();
    const draft = (state && state.reportDraft) || {};
    const currentText = draft.dailyText || buildDailyReportText(state, targetDate);
    const logs = (state && Array.isArray(state.workLogs) ? state.workLogs : [])
      .filter((l) => l && l.date === targetDate)
      .sort((a, b) => String(a.createdAt || a.time || '').localeCompare(String(b.createdAt || b.time || '')));
    const lines = [
      '# MyCloudOffice 今日日報脈絡包（' + targetDate + '）',
      '',
      '## 目前日報草稿',
      currentText,
      '',
      '## 當日原始日誌（文檔 A 原稿）'
    ];
    if (logs.length === 0) {
      lines.push('（當日尚無原始日誌）');
    } else {
      logs.forEach((l) => {
        const tagStr = Array.isArray(l.tags) && l.tags.length > 0 ? ' #' + l.tags.join(' #') : '';
        lines.push('- [' + (l.time || '00:00') + '] [' + (l.project || '一般紀錄') + ']' + tagStr + '：' + (l.text || '（圖片紀錄）'));
      });
    }
    if (state && Array.isArray(state.playbook) && state.playbook.length > 0) {
      lines.push('', '## 個人 AI 職場手冊');
      state.playbook.forEach((rule) => lines.push('- ' + rule));
    }
    lines.push(
      '',
      '請幫我檢查這份今日日報：',
      '1. 維持「按設備/專案分類 + 1, 2, 3 條列 + 以上」的精簡 LINE 群格式；',
      '2. 若有適合補上量化結果（時間、數量、良率、風險）的地方，請標出提醒我補充；',
      '3. 語氣客觀中性，可直接貼到公司 LINE 群回報。'
    );
    return lines.join('\n');
  }

  function buildReviewSummary(state, rangeKey) {
    const mode = rangeKey === 'month' || rangeKey === 'all' ? rangeKey : 'quarter';
    const today = todayStr();
    const curMonth = today.slice(0, 7);
    const maxDays = mode === 'month' ? 31 : (mode === 'quarter' ? 95 : 99999);
    const rangeLabel = mode === 'month' ? '本月（' + curMonth + '）' : (mode === 'quarter' ? '近三個月' : '全部紀錄');

    function inRange(dateStr) {
      if (!dateStr) return mode === 'all';
      if (mode === 'all') return true;
      if (mode === 'month') return String(dateStr).slice(0, 7) === curMonth;
      return daysSince(dateStr) <= maxDays;
    }

    const logs = (state && Array.isArray(state.workLogs) ? state.workLogs : [])
      .filter((l) => l && inRange(l.date))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    const doneTasks = (state && Array.isArray(state.tasks) ? state.tasks : [])
      .filter((t) => t && t.status === 'done' && inRange(t.completedAt || String(t.updatedAt || '').slice(0, 10)));

    const achievements = [];
    const incidents = [];
    const decisions = [];
    const pendingVerify = [];
    const missingMetrics = [];

    logs.forEach((log) => {
      const tags = Array.isArray(log.tags) ? log.tags : extractTagsFromText(log.text);
      const lineBody = cleanDailyLine(log.text, log.project);
      if (!lineBody) return;
      const prefix = formatShortDateMD(log.date) + ' [' + (log.project || '一般') + '] ';
      const entry = '• ' + prefix + lineBody;

      if (tags.includes('成果')) {
        achievements.push(entry);
        if (!/\d/.test(lineBody)) {
          missingMetrics.push(prefix + lineBody.slice(0, 32));
        }
      }
      if (tags.includes('異常')) incidents.push(entry);
      if (tags.includes('決策')) decisions.push(entry);
      if (tags.includes('待確認')) pendingVerify.push(entry);
    });

    doneTasks.forEach((t) => {
      const d = t.completedAt || String(t.updatedAt || '').slice(0, 10);
      const title = String(t.title || '').trim();
      if (!title) return;
      if (achievements.some((a) => a.includes(title))) return;
      const detail = t.summary ? '：' + t.summary.split(/\r?\n/)[0].slice(0, 60) : '';
      const entry = '• ' + formatShortDateMD(d) + ' [' + (t.project || '一般') + '] ' + title + detail;
      achievements.push(entry);
      if (!/\d/.test(title + detail)) {
        missingMetrics.push(formatShortDateMD(d) + ' [' + (t.project || '一般') + '] ' + title.slice(0, 32));
      }
    });

    const lines = [
      '【考核回顧／防呆素材】' + rangeLabel,
      '統計：原稿 ' + logs.length + ' 筆｜成果/結案 ' + achievements.length + ' 項｜異常 ' + incidents.length + ' 項｜決策 ' + decisions.length + ' 項',
      '',
      '■ 成果亮點（#成果 ＋ 已完成任務）',
      achievements.length ? achievements.join('\n') : '（此範圍尚無標記 #成果 或已完成任務）',
      '',
      '■ 異常與防呆沉澱（#異常）',
      incidents.length ? incidents.join('\n') : '（此範圍尚無標記 #異常 紀錄）',
      '',
      '■ 關鍵決策紀錄（#決策）',
      decisions.length ? decisions.join('\n') : '（此範圍尚無標記 #決策 紀錄）'
    ];

    if (pendingVerify.length > 0) {
      lines.push('', '■ 仍待確認項目（#待確認）', pendingVerify.join('\n'));
    }

    return {
      text: lines.join('\n'),
      totalLogs: logs.length,
      achievementCount: achievements.length,
      incidentCount: incidents.length,
      decisionCount: decisions.length,
      missingMetricsCount: missingMetrics.length,
      missingMetrics: missingMetrics.slice(0, 4)
    };
  }

  function buildReviewContextPack(state, rangeKey) {
    const mode = rangeKey === 'month' || rangeKey === 'all' ? rangeKey : 'quarter';
    const rangeLabel = mode === 'month' ? '本月' : (mode === 'quarter' ? '近三個月' : '全部紀錄');
    const summary = buildReviewSummary(state, mode);
    const currentText = (state && state.reportDraft && state.reportDraft.reviewText) || summary.text;
    const lines = [
      '# MyCloudOffice 考核回顧脈絡包（' + rangeLabel + '）',
      '',
      '- **產生日期**：' + todayStr(),
      '',
      '## 彙整草稿',
      currentText
    ];
    if (summary.missingMetrics.length > 0) {
      lines.push('', '## 偵測到缺少量化數字的成果（建議追問我補充）');
      summary.missingMetrics.forEach((m) => lines.push('- ' + m));
    }
    if (state && Array.isArray(state.playbook) && state.playbook.length > 0) {
      lines.push('', '## 個人 AI 職場手冊');
      state.playbook.forEach((rule) => lines.push('- ' + rule));
    }
    lines.push(
      '',
      '請以嚴謹、不吹捧的工程主管視角幫我整理：',
      '1. **成果亮點（Brag Doc）**：區分「可量化影響（時間、數量、良率、風險）」與「跨部門隱性價值」；',
      '2. **異常與防呆標準（Lesson Learned）**：提煉可避免重犯的檢查點或 SOP；',
      '3. **尚缺佐證的盲點**：點出哪些項目還缺乏數字或對照結果，提醒我去補齊。'
    );
    return lines.join('\n');
  }

  function getStorageUsage() {
    try {
      let totalBytes = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        const v = localStorage.getItem(k) || '';
        totalBytes += (k.length + v.length) * 2;
      }
      const limitBytes = 5 * 1024 * 1024;
      return {
        bytes: totalBytes,
        limitBytes,
        mb: totalBytes / (1024 * 1024),
        percent: Math.min(100, Math.round((totalBytes / limitBytes) * 100))
      };
    } catch (err) {
      return { bytes: 0, limitBytes: 5 * 1024 * 1024, mb: 0, percent: 0 };
    }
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

  function getTaskClosureHints(task) {
    const t = task || {};
    const status = String(t.status || 'todo');
    const title = String(t.title || '').trim();
    const goal = String(t.goal || '').trim();
    const dueDate = String(t.dueDate || '').trim();
    const waitingOn = String(t.waitingOn || '').trim();
    const waitingSince = String(t.waitingSince || '').trim();
    const summary = String(t.summary || '').trim();
    const blocker = String(t.blocker || '').trim();
    const missing = [];
    let cardTag = '';

    if (status === 'waiting') {
      if (!waitingOn) missing.push({ key: 'waitingOn', label: '缺等待對象', fieldId: 'task-waiting-on' });
      if (!waitingSince) missing.push({ key: 'waitingSince', label: '缺起算日', fieldId: 'task-waiting-since' });
      if (!blocker) missing.push({ key: 'blocker', label: '缺卡點', fieldId: 'task-blocker' });
      if (!waitingOn) cardTag = '缺等待對象';
      else if (!waitingSince) cardTag = '缺起算日';
    } else if (status === 'done') {
      if (!summary) {
        missing.push({ key: 'summary', label: '缺結案摘要', fieldId: 'task-summary' });
      } else if (!/\d/.test(title + ' ' + summary)) {
        missing.push({ key: 'metric', label: '補量化成果', fieldId: 'task-summary' });
      }
      if (!goal) missing.push({ key: 'goal', label: '補原定目標', fieldId: 'task-goal' });
      if (!summary) cardTag = '補結案摘要';
      else if (!/\d/.test(title + ' ' + summary)) cardTag = '補量化成果';
    } else {
      if (!goal) missing.push({ key: 'goal', label: '缺目標', fieldId: 'task-goal' });
      if (!dueDate) missing.push({ key: 'dueDate', label: '缺到期日', fieldId: 'task-due-date' });
      if (!summary) missing.push({ key: 'summary', label: '缺進度', fieldId: 'task-summary' });
      if (!goal) cardTag = '可補目標';
      else if (!dueDate) cardTag = '可補日期';
    }

    return {
      missing,
      complete: missing.length === 0,
      cardTag
    };
  }

  function getReportClosureAudit(state, opts) {
    const options = opts || {};
    const projFilter = options.project || 'all';
    const today = todayStr();
    const tasks = state && Array.isArray(state.tasks) ? state.tasks : [];
    const collected = [];

    tasks.forEach((t) => {
      if (!t || !t.id) return;
      if (projFilter !== 'all' && t.project !== projFilter) return;
      const hint = getTaskClosureHints(t);
      if (hint.complete) return;

      const keys = hint.missing.map((m) => m.key);
      let rank = 4;
      if (t.status === 'done' && (keys.includes('summary') || keys.includes('metric'))) {
        rank = 1;
      } else if (t.status === 'waiting' && (keys.includes('waitingOn') || keys.includes('blocker'))) {
        rank = 2;
      } else if (
        t.status !== 'done' &&
        t.status !== 'waiting' &&
        (t.priority === 'high' || (t.dueDate && t.dueDate <= today))
      ) {
        rank = 3;
      }

      collected.push({
        rank,
        taskId: t.id,
        title: t.title || '未命名任務',
        project: t.project || '一般工作',
        status: t.status || 'todo',
        missing: hint.missing,
        primaryLabel: hint.missing[0].label,
        primaryFieldId: hint.missing[0].fieldId
      });
    });

    collected.sort((a, b) => a.rank - b.rank);
    const items = collected.map(({ rank, ...rest }) => rest);
    return {
      totalIncomplete: items.length,
      items
    };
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
      playbookUpdatedAt: '',
      customTags: DEFAULT_LOG_TAGS.slice(),
      customTagsUpdatedAt: '',
      boardViews: cloneDefaultBoardViews(),
      boardViewsUpdatedAt: nowIso,
      deletedIds: {},
      workLogs: [
        {
          id: 'log_demo_1',
          date: todayStr(),
          time: '10:30',
          project: '年度設備更新',
          source: 'Outlook',
          tags: ['成果'],
          text: '年度設備更新: 已收到第二家供應商完整報價與 3 年保固說明 #成果',
          imageDataUrl: '',
          createdAt: nowIso
        },
        {
          id: 'log_demo_2',
          date: todayStr(),
          time: '14:15',
          project: 'Q1 專案追蹤',
          source: 'Teams',
          tags: ['待確認'],
          text: 'Q1 專案追蹤: A 料件預計延後 3 個工作天，待確認客戶端週五對帳是否需分批交貨 #待確認',
          imageDataUrl: '',
          createdAt: nowIso
        }
      ],
      reportDraft: {
        mode: 'daily',
        dailyDate: todayStr(),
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
      },
      settings: {
        apiKey: '',
        model: 'gemini-2.5-flash',
        aiMode: 'auto',
        lineGasUrl: '',
        lineGasToken: '',
        cloudSyncEnabled: false,
        cloudSyncRev: 0,
        cloudSyncAt: '',
        workLogLastModified: '',
        theme: 'dark'
      }
    };
  }

  function createEmptyState(existingSettings) {
    const nowIso = new Date().toISOString();
    const seed = createSeedState();
    return {
      version: 1,
      updatedAt: nowIso,
      tasks: [],
      proposals: [],
      workLogs: [],
      playbook: [],
      playbookUpdatedAt: nowIso,
      customTags: DEFAULT_LOG_TAGS.slice(),
      customTagsUpdatedAt: nowIso,
      boardViews: cloneDefaultBoardViews(),
      boardViewsUpdatedAt: nowIso,
      deletedIds: {},
      reportDraft: {
        mode: 'daily',
        dailyDate: todayStr(),
        dailyText: '',
        reviewRange: 'quarter',
        reviewText: '',
        done: '',
        inProgress: '',
        blocked: '',
        nextWeek: '',
        range: 'week',
        project: 'all',
        updatedAt: nowIso
      },
      settings: Object.assign({}, seed.settings, existingSettings || {})
    };
  }

  function isPureDemoState(st) {
    if (!st || typeof st !== 'object') return true;
    const tasks = Array.isArray(st.tasks) ? st.tasks : [];
    const proposals = Array.isArray(st.proposals) ? st.proposals : [];
    const workLogs = Array.isArray(st.workLogs) ? st.workLogs : [];
    if (tasks.length === 0 && proposals.length === 0 && workLogs.length === 0) {
      return Object.keys(pruneDeletedIds(st.deletedIds)).length === 0;
    }
    const allDemoTasks = tasks.every((t) => String((t && t.id) || '').startsWith('t_demo_'));
    const allDemoProps = proposals.every((p) => String((p && p.id) || '').startsWith('p_demo_'));
    const allDemoLogs = workLogs.every((l) => String((l && l.id) || '').startsWith('log_demo_'));
    return allDemoTasks && allDemoProps && allDemoLogs;
  }

  function pruneDeletedIds(map) {
    const out = {};
    if (!map || typeof map !== 'object') return out;
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    Object.keys(map).forEach((id) => {
      const ts = String(map[id] || '');
      const ms = Date.parse(ts);
      if (id && !isNaN(ms) && ms >= cutoff) {
        out[id] = ts;
      }
    });
    return out;
  }

  function recordDeletion(state, id) {
    if (!state || !id) return;
    state.deletedIds = pruneDeletedIds(state.deletedIds);
    state.deletedIds[String(id)] = new Date().toISOString();
  }

  function stripTransientItemFields(item) {
    if (!item || typeof item !== 'object') return item;
    const clone = Object.assign({}, item);
    delete clone.imageFile;
    delete clone._imgEvicted;
    return clone;
  }

  function sanitizeStateForCloud(state) {
    const seed = createSeedState();
    const cleanArr = (arr) => (Array.isArray(arr) ? arr.map(stripTransientItemFields) : []);
    return {
      version: 1,
      updatedAt: (state && state.updatedAt) || new Date().toISOString(),
      tasks: cleanArr(state && state.tasks),
      proposals: cleanArr(state && state.proposals),
      workLogs: cleanArr(state && state.workLogs),
      playbook: Array.isArray(state && state.playbook) ? state.playbook : [],
      playbookUpdatedAt: (state && state.playbookUpdatedAt) || '',
      customTags: getLogTags(state),
      customTagsUpdatedAt: (state && state.customTagsUpdatedAt) || '',
      boardViews: getBoardViews(state),
      boardViewsUpdatedAt: (state && state.boardViewsUpdatedAt) || '',
      reportDraft: Object.assign({}, seed.reportDraft, (state && state.reportDraft) || {}),
      deletedIds: pruneDeletedIds(state && state.deletedIds)
    };
  }

  function stableContentSignature(st) {
    if (!st || typeof st !== 'object') return '';
    const seed = createSeedState();
    const sortById = (arr) => (Array.isArray(arr) ? arr.slice() : [])
      .filter(Boolean)
      .map(stripTransientItemFields)
      .sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
    const del = pruneDeletedIds(st.deletedIds);
    const delSorted = {};
    Object.keys(del).sort().forEach((k) => { delSorted[k] = del[k]; });
    return JSON.stringify({
      tasks: sortById(st.tasks),
      proposals: sortById(st.proposals),
      workLogs: sortById(st.workLogs),
      playbook: Array.isArray(st.playbook) ? st.playbook : [],
      customTags: getLogTags(st),
      boardViews: getBoardViews(st),
      reportDraft: Object.assign({}, seed.reportDraft, st.reportDraft || {}),
      deletedIds: delSorted
    });
  }

  function statesContentEqual(a, b) {
    return stableContentSignature(a) === stableContentSignature(b);
  }

  function mergeStates(localState, remoteState) {
    const seed = createSeedState();
    const localSettings = Object.assign({}, seed.settings, (localState && localState.settings) || {});
    if (!remoteState || typeof remoteState !== 'object') {
      return localState;
    }

    const localIsDemo = isPureDemoState(localState);
    const remoteIsDemo = isPureDemoState(remoteState);
    if (localIsDemo && !remoteIsDemo) {
      return {
        version: 1,
        updatedAt: remoteState.updatedAt || new Date().toISOString(),
        tasks: Array.isArray(remoteState.tasks) ? remoteState.tasks.slice() : [],
        proposals: Array.isArray(remoteState.proposals) ? remoteState.proposals.slice() : [],
        workLogs: Array.isArray(remoteState.workLogs) ? remoteState.workLogs.slice() : [],
        playbook: Array.isArray(remoteState.playbook) ? remoteState.playbook.slice() : seed.playbook,
        playbookUpdatedAt: remoteState.playbookUpdatedAt || remoteState.updatedAt || '',
        customTags: Array.isArray(remoteState.customTags) ? getLogTags(remoteState) : DEFAULT_LOG_TAGS.slice(),
        customTagsUpdatedAt: remoteState.customTagsUpdatedAt || remoteState.updatedAt || '',
        boardViews: Array.isArray(remoteState.boardViews) ? getBoardViews(remoteState) : cloneDefaultBoardViews(),
        boardViewsUpdatedAt: remoteState.boardViewsUpdatedAt || remoteState.updatedAt || '',
        deletedIds: pruneDeletedIds(remoteState.deletedIds),
        reportDraft: Object.assign({}, seed.reportDraft, remoteState.reportDraft || {}),
        settings: localSettings
      };
    }
    if (remoteIsDemo && !localIsDemo) {
      return Object.assign({}, localState, { settings: localSettings });
    }

    // Merge tombstones taking the newer timestamp per ID
    const rawLocalDel = (localState && localState.deletedIds && typeof localState.deletedIds === 'object') ? localState.deletedIds : {};
    const rawRemoteDel = (remoteState.deletedIds && typeof remoteState.deletedIds === 'object') ? remoteState.deletedIds : {};
    const mergedDelRaw = Object.assign({}, rawLocalDel);
    Object.keys(rawRemoteDel).forEach((id) => {
      const rTs = String(rawRemoteDel[id] || '');
      const lTs = String(mergedDelRaw[id] || '');
      if (!lTs || rTs > lTs) mergedDelRaw[id] = rTs;
    });
    const mergedDeleted = pruneDeletedIds(mergedDelRaw);

    function itemTs(item) {
      return String((item && (item.updatedAt || item.createdAt)) || '');
    }

    function mergeById(localArr, remoteArr) {
      const lList = Array.isArray(localArr) ? localArr : [];
      const rList = Array.isArray(remoteArr) ? remoteArr : [];
      const map = new Map();
      const order = [];

      lList.forEach((item) => {
        if (!item || !item.id) return;
        const id = String(item.id);
        map.set(id, item);
        order.push(id);
      });

      const newRemoteIds = [];
      rList.forEach((item) => {
        if (!item || !item.id) return;
        const id = String(item.id);
        if (!map.has(id)) {
          map.set(id, item);
          newRemoteIds.push(id);
        } else {
          const existing = map.get(id);
          const itemIsNewer = itemTs(item) > itemTs(existing);
          const winner = itemIsNewer ? item : existing;
          const loser = itemIsNewer ? existing : item;
          let merged = winner;
          if (!winner.imageDataUrl && !winner.imageRemovedByUser && loser && loser.imageDataUrl) {
            merged = Object.assign({}, merged, { imageDataUrl: loser.imageDataUrl });
          }
          if (!winner.linkedTaskId && loser && loser.linkedTaskId) {
            merged = Object.assign({}, merged, { linkedTaskId: loser.linkedTaskId });
          }
          if (!winner.imageFile && loser && loser.imageFile && !winner.imageRemovedByUser) {
            merged = Object.assign({}, merged, { imageFile: loser.imageFile });
          }
          map.set(id, merged);
        }
      });

      const combinedIds = newRemoteIds.concat(order);
      const out = [];
      combinedIds.forEach((id) => {
        const item = map.get(id);
        if (!item) return;
        const delTs = mergedDeleted[id];
        if (delTs && delTs >= itemTs(item)) return;
        out.push(item);
      });
      return out;
    }

    const tasks = mergeById(localState && localState.tasks, remoteState.tasks);
    const workLogs = mergeById(localState && localState.workLogs, remoteState.workLogs)
      .sort((a, b) => {
        const cmpDate = String(b.date || '').localeCompare(String(a.date || ''));
        if (cmpDate !== 0) return cmpDate;
        const cmpTime = String(b.time || '').localeCompare(String(a.time || ''));
        if (cmpTime !== 0) return cmpTime;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
    const proposals = mergeById(localState && localState.proposals, remoteState.proposals)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const localPbTs = String((localState && (localState.playbookUpdatedAt || localState.updatedAt)) || '');
    const remotePbTs = String(remoteState.playbookUpdatedAt || remoteState.updatedAt || '');
    const useRemotePb = remotePbTs > localPbTs && Array.isArray(remoteState.playbook);
    const playbook = useRemotePb
      ? remoteState.playbook.slice()
      : (Array.isArray(localState && localState.playbook) ? localState.playbook.slice() : seed.playbook);
    const playbookUpdatedAt = useRemotePb
      ? (remoteState.playbookUpdatedAt || remoteState.updatedAt || '')
      : ((localState && localState.playbookUpdatedAt) || '');

    const localTagTs = String((localState && (localState.customTagsUpdatedAt || localState.updatedAt)) || '');
    const remoteTagTs = String(remoteState.customTagsUpdatedAt || remoteState.updatedAt || '');
    const useRemoteTags = Array.isArray(remoteState.customTags) && (!Array.isArray(localState && localState.customTags) || remoteTagTs > localTagTs);
    const customTags = useRemoteTags ? getLogTags(remoteState) : getLogTags(localState);
    const customTagsUpdatedAt = useRemoteTags
      ? (remoteState.customTagsUpdatedAt || remoteState.updatedAt || '')
      : ((localState && localState.customTagsUpdatedAt) || '');

    const localViewTs = String((localState && (localState.boardViewsUpdatedAt || localState.updatedAt)) || '');
    const remoteViewTs = String(remoteState.boardViewsUpdatedAt || remoteState.updatedAt || '');
    const useRemoteViews = Array.isArray(remoteState.boardViews) && (!Array.isArray(localState && localState.boardViews) || remoteViewTs > localViewTs);
    const boardViews = useRemoteViews ? getBoardViews(remoteState) : getBoardViews(localState);
    const boardViewsUpdatedAt = useRemoteViews
      ? (remoteState.boardViewsUpdatedAt || remoteState.updatedAt || '')
      : ((localState && localState.boardViewsUpdatedAt) || '');

    const localDraft = Object.assign({}, seed.reportDraft, (localState && localState.reportDraft) || {});
    const remoteDraft = Object.assign({}, seed.reportDraft, remoteState.reportDraft || {});
    const reportDraft = String(remoteDraft.updatedAt || '') > String(localDraft.updatedAt || '') ? remoteDraft : localDraft;

    const localUpd = String((localState && localState.updatedAt) || '');
    const remoteUpd = String(remoteState.updatedAt || '');
    const updatedAt = remoteUpd > localUpd ? remoteUpd : (localUpd || new Date().toISOString());

    return {
      version: 1,
      updatedAt,
      tasks,
      proposals,
      workLogs,
      playbook,
      playbookUpdatedAt,
      customTags,
      customTagsUpdatedAt,
      boardViews,
      boardViewsUpdatedAt,
      deletedIds: mergedDeleted,
      reportDraft,
      settings: localSettings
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
        workLogs: Array.isArray(parsed.workLogs) ? parsed.workLogs : [],
        playbook: Array.isArray(parsed.playbook) ? parsed.playbook : fallback.playbook,
        playbookUpdatedAt: parsed.playbookUpdatedAt || '',
        customTags: Array.isArray(parsed.customTags) ? getLogTags(parsed) : DEFAULT_LOG_TAGS.slice(),
        customTagsUpdatedAt: parsed.customTagsUpdatedAt || '',
        boardViews: Array.isArray(parsed.boardViews) ? getBoardViews(parsed) : cloneDefaultBoardViews(),
        boardViewsUpdatedAt: parsed.boardViewsUpdatedAt || '',
        deletedIds: (parsed.deletedIds && typeof parsed.deletedIds === 'object') ? parsed.deletedIds : {},
        reportDraft: Object.assign({}, fallback.reportDraft, parsed.reportDraft || {}),
        settings: Object.assign({}, fallback.settings, parsed.settings || {})
      };
    } catch (err) {
      return createSeedState();
    }
  }

  /* ==================== V2.16 Work Log Doc Parser & Storage Maintenance ==================== */
  function hashShort(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function normalizeComparableText(str) {
    return String(str || '')
      .replace(/^\s*(?:[-*•]\s*(?:\[\s*[xX ]?\s*\]\s*)?|\d+[.)、]?\s*)/, '')
      .replace(/[\s,，。、;；:：!！?？()（）\[\]【】"'`·\-_]+/g, '')
      .toLowerCase();
  }

  function cleanSectionProjectName(rawSection, knownProjects) {
    const cleaned = String(rawSection || '')
      .replace(/(?:廠商)?裝機進度$/, '')
      .replace(/進度$/, '')
      .replace(/[:：]+$/, '')
      .trim();
    if (!cleaned) return '';
    const lower = cleaned.toLowerCase();
    const list = Array.isArray(knownProjects) ? knownProjects : [];
    for (let i = 0; i < list.length; i++) {
      const p = String(list[i] || '').trim();
      if (!p) continue;
      const pl = p.toLowerCase();
      if (pl === lower || pl.includes(lower) || lower.includes(pl)) {
        return p;
      }
    }
    return cleaned;
  }

  function inferYearForMonthDay(month, day) {
    const now = new Date();
    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth() + 1;
    const yr = month > nowMonth + 2 ? nowYear - 1 : nowYear;
    return yr + '-' + pad2(month) + '-' + pad2(day);
  }

  function isTemplateOrNoiseLine(raw) {
    const s = String(raw || '').trim();
    if (!s) return true;
    if (/^(?:以上|結束|END)[。!！]?$/i.test(s)) return true;
    if (/^[-*•]\s*\[\s*[xX ]?\s*\]\s*$/.test(s)) return true;
    if (/^（(?:做完的事|決定了什麼|還沒做完的事)/.test(s)) return true;
    if (s.includes('（做完的事') || s.includes('（決定了什麼') || s.includes('（還沒做完的事') || s.includes('某報告.xlsx')) return true;
    if (/^=+$/.test(s) || /^-+$/.test(s)) return true;
    return false;
  }

  function parseWorkLogDocument(rawText, knownProjects) {
    const lines = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const projects = Array.isArray(knownProjects) ? knownProjects : [];
    const results = [];
    const seen = new Set();

    let currentDate = '';
    let currentSection = '';
    let currentTag = '';

    const applySectionHeader = (headerText) => {
      const sec = String(headerText || '').replace(/[:：]+$/, '').trim();
      if (!sec) return;
      if (sec === '待確認' || sec === '待辦' || sec === '待處理') {
        currentTag = '待確認';
        currentSection = '';
      } else if (sec === '完成' || sec === '已完成') {
        currentTag = '成果';
        currentSection = '';
      } else if (sec === '決定' || sec === '決策') {
        currentTag = '決策';
        currentSection = '';
      } else if (sec === '更新' || sec === 'Other' || sec === 'other' || sec === '備註 / 連結' || sec === '備註') {
        currentTag = '';
        currentSection = '';
      } else {
        currentTag = '';
        currentSection = cleanSectionProjectName(sec, projects);
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;

      // Full date heading: "## 2026-12-28" or "2026/12/28 老化機:"
      const fullMatch = trimmed.match(/^(?:#{1,3}\s*)?(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:\s+(.*))?$/);
      if (fullMatch) {
        const y = Number(fullMatch[1]);
        const m = Number(fullMatch[2]);
        const d = Number(fullMatch[3]);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
          currentDate = y + '-' + pad2(m) + '-' + pad2(d);
          currentSection = '';
          currentTag = '';
          if (fullMatch[4] && fullMatch[4].trim()) {
            applySectionHeader(fullMatch[4].trim());
          }
          continue;
        }
      }

      // Short date heading: "12/28" or "12/08 老化機廠商裝機進度:"
      const shortMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})(?:\s+(.*))?$/);
      if (shortMatch) {
        const m = Number(shortMatch[1]);
        const d = Number(shortMatch[2]);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
          currentDate = inferYearForMonthDay(m, d);
          currentSection = '';
          currentTag = '';
          if (shortMatch[3] && shortMatch[3].trim()) {
            applySectionHeader(shortMatch[3].trim());
          }
          continue;
        }
      }

      if (!currentDate) continue;
      if (isTemplateOrNoiseLine(trimmed)) continue;

      // Section header line (short line ending with colon, or bare known token)
      if ((trimmed.length <= 24 && /[:：]$/.test(trimmed)) || /^(MES|AOI|COC|Other|老化機|老化裝機)$/i.test(trimmed)) {
        applySectionHeader(trimmed);
        continue;
      }

      const content = trimmed
        .replace(/^(?:[-*•]\s*(?:\[\s*[xX ]?\s*\]\s*)?|\d+[.)、]\s*|\d+\s+)/, '')
        .trim();
      if (content.length < 3 || isTemplateOrNoiseLine(content)) continue;

      const norm = normalizeComparableText(content);
      if (norm.length < 2) continue;
      const dedupKey = currentDate + '|' + norm;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const proj = currentSection || detectProjectFromText(content, projects);
      const tagSet = new Set(extractTagsFromText(content));
      if (currentTag) tagSet.add(currentTag);
      if (/異常|微漏|滲漏|漏水|碰破|弄斷|壓裂|故障|NG/i.test(content)) tagSet.add('異常');
      if (/待確認|when|何時|還未到|尚未|待提供|\?|？/i.test(content)) tagSet.add('待確認');
      if (/已完成|已更換完成|已換完|已歸還|已上電|調試\s*ok|正常使用|已修復|已排除/i.test(content)) tagSet.add('成果');

      results.push({
        id: 'wl_doc_' + currentDate.replace(/-/g, '') + '_' + hashShort(norm),
        date: currentDate,
        project: proj || '一般紀錄',
        text: content,
        tags: Array.from(tagSet)
      });
    }
    return results;
  }

  function extractMatchTokens(str) {
    const s = String(str || '').toLowerCase();
    const stopWords = new Set(['今天', '今日', '目前', '已經', '完成', '確認', '處理', '進度', '問題', '工作', '廠商', '相關', '需要', '這個', '那個', '我們', '他們', '進行', '開始', '預計', '後續', '部分', '項目', '一下', '一些', '已於', '一般', '紀錄']);
    const tokens = new Set();
    const alnum = s.match(/[a-z0-9]{2,}/g) || [];
    alnum.forEach((tok) => {
      if (tok !== 'ok' && tok !== 'pcs') tokens.add(tok);
    });
    const cjkRuns = s.match(/[\u4e00-\u9fff]{2,}/g) || [];
    cjkRuns.forEach((run) => {
      for (let i = 0; i <= run.length - 2; i++) {
        const bi = run.slice(i, i + 2);
        if (!stopWords.has(bi)) tokens.add(bi);
      }
    });
    return tokens;
  }

  function bigramDiceSimilarity(a, b) {
    const s1 = String(a || '');
    const s2 = String(b || '');
    if (s1 === s2) return 1;
    if (s1.length < 2 || s2.length < 2) return 0;
    const map = new Map();
    for (let i = 0; i < s1.length - 1; i++) {
      const bi = s1.slice(i, i + 2);
      map.set(bi, (map.get(bi) || 0) + 1);
    }
    let overlap = 0;
    for (let i = 0; i < s2.length - 1; i++) {
      const bi = s2.slice(i, i + 2);
      const cnt = map.get(bi) || 0;
      if (cnt > 0) {
        overlap += 1;
        map.set(bi, cnt - 1);
      }
    }
    return (2 * overlap) / ((s1.length - 1) + (s2.length - 1));
  }

  function hasLongCommonPrefixOrSuffix(a, b, minLen) {
    const s1 = String(a || '');
    const s2 = String(b || '');
    if (s1.length < minLen || s2.length < minLen) return false;
    let p = 0;
    while (p < s1.length && p < s2.length && s1[p] === s2[p]) p += 1;
    if (p >= minLen) return true;
    let q = 0;
    while (q < s1.length && q < s2.length && s1[s1.length - 1 - q] === s2[s2.length - 1 - q]) q += 1;
    return q >= minLen;
  }

  function syncWorkLogDocIntoState(state, rawText) {
    if (!state || !rawText) return { addedLogs: 0, updatedLogs: 0, updatedTasks: [] };
    if (!Array.isArray(state.workLogs)) state.workLogs = [];
    if (!Array.isArray(state.tasks)) state.tasks = [];

    const parsed = parseWorkLogDocument(rawText, getAllProjects(state));
    if (parsed.length === 0) return { addedLogs: 0, updatedLogs: 0, updatedTasks: [] };

    const deletedMap = (state.deletedIds && typeof state.deletedIds === 'object') ? state.deletedIds : {};
    const existingIds = new Set();
    const existingByDate = {};
    const existingWorkLogsByDate = {};
    state.workLogs.forEach((l) => {
      if (!l) return;
      if (l.id) existingIds.add(String(l.id));
      const d = String(l.date || '');
      if (!d) return;
      if (!existingByDate[d]) existingByDate[d] = [];
      if (!existingWorkLogsByDate[d]) existingWorkLogsByDate[d] = [];
      const norm = normalizeComparableText(l.text);
      if (norm) existingByDate[d].push(norm);
      if (l.source === 'work log') existingWorkLogsByDate[d].push({ log: l, norm });
    });

    const nowIso = new Date().toISOString();
    const today = todayStr();
    const nowTime = nowTimeStr();
    const newlyAdded = [];
    let updatedLogs = 0;

    parsed.forEach((entry) => {
      if (existingIds.has(entry.id) || deletedMap[entry.id]) return;
      const norm = normalizeComparableText(entry.text);
      const sameDayNorms = existingByDate[entry.date] || [];
      const isDup = sameDayNorms.some((ex) => {
        if (ex === norm) return true;
        if (norm.length >= 8 && ex.length >= 8 && (ex.includes(norm) || norm.includes(ex))) return true;
        return false;
      });
      if (isDup) return;

      // Check same-day fuzzy match for in-place typo/edit updates on work log entries
      const candidates = existingWorkLogsByDate[entry.date] || [];
      let fuzzyMatch = null;
      let bestSim = 0;
      candidates.forEach((cand) => {
        if (!cand || !cand.norm || deletedMap[cand.log.id]) return;
        const sim = bigramDiceSimilarity(cand.norm, norm);
        const longEdge = hasLongCommonPrefixOrSuffix(cand.norm, norm, 10);
        if ((sim >= 0.75 || longEdge) && sim > bestSim) {
          bestSim = sim;
          fuzzyMatch = cand;
        }
      });

      if (fuzzyMatch) {
        const target = fuzzyMatch.log;
        if (target.text !== entry.text) {
          target.text = entry.text;
          target.project = entry.project || target.project;
          const mergedTags = Array.from(new Set([].concat(target.tags || [], entry.tags || [])));
          target.tags = mergedTags;
          target.updatedAt = nowIso;
          fuzzyMatch.norm = norm;
          if (!existingByDate[entry.date]) existingByDate[entry.date] = [];
          existingByDate[entry.date].push(norm);
          updatedLogs += 1;
        }
        return;
      }

      const logObj = {
        id: entry.id,
        date: entry.date,
        time: entry.date === today ? nowTime : '00:00',
        project: entry.project,
        source: 'work log',
        tags: entry.tags,
        text: entry.text,
        imageDataUrl: '',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      state.workLogs.push(logObj);
      newlyAdded.push(logObj);
      existingIds.add(entry.id);
      if (!existingByDate[entry.date]) existingByDate[entry.date] = [];
      existingByDate[entry.date].push(norm);
      if (!existingWorkLogsByDate[entry.date]) existingWorkLogsByDate[entry.date] = [];
      existingWorkLogsByDate[entry.date].push({ log: logObj, norm });
    });

    if (newlyAdded.length === 0) {
      return { addedLogs: 0, updatedLogs, updatedTasks: [] };
    }

    state.workLogs.sort((a, b) => {
      const cmpD = String(b.date || '').localeCompare(String(a.date || ''));
      if (cmpD !== 0) return cmpD;
      return String(b.createdAt || b.time || '').localeCompare(String(a.createdAt || a.time || ''));
    });

    // Only auto-update task statuses from recent entries (last 3 days) so historical logs never revert current state
    const recentCutoff = offsetDate(-3);
    const updatedTaskIds = new Set();
    const doneRe = /已完成|已換完|已排除|已結案|已修復|已更換完成|已歸還|已正常使用|已交付|調試\s*ok|已\s*ok/i;
    const notDoneRe = /待完成|剩\s*\d|還有|未到|仍在處理|待改善|還待|待確認|有問題|還是會漏|還是有漏|微漏|滲漏/;
    const waitingRe = /已交給|已請.{1,8}寄|已通知|已提出|待.{1,8}回覆|等.{1,8}回覆|待確認|待提供|何時|還未到|預計.{1,4}到/;

    newlyAdded.forEach((entry) => {
      if (!entry.date || entry.date < recentCutoff) return;
      const eTokens = extractMatchTokens(entry.project + ' ' + entry.text);
      if (eTokens.size === 0) return;

      let bestTask = null;
      let bestScore = 0;

      state.tasks.forEach((t) => {
        if (!t || t.status === 'done') return;
        const tTokens = extractMatchTokens([t.title, t.project, t.blocker, t.goal].join(' '));
        let overlap = 0;
        eTokens.forEach((tok) => {
          if (tTokens.has(tok)) overlap += 1;
        });
        const tp = String(t.project || '').trim().toLowerCase();
        const ep = String(entry.project || '').trim().toLowerCase();
        const projMatch = Boolean(tp && ep && tp !== '一般工作' && ep !== '一般紀錄' && (tp === ep || tp.includes(ep) || ep.includes(tp)));
        const score = overlap + (projMatch ? 1 : 0);
        if ((score >= 3 || (projMatch && overlap >= 2)) && score > bestScore) {
          bestScore = score;
          bestTask = t;
        }
      });

      if (!bestTask) return;
      const parts = entry.date.split('-');
      const stamp = parts.length === 3 ? '[' + Number(parts[1]) + '/' + Number(parts[2]) + '] ' : '';
      const shortSnippet = entry.text.slice(0, 14);
      let changed = false;

      if (!String(bestTask.summary || '').includes(shortSnippet)) {
        const nextSum = stamp + entry.text + (bestTask.summary ? '｜' + bestTask.summary : '');
        bestTask.summary = nextSum.slice(0, 320);
        changed = true;
      }

      if (doneRe.test(entry.text) && !notDoneRe.test(entry.text)) {
        bestTask.status = 'done';
        bestTask.completedAt = entry.date || today;
        changed = true;
      } else if (waitingRe.test(entry.text) && bestTask.status !== 'waiting') {
        bestTask.status = 'waiting';
        if (!bestTask.waitingSince) bestTask.waitingSince = entry.date || today;
        if (!bestTask.waitingOn) {
          const wm = entry.text.match(/已交給([^\s,，。、]{2,6})|已請([^\s,，。、]{2,6})|待([^\s,，。、]{2,6})回覆|等([^\s,，。、]{2,6})回覆/);
          if (wm) {
            const who = (wm[1] || wm[2] || wm[3] || wm[4] || '').trim();
            if (who) bestTask.waitingOn = who;
          }
        }
        changed = true;
      }

      if (changed) {
        bestTask.updatedAt = nowIso;
        updatedTaskIds.add(bestTask.id);
      }
    });

    return { addedLogs: newlyAdded.length, updatedLogs, updatedTasks: Array.from(updatedTaskIds) };
  }

  function pruneOldImages(state, opts) {
    if (!state || typeof state !== 'object') return { count: 0, freedBytes: 0 };
    const options = opts || {};
    const mode = options.mode || 'auto';
    const targetBytes = Number(options.targetBytes) || (3.5 * 1024 * 1024);
    let count = 0;
    let freedBytes = 0;

    const clearImg = (item, isLog) => {
      if (!item || !item.imageDataUrl) return false;
      const len = String(item.imageDataUrl).length;
      item.imageDataUrl = '';
      item._imgEvicted = true;
      if (isLog && !String(item.text || '').trim()) {
        item.text = '（舊截圖已自動瘦身）';
      }
      // Do NOT modify item.updatedAt so phone local cache pruning never erases OneDrive/PC screenshots
      count += 1;
      freedBytes += len * 2;
      return true;
    };

    const currentBytes = () => {
      try {
        return JSON.stringify(state).length * 2;
      } catch (err) {
        return 0;
      }
    };

    if (mode === 'all') {
      (state.workLogs || []).forEach((l) => clearImg(l, true));
      (state.tasks || []).forEach((t) => clearImg(t, false));
      (state.proposals || []).forEach((p) => clearImg(p, false));
      return { count, freedBytes };
    }

    // Tier 1: strip screenshots on done tasks > 14 days old and workLogs > 30 days old
    (state.tasks || []).forEach((t) => {
      if (t && t.status === 'done' && t.imageDataUrl) {
        const refDate = toLocalDateStr(t.completedAt || t.updatedAt);
        if (refDate && daysSince(refDate) >= 14) clearImg(t, false);
      }
    });
    (state.workLogs || []).forEach((l) => {
      if (l && l.imageDataUrl && l.date && daysSince(l.date) >= 30) {
        clearImg(l, true);
      }
    });

    if (mode === 'target' && currentBytes() > targetBytes) {
      const candidates = [];
      (state.workLogs || []).forEach((l) => {
        if (l && l.imageDataUrl) candidates.push({ item: l, isLog: true, rank: 1, date: String(l.date || '') });
      });
      (state.tasks || []).forEach((t) => {
        if (t && t.imageDataUrl) candidates.push({ item: t, isLog: false, rank: t.status === 'done' ? 2 : 3, date: toLocalDateStr(t.updatedAt || t.createdAt) });
      });
      (state.proposals || []).forEach((p) => {
        if (p && p.imageDataUrl) candidates.push({ item: p, isLog: false, rank: 4, date: toLocalDateStr(p.createdAt) });
      });
      candidates.sort((a, b) => a.rank !== b.rank ? a.rank - b.rank : a.date.localeCompare(b.date));
      for (let i = 0; i < candidates.length && currentBytes() > targetBytes; i++) {
        clearImg(candidates[i].item, candidates[i].isLog);
      }
    }

    return { count, freedBytes };
  }

  function saveState(state) {
    try {
      state.updatedAt = new Date().toISOString();
      let json = JSON.stringify(state);
      if (json.length * 2 >= 3.75 * 1024 * 1024) {
        pruneOldImages(state, { mode: 'auto' });
        json = JSON.stringify(state);
      }
      if (json.length * 2 >= 4.25 * 1024 * 1024) {
        pruneOldImages(state, { mode: 'target', targetBytes: 3.4 * 1024 * 1024 });
        json = JSON.stringify(state);
      }
      localStorage.setItem(STORAGE_KEY, json);
      return true;
    } catch (err) {
      try {
        pruneOldImages(state, { mode: 'target', targetBytes: 2.8 * 1024 * 1024 });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        return true;
      } catch (err2) {
        console.warn('localStorage save failed:', err2);
        return false;
      }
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
      const items = (state.tasks || []).filter((t) => normalizeStatus(t.status) === statusId);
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
      workLogs: Array.isArray(parsed.workLogs) ? parsed.workLogs : [],
      playbook: Array.isArray(parsed.playbook) ? parsed.playbook : seed.playbook,
      playbookUpdatedAt: parsed.playbookUpdatedAt || '',
      customTags: Array.isArray(parsed.customTags) ? getLogTags(parsed) : DEFAULT_LOG_TAGS.slice(),
      customTagsUpdatedAt: parsed.customTagsUpdatedAt || '',
      boardViews: Array.isArray(parsed.boardViews) ? getBoardViews(parsed) : cloneDefaultBoardViews(),
      boardViewsUpdatedAt: parsed.boardViewsUpdatedAt || '',
      deletedIds: (parsed.deletedIds && typeof parsed.deletedIds === 'object') ? parsed.deletedIds : {},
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
    normalizeStatus,
    PRIORITY_META,
    DEFAULT_LOG_TAGS,
    DEFAULT_BOARD_VIEWS,
    todayStr,
    toLocalDateStr,
    nowTimeStr,
    offsetDate,
    daysSince,
    getTaskClosureHints,
    getReportClosureAudit,
    genId,
    hashShort,
    extractTagsFromText,
    normalizeTagName,
    getLogTags,
    normalizeBoardViews,
    getBoardViews,
    getAllProjects,
    detectProjectFromText,
    formatMonthLogsMarkdown,
    parseWorkLogDocument,
    syncWorkLogDocIntoState,
    pruneOldImages,
    buildDailyReportText,
    buildDailyReportContextPack,
    buildReviewSummary,
    buildReviewContextPack,
    getStorageUsage,
    createSeedState,
    createEmptyState,
    isPureDemoState,
    pruneDeletedIds,
    recordDeletion,
    sanitizeStateForCloud,
    statesContentEqual,
    mergeStates,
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
