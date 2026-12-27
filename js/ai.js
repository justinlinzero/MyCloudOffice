(function () {
  window.MCO = window.MCO || {};

  function S() {
    return window.MCO.Storage;
  }

  function hasLiveKey(settings) {
    return Boolean(settings && settings.apiKey && settings.apiKey.trim().length > 10);
  }

  function extractJson(text) {
    if (!text) throw new Error('Empty AI response');
    const cleaned = String(text)
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw e;
    }
  }

  function splitDataUrl(dataUrl) {
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
    if (!match) return null;
    return { mimeType: match[1], data: match[2] };
  }

  async function callGemini({ apiKey, model, prompt, imageDataUrl, jsonMode }) {
    const targetModel = model || 'gemini-2.5-flash';
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(targetModel) +
      ':generateContent?key=' +
      encodeURIComponent(apiKey.trim());

    const parts = [{ text: prompt }];
    if (imageDataUrl) {
      const img = splitDataUrl(imageDataUrl);
      if (img) {
        parts.push({
          inline_data: {
            mime_type: img.mimeType,
            data: img.data
          }
        });
      }
    }

    const body = {
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.4
      }
    };
    if (jsonMode) {
      body.generationConfig.responseMimeType = 'application/json';
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error('Gemini HTTP ' + res.status + (errText ? '：' + errText.slice(0, 120) : ''));
    }

    const data = await res.json();
    const text =
      data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts
        ? data.candidates[0].content.parts.map((p) => p.text || '').join('\n').trim()
        : '';

    if (!text) throw new Error('Gemini 未回傳內容');
    return text;
  }

  function playbookBlock(playbook) {
    if (!Array.isArray(playbook) || playbook.length === 0) return '（無特定規則）';
    return playbook.map((r, i) => (i + 1) + '. ' + r).join('\n');
  }

  /* ==================== Local Smart Engine ==================== */
  function inferDateFromText(text) {
    const raw = String(text || '');
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (/今天|今日/.test(raw)) return S().offsetDate(0);
    if (/明天|明日/.test(raw)) return S().offsetDate(1);
    if (/後天/.test(raw)) return S().offsetDate(2);
    if (/月底/.test(raw)) {
      const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return last.getFullYear() + '-' + String(last.getMonth() + 1).padStart(2, '0') + '-' + String(last.getDate()).padStart(2, '0');
    }

    const weekdayMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
    const nextMatch = /下(?:週|禮拜|周)([一二三四五六日天])/.exec(raw);
    if (nextMatch) {
      const targetDay = weekdayMap[nextMatch[1]];
      const curDay = today.getDay();
      const daysToNextMonday = ((8 - curDay) % 7) || 7;
      const offset = targetDay === 0 ? daysToNextMonday + 6 : daysToNextMonday + (targetDay - 1);
      return S().offsetDate(offset);
    }

    const thisMatch = /(?:這|本)?(?:週|禮拜|周)([一二三四五六日天])/.exec(raw);
    if (thisMatch) {
      const targetDay = weekdayMap[thisMatch[1]];
      let diff = targetDay - today.getDay();
      if (diff <= 0) diff += 7;
      return S().offsetDate(diff);
    }

    const mdMatch = /(\d{1,2})[\/月](\d{1,2})日?/.exec(raw);
    if (mdMatch) {
      const m = Number(mdMatch[1]);
      const d = Number(mdMatch[2]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        const dt = new Date(today.getFullYear(), m - 1, d);
        return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
      }
    }

    return S().offsetDate(3);
  }

  function inferProject(text, tasks) {
    const raw = String(text || '');
    const existing = S().getProjects({ tasks });
    for (const proj of existing) {
      if (raw.includes(proj)) return proj;
    }
    if (/設備|報價|採購|A\s*案|請購|廠商/.test(raw)) return '年度設備更新';
    if (/例會|週報|報告|共用資料夾|權限|模板/.test(raw)) return '部門例會改善';
    if (/料件|交期|業務|規格|客戶|Q1/.test(raw)) return 'Q1 專案追蹤';
    return existing[0] || '一般工作';
  }

  function inferPeople(text) {
    const m = /([A-Za-z\u4e00-\u9fa5]{1,3}(?:經理|主管|協理|課長|組長|窗口|小姐|先生)|小[陳林黃張李王吳])/.exec(text || '');
    return m ? m[1] : '';
  }

  function localParseInbox({ text, source, imageDataUrl, tasks }) {
    const cleanText = String(text || '').trim();
    const hasImg = Boolean(imageDataUrl);
    const baseText = cleanText || (hasImg ? '截圖交辦事項（已附圖片）' : '未命名工作訊息');
    const dueDate = inferDateFromText(baseText);
    const project = inferProject(baseText, tasks || []);
    const person = inferPeople(baseText);

    const priority = /急|緊急|馬上|今天|明天|逾期|重要|主管|例會|截止/.test(baseText) ? 'high' : 'medium';

    let matchedTask = null;
    if (cleanText.length >= 4 && Array.isArray(tasks)) {
      matchedTask = tasks.find((t) => {
        if (t.status === 'done') return false;
        const keywords = [t.project, ...String(t.title || '').split(/[\s、，,]/).filter((w) => w.length >= 2)];
        return keywords.some((kw) => kw && kw.length >= 2 && cleanText.includes(kw) && kw !== project);
      }) || null;
    }

    const shortFirstLine = cleanText
      .split(/[\n。！!？?]/)
      .map((s) => s.trim())
      .find((s) => s.length >= 2) || baseText;

    let title = shortFirstLine
      .replace(/^.*?(?:說|提到|詢問|提醒|麻煩|請幫我|幫我)[:：，,\s]*/, '')
      .slice(0, 26);
    if (title.length < 4) title = shortFirstLine.slice(0, 26);
    if (hasImg && !cleanText) title = '檢視 ' + source + ' 截圖交辦事項';

    const blocker = /等|未回|缺|尚未|卡|延後|確認/.test(baseText)
      ? (person ? '待與「' + person + '」確認細節與回覆時程。' : '待確認關鍵細節與回覆時程。')
      : '';

    return {
      actionType: matchedTask ? 'update_task' : 'create_task',
      targetTaskId: matchedTask ? matchedTask.id : '',
      title,
      project,
      source: source || 'LINE',
      priority,
      dueDate,
      goal: '完成「' + title + '」並留存確認紀錄。',
      context: (person ? '涉及對象：' + person + '；' : '') + '來源管道：' + (source || 'LINE') + (hasImg ? '（含截圖附件）' : '') + '。',
      summary: cleanText
        ? (cleanText.length > 90 ? cleanText.slice(0, 90) + '…' : cleanText)
        : '已附上 ' + source + ' 截圖，建議核准後補充重點描述。',
      blocker,
      rawSource: '[' + source + ' ' + S().todayStr() + '] ' + (cleanText || '（圖片截圖，點擊縮圖檢視）'),
      imageDataUrl: imageDataUrl || '',
      usedEngine: 'local'
    };
  }

  function localProcessTask(task, playbook) {
    const politeHint = (playbook || []).some((r) => /中性|委婉|不責怪/.test(r));
    const hasWaiting = Boolean(task.waitingOn) || task.status === 'waiting';
    const days = task.waitingSince ? S().daysSince(task.waitingSince) : 0;

    let aiDraft = '';
    if (hasWaiting) {
      const target = task.waitingOn || '窗口';
      aiDraft =
        target + '您好，\n\n' +
        '跟進「' + task.title + '」的目前進度' +
        (days > 0 ? '（自 ' + task.waitingSince + ' 寄出後已等候 ' + days + ' 天）' : '') + '。' +
        (task.blocker ? '\n目前待確認事項：' + task.blocker : '') +
        '\n\n想確認預計何時方便回覆，以便我們同步安排後續時程與例會報告。如尚需補充任何資料，也請隨時告知，謝謝您！';
    } else {
      aiDraft =
        '各位好，更新「' + task.title + '」最新進度：\n\n' +
        '• 目標：' + (task.goal || '推進本項任務至完成階段') + '\n' +
        '• 現況：' + (task.summary || '已完成初步整理，待確認關鍵條件') + '\n' +
        (task.blocker ? '• 待協助：' + task.blocker + '\n' : '') +
        (task.dueDate ? '• 預計節點：' + task.dueDate + ' 前確認下一步\n' : '') +
        '\n' + (politeHint ? '以上為客觀進度同步，若有任何需調整之處歡迎回覆對齊，謝謝。' : '請協助確認是否照此方向推進，謝謝。');
    }

    const aiOptions = [
      '方案 A（穩健推進）：依現有資訊先發出確認訊息，並於 ' + (task.dueDate || '本週內') + ' 設定檢核點。',
      '方案 B（快速對齊）：主動約 10 分鐘短會或電話確認「' + (task.blocker || '待決條件') + '」，縮短來回等待時間。',
      '方案 C（風險緩衝）：同步準備備案與最新摘要，放進本週例會「卡關與待協調」欄位提前透明回報。'
    ];

    const summaryNote = (task.summary ? task.summary + ' ' : '') + '（AI 已草擬回覆與 3 個推進方案，待拍板）';
    return {
      aiDraft,
      aiOptions,
      summary: summaryNote.slice(0, 180),
      usedEngine: 'local'
    };
  }

  function localFollowUpDraft(task, playbook) {
    const days = task.waitingSince ? S().daysSince(task.waitingSince) : 0;
    const target = task.waitingOn || '您好';
    const note = (playbook || []).some((r) => /客觀|中性|不責怪/.test(r))
      ? '方便的話再麻煩協助確認預計時程，謝謝您！'
      : '再麻煩您盡快協助確認，謝謝！';

    return (
      target + '您好，\n\n' +
      '向您跟進「' + task.title + '」的進度' +
      (days > 0 ? '，目前自 ' + task.waitingSince + ' 起已等待 ' + days + ' 天' : '') + '。' +
      (task.blocker ? '\n目前待確認：' + task.blocker : '') +
      '\n\n為了順利銜接後續時程' +
      (task.dueDate ? '（預計節點：' + task.dueDate + '）' : '') +
      '，' + note
    );
  }

  function generateMorningBriefing(state) {
    const today = S().todayStr();
    const tasks = state.tasks || [];
    const active = tasks.filter((t) => t.status !== 'done');
    const dueOrOverdue = active.filter((t) => t.dueDate && t.dueDate <= today);
    const reviewTasks = active.filter((t) => t.status === 'review');
    const waitingLong = active.filter((t) => t.status === 'waiting' && S().daysSince(t.waitingSince) >= 3);
    const pendingProposals = (state.proposals || []).length;

    const highlights = [];
    if (pendingProposals > 0) {
      highlights.push('收件箱有 ' + pendingProposals + ' 則 AI 提案，建議先花 1 分鐘拍板。');
    }
    reviewTasks.slice(0, 2).forEach((t) => {
      highlights.push('【待我拍板】' + t.title + '（AI 已備妥草稿）。');
    });
    waitingLong.slice(0, 2).forEach((t) => {
      highlights.push('【建議催辦】' + t.title + ' — 已等 ' + (t.waitingOn || '對方') + ' ' + S().daysSince(t.waitingSince) + ' 天。');
    });
    dueOrOverdue
      .filter((t) => t.status !== 'review' && !(t.status === 'waiting' && S().daysSince(t.waitingSince) >= 3))
      .slice(0, 2)
      .forEach((t) => {
        const tag = t.dueDate < today ? '已逾期' : '今日到期';
        highlights.push('【' + tag + '】' + t.title + '。');
      });

    if (highlights.length === 0) {
      highlights.push('目前沒有緊急逾期項目，可專心推進看板上的「待處理」工作。');
    }

    const summary =
      '早安！目前有 ' + active.length + ' 項進行中任務，' +
      (reviewTasks.length > 0 ? '其中 ' + reviewTasks.length + ' 項 AI 已備好草稿等你拍板，' : '') +
      (waitingLong.length > 0 ? waitingLong.length + ' 項對方已超過 3 天未回覆。' : '跨部門回覆狀態正常。');

    return {
      dueCount: dueOrOverdue.length,
      reviewCount: reviewTasks.length,
      waitingLongCount: waitingLong.length,
      summary,
      highlights: highlights.slice(0, 4)
    };
  }

  function localGenerateReport(state, { range, project }) {
    const today = S().todayStr();
    const limitDays = range === 'week' ? 7 : range === 'two_weeks' ? 14 : 9999;

    const tasks = (state.tasks || []).filter((t) => {
      if (project && project !== 'all' && t.project !== project) return false;
      return true;
    });

    const doneTasks = tasks.filter((t) => {
      if (t.status !== 'done') return false;
      if (limitDays >= 9999 || !t.completedAt) return true;
      return S().daysSince(t.completedAt) <= limitDays;
    });
    const inProgTasks = tasks.filter((t) => t.status === 'review' || t.status === 'ai_working' || t.status === 'todo');
    const blockedTasks = tasks.filter((t) => t.status === 'waiting' || (t.blocker && t.status !== 'done'));

    const doneText = doneTasks.length
      ? doneTasks.map((t) => '• [' + t.project + '] ' + t.title + '：' + (t.summary || t.goal || '已完成')).join('\n')
      : '• 本期暫無已結案項目。';

    const inProgText = inProgTasks.length
      ? inProgTasks.map((t) => {
          const st = S().STATUS_META[t.status] ? S().STATUS_META[t.status].label : t.status;
          return '• [' + t.project + '｜' + st + '] ' + t.title + '：' + (t.summary || t.goal || '推進中');
        }).join('\n')
      : '• 目前無進行中項目。';

    const blockedText = blockedTasks.length
      ? blockedTasks.map((t) => {
          const waitDays = t.waitingSince ? S().daysSince(t.waitingSince) : 0;
          const waitNote = t.waitingOn ? '（等待 ' + t.waitingOn + (waitDays ? '，已等 ' + waitDays + ' 天' : '') + '）' : '';
          return '• [' + t.project + '] ' + t.title + waitNote + (t.blocker ? ' — ' + t.blocker : '');
        }).join('\n')
      : '• 目前無明顯卡關事項。';

    const upcoming = tasks
      .filter((t) => t.status !== 'done')
      .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'))
      .slice(0, 4);

    const nextWeekText = upcoming.length
      ? upcoming.map((t) => {
          const due = t.dueDate ? t.dueDate + (t.dueDate < today ? '（逾期）' : '') : '待排程';
          return '• ' + due + '｜' + t.title + '：' + (t.goal || '推進下一步節點');
        }).join('\n')
      : '• 下週尚無排定項目。';

    return {
      done: doneText,
      inProgress: inProgText,
      blocked: blockedText,
      nextWeek: nextWeekText,
      usedEngine: 'local'
    };
  }

  function localRefineBlock(blockKey, text, action) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);

    if (action === 'concise') {
      return lines.slice(0, 3).map((line) => {
        const clean = line.replace(/^[•\-*]\s*/, '');
        const shortened = clean.length > 38 ? clean.slice(0, 38) + '…' : clean;
        return '• ' + shortened;
      }).join('\n');
    }

    if (action === 'polite') {
      const converted = lines.map((line) =>
        line
          .replace(/催辦|催促/g, '禮貌跟進')
          .replace(/卡在/g, '目前尚待確認於')
          .replace(/未回|沒回/g, '待回覆')
          .replace(/逾期/g, '預計時程待對齊')
          .replace(/問題/g, '待釐清事項')
      );
      if (blockKey === 'blocked') {
        converted.push('（以上為客觀進度同步，如有需協助銜接之處，歡迎隨時對齊時程。）');
      }
      return converted.join('\n');
    }

    if (action === 'dates') {
      const today = S().todayStr();
      return lines.map((line) => {
        if (/\d{4}-\d{2}-\d{2}/.test(line)) return line;
        return line + '（更新日：' + today + '）';
      }).join('\n');
    }

    return raw;
  }

  /* ==================== Unified Public API (Gemini + Fallback) ==================== */
  async function parseInboxInput({ text, source, imageDataUrl, tasks, playbook, settings }) {
    if (hasLiveKey(settings)) {
      try {
        const taskHints = (tasks || [])
          .filter((t) => t.status !== 'done')
          .slice(0, 12)
          .map((t) => t.id + ': ' + t.title + '（' + t.project + '）')
          .join('\n');

        const prompt =
          '你是個人的職場特助，請解析以下工作訊息（可能含截圖），輸出純 JSON。\n' +
          '今天日期：' + S().todayStr() + '\n' +
          '來源管道：' + (source || 'LINE') + '\n' +
          '使用者 AI 職場手冊：\n' + playbookBlock(playbook) + '\n\n' +
          '目前進行中任務參考：\n' + (taskHints || '無') + '\n\n' +
          '原始訊息文字：\n' + (text || '（僅附上截圖，請辨識截圖重點）') + '\n\n' +
          '請嚴格輸出以下 JSON 欄位：\n' +
          '{"actionType":"create_task 或 update_task","targetTaskId":"若為更新填入對應id，否則空字串","title":"20字內精簡任務標題","project":"專案名稱","priority":"high 或 medium 或 low","dueDate":"YYYY-MM-DD","goal":"一句話任務目標","context":"背景限制或相關人員","summary":"2句內重點摘要","blocker":"阻塞點或空字串"}';

        const resp = await callGemini({
          apiKey: settings.apiKey,
          model: settings.model,
          prompt,
          imageDataUrl,
          jsonMode: true
        });
        const parsed = extractJson(resp);
        return {
          actionType: parsed.actionType === 'update_task' ? 'update_task' : 'create_task',
          targetTaskId: parsed.targetTaskId || '',
          title: parsed.title || '新工作任務',
          project: parsed.project || inferProject(text, tasks || []),
          source: source || 'LINE',
          priority: ['high', 'medium', 'low'].includes(parsed.priority) ? parsed.priority : 'medium',
          dueDate: /^\d{4}-\d{2}-\d{2}$/.test(parsed.dueDate || '') ? parsed.dueDate : inferDateFromText(text),
          goal: parsed.goal || '',
          context: parsed.context || '',
          summary: parsed.summary || text || '截圖解析完成',
          blocker: parsed.blocker || '',
          rawSource: '[' + source + ' ' + S().todayStr() + '] ' + (text || '（圖片截圖）'),
          imageDataUrl: imageDataUrl || '',
          usedEngine: 'gemini'
        };
      } catch (err) {
        console.warn('Gemini fallback to local:', err);
        const fallback = localParseInbox({ text, source, imageDataUrl, tasks });
        fallback.fallbackReason = err.message;
        return fallback;
      }
    }
    return localParseInbox({ text, source, imageDataUrl, tasks });
  }

  async function processTaskForAI(task, playbook, settings) {
    if (hasLiveKey(settings)) {
      try {
        const prompt =
          '你是個人的高效率職場特助，請依據以下任務資訊與 AI 職場手冊，產出可直接寄出的回覆草稿與 3 個應對方案。\n' +
          'AI 職場手冊：\n' + playbookBlock(playbook) + '\n\n' +
          '任務資料：\n' +
          '標題：' + task.title + '\n' +
          '專案：' + task.project + '\n' +
          '狀態：' + task.status + '\n' +
          '到期日：' + (task.dueDate || '未定') + '\n' +
          '等待對象：' + (task.waitingOn || '無') + (task.waitingSince ? '（已等 ' + S().daysSince(task.waitingSince) + ' 天）' : '') + '\n' +
          '目標：' + (task.goal || '') + '\n' +
          '背景限制：' + (task.context || '') + '\n' +
          '進度摘要：' + (task.summary || '') + '\n' +
          '阻塞點：' + (task.blocker || '') + '\n' +
          '原始來源：' + (task.rawSource || '') + '\n\n' +
          '請嚴格輸出 JSON：\n' +
          '{"aiDraft":"可直接複製發送的精簡專業文字（繁體中文）","aiOptions":["方案A...","方案B...","方案C..."],"summary":"一句話最新摘要"}';

        const resp = await callGemini({
          apiKey: settings.apiKey,
          model: settings.model,
          prompt,
          jsonMode: true
        });
        const parsed = extractJson(resp);
        return {
          aiDraft: parsed.aiDraft || localProcessTask(task, playbook).aiDraft,
          aiOptions: Array.isArray(parsed.aiOptions) && parsed.aiOptions.length > 0
            ? parsed.aiOptions
            : localProcessTask(task, playbook).aiOptions,
          summary: parsed.summary || task.summary,
          usedEngine: 'gemini'
        };
      } catch (err) {
        console.warn('Gemini processTask fallback:', err);
        const fallback = localProcessTask(task, playbook);
        fallback.fallbackReason = err.message;
        return fallback;
      }
    }
    return localProcessTask(task, playbook);
  }

  async function generateFollowUpDraft(task, playbook, settings) {
    if (hasLiveKey(settings)) {
      try {
        const prompt =
          '請依以下職場手冊，幫我寫一段簡短、專業、客觀中性的催辦/跟進訊息（繁體中文，純文字）。\n' +
          '職場手冊：\n' + playbookBlock(playbook) + '\n\n' +
          '任務：' + task.title + '\n' +
          '等待對象：' + (task.waitingOn || '對方窗口') + '\n' +
          '已等待天數：' + S().daysSince(task.waitingSince) + ' 天\n' +
          '卡關/待確認：' + (task.blocker || '確認進度');
        const text = await callGemini({ apiKey: settings.apiKey, model: settings.model, prompt, jsonMode: false });
        return { draft: text, usedEngine: 'gemini' };
      } catch (err) {
        return { draft: localFollowUpDraft(task, playbook), usedEngine: 'local', fallbackReason: err.message };
      }
    }
    return { draft: localFollowUpDraft(task, playbook), usedEngine: 'local' };
  }

  async function generateMeetingReport(state, options) {
    if (hasLiveKey(state.settings)) {
      try {
        const localBase = localGenerateReport(state, options);
        const prompt =
          '請根據以下任務彙整資料與個人 AI 職場手冊，產出一份適合例會口頭匯報與貼上 Teams 的精簡四段式報告（繁體中文）。\n' +
          '職場手冊：\n' + playbookBlock(state.playbook) + '\n\n' +
          '原始彙整：\n' +
          '已完成：\n' + localBase.done + '\n\n' +
          '進行中：\n' + localBase.inProgress + '\n\n' +
          '卡關：\n' + localBase.blocked + '\n\n' +
          '下週：\n' + localBase.nextWeek + '\n\n' +
          '請嚴格輸出 JSON：{"done":"...","inProgress":"...","blocked":"...","nextWeek":"..."}，每段使用「• 」條列。';
        const resp = await callGemini({
          apiKey: state.settings.apiKey,
          model: state.settings.model,
          prompt,
          jsonMode: true
        });
        const parsed = extractJson(resp);
        return {
          done: parsed.done || localBase.done,
          inProgress: parsed.inProgress || localBase.inProgress,
          blocked: parsed.blocked || localBase.blocked,
          nextWeek: parsed.nextWeek || localBase.nextWeek,
          usedEngine: 'gemini'
        };
      } catch (err) {
        const fb = localGenerateReport(state, options);
        fb.fallbackReason = err.message;
        return fb;
      }
    }
    return localGenerateReport(state, options);
  }

  async function refineReportBlock(blockKey, text, action, playbook, settings) {
    if (hasLiveKey(settings) && String(text || '').trim()) {
      try {
        const instructionMap = {
          concise: '濃縮成最多 3 點精簡條列，先講結論，每點不超過 30 字。',
          polite: '改寫得更委婉、客觀中性、不帶責怪語氣。',
          dates: '保留重點並為每點補充客觀時間或今日更新日期（' + S().todayStr() + '）。'
        };
        const prompt =
          '請依規則潤飾以下例會報告段落（繁體中文，只輸出潤飾後內容，不要加多餘前言）：\n' +
          '任務：' + (instructionMap[action] || '精簡條列') + '\n' +
          '職場手冊：\n' + playbookBlock(playbook) + '\n\n' +
          '原文：\n' + text;
        const out = await callGemini({ apiKey: settings.apiKey, model: settings.model, prompt, jsonMode: false });
        return { text: out, usedEngine: 'gemini' };
      } catch (err) {
        return { text: localRefineBlock(blockKey, text, action), usedEngine: 'local', fallbackReason: err.message };
      }
    }
    return { text: localRefineBlock(blockKey, text, action), usedEngine: 'local' };
  }

  async function testGeminiConnection(apiKey, model) {
    if (!apiKey || !apiKey.trim()) {
      return { ok: false, message: '請先輸入 Gemini API Key。' };
    }
    try {
      const resp = await callGemini({
        apiKey: apiKey.trim(),
        model: model || 'gemini-2.5-flash',
        prompt: '請只回覆「連線成功」四個字。',
        jsonMode: false
      });
      return { ok: true, message: '連線成功：' + resp.slice(0, 30) };
    } catch (err) {
      return { ok: false, message: '連線失敗：' + err.message };
    }
  }

  window.MCO.AI = {
    hasLiveKey,
    parseInboxInput,
    processTaskForAI,
    generateFollowUpDraft,
    generateMorningBriefing,
    generateMeetingReport,
    refineReportBlock,
    testGeminiConnection
  };
})();
