# MyCloudOffice

**MyCloudOffice** 是一款公私分明、人機協作的個人雲端辦公室 PWA 網頁 App（目前為 **V2 本機資料夾同步 ＋ Claude Code 協作版**）。不需安裝 Node.js 或任何建置工具，網頁只是乾淨的操作面板，資料可全部留在公司本機同步的 **OneDrive 資料夾** 中。

---

## 核心功能（4 大分頁）

- **今日（首頁）**：檢視 **每日簡報**、使用 **萬用投遞箱**（貼文字、`Ctrl+V` 貼截圖、語音口述，或連結資料夾後點 **同步收件匣**），並一鍵 **核准 / 微調 / 略過** AI 提案卡。
- **看板（人機接力）**：5 欄狀態驅動設計（**待處理 → 交給 AI → 待我拍板 → 等對方回覆 → 已完成**）。可選擇由內建 / Gemini 自動處理，或寫入 **`AI_QUEUE.md`** 交給公司版 **Claude Code Teams** 處理。
- **報告（例會共編）**：一鍵彙整 **四段式報告**，支援直接編輯與快速潤飾（**濃縮重點**、**改得委婉**、**補上日期**），並內建 **複製純文字**、**複製給 AI** 與全螢幕 **提詞模式**。
- **設定**：頂部提供 **資料夾同步** 卡片管理 OneDrive 資料夾連線；下方可設定 **派工模式**（內建試玩 / Gemini 或公司 Claude Code）、管理 **AI 職場手冊（Playbook）**，以及進行 **JSON 備份還原** 與 **Markdown 總表匯出**。

---

## 公司 OneDrive ＋ Claude Code Teams 雙向協作

使用 **Chrome 或 Edge**（透過 `https://` 或 `http://localhost` 開啟）連結你公司筆電本機已同步的 OneDrive 資料夾後，系統會自動維護以下結構：

- **`state.json`**：網頁與 Claude Code 共用的唯一事實來源（**絕不包含 API Key**）。
- **`BOARD.md`**：給人眼快速閱讀的 Markdown 任務總表。
- **`AI_QUEUE.md`**：所有狀態為 `ai_working` 的交辦任務摘要清單，附上完整雙視角欄位與職場手冊。
- **`CLAUDE.md`**：寫給公司版 Claude Code 的協作說明書，打開資料夾就能直接讀懂格式與流程。
- **`inbox/` 與 `inbox/processed/`**：收件匣區，可搭配微軟 **Power Automate** 將標記的 Outlook 信件或 Teams 訊息匯出為 `.json`、`.eml`、`.txt` 或 `.md` 放入；處理完成後會自動歸檔至 `inbox/processed/`。

---

## 快速啟動方式

- **方式一（建議，支援資料夾直連）**：在本專案資料夾執行 `python -m http.server 8765`，然後用 Chrome 或 Edge 前往 `http://localhost:8765`。
- **方式二（離線快速試玩）**：直接雙擊開啟 `index.html` 即可試玩（資料保存於瀏覽器 `localStorage`；直連資料夾功能需透過 `http://localhost` 或 `https://` 啟用）。
- **手機像 App 一樣使用**：用手機瀏覽器開啟後點選 **加入主畫面**，並支援流暢返回鍵導覽（先關大圖 → 再關彈窗 → 退回上一分頁 → 回到今日）。

---

## 檔案結構

- `index.html`：主頁面與彈窗結構（4 大分頁、資料夾同步卡、雙視角任務卡、提詞模式、燈箱）。
- `styles.css`：淺色清爽響應式樣式（電腦 5 欄看板、手機底部導覽列、狀態徽章）。
- `manifest.json`、`icon.svg`、`sw.js`：PWA 設定與離線快取（`mycloudoffice-v2`）。
- `js/storage.js`：本機 `localStorage` 儲存、示範資料、JSON 備份還原與 Markdown 脈絡打包。
- `js/ai.js`：雙引擎 AI 核心（預設免金鑰內建試玩引擎＋可選接上 Gemini API）。
- `js/folderSync.js`：File System Access API 本機資料夾雙向同步、IndexedDB 句柄記憶、`inbox/` 解析歸檔與 `CLAUDE.md` / `AI_QUEUE.md` 產生器。
- `js/app.js`：介面控制器、拖曳派工、語音輸入、截圖貼上、Claude 協作模式與自動偵測外部更新。

---

## 隱私與資安原則

- **API Key 永不寫入資料夾**：若在設定填入 Gemini API Key，該金鑰僅保存在**你目前這個瀏覽器的本機**中，寫入 OneDrive `state.json` 時會強制剔除 `settings`。
- **公司資料 100% 留在公司環境**：切換為 **公司 Claude Code** 派工模式後，按 **交給 AI** 只會更新本機 `AI_QUEUE.md` 並複製指令，完全不會呼叫任何外部 AI API。
- **零侵入式公私分離**：公司電腦不需安裝私人 LINE；私人筆電僅負責維護空的網頁介面，不存放公司業務資料。
