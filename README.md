# 國北選課沒地雷Plus+

做個興趣，資料夠了再發布到google上

## 匯入留言順序

資料庫 `reviews.reply_order` 為可選的正整數，用於依原討論串順序顯示匯入的留言；未指定時維持原本時間排序，指定順序的留言之後再顯示一般留言。原始發文時間不需要修改。獨立課程心得不設定此欄位。

現有 Supabase 資料庫如尚未新增此欄位，可於 SQL Editor 執行一次（已存在則略過）：

```sql
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS reply_order integer
    CONSTRAINT ck_reviews_reply_order
    CHECK (reply_order IS NULL OR (reply_order>0 AND question_id IS NOT NULL));
```

舊資料庫尚未更新時，API 仍可讀取既有資料並以時間排序；新建本機資料庫包含此欄位。

## 獨立教師心得

分享心得時課名可留白；未指定課名時至少填寫一位教師。獨立教師心得使用 `course_id = NULL`、`question_id = NULL`、`teacher_names` 保存，與請益中的未指定課程教師心得一起顯示在教師索引。不會計成一門課程。獨立心得原有修課資訊、評分及參考網址仍保留。

部署前，現有 Supabase 資料庫需要更新檢查條件（新資料庫已由模型包含相應條件）：

```sql
-- Permit independent teacher-only reviews. Existing review rows and privileges are preserved.
BEGIN;
ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS ck_reviews_course_or_question;
ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS ck_reviews_teacher_only;
ALTER TABLE public.reviews ADD CONSTRAINT ck_reviews_course_or_question
  CHECK (course_id IS NOT NULL OR question_id IS NOT NULL OR teacher_names IS NOT NULL);
ALTER TABLE public.reviews ADD CONSTRAINT ck_reviews_teacher_only
  CHECK (CASE WHEN teacher_names IS NULL THEN true
              WHEN jsonb_typeof(teacher_names) <> 'array' THEN false
              ELSE course_id IS NULL AND jsonb_array_length(teacher_names) BETWEEN 1 AND 20 END);
COMMIT;
```

## 多組課程／教師心得

每則心得仍只使用一筆 reviews 資料及同一個留言 ID。第一組課程／教師與評分沿用既有欄位，其他組存入 `additional_targets` JSON 陣列；每組各自有課程 ID 或教師姓名，以及選填的修課資訊。前端依組別收錄並呈現，請益中的留言只顯示一次。API 將檢查組數、教師、重複課程與評分，最多 20 組。舊有單組資料不需轉換。

既有 Supabase 資料庫部署前執行：

```sql
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS additional_targets jsonb;
ALTER TABLE public.reviews ADD CONSTRAINT ck_reviews_additional_targets CHECK (
  CASE WHEN additional_targets IS NULL THEN true
       WHEN jsonb_typeof(additional_targets) <> 'array' THEN false
       ELSE (course_id IS NOT NULL OR teacher_names IS NOT NULL)
            AND jsonb_array_length(additional_targets) BETWEEN 1 AND 19 END
);
```

## 開發者小記

執行 `migrations/005_developer_note.sql` 後，沿用既有 `ENABLE_REPLY_EDITS` 與 `ENABLE_WRITES` 開關。兩者皆啟用時，任何訪客可直接修改開發者小記、預覽及插入圖片，不需密碼。整理完成後，請將 Vercel 的 `ENABLE_REPLY_EDITS` 設為 `0` 並重新部署，即可關閉所有文章編輯（包含小記），同時保留匿名投稿設定。文章與上傳圖片儲存在資料庫，原始三張圖片則由網站自身提供。
