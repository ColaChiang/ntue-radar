# 後端與部署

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

## 管理者編輯留言
在 Vercel 專案 Settings → Environment Variables 的 Production 設定 `ADMIN_EDIT_TOKEN`。請自行產生 32 bytes 隨機密鑰（例如在本機執行 `python -c "import secrets; print(secrets.token_hex(32))"`），只存伺服器環境，勿放入 GitHub、前端或公開貼文。環境變數修改後重新部署。未設定有效密鑰時，管理功能拒絕所有請求，不影響公開匿名投稿。
網站底部「管理者編輯」輸入密鑰後，可在請益留言旁按「編輯」，修改文字、課名、教師及選填修課資訊，或切換輕鬆留言與推薦課程。編輯推薦課程時課名及教師必填，若不確定則保留輕鬆留言。改為輕鬆留言會清除 course_id、year、grade 及評分，但保留原 id、question_id、created_at、source_url、status。課程心得及請益頁使用同一筆 review，不會新增重複留言。管理模式僅在當前頁面記憶密鑰，重新整理或離開管理模式即清除。API 每次驗證 Bearer 密鑰及同來源，不依賴前端隱藏按鈕做權限控管。無需資料庫遷移。
