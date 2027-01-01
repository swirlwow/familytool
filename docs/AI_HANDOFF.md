# 家庭工具 FAMILYTOOL｜跨 AI 協作與接續說明

最後內容更新：2026-11-03（Asia/Taipei）。本文件與原始碼一起版本控制，請以所在提交及遠端分支狀態為準。

## minimatch 定向修補（2026-11-03，已套回並獲授權發布）

隔離副本位於工作區上層 output/minimatch-isolation-20261103，由正式提交 a8aaeef 的 git archive 建立，不含環境憑證或正式資料。僅在隔離 package.json 定向 override @typescript-eslint/typescript-estree → minimatch 11.0.1，並產生對應 package-lock.json；本次已將已驗收的定向 override 與鎖定檔套回主專案，保留原有平台 libc 設定，未變更應用程式或 ESLint 規則。使用者已授權推送 GitHub 並正式部署；Google Drive 不同步，本機保留。

目前完整 audit 為 15 項 moderate（原 16），正式依賴仍無警告。39 檔／272 項測試、型別及正式建置通過；110 組 dot:true 路徑樣式比對與 TS parser smoke 通過。共同 185 個來源檔的 ESLint 診斷相同，仍有原先 1 error（useLedgerMonth.ts 的 react-hooks/refs）與 2 warnings；並非 lint 全通過。基準另含未提交的 insurance 型別檔，未加入隔離副本；比對排除絕對路徑和行尾差異造成的 byte fix offset。

剩餘 15 項來自 minimatch 3.1.5 及 ESLint／外掛相依鏈；上游仍要求舊主版本。新版不再以模組本身作為可呼叫函式且移除 makeRe，現有外掛仍使用兩者，直接全域 override 不安全。未降版、停用規則、隱藏 audit 或自行改 node_modules。minimatch 3 缺少公告所述 optimizationLevel>=2 的處理程式，但公告版本範圍仍涵蓋它；僅標示目前未確認觸發，不視為已修補。

證據在隔離目錄的 audit-candidate.json、baseline-eslint.json、candidate-eslint.json、lint-comparison.json、match-compatibility.json、global-override-incompatibility.json；完整結論見該目錄 REVIEW.md。主專案套回後 39 檔／272 項測試、型別與正式建置重新通過。保留原因及驗收詳見 docs/MINIMATCH_REVIEW.md。前版 a8aaeef 為回復基準；發布完成須核對本文件所在提交的 Vercel production READY 與正式 alias。後續等待上游外掛相容修補，不強制全域 override。

## 套件安全修補與本次發布

2026-11-03：Next.js 與 eslint-config-next 更新至 16.4.4，Vitest 4.1.12，間接依賴安全修補詳見 package-lock.json 及 RLS_HANDOFF.md。39 檔／272 項測試、型別與正式建置通過；本機正式模式未登入保護通過。正式依賴 audit 為 0；前次完整 audit 有開發用 minimatch 相依鏈的 16 項 moderate（本次定向修補後為 15 項），未強制跨大版本覆寫。無正式環境設定，未驗收登入後真實資料或 Google 同步。本次使用者已授權推送 GitHub 與正式部署；以前版 a21732f 作為回復基準。部署是否完成須核對本文件所在提交的 Vercel production READY 與 familytool.vercel.app alias，不以 Git 推送成功替代。正式驗收使用未登入 HTTP 與唯讀頁面，不修改正式資料或觸發 Google 同步。

## 本次已確認的發布修正

在已發布的 `2283930` 後，修正跨日行程溢位只在起始日提供入口的問題：被收進 `+N` 的跨日行程，現在於每個涵蓋日期都有入口，避免「全部」模式下後續日期看似漏行程。新增 `src/lib/calendar-overflow.ts` 與回歸測試。
桌面人物篩選移到月／週按鈕旁的多選下拉，省下一整排高度；手機仍使用原人物按鈕。沒有修改來源資料或 Google 同步規則。
本機驗證 39 個測試檔、272 項測試、型別及 diff 格式檢查通過；隔離假資料已確認跨日中間日期能開啟其他行程，頁面高度仍等於視窗高度。使用 `calendar_preview=overflow` 假資料案例會把範例日期映射到預覽當月，開啟即可確認，不需自行切至 9 月。使用者已確認預覽並授權推送部署；部署完成與否依本文件所在提交的 Vercel production READY 狀態及正式 alias 查核，不以推送成功代替部署驗收。

## 專案與版本入口

