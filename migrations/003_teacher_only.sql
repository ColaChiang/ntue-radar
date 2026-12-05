-- Add teacher-only recommendations, with multiple teachers per question reply.
-- Existing rows remain unchanged; no new exposed tables or permission changes.
BEGIN;
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS teacher_names jsonb;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.reviews'::regclass AND conname = 'ck_reviews_teacher_only'
  ) THEN
    ALTER TABLE public.reviews ADD CONSTRAINT ck_reviews_teacher_only
      CHECK (CASE WHEN teacher_names IS NULL THEN true
                  WHEN jsonb_typeof(teacher_names) <> 'array' THEN false
                  ELSE course_id IS NULL AND question_id IS NOT NULL
                       AND jsonb_array_length(teacher_names) BETWEEN 1 AND 20 END);
  END IF;
END $$;
COMMIT;
