-- Orbit, Today's morning brief (step 2 of 5): what one person keeps for
-- themselves about a notice.
--
-- Everything here is private to the person who wrote it. Nothing is sent,
-- nobody is notified, and no teammate sees it. The campus reply is not here:
-- that is the team's, in limited_submission_checks.
--
-- orbit_morning_records, one row for each person and notice:
--   note           their own note, and note_at when they last changed it.
--   remind_on      the day the notice comes back to Today.
--   remind_set_on  the day the reminder was set. The notice stays in Today
--                  that day, and is out from the next day until remind_on.
--
-- orbit_morning_actions, one row for each thing they mean to do:
--   done_at        when it was checked off; empty while it is open.
--   investigator_id, question
--                  both set for a private question about one person in range,
--                  both empty otherwise. One question for each person and
--                  notice at a time.
--   question_internal_due
--                  the internal deadline on file when the question was
--                  saved, so the page can say it has changed since. Empty
--                  when none was on file.
--   removed_at     set when the action is removed, so Undo can put it back.
--
-- The app reads both tables tolerantly: on a database without them the brief
-- has no notes, actions or reminders, and saving one says this file needs
-- applying. So the code can be deployed before this is applied.

CREATE TABLE IF NOT EXISTS public.orbit_morning_records (
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  note TEXT CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 2000),
  note_at TIMESTAMPTZ,
  remind_on DATE,
  remind_set_on DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id, opportunity_id),
  CONSTRAINT orbit_morning_records_reminder CHECK (
    (remind_on IS NULL AND remind_set_on IS NULL)
    OR (remind_on IS NOT NULL AND remind_set_on IS NOT NULL AND remind_on > remind_set_on))
);

CREATE TABLE IF NOT EXISTS public.orbit_morning_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 300),
  done_at TIMESTAMPTZ,
  investigator_id UUID REFERENCES public.investigators (id) ON DELETE CASCADE,
  question TEXT CHECK (question IS NULL OR char_length(question) BETWEEN 1 AND 2000),
  question_internal_due DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ,
  CONSTRAINT orbit_morning_actions_question
    CHECK ((investigator_id IS NULL) = (question IS NULL))
);

COMMENT ON TABLE public.orbit_morning_records IS
  'Orbit, Today: one person''s own note and reminder on one notice. Private to that person: never sent, and not shown to the team.';
COMMENT ON TABLE public.orbit_morning_actions IS
  'Orbit, Today: one person''s own actions on one notice, including private questions about a person in range. Private to that person: never sent, and not shown to the team.';

CREATE UNIQUE INDEX IF NOT EXISTS orbit_morning_actions_one_question_idx
  ON public.orbit_morning_actions (team_id, user_id, opportunity_id, investigator_id)
  WHERE investigator_id IS NOT NULL AND removed_at IS NULL;
CREATE INDEX IF NOT EXISTS orbit_morning_actions_person_idx
  ON public.orbit_morning_actions (team_id, user_id, opportunity_id)
  WHERE removed_at IS NULL;

ALTER TABLE public.orbit_morning_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orbit_morning_actions ENABLE ROW LEVEL SECURITY;

-- Nothing for a visitor who is not signed in.
REVOKE ALL ON public.orbit_morning_records, public.orbit_morning_actions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orbit_morning_records, public.orbit_morning_actions TO authenticated;
GRANT ALL ON public.orbit_morning_records, public.orbit_morning_actions TO service_role;

-- A person reads and writes their own rows, in a team they belong to.
DROP POLICY IF EXISTS orbit_morning_records_own ON public.orbit_morning_records;
CREATE POLICY orbit_morning_records_own ON public.orbit_morning_records
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.is_team_member(team_id))
  WITH CHECK (user_id = auth.uid() AND public.is_team_member(team_id));

DROP POLICY IF EXISTS orbit_morning_actions_own ON public.orbit_morning_actions;
CREATE POLICY orbit_morning_actions_own ON public.orbit_morning_actions
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.is_team_member(team_id))
  WITH CHECK (user_id = auth.uid() AND public.is_team_member(team_id));

-- Every new table joins the invite-only gate.
SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