- GitHub：<https://github.com/swirlwow/familytool>
- 目前工作／發布分支：`ui/settings-visual-pilot-20260925`。
- 正式站：<https://familytool.vercel.app>；行事曆 `/calendar`。
- 本次跨日行程修正的前一個正式提交：`2283930ea39940470f40f716be46a0d3cdaf4b26`。
- main 已同步至正式版 16ca276 的程式碼，換機可從 main 開始。信用卡帳務及回饋、股票、便條紙已發布。279 項測試通過，正式登入後未驗收。後續請先核對 GitHub 和 Vercel，兩者可能不同步。
- 最新提交請用 `git log -1`、GitHub 分支頁與 Vercel deployment 的 commit SHA 核對，避免將文件內的歷史基準視為最新版本。
- Vercel 專案名稱 `familytool`，專案 ID `prj_xcywwhOe54iM2M80v5Sg6rNP6SJR`；請勿部署到獨立的值班休假專案。

## 工作原則

目前只有使用者一人使用產品。以現有流程與配色為基礎，避免未授權的大幅重構。
使用者已暫停 Google Drive 檔案同步；接續資料放在 GitHub 與本機。既有 Drive 檔案保留，不繼續更新。本次不將任何檔案上傳 Google Drive。
產品的 Google 行事曆同步仍正常保留，和 Drive 檔案保存是不同功能。
所有本機檔案保留，不自動清理。保險預覽、圖片及其他未完成改動可能仍在本機，不能整個工作目錄直接提交；保險缺的原始文件仍待補，未與其他業務資料串連。

## 開始或換電腦時

1. 經已授權 GitHub 帳號取得本儲存庫及上述分支，先讀根目錄 `AGENTS.md`。
2. 檢查 `git status --short`、`git branch --show-current`、`git log -1`、遠端提交與工作區差異。尚有修改先保留並比較，不要直接 reset 或覆蓋。
3. 乾淨分支可 `git pull --ff-only`；有衝突先比較內容，無法判斷再詢問使用者。
4. 準備依賴及自己的本機環境設定，執行測試，再繼續使用者指定工作。
5. GitHub 提供程式碼與說明，不包含正式資料庫內容、秘密設定或使用者的 Google 授權。取得程式碼不代表已取得線上資料。

## 環境與常用命令

Next.js 16、React 19、TypeScript、Supabase；Node.js >=22（Vercel 目前使用 24.x），依 `package-lock.json` 重建依賴。

```sh
npm ci
npm test
npx tsc --noEmit
npm run dev
```

