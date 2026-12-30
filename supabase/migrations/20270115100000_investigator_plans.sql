-- What an investigator plans for themselves (Investigator view plan, step 8).
--
-- investigator_away_weeks
--   One row for each week the person says they are away, by its Monday. The
--   working days of that week are left out of every count on their own
--   pages, so every "start by" date moves earlier.
--
-- investigator_notice_notes
--   One row for one person on one notice.
--   saved_at        when they saved it to look at again. Null when not saved.
--   checks          their answers to the checks only they can settle, as
--                   {"room": "yes", "trial:required": "no"}. The key names
--                   the question as it was asked, so an answer never stands
--                   for a different question later.
--   bring_back_on   the day something they put off returns to their Today.
--                   No email is sent. Where a strategist had sent it, the
--                   page says the day will be shared, and the strategist's
--                   copy travels with the answer itself (outreach_recipients
--                   .reply_note). It is never read from here.
--
-- Both are private to the investigator. No strategist screen, export, email,
-- scheduled job or part of matching reads either table. One file names them,
-- src/lib/orbit/investigator/plan-store.ts, and a test keeps it so
-- (private-boundary.test.ts).
--
-- Server only: row-level security is on with no policy that lets anyone in,
-- and every grant to the public roles is withdrawn.
--
-- The app reads both tolerantly: on a database without them the new controls
-- are not shown, and nothing else changes. So the code can be deployed
-- before this is applied.
--
-- Undo: DROP TABLE public.investigator_away_weeks, public.investigator_notice_notes;

CREATE TABLE IF NOT EXISTS public.investigator_away_weeks (
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (investigator_id, week_start)
);

CREATE TABLE IF NOT EXISTS public.investigator_notice_notes (
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  saved_at TIMESTAMPTZ,
  checks JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(checks) = 'object' AND pg_column_size(checks) <= 2000),
  bring_back_on DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (investigator_id, opportunity_id)
);

COMMENT ON TABLE public.investigator_away_weeks IS
  'Weeks an investigator is away, by Monday. Private to that person: read only by their own pages. Server only: no grant to anon or authenticated.';
COMMENT ON TABLE public.investigator_notice_notes IS
  'What an investigator keeps for themselves about a notice: saved, their answers to the checks, the day to bring it back. Private to that person: read only by their own pages. Server only: no grant to anon or authenticated.';

-- Removing a notice removes the notes on it.
CREATE INDEX IF NOT EXISTS investigator_notice_notes_notice_idx ON public.investigator_notice_notes (opportunity_id);

ALTER TABLE public.investigator_away_weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investigator_notice_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_away_weeks, public.investigator_notice_notes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.investigator_away_weeks, public.investigator_notice_notes TO service_role;

-- Every new table joins the invite-only gate.
SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
