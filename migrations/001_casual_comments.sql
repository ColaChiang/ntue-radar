-- Allow a thread-only casual comment without creating a course.
-- Run once in Supabase SQL Editor. Safe to rerun; no rows are removed or rewritten.
BEGIN;
ALTER TABLE public.reviews ALTER COLUMN course_id DROP NOT NULL;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.reviews'::regclass
          AND conname = 'ck_reviews_course_or_question'
    ) THEN
        ALTER TABLE public.reviews ADD CONSTRAINT ck_reviews_course_or_question
            CHECK (course_id IS NOT NULL OR question_id IS NOT NULL);
    END IF;
END $$;
COMMIT;
