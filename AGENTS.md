# FAMILYTOOL：AI 協作入口

開始前先讀 [docs/AI_HANDOFF.md](docs/AI_HANDOFF.md)，再檢查目前分支、工作區修改及 GitHub 最新提交。

- 最新已發布功能沿用 `ui/settings-visual-pilot-20260925` 分支；不要假設 `main` 與正式站相同。
- Google Drive 同步已由使用者暫停。除非使用者明確恢復，勿上傳 Drive、更新雲端說明或變更分享權限。這不會停用產品內的 Google 行事曆同步。
- 保留本機檔案與其他未提交修改；不要自行刪除、重設或混入不相關檔案。
- 修改限定於使用者授權範圍；先提供預覽時，不自動推送或部署。發布需使用者授權。
- 不把 `.env`、密鑰、登入狀態、授權 token、私人資料庫備份及保險原始文件提交 Git。
- 不為驗證功能修改正式帳單、付款、記帳或 Google 行程。以假資料及測試驗證；必要的真實操作另依使用者明確授權。
- 修改後執行必要測試、型別檢查與 `git diff --check`；UI 改動檢查實際畫面。說明未驗證的範圍，勿把隔離預覽當正式整合測試。
- 有多人／多個 AI 協作時先確認遠端與本機差異，避免覆蓋；推送使用一般 fast-forward，禁止未授權 force push。
- 完成時更新 Git 中的接續文件，明確記錄測試、剩餘事項及部署狀態；不在文件中保存秘密。

使用者當次明確指示優先於本文件。GitHub 私有儲存庫仍需透過使用者授權的帳號／連接工具讀取，不應為方便 AI 存取而改為公開。

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
