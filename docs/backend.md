# 後端與部署

## 資料模型
courses：課名與老師（組合唯一）。
questions：請益標題、內文、時間、審核狀態。
reviews：課程 ID、選填 question_id、學期、原文、涼度、甜度、成績區間、參考資料、審核狀態。
留言就是一筆帶 question_id 的 review，課程頁及請益頁查詢同一筆資料，無須複製文字。無資料的評分保留 NULL。

## Supabase
建立 PostgreSQL 專案，在 Connect 取得 Session pooler 連線字串，設定在伺服器環境變數 DATABASE_URL（使用 psycopg driver，SSL require）。不要把密碼放在 JS、GitHub 或公開環境。FastAPI 啟動時建立三張空表。後續結構變更應改用 Alembic migrations。
本專案使用直接 SQL 連線，不需要前端 Supabase 金鑰。若使用 public schema，建立資料表後必須在 SQL Editor 啟用 RLS 並撤銷 anon/authenticated 權限，避免繞過 API：
```sql
alter table public.courses enable row level security;
alter table public.questions enable row level security;
alter table public.reviews enable row level security;
revoke all on public.courses, public.questions, public.reviews from anon, authenticated;
```
應在正式公開前完成上述設定；不應使用瀏覽器直接寫資料庫。
Render 從 GitHub 建立 Python Web Service，設定 DATABASE_URL，保留 ENABLE_WRITES=0。公開投稿前先實作校園驗證、限流、檢舉、管理者審核與內容移除。雲端投稿寫入 pending，核准後改為 published；目前沒有管理後台，暫時可用 Supabase Table Editor。
GET /api/state 目前一次讀取公開資料；資料量增加後改成分頁和 SQL 搜尋。正式上線前確認校徽及社團名稱的使用授權，並建立隱私政策與投稿規範。
