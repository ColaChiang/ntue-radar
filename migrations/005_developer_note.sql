CREATE TABLE IF NOT EXISTS public.developer_note (
 id integer PRIMARY KEY CHECK (id = 1),
 content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 25000),
 images jsonb NOT NULL DEFAULT '{}'::jsonb,
 updated_at text NOT NULL
);
ALTER TABLE public.developer_note ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.developer_note FROM anon, authenticated, PUBLIC;
