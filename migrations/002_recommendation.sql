-- Add an optional overall recommendation score (1-5).
-- Safe to rerun. Existing reviews retain NULL (not rated).
BEGIN;
ALTER TABLE public.reviews
    ADD COLUMN IF NOT EXISTS recommendation INTEGER;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.reviews'::regclass
          AND conname = 'ck_reviews_recommendation'
    ) THEN
        ALTER TABLE public.reviews ADD CONSTRAINT ck_reviews_recommendation
            CHECK (recommendation BETWEEN 1 AND 5);
    END IF;
END $$;
COMMIT;
