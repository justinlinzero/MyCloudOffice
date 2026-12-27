# MyCloudOffice

**MyCloudOffice** 是一款公私分明、人機協作的個人雲端辦公室 PWA 網頁 App（目前為 **V2.6 原稿日誌冷熱分離 ＋ 工程師風格一鍵日報版**）。預設採用低眩光深色系，並支援頂部一鍵切換深／淺色與 **`?` 新手 SOP 圖示**。不需安裝 Node.js 或任何建置工具，網頁只是乾淨的操作面板，工作資料可全部留在公司本機同步的 **OneDrive 資料夾** 中。

---

## 核心功能（4 大分頁）

- **今日（首頁）**：檢視 **每日簡報**、使用 **萬用投遞箱**（貼文字、`Ctrl+V` 貼截圖、語音口述、`#異常 / #決策 / #成果 / #待確認` 快速標籤，支援 **記日誌** 或 **AI 整理**，以及 **收 LINE** / **同步收件匣**），一鍵 **核准 / 微調 / 略過** AI 提案卡，並在下方 **原稿日誌** 秒搜歷史紀錄。
- **看板（人機接力）**：5 欄狀態驅動設計（**待處理 → 交給 AI → 待我拍板 → 等對方回覆 → 已完成**）。可選擇由內建 / Gemini 自動處理，或寫入 **`AI_QUEUE.md`** 交給公司版 **Claude Code Teams** 處理。
- **報告（日報＋週報）**：內建 **今日日報**（依原稿日誌自動彙整成 **M/D、按設備分類、1 / 2 / 3 條列、結尾「以上」** 的 LINE 群格式，可直接 **傳到 LINE** 或 **複製純文字**）與 **例會週報**（四段式報告、快速潤飾與全螢幕 **提詞模式**）。
- **設定**：提供 **資料夾同步**（OneDrive 雙向同步、自動升級 `CLAUDE.md` 與一鍵 **交接指令**）、**LINE 收件橋接**（工作專用 Google GAS 取後即焚）、**派工模式**、**AI 職場手冊（Playbook）**，以及 **JSON 備份還原** 與 **Markdown 總表匯出**。

---

## LINE 工作收件機器人（取後即焚版）

不用在公司電腦安裝 LINE、也不用暴露私人 Gmail：

- 在「工作專用 Google 帳號」部署 **`integrations/line-gas/Code.gs`**（詳細 5 分鐘圖解步驟見 **`integrations/line-gas/SETUP.md`**）。
- 手機私人 LINE 收到公事時，**長按轉傳**給自己專屬的免費 LINE 官方帳號（支援文字、截圖與 **`#緊急`** 標記）。
- 支援管理小指令：**`/綁定 你的暗號`**（鎖定本人 ID）、**`/狀態`**（查詢待收數量）、**`/清空`**（立即銷毀暫存）。
- 回到 `MyCloudOffice` 會**每 45 秒及切回視窗時自動偵測**新訊息（**收 LINE** 按鈕與 **今日** 分頁會亮起紅色數字提醒）；按下 **收 LINE** 且確認寫入本機 / OneDrive 成功後，會自動刪除雲端暫存（**取後即焚**）。
- **雙向圖文傳送（電腦 → 手機 LINE）**：在 **萬用投遞箱**、**任務詳情**、**例會報告** 與 **設定** 皆提供 **傳到 LINE** 按鈕。支援純文字與 **`Ctrl+V` 貼電腦截圖**（自動壓縮並同步帶入投遞箱／任務截圖）；文字不寫入雲端試算表留痕，截圖則暫存於工作 Google Drive 約 **30 分鐘後自動撤銷權限並刪除**（LINE 免費方案每月提供 200 則主動推播額度）。

---

## 公司 OneDrive ＋ Claude Code Teams 雙向協作

使用 **Chrome 或 Edge**（透過 `https://` 或 `http://localhost` 開啟）連結公司筆電本機已同步的 OneDrive 資料夾後，系統會採 **冷熱分離架構** 自動維護以下結構（避免舊月份進度與最新狀態混淆）：

