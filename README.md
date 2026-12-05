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

## 正式上線之前
本機可測試投稿；雲端預設唯讀。請先設定資料庫安全、認證、審核、限流、檢舉、內容移除及備份。確認校徽與社團名稱授權。本專案不是校方官方服務。
