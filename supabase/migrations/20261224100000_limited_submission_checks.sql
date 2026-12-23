-- Orbit (plan PR 3): what a team has heard from the campus Limited
-- Submission Program about one notice.
--
-- The campus program, not this office, runs the selection for a limited
-- submission and sets the internal deadline. Prospera asks and records, and
-- never proposes a date (decision S4).
--
-- Why a new table. limited_submission_overlays already holds the campus
-- process for a notice, but only a curator can publish an overlay and it
-- needs a date. A strategist who has asked the program and is waiting, or
-- was told the deadline has passed or that no selection is planned, has
-- nowhere to put that. This table is that place: one row for each team and
-- notice.
--
--   state         asked        the program was asked, nothing heard yet
--                 known        the program gave an internal deadline
--                              (reported_due)
--                 passed       the program said its deadline has passed
--                 none         the program said it plans no selection
--                 not_limited  a person read the notice and it is not a
--                              limited submission. Recorded when Orbit found
--                              a sentence that looked like a limit and a
--                              person dismissed it.
--   reported_due  the internal deadline the program gave. Set for 'known',
--                 empty otherwise.
--   note          anything else the program said, in the strategist's words.
--   updated_by    who recorded it last.
--
-- No row means nothing is recorded: the program has not been asked.
--
-- A published overlay always wins. Where one exists for the notice, the app
-- shows the overlay's date and ignores this row's (src/lib/orbit/
-- opportunity/campus.ts). A date recorded here never becomes an overlay by
-- itself.
--
-- The app reads this table tolerantly: on a database without it, the page
-- shows the campus process as not asked, and recording an answer says this
-- file needs applying. So the code can be deployed before this is applied.

CREATE TABLE IF NOT EXISTS public.limited_submission_checks (
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('asked', 'known', 'passed', 'none', 'not_limited')),
  reported_due DATE,
  note TEXT,
  updated_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, opportunity_id),
  CONSTRAINT limited_submission_checks_due CHECK ((state = 'known') = (reported_due IS NOT NULL))
);

COMMENT ON TABLE public.limited_submission_checks IS
  'What one team has heard from the campus Limited Submission Program about one notice: asked, a deadline it gave, passed, no selection planned, or not a limited submission. A published limited_submission_overlays row for the notice always wins over this one.';
COMMENT ON COLUMN public.limited_submission_checks.state IS
  'asked | known | passed | none | not_limited. No row means the program has not been asked.';
COMMENT ON COLUMN public.limited_submission_checks.reported_due IS
  'The internal deadline the campus program gave. Set when state is known, NULL otherwise. Prospera never proposes this date.';

CREATE INDEX IF NOT EXISTS limited_submission_checks_opportunity_idx
  ON public.limited_submission_checks (opportunity_id);

ALTER TABLE public.limited_submission_checks ENABLE ROW LEVEL SECURITY;

-- Nothing for a visitor who is not signed in.
REVOKE ALL ON public.limited_submission_checks FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.limited_submission_checks TO authenticated;
GRANT ALL ON public.limited_submission_checks TO service_role;

-- A team reads and writes its own rows. Writes go through the service-role
-- client in server actions, as every other team table's do; the policies are
-- what let a page read with the session client.
DROP POLICY IF EXISTS limited_submission_checks_team_select ON public.limited_submission_checks;
CREATE POLICY limited_submission_checks_team_select ON public.limited_submission_checks
  FOR SELECT TO authenticated
  USING (public.is_team_member(team_id));

DROP POLICY IF EXISTS limited_submission_checks_team_write ON public.limited_submission_checks;
CREATE POLICY limited_submission_checks_team_write ON public.limited_submission_checks
  FOR ALL TO authenticated
  USING (public.is_team_member(team_id))
  WITH CHECK (public.is_team_member(team_id));

NOTIFY pgrst, 'reload schema';
