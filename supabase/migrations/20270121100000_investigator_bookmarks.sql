-- Orbit, Investigator view: bookmarks (owner's request and decision, 2026-12-30).
--
-- investigator_bookmarks
--   One row for one person on one funding opportunity they bookmarked to
--   pursue. Removing the bookmark removes the row.
--
-- A bookmark is NOT private. The person's own research development office
-- sees what they bookmarked, and the page says so wherever it is offered.
-- That is why it has a table of its own and is not a column of
-- investigator_notice_notes: that table stays private to the person, and no
-- strategist screen reads it. Its saved_at column is no longer written or
-- read; nothing was ever saved in it on the live database.
--
-- Server only: row-level security is on with no policy that lets anyone in,
-- and every grant to the public roles is withdrawn. The app decides who is
-- shown a row: the person, and the office they answer to.
--
-- The app reads it tolerantly: on a database without it, nothing is shown as
-- bookmarked and a press says it could not be saved.
--
-- Undo: DROP TABLE public.investigator_bookmarks;

CREATE TABLE IF NOT EXISTS public.investigator_bookmarks (
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (investigator_id, opportunity_id)
);

COMMENT ON TABLE public.investigator_bookmarks IS
  'Funding opportunities an investigator bookmarked to pursue. Seen by that person and by the research development office they answer to. Server only: no grant to anon or authenticated.';

-- Removing a notice removes the bookmarks on it.
CREATE INDEX IF NOT EXISTS investigator_bookmarks_notice_idx ON public.investigator_bookmarks (opportunity_id);

ALTER TABLE public.investigator_bookmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_bookmarks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.investigator_bookmarks TO service_role;

-- Every new table joins the invite-only gate.
SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
