# 後端與部署

> 正式上線版本已透過 `reply_edits_enabled()` 固定關閉公開編輯，不受 `ENABLE_REPLY_EDITS` 環境變數影響。下方各節的暫時編輯流程為歷史開發紀錄，非現行公開功能。匿名投稿仍由 `ENABLE_WRITES` 控制；新投稿時間由伺服器產生。關於NTUE+亦透過 `developer_note_edits_enabled()` 固定關閉，不受環境變數影響；隱藏編輯按鈕並拒絕 PUT 請求（HTTP 403），保留原有內容及圖片。

## 資料模型
courses：課名與老師（組合唯一）。
questions：請益標題、內文、時間、審核狀態。
reviews：課程 ID、選填 question_id、學期、原文、涼度、甜度、推薦程度（1–5 顆月亮）、成績區間、參考資料、審核狀態。
推薦課程留言是帶 question_id 與 course_id 的 review，課程頁及請益頁查詢同一筆資料。輕鬆留言只有 question_id，course_id 為 NULL，不會新增課程或心得，也不參與評分統計。GET /api/state 將其分開回傳在 comments。無資料的評分保留 NULL。
既有 Supabase 專案需先在 SQL Editor 執行 `migrations/001_casual_comments.sql`（只放寬 course_id 非空限制並加上資料完整性約束，保留所有資料；RLS 與權限不變）。SQLite 舊版資料庫亦需要遷移，空白本機資料庫可直接以新版建立。
推薦程度（五顆月亮）需要另執行 `migrations/002_recommendation.sql`。此欄位選填，既有心得維持 NULL，不自動評分；資料庫尚未更新時，舊心得仍可讀取、未填推薦程度的投稿仍可寫入。

## Supabase
建立 PostgreSQL 專案，在 Connect 取得 Transaction pooler（port 6543）連線字串，設定在伺服器環境變數 DATABASE_URL（使用 psycopg driver，SSL require）。不要把密碼放在 JS、GitHub 或公開環境。本機 SQLite 啟動時建立三張空表；Supabase 須先透過 SQL Editor 建立資料表，雲端啟動不執行 DDL。SQLAlchemy 使用 NullPool，Psycopg 使用 prepare_threshold=None，以支援 Transaction pooler。後續結構變更應改用 Alembic migrations。
本專案使用直接 SQL 連線，不需要前端 Supabase 金鑰。若使用 public schema，建立資料表後必須在 SQL Editor 啟用 RLS 並撤銷 anon/authenticated 權限，避免繞過 API：
```sql
alter table public.courses enable row level security;
alter table public.questions enable row level security;
alter table public.reviews enable row level security;
revoke all on public.courses, public.questions, public.reviews from anon, authenticated;
```
應在正式公開前完成上述設定；不應使用瀏覽器直接寫資料庫。
Vercel 從 GitHub 匯入 ntue-radar（FastAPI preset、根目錄 ./、預設 Build/Install/Output），設定 DATABASE_URL（Transaction pooler URI，附 sslmode=require）及 ENABLE_WRITES=0 後部署。開啟 /api/state 驗證三張資料表可讀取。連線密碼若含特殊字元須先 URL encode。Render 亦可使用相同 PostgreSQL 設定。初期匿名測試：將 Vercel Production 的 ENABLE_WRITES 改為 1 並重新部署。投稿預設寫入 published，不需登入或預審；如需先審核，設定 REQUIRE_MODERATION=1，核准後改為 published。現階段仍無限流、檢舉、一般使用者編輯刪除或完整管理後台；可先用 Supabase Table Editor 將不適當內容的 status 改成 hidden。正式推廣前應補齊防洗版及內容移除機制。
GET /api/state 目前一次讀取公開資料；資料量增加後改成分頁和 SQL 搜尋。正式上線前確認校徽及社團名稱的使用授權，並建立隱私政策與投稿規範。

## 暫時免登入編輯留言
目前依站長需求暫時開放公開留言編輯，不需要登入或密鑰。**任何訪客在開放期間都能修改已公開的請益留言**，請僅於整理資料期間使用。完成後設定 Vercel Production 的 `ENABLE_REPLY_EDITS=0` 並重新部署，即可同時隱藏按鈕及在伺服器拒絕編輯請求（HTTP 403）。建議正式公開網站前關閉。原本的 `ENABLE_WRITES` 投稿開關與同來源檢查仍適用。
每則請益留言旁的「編輯」可修改文字、課名、教師及選填修課資訊，或切換輕鬆留言與推薦課程。推薦課程／教師留言至少選一位教師，課名選填；有課名時僅選對應的一位教師。轉為輕鬆留言會清除課程連結與修課評分；保留原 id、question_id、created_at、source_url、status。請益與課程心得更新同一筆資料，不會新增重複留言。推薦課程留言只顯示上方課名及教師連結，不重複顯示底部心得連結。無須資料庫遷移。

