# 國北選課沒地雷Plus+

國北教大學生與校友自主維護之非官方課程心得及請益平台。乾淨初始版本，沒有 Dcard、測試或示範資料。

## 本機執行（Windows PowerShell）
```powershell
git clone https://github.com/ColaChiang/ntue-radar.git
cd ntue-radar
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app:app --reload
```
開啟 http://127.0.0.1:8000；API 文件 http://127.0.0.1:8000/docs。
首次執行建立空白 SQLite 資料庫 radar.sqlite3，已加入 gitignore。

## 線上網站
https://ntue-one-for-all.vercel.app/

## 架構
frontend/index.html / frontend/style.css / frontend/app.js：前端（課程、教師、請益、展開心得）。
frontend/api.js：集中處理 HTTP 請求。
app.py：FastAPI、SQLAlchemy，支援本機 SQLite 與雲端 PostgreSQL。
frontend/assets/crest.webp：使用者提供的校徽縮圖。
docs/backend.md：Supabase、Vercel 與 Render 部署說明。
render.yaml：部署設定範本，公開寫入預設關閉。

## 資料庫更新
既有 Supabase 專案請執行 `migrations/001_casual_comments.sql`，開放不關聯課程的輕鬆留言。推薦課程回覆仍同步收錄為心得。另執行 `migrations/002_recommendation.sql` 啟用選填的五顆月亮推薦程度。

## 正式上線之前
雲端初始為唯讀。測試匿名投稿時，在 Vercel Production 環境設定 ENABLE_WRITES=1 並重新部署。投稿、請益及留言預設立即公開；不要求登入。可設 REQUIRE_MODERATION=1 改為先審核，或 ENABLE_WRITES=0 停止新投稿（均須重新部署）。目前尚未提供限流、檢舉、使用者編輯刪除及管理後台；公開推廣前應補齊適當防護、資料備份及內容移除流程。確認校徽與社團名稱授權。本專案不是校方官方服務。
