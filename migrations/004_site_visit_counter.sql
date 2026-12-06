CREATE TABLE IF NOT EXISTS public.site_stats (
    id integer PRIMARY KEY CHECK (id = 1),
    views bigint NOT NULL DEFAULT 0 CHECK (views >= 0)
);
ALTER TABLE public.site_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_stats FROM PUBLIC, anon, authenticated;
INSERT INTO public.site_stats (id, views) VALUES (1, 0) ON CONFLICT (id) DO NOTHING;