正式啟動／建置：`npm run build`、`npm start`。部署前確認 Vercel 團隊、專案、環境與確切 commit。
本機 `.env.local` 由使用者安全設定；基本鍵名為 `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`NEXT_PUBLIC_WORKSPACE_ID`。Google 設定範本見 `config/google-calendar.env.example`；真實值只放未追蹤的本機設定或部署平台，勿貼到協作文件或提交。前端不可使用 service-role key。

## 不連正式資料的 UI 預覽

既有 Vite 工具說明見 `tools/ui-preview/README.md`。若該工作區已準備 Vite，可執行：

```sh
node node_modules/vite/bin/vite.js --config tools/ui-preview/vite.config.mjs
```

開啟 <http://127.0.0.1:4287/calendar?google_preview=connected>。Vite 是既有本機驗證工具，未列為正式 app 的直接依賴；乾淨環境若沒有 Vite，先比較原說明再以專用測試環境準備，勿為了預覽隨意更動正式依賴鎖定檔。
預覽用可重置假資料，測試行程主要在 2026 年 9 月；不得輸入私人資料。它不使用正式 Auth、資料庫或 Google，不能代替正式整合驗收。

## 本次行事曆功能與使用者決定

- 人物多選：家庭、爸媽、雅惠、昱元、子逸、英茵。符合任一選取人物就顯示，共同行程不重複。
- 再點人物取消；取消最後一人或點「全部」恢復全行程。選個人不自動加入「家庭」分類的行程。
- 桌面人物篩選在月／週按鈕旁的多選下拉選單，不另占一排；手機維持可橫向滑動的人物按鈕。僅外框標示，不放勾選，選取前後不變寬。
- 月／週與月份切換保留所選人物；新增行程預選這些人物；列印跟隨篩選並在標題註明人物。
- 手機無行程提示在分類按鈕右側同列；桌面提示位於人物下拉面板內，不額外增加月曆高度。
- 螢幕行程文字降低字重、略增字距；列印字重維持原樣。
- 同步、列印、新增按鈕統一高度、頂端對齊；同步下方只顯示 `YYYY/MM/DD HH:mm` 最後成功時間。錯誤與成功 toast、輔助閱讀提示仍保留。
- 同步仍由使用者手動操作，以家庭工具為準，同步所有月份與人物；只刪除家庭工具建立的 Google 行程。人物篩選只控制顯示與列印，不得用來縮小同步來源導致誤刪。
- 列印按鈕文字為「列印」。A4 橫向表格加高、減少下方留白，不隱藏長文字；事件多時紙張分頁仍需實際確認。
- 僅行事曆有桌面選單收合：半圓懸浮箭頭，選單收合不預留窄欄。其他頁面固定展開，手機維持既有導覽。
- 桌面月曆扣除實際上方位移，外層容器一起適應視窗；依月份使用 4／5／6 週，不留多餘空白週。每週顯示層數隨高度調整，其他行程由 `+N` 入口查看。

## 檔案地圖

| 範圍 | 檔案 |
|---|---|
| 月／週畫面、人物選取、列印、尺寸調整 | `src/app/calendar/page.tsx` |
| 人物篩選與取消邏輯／測試 | `src/lib/calendar-filter.ts`、`src/lib/calendar-filter.test.ts` |
| 行事曆與列印樣式 | `src/app/calendar/calendar-ui.css` |
| 左側選單顯示與行事曆限定收合 | `src/components/AppShell.tsx`、`src/app/family-harmony.css` |
| Google 同步按鈕與時間 | `src/components/google-calendar-sync-button.tsx` |
| 人物既有顏色 | `src/lib/calendar-colors.ts` |
| Google 同步後端 | `src/lib/google-calendar-*`、`src/app/api/google-calendar/` |

## 驗證與限制

目前本機已通過 39 個測試檔、272 項測試，`tsc --noEmit` 與 `git diff --check` 通過。新增測試涵蓋多人任一符合、共同行程不重複、獨立取消、清除人物條件。
隔離瀏覽器已確認手機按鈕選取前後同寬、多人同時選取、人物新增預選、行事曆桌面收合，以及 5 週與 6 週月份在 639px 高視窗沒有整頁垂直捲軸，其他行程仍有 `+N` 入口。
實體列印與實際 PDF 分頁尚未完整驗收，須以使用者瀏覽器與紙張縮放設定確認；不要把程式碼／DOM 檢查稱為實體列印已驗收。
本次不需資料庫 migration，未修改正式帳單、記帳、付款或 Google 行程。

## 發布與接續

歷史行事曆修正曾獲發布授權；本次套件修補與文件更新已獲使用者授權推送部署；後續新修改仍需依當次授權決定發布。
確認測試後，只提交任務相關檔案、以一般 push 推送目前分支。Vercel 必須從該確切提交建立 production，等待 READY 且正式 alias 指向該版本，再以唯讀操作驗證畫面。不要因預設 production 分支為 main 而擅自合併。
部署結果以 Vercel／GitHub 的提交與 deployment 記錄核對，本文件不硬寫自身提交 SHA。發布後若有問題，先比較前一版 `2283930`，只在使用者授權下回退。

可貼給其他 AI 的接續指令：

> 請接續 swirlwow/familytool 的 ui/settings-visual-pilot-20260925 分支。先讀 AGENTS.md 與 docs/AI_HANDOFF.md，核對遠端、本機及正式部署版本，保留未提交修改。Google Drive 同步暫停，本機保留。只處理我本次指定的內容，完成測試後說明差異與未驗證範圍；未經本次授權不要部署、改正式資料或覆蓋其他人的修改。

## 我的資料庫（2026-12-25）
/library 提供四個資料夾，首頁及生活工具有入口。Supabase life 已套用 library_entries（依 auth.uid() 限制，revision 避免覆蓋）。便條轉存只複製標題、內容和歸屬，附件留在原便條。收藏的分享圖片由 /api/library/cover 驗證公開位址後產生縮圖，無圖可手動上傳。每筆一個 1 MB 內圖片或 PDF。未擴充原有備份工具。284 測試與建置通過，隔離瀏覽器測試 390/1420，未使用正式帳號寫入驗收。本次 main 與發布分支同步，部署結果請查 Vercel 正式別名。

## 2026-12-25 跨年權益與帳務修正
Richart、Chill 2.0、CUBE、大戶等依個別期限管理，查詢頁自動檢查 30 日內到期項目，未核實的 momo 店外不延長。新增記帳、付款與結清在表單內防重試。life 已套用 bill_ledger_sync 與 personal_backup，未回填原資料。關聯帳單的付款改刪會同步狀態。個人資料備份 v4 含本人 library_entries 與 card_books，仍驗證 v2/v3。網址與封面跨資料夾保留。逐筆結清依 settlement_items，未分配款另列並抵淨額，不改歷史分配。290 測試、隔離 PostgreSQL、桌機和手機、建置與正式依賴 audit 通過。沒有以正式登入身分寫入或下載私人備份。發布後請核對 Vercel 與 GitHub main。

## 預收還款餘額

拆帳管理以原收款減已分配金額顯示預收餘額。正式庫已套用 settlement_credit_fifo。新增及補登截至當日的拆帳，由同一付款及收款組合依收款先後抵扣。自動分配僅能整筆撤銷。歷史關聯已單次補齊並核對淨額，請勿重跑。

驗證包含 293 項單元測試、隔離資料庫跨月與重送測試、手機及桌面模擬和正式建置。

## 雙向自動抵扣

正式庫已套用 mutual_offsets 並完成單次歷史配對。切勿重跑。新增拆帳依同一對付款人先用預收，再按支出日期與 ID 互抵。settlement_offsets 每段只記一次，雙邊均列入明細進度，現金收款及淨額不重複扣除。完整備份 v5 納入抵扣表，驗證相容 v2 至 v4。

通過 294 項測試、隔離資料庫及歷史配對回滾模擬、手機及桌面預覽與正式建置。

## 財務修正發布

正式庫已套用 reconcile_edits 並啟用每日雙向配對，原帳務核對相符。H8 保留文字編輯及交易內重新互抵，H9 依實際欠款路徑清償，M30 允許解除單筆預收，M31 撤銷後重新互抵。H2、H7 改進錯誤處理與重試。Next.js 16.5.3。

已通過 297 項測試、npm run test:finance-db 隔離測試、手機及桌面重試與解除提示、正式建置。推送 main 觸發部署，請依 Vercel 狀態確認。未在正式站建立測試收款，排程實際執行狀態待首次執行後核對。

## 五項優先功能發布

本次限側欄 WebP、依拆帳編號查詢跨月付款、記帳手機字級、唯讀還原預覽及到期提醒。前後 30 天依台灣日期計算。無資料庫遷移，沒有還原寫入或推播。原套件版本已通過 300 項測試、型別檢查、建置及 390 和 1400 寬度隔離預覽。推送 main 觸發正式部署，請依 Vercel 狀態確認。

## 到期提醒規則調整

未繳與待補資料的帳單不限天數，持續顯示到完成，沒有截止日的也會列出。本期免繳不列入。每張信用卡只提醒最新一期：信用卡管理依持卡人、卡名及月份判斷，帳單管理依範本判斷，且下一期須已填金額和截止日。回饋維持過期 30 天後隱藏。帳單管理與信用卡管理仍未互相連結，同一張卡可能兩邊各列一筆。記帳儀表板小字調整至 12px，並移除已無引用的 sidebar-garden-cat.png。無資料庫遷移。

## 避免資料出錯（L2、M26、M3、M4、M16、M12）

我的資料庫編輯視窗有未儲存內容時，關閉、取消或按 Esc 會先確認。便條紙增刪清單項目及儲存後不再重新載入整張便條。逐筆結清日期預設、投資表單的今天均採台灣日期。帳單付清日取關聯付款的最晚日期，修改付款日或金額會同步；只標記狀態的帳單可選實際繳款日，不可晚於今天。投資 CSV 先整份驗證，再由 import_investments_atomic 於單一交易寫入；此 API 目前沒有畫面入口。

需要 migration 20261226030000_payment_dates_and_atomic_import。先套用 migration，再合併部署；舊版程式可與新結構並存。migration 不修改既有資料。隔離測試：npm test、npm run test:finance-db。

## 帳單管理與信用卡管理連結

固定帳單（付款處理為「只標記已繳」）可指定對應信用卡，以持卡人加卡名對應 card_books，月份為帳單月份。一張卡只能連結一個固定帳單；在信用卡管理改卡名後需重新選擇。

- 讀取時才合併（src/lib/card-link.ts、GET /api/bills），不回寫 bill_instances，解除連結即恢復原值。截止日以信用卡管理為準，信用卡管理未填時用帳單管理的日期。應繳金額保留使用者填的預計繳款金額，未填才由信用卡帳單帶入。
- 狀態：實繳達本期應繳為「已全額繳清」，達預計金額且不低於最低應繳為「已繳款」，其餘有繳為「部分付款」。帳單已標記已繳但信用卡管理無實繳紀錄時，沿用帳單金額並提示尚未登記。
- 已連結帳單的「登記繳款」寫入 card_books，以 revision 及畫面所見的實繳合計防止覆蓋與重複。相同金額的預計繳款會轉為實繳。
- 到期提醒：已連結的卡只列信用卡一筆，任一邊已有下一期就不再提醒舊期。逾期但已達最低應繳者列入「已繳款，尚未全額繳清」。

需要 migration 20261226040000_link_bill_templates_to_cards，先套用再部署，只新增欄位、不修改既有資料。連結需在固定帳單逐一選擇，或經使用者同意後以資料更新設定。

## 五項畫面調整（2026-12-26）

- 行事曆的今天改在載入後以裝置日期標示。頁面為預先產生，渲染時讀取日期會停在建置日。
- 帳單、拆帳、待購清單讀取失敗時，以共用的 LoadErrorNotice 提示並可重試，金額顯示「—」。拆帳讀取失敗時不顯示還款操作。
- 輸入框內距與下拉箭頭統一在 feature-ui.css。設定 select 底色請用 background-color，用 background 簡寫會蓋掉箭頭。
- 手機記帳點整筆或鉛筆圖示即可編輯，編輯視窗可刪除，左右滑動仍保留。
- 首頁新增「最近要繳」與到期提醒入口，資料與到期提醒共用 src/app/reminders/load.ts。側邊選單自動展開目前頁面所在分類。

無資料庫遷移。以假資料在 390 及 1366 寬度檢查正式建置，未登入正式站驗收。

## CUBE 通路修正與權益異動提醒（2026-12-26）

- CUBE 依國泰官網 2027 上半年方案頁補上玩數位、樂饗購、趣旅行、集精選、台塑家及全支付通路。淘寶、Booking.com、Airbnb、IKEA 只算到 2026-12-31。
- 異動提醒使用台灣支付優惠站公開 API（CC BY 4.0，須標示出處）。GET /api/card-offers 只讀取 6 張卡的公開 JSON，不送出使用者資料。每台裝置每天檢查一次，開啟消費回饋查詢或到期提醒時觸發，沒有背景排程或推播。
- 只比對並提醒，不改 rewardRules.ts，也不動自訂規則。讀取失敗或格式不符時沿用現有規則，並顯示上次成功日期。「已核對」只記在該裝置。
- 比對基準為 src/app/cards/offerBaseline.json。依銀行公告更新 rewardRules.ts 後，以 Node.js 24 執行 `node tools/update-offer-baseline.mjs` 更新基準。
- API 已知缺漏：台新 Chill刷 2.0（2027/1/1–3/31）、好市多加油 3%，且未標明好市多海外旅遊加碼只到 2026 年底。請勿直接以 API 覆蓋規則。

無資料庫遷移。以假登入資料在 390 及 1366 寬度檢查正式建置，未登入正式站驗收。

## 發票匯入（2026-12-26）

- /ledger/invoices 由伺服器以 MCP（streamable HTTP）讀取發票存摺，端點與工具見 mdata-group/invoice-mcp。只讀取，沒有排程。開啟頁面或切回本期時自動查詢本期，其他期別按「讀取發票」才查詢。
- 金鑰只放在伺服器環境變數 INVOS_MCP_TOKEN（範本 config/invoice-import.env.example），最長 180 天到期。不可加 NEXT_PUBLIC_ 前綴，不可寫入 log。一把金鑰只對應一個發票存摺帳號。
- 寫入沿用 POST /api/ledger 及 validateSplits，拆帳與自動互抵規則和記帳頁相同。request_key 為 `invoice:期別:發票號碼`，由既有唯一索引防止同一張發票重複入帳；在記帳頁刪除後可重新匯入。
- 「可能已記過」只是提醒：同金額且日期相差 3 天內的支出（水、電、瓦斯 45 天，電信及同店家的帳單付款 20 天，須為同類服務，見 draft.ts 的 matchDays），不會自動略過。同店家相差 1 天內、金額差 10% 且 $200 以內也會提醒。發票品項列有點數折抵金額時，以「發票金額＋折抵」比對；該金額的正負號與欄位尚未由真實回傳確認。備註已有同一發票號碼時不看日期：金額相同（或差額等於點數折抵）直接視為已記過，金額不同則列出核對。在同一頁並列核對，按「是同一筆」時由 PATCH /api/invoices/recorded 把該筆既有帳目的 request_key 改成發票的鍵，並在備註後面加上「發票 號碼」（已有則不重複），不動金額、日期、拆帳或抵扣，之後就視為已處理；「取消對應」會清空該鍵並移除備註結尾的號碼。核對時可一併用發票品項更新 consumption_content：原本空白時預設帶入，已有內容時需自行勾選，帶入後可先編輯再儲存。同一次開啟頁面內取消對應會還原內容，重新讀取後則保留。直接匯入與核對的帳目備註格式相同，兩者都可取消對應。
- 官方文件只列出回傳內容，沒有 JSON 欄位名稱。發票層級的名稱已由實際回傳確認（parse.ts 註解），seller 與 items 內層、winning_status 的值仍待確認，認不得時頁面會列出名稱。src/lib/invoices/parse.ts 接受常見寫法，認不得時停止並只顯示欄位名稱，不會匯入部分資料。第一次使用真實金鑰時需核對日期、金額及中獎狀態。
- winning_status 的 `unchecked` 表示發票存摺尚未對獎，不代表沒中。同一發票號碼可能出現多列，合併後只記一次；日期或金額不同時不可匯入。收到的張數少於 total_count 時仍顯示已收到的發票，並標明短少張數。
- 清單預設列出每個品項的單價、數量與小計（InvoiceItems.tsx），折扣為負數。品項欄位名稱尚未由真實回傳確認：讀不到金額時頁面會列出欄位名稱，合計與總金額不同時會標示差額。
- 對獎由使用者按「對獎」才執行（GET /api/invoices/winning），號碼取自財政部 invoice.xml，115 年 7–8、9–10 月另內建於 prize.ts。號碼存在該瀏覽器的 localStorage，下次讀取同期直接標示，換裝置需再按一次。雲端發票專屬獎（POST /api/invoices/cloud-prizes）以 HTTP Range 在財政部已排序的 PDF 清冊中查找，見 cloud.ts；檔名、排序或頁面格式改變時會報錯，不會顯示沒中。
- 使用者條款 v1.5（2026-05-04）限個人及非商業用途，未禁止自行以程式連接，也未載明 MCP 費用。

無資料庫遷移。以假資料在 390 及 1366 寬度檢查正式建置，未使用真實金鑰或正式登入驗收。

## 更正已繳帳單金額（2026-12-27）

- 已繳帳單明細新增「金額登錯，更正金額」。帳單、付款記帳、分攤與互抵在同一次資料庫交易更正，狀態維持已繳。分攤依原比例帶入，可再修改。
- 已有還款紀錄、分多次付款或連結信用卡的帳單不可在此更正，畫面會說明原因或不顯示按鈕。
- PATCH /api/bills 對已繳帳單仍只接受備註；更正走 POST action=correct_paid，並比對畫面所見的原金額。

需要 migration 20261227010000_correct_paid_bill，先套用再部署，只新增函式、不修改既有資料。測試：npm test、npm run test:finance-db；畫面以假資料在 390 及 1366 寬度檢查，未登入正式站驗收。

## 表單防誤關與畫面修正（2027-01-01）

- 表單有未儲存內容時，點外面、Esc、✕ 及返回鍵都會先詢問；沒有修改則直接關閉。「取消」按鈕不詢問。新表單請用 AppModal 的 `value`／`busy`，或 src/hooks/useModalGuard.ts。
- 返回鍵由 src/lib/client/modal-history.ts 在表單開啟時加入一筆歷程。加入時必須保留 `window.history.state`，否則 Next.js 會在返回時重新載入頁面。
- daisyUI 的邊框寬度取自 `--border`，本專案將它用作顏色，因此核取方塊與開關的外框改在 family-theme.css 明確設定。
- 財務儀表板預設同時顯示支出與收入；只篩選一種類型時，只顯示該類型的合計。
- 信用卡管理與我的資料庫改用全站字型，並加深對比不足的按鈕與金額文字。

無資料庫遷移。測試：npm test、型別檢查、ESLint；以假資料在 360、390、768 及 1440 寬度檢查正式建置，未登入正式站驗收。使用者已看過預覽並同意上線（2027-01-01）。
