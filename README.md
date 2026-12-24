# FAMILYTOOL 家庭工具

跨 AI 接續請先讀 [AGENTS.md](AGENTS.md) 及 [協作與接續說明](docs/AI_HANDOFF.md)。

從另一台電腦接續開發，請使用 **main**。此分支已納入正式版 16ca276 的四頁更新。正式站：[家庭工具](https://familytool.vercel.app)。

## 換電腦開發

安裝 Git、Node.js 24.x，登入有儲存庫權限的 GitHub 帳號。首次執行：

~~~sh
git clone -b main https://github.com/swirlwow/familytool.git
cd familytool
npm ci
~~~

將 config/familytool.env.example 複製成專案根目錄的 .env.local，從有權限的 Vercel 專案取得對應設定，填妥後執行 `npm run dev`。連到正式資料庫時，修改會影響正式資料。測試請使用隔離環境。

已有 main 工作副本時，先保存本機變更，再執行 `git switch main` 和 `git pull --ff-only origin main`。換機前記得提交並推送希望接續的程式碼。私人帳單匯入檔和瀏覽器自訂回饋規則不隨 Git 同步。

Google Drive 檔案同步已暫停；產品內的 Google 行事曆同步保留。本機檔案不自動刪除，秘密設定與私人資料不提交 GitHub。

## 環境與執行

使用 Node.js 24.x 與 npm，依 package-lock.json 安裝，避免重新解析出不同版本。

```sh
npm ci
npm test
npx tsc --noEmit
npm run build
npm run dev
```

開發預設網址為 http://localhost:3000；正式模式使用 `npm run build` 後 `npm start`。
本機需安全準備 Supabase 環境設定，設定鍵名及 Google 同步範本見 [接續說明](docs/AI_HANDOFF.md)。缺少設定時只能驗收登入畫面與未登入保護，不能宣稱完成資料整合驗收。

## 安全與驗收

2026-11-03 套件修補在本機完成：Next.js／eslint-config-next 16.4.4、Vitest 4.1.12；其餘修補版本以鎖定檔為準。272 項測試、型別檢查與正式建置通過。正式依賴掃描為 0 項；定向修補後完整掃描仍有開發用 minimatch 相依鏈的 15 項 moderate 警告，不代表所有依賴零漏洞。
此修補於 2026-11-03 獲授權推送部署；前版為 a21732f，發布完成狀態請核對目前 Git 提交與 Vercel production READY／正式 alias。詳細限制見 [安全交接](RLS_HANDOFF.md)。

資料庫變更須比較現況與 migration；本機與正式部分版本編號不同，不可直接重跑。資料庫行為測試先使用獨立測試環境，不以正式資料進行寫入測試。

## 協作與發布

功能包含行事曆、帳單與記帳、投資、購物及記事。任務範圍與發布權限依當次使用者指示；不自行合併 main、強制推送或部署。協作前先讀根目錄 AGENTS.md 與 docs/AI_HANDOFF.md。

定向修補只涵蓋 TypeScript ESLint 的 minimatch 11.0.1；其餘外掛保留原因及驗收見 [minimatch 修補紀錄](docs/MINIMATCH_REVIEW.md)。
