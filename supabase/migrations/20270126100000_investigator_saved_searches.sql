-- Orbit, Investigator view: saved searches (owner's request, 2026-12-31).
--
-- investigator_saved_searches
--   One row for one search an investigator asked Prospera to keep: the
--   words they typed on Opportunities, and whether they want an email when
--   a new funding notice answers them. Removing the search removes the row.
--
-- A saved search is PRIVATE to the person. No strategist screen, export or
-- matching step reads it. The only other reader is the scheduled alert job
-- (/api/cron/orbit-search-alerts), which runs each search over the notices
-- that arrived since `notified_through` and writes to the person alone.
-- That job sends nothing until ORBIT_SEARCH_ALERTS=1 is set by hand.
--
-- Server only: row-level security is on with no policy that lets anyone in,
-- and every grant to the public roles is withdrawn.
--
-- The app reads it tolerantly: on a database without it, nothing is offered
-- to save and the alert job finds nothing to do.
--
-- Undo: DROP TABLE public.investigator_saved_searches;

CREATE TABLE IF NOT EXISTS public.investigator_saved_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  query TEXT NOT NULL CHECK (char_length(query) BETWEEN 1 AND 200),
  email_alerts BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Notices that arrived after this moment have not been looked at for this search yet.
  notified_through TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_emailed_at TIMESTAMPTZ
);

COMMENT ON TABLE public.investigator_saved_searches IS
  'Searches an investigator asked Prospera to keep, and whether to email them new matches. Private to that person. Server only: no grant to anon or authenticated.';

-- The same words are kept once for a person.
CREATE UNIQUE INDEX IF NOT EXISTS investigator_saved_searches_once_idx ON public.investigator_saved_searches (investigator_id, lower(query));
-- The alert job reads only those that ask for email.
CREATE INDEX IF NOT EXISTS investigator_saved_searches_alerts_idx ON public.investigator_saved_searches (notified_through) WHERE email_alerts;

ALTER TABLE public.investigator_saved_searches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_saved_searches FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.investigator_saved_searches TO service_role;

-- Every new table joins the invite-only gate.
SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
