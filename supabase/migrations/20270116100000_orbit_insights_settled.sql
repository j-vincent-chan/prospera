-- Orbit, Insights (step 4): what the team set aside, and what one person's
-- Briefing last showed them.
--
-- orbit_insights_set_aside, one row for each time someone answered "Not a
-- gap" or "Not pursuing". The whole team reads it, with who and when, and
-- anyone on the team can undo it (Decisions 7).
--   finding_key   the finding's stable name: "unasked:all", "asking:<slug>",
--                 or "notice:<id>" for a row in Ahead.
--   subject_kind, subject_id
--                 empty for the whole finding. Otherwise the person, notice
--                 or pair inside it that was set aside alone, by id.
--   reason        already in hand, not a priority now, or the record is
--                 wrong. Nothing is sent to Atlas for the last one.
--   note          optional. Never shown outside the team.
--   signature     what the finding rested on: digests of its ids, with their
--                 dates. The set-aside holds while the record still matches.
--   undone_at, undone_by
--                 set by Undo. A row is never deleted.
--
-- orbit_insights_seen, one row for each person, scope and day:
--   findings      the keys of the findings shown, each with a count and a
--                 digest. Nothing else. Private to that person. It is how
--                 the next visit can say what is new.
--
-- Neither table names a person except by id, and the note is the only free
-- text. Matching reads neither.
--
-- The app reads both tolerantly: on a database without them Insights works,
-- and offers no "Not a gap", "New" or "Changed". So the code can be deployed
-- before this is applied.
--
-- Undo: DROP TABLE public.orbit_insights_set_aside, public.orbit_insights_seen;

CREATE TABLE IF NOT EXISTS public.orbit_insights_set_aside (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  finding_key TEXT NOT NULL CHECK (char_length(finding_key) BETWEEN 1 AND 400),
  subject_kind TEXT CHECK (subject_kind IN ('person', 'notice', 'pair')),
  subject_id TEXT CHECK (char_length(subject_id) BETWEEN 1 AND 120),
  reason TEXT NOT NULL CHECK (reason IN ('in_hand', 'not_now', 'record_wrong')),
  note TEXT CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 300),
  signature TEXT NOT NULL CHECK (char_length(signature) BETWEEN 1 AND 200000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  undone_at TIMESTAMPTZ,
  undone_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  CONSTRAINT orbit_insights_set_aside_subject CHECK ((subject_kind IS NULL) = (subject_id IS NULL))
);

CREATE TABLE IF NOT EXISTS public.orbit_insights_seen (
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (char_length(scope) BETWEEN 1 AND 400),
  seen_on DATE NOT NULL,
  findings JSONB NOT NULL CHECK (jsonb_typeof(findings) = 'object'),
  PRIMARY KEY (team_id, user_id, scope, seen_on)
);

COMMENT ON TABLE public.orbit_insights_set_aside IS
  'Orbit, Insights: what someone on the team said is not a gap, with the reason. Read by the whole team. Not a decision about a match, which stays in fit_match_decisions.';
COMMENT ON TABLE public.orbit_insights_seen IS
  'Orbit, Insights: the findings one person''s Briefing showed on a day, as keys, counts and digests. Private to that person.';

CREATE INDEX IF NOT EXISTS orbit_insights_set_aside_team_idx
  ON public.orbit_insights_set_aside (team_id, created_at DESC);

ALTER TABLE public.orbit_insights_set_aside ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orbit_insights_seen ENABLE ROW LEVEL SECURITY;

-- Nothing for a visitor who is not signed in. What was set aside is never
-- edited or deleted: the one change a person can make is to undo it.
REVOKE ALL ON public.orbit_insights_set_aside, public.orbit_insights_seen FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.orbit_insights_set_aside TO authenticated;
GRANT UPDATE (undone_at, undone_by) ON public.orbit_insights_set_aside TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.orbit_insights_seen TO authenticated;
GRANT ALL ON public.orbit_insights_set_aside, public.orbit_insights_seen TO service_role;

-- The team reads what any of them set aside. A person writes under their own
-- name, and undoes under their own name.
DROP POLICY IF EXISTS orbit_insights_set_aside_team_select ON public.orbit_insights_set_aside;
CREATE POLICY orbit_insights_set_aside_team_select ON public.orbit_insights_set_aside
  FOR SELECT TO authenticated
  USING (public.is_team_member(team_id));

DROP POLICY IF EXISTS orbit_insights_set_aside_own_insert ON public.orbit_insights_set_aside;
CREATE POLICY orbit_insights_set_aside_own_insert ON public.orbit_insights_set_aside
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_team_member(team_id));

DROP POLICY IF EXISTS orbit_insights_set_aside_team_undo ON public.orbit_insights_set_aside;
CREATE POLICY orbit_insights_set_aside_team_undo ON public.orbit_insights_set_aside
  FOR UPDATE TO authenticated
  USING (public.is_team_member(team_id))
  WITH CHECK (undone_by = auth.uid() AND public.is_team_member(team_id));

DROP POLICY IF EXISTS orbit_insights_seen_own ON public.orbit_insights_seen;
CREATE POLICY orbit_insights_seen_own ON public.orbit_insights_seen
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.is_team_member(team_id))
  WITH CHECK (user_id = auth.uid() AND public.is_team_member(team_id));

-- Every new table joins the invite-only gate.
SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