## 教師心得與多位教師（課名選填）
執行 `migrations/003_teacher_only.sql` 後，請益的推薦課程／教師留言須有至少一位教師，課名選填。若有課名，沿用原課程連結並只選該課的授課教師；只有教師時，最多可選 20 位，寫入 reviews.teacher_names JSONB 陣列，course_id 為 NULL，不新增虛構課程、不帶課程評分及年份。每位教師的評價頁面皆顯示同一筆留言，原請益仍只有一則。編輯可在輕鬆留言、教師心得與課程心得間切換，保留原日期與來源。既有資料不自動改分類。未套用欄位前，舊資料仍可讀取，只有教師的新增或轉換會拒絕。SQLite 既有本機資料庫請執行 ALTER TABLE reviews ADD COLUMN teacher_names JSON; 新資料庫由模型自動建立。獨立課程心得表單仍須填課名。

## 暫時免登入編輯課程心得
同一個 `ENABLE_REPLY_EDITS` 開關也控制心得編輯。課程心得卡片與單篇心得頁均提供「編輯」。獨立心得可修改課名、教師、文字、年份、評分、成績與參考資料，原始 ID、投稿日期及公開狀態保留；若更改課程組合，僅移動原心得，不批次更名其他心得。來源網址未送出時保留，清空欄位才移除。由請益回覆收錄的課程／教師心得沿用原本留言編輯流程，可切換類型，原請益同步更新，來源與日期保留。兩個 PATCH 路由均受原有寫入與編輯開關限制。整理完成後設定 `ENABLE_REPLY_EDITS=0` 並重新部署即可同時禁止留言及心得編輯。開放期間任何訪客均可編輯已公開內容。不需資料庫遷移。

## 暫時免登入編輯請益文章
請益列表卡片及文章詳細頁均可按「編輯」修改原標題、內文（含原有來源文字）與發文日期時間（台灣時間）。PATCH /api/questions/{qid} 只更新公開文章的 title、content 及選填 created_at；日期必須包含時區，後端驗證並轉為 UTC ISO 8601，未變更日期時不送出該欄位，保留原始日期（含秒數與精度）。修改日期後列表依新日期排序。保留原始 ID、公開狀態以及所有留言與課程連結，不會建立新文章，不會修改留言日期。標題必填，最多 160 字；內文選填，最多 10000 字，沿用原發文驗證。同樣受 ENABLE_REPLY_EDITS、ENABLE_WRITES 及同來源檢查限制；設定 ENABLE_REPLY_EDITS=0 並重新部署即可同時關閉請益、留言及心得的編輯。開放期間任何訪客都能修改公開內容，不需資料庫遷移。


## 搜尋引擎索引（SEO）

- 正式路由：`/`、`/courses`、`/teachers`、`/developer-notes`、`/course/{id}`、`/teacher/{name}`、`/review/{id}`、`/question/{id}`。舊 `/#...` 網址仍由前端轉換。FastAPI 在靜態掛載前提供含公開內容的 HTML，前端沿用既有樣式和匿名投稿。初次 HTML 內含原本公開的 state 資料，避免再抓一次 API；直接輸入網址仍能正常使用。
- 每頁有獨立 title、description、canonical 和可爬取的連結。非首頁具有可見的麵包屑與 BreadcrumbList JSON-LD，前端切換路由時同步更新。返回連結與課程/教師導覽保留 SPA 行為並提供實際 href。關於NTUE+直接輸出目前資料庫文章（無資料時使用前端預設文字），允許索引且自動列入 sitemap；編輯仍關閉。`/sitemap.xml` 由公開資料自動產生，未公開、找不到的內容不會收錄。無效詳細頁回傳 404；資料庫暫時失敗回傳 503，預覽環境及 API 回傳 noindex。無須資料庫遷移。
- `SEO_INDEX_LEGACY` 預設為 `0`，以 2026-12-05（台灣時間）前日期、日期不明、Facebook 來源連結辨識可能的歷史轉載。相關詳細頁及含歷史全文的課程/討論頁回傳 `X-Robots-Tag: noindex, follow`，不放入 sitemap；列表仍可瀏覽並供搜尋引擎發現連結，列表摘要標記 `data-nosnippet`。這是保守啟發式辨識，不是逐篇授權稽核，也不等於封鎖公開內容或保證所有摘要文字不會被索引。確認歷史內容權利及隱私後，可在 Vercel Production 設定 `SEO_INDEX_LEGACY=1` 並重新部署。
- 若改用自訂網域，設定 `SEO_SITE_URL` 並同步 robots.txt 中的 Sitemap 網址與首頁原始 metadata。Google 不保證索引；請在 Search Console 提交 `/sitemap.xml` 並使用 URL Inspection 測試個別網址。
- 網站採匿名投稿，不捏造作者名稱；提供通用 WebPage JSON-LD，暫不宣稱符合 Google 論壇豐富搜尋結果的作者欄位要求。現階段 SSR 沿用完整公開 state，資料量顯著增加時應改為分頁及頁面查詢。
