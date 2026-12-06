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