- **`state.json`**：網頁與 Claude Code 共用的唯一事實來源（**絕不包含 API Key 或 LINE 暗號**）。
- **`BOARD.md`**：給人眼與 AI 快速閱讀的**熱資料**任務總表（此刻最新進度）。
- **`AI_QUEUE.md`**：所有狀態為 `ai_working` 的交辦任務摘要清單，附上完整雙視角欄位與職場手冊。
- **`logs/YYYY-MM.md`**：按月自動分檔的**冷資料**原稿日誌（100% 保留原話，如同文檔 A），只在查歷史、寫日報、整理防呆清單或考核時翻閱。
- **`CLAUDE.md`**：寫給公司版 Claude Code 的 V2.6 協作說明書（連結資料夾時自動升級並保留 `## 自訂補充` 段落）。在 **設定 → 資料夾同步** 點 **交接指令**，即可一鍵複製提示詞給既有的 Claude Code 對話做無縫交接。
- **`inbox/` 與 `inbox/processed/`**：外部收件匣（支援 Power Automate 匯出的 `.json`、`.eml`、`.txt`、`.md`），匯入後會自動歸檔至 `inbox/processed/`。

---

## 快速啟動與線上版

- **GitHub Pages 線上版**：`https://justinlinzero.github.io/MyCloudOffice/`（不含任何工作資料，只是空白操作介面，改版後按 `F5` 即可升級）。
- **本機開發預覽**：在本專案資料夾執行 `python -m http.server 8765`，然後用 Chrome 或 Edge 前往 `http://localhost:8765`。
- **手機像 App 一樣使用**：用手機瀏覽器開啟後點選 **加入主畫面**，並支援流暢返回鍵導覽（先關大圖 → 再關彈窗 → 退回上一分頁 → 回到今日）。

---

## 檔案結構

- `index.html`、`styles.css`：主頁面、彈窗、響應式預設深色樣式與深／淺色一鍵切換（頂部 `☀` / `☾` 按鈕）及 `?` 新手 SOP 圖示。
- `manifest.json`、`icon.svg`、`sw.js`：PWA 設定與離線快取（`mycloudoffice-v2.6`）。
- `js/storage.js`：本機 `localStorage` 儲存、原稿日誌（`workLogs`）與日報產生器、示範資料、JSON 備份還原與 Markdown 脈絡打包。
- `js/ai.js`：雙引擎 AI 核心（預設免金鑰內建試玩引擎＋可選接上 Gemini API）。
- `js/folderSync.js`：File System Access API 本機資料夾雙向同步、`logs/YYYY-MM.md` 按月歸檔、`inbox/` 解析歸檔與 `CLAUDE.md` / `AI_QUEUE.md` / 交接指令產生器。
- `js/lineSync.js`：LINE GAS 雙向橋接（拉取、取後即焚確認、主動推播回手機）與圖片壓縮模組。
- `js/app.js`：介面控制器、拖曳派工、語音輸入、截圖貼上、Claude 協作與收 LINE 流程。
- `integrations/line-gas/Code.gs`、`integrations/line-gas/SETUP.md`：Google Apps Script 橋接腳本與 5 分鐘設定教學。

---

## 隱私與資安原則

- **敏感設定永不寫入資料夾**：Gemini API Key、`GAS 網址` 與 `專屬暗號` 僅保存在**你目前這個瀏覽器的本機**中，寫入 OneDrive `state.json` 時會強制剔除 `settings`。
- **公司資料 100% 留在公司環境**：切換為 **公司 Claude Code** 派工模式後，按 **交給 AI** 只會更新本機 `AI_QUEUE.md` 並複製指令，不會呼叫外部 AI API。
- **公私徹底分離**：公司電腦不裝 LINE；LINE 收件機器人只接收你本人主動轉傳的單則訊息，絕不讀取私人聊天室。
