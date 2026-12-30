-- Orbit, My research: who wrote each paper (owner's request, 2026-12-30).
--
-- One row per PubMed paper: the authors as PubMed lists them, in order. It
-- is what "All co-authors" on an investigator's Connections is counted from,
-- so that people outside the communities Prospera holds are counted too.
-- Atlas's copy says how many authors a paper has and where the person
-- stands among them, and names no one else.
--
--   authors       family name and initials, as PubMed prints them ("Chen M"),
--                 in the paper's order. Left empty for a paper with more than
--                 200 authors: such a paper is never counted.
--   collectives   study groups listed as authors ("The Example Consortium").
--   author_count  how many people the paper lists, whatever was kept.
--
-- Public facts about public papers, and nothing about anyone's fit. Filled
-- by `npm run backfill-paper-authors`, which asks PubMed by paper number
-- and sends nothing else. Read only on the server, with the service role:
-- no signed-in account can read or change it directly.
--
-- The app works without this: until it is applied and filled, the page says
-- the author lists have not been read yet.
--
-- Undo: DROP TABLE public.paper_authors;

CREATE TABLE IF NOT EXISTS public.paper_authors (
  pmid TEXT PRIMARY KEY CHECK (pmid ~ '^[0-9]{1,12}$'),
  authors TEXT[] NOT NULL DEFAULT '{}',
  collectives TEXT[] NOT NULL DEFAULT '{}',
  author_count INTEGER NOT NULL DEFAULT 0 CHECK (author_count >= 0),
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.paper_authors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paper_authors FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.paper_authors TO service_role;

SELECT public.beta_gate_apply();
