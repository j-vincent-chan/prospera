-- Orbit, Investigator Overview: which grants each paper acknowledges
-- (owner's request, 2026-12-31).
--
-- One row per PubMed paper: the grant numbers the paper itself names as its
-- support, as PubMed prints them. It is what colours a grant on an
-- investigator's Overview: a grant takes the leading theme among the papers
-- that acknowledge it. Atlas's copy holds each paper's theme and each
-- grant's number, and nothing that ties one to the other.
--
--   grants   the paper's grant numbers, as PubMed prints them
--            ("R01 AI052116", "P30 DK063720"). Empty where the paper names
--            none: a row with no grants says the paper was read.
--
-- Public facts about public papers, and nothing about anyone's fit. Filled
-- by `npm run backfill-paper-grants`, which asks PubMed by paper number and
-- sends nothing else. Read only on the server, with the service role: no
-- signed-in account can read or change it directly.
--
-- The app works without this: until it is applied and filled, every grant
-- is drawn in one plain colour, as before.
--
-- Undo: DROP TABLE public.paper_grants;

CREATE TABLE IF NOT EXISTS public.paper_grants (
  pmid TEXT PRIMARY KEY CHECK (pmid ~ '^[0-9]{1,12}$'),
  grants TEXT[] NOT NULL DEFAULT '{}',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.paper_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paper_grants FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.paper_grants TO service_role;

SELECT public.beta_gate_apply();
