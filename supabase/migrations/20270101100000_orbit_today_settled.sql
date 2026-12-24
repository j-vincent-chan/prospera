-- Orbit, Today: what a person settled, kept for thirty days.
--
-- On Today a row that has been dealt with becomes one line in its place,
-- "Settled", with Undo. Until now that line lived only in the browser: it
-- was gone on the next visit, and with it the way back. The owner asked
-- (2026-12-24) for a Settled tab that keeps those lines for thirty days.
--
-- This table is that list, one row for each line, and nothing else. It is
-- not the record of the decision: the decision, the stage or the campus
-- answer is still written where it always was, by the same actions. A row
-- here holds the sentence the person was shown and what Undo would need.
--
--   row_id         Today's own name for the row that was settled
--                  ("write:<recipient>", "whom:<notice>", or a notice id
--                  inside the New row). Not a key into any table.
--   opportunity_id the notice the line is about, where it has one.
--   notice_title   the notice's title when the line was written, so the
--                  line still reads once the notice has closed.
--   line           the sentence as it was shown: "Shortlisted Maya Chen
--                  for Immune tolerance in type 1 diabetes."
--   undo           what Undo needs: which change it was and the stamp the
--                  record carried when it was made. NULL where there is no
--                  way back (a message that was sent). The Undo actions
--                  check the stamp again and refuse if the record has moved
--                  on; then this is set to NULL so the line stops offering.
--   undone_at      set when the change was undone. The line then leaves the
--                  list.
--
-- A person sees only their own lines. The app reads the last thirty days
-- (src/lib/orbit/today-settled.ts); older rows stay until someone clears
-- them, and nothing reads them.
--
-- The app reads this table tolerantly: on a database without it the Settled
-- tab is empty and settling a row works as before. So the code can be
-- deployed before this is applied.

CREATE TABLE IF NOT EXISTS public.orbit_today_settled (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  row_id TEXT NOT NULL CHECK (char_length(row_id) BETWEEN 1 AND 120),
  opportunity_id UUID REFERENCES public.funding_opportunities (id) ON DELETE SET NULL,
  notice_title TEXT CHECK (notice_title IS NULL OR char_length(notice_title) <= 500),
  line TEXT NOT NULL CHECK (char_length(line) BETWEEN 1 AND 600),
  undo JSONB,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  undone_at TIMESTAMPTZ
);

COMMENT ON TABLE public.orbit_today_settled IS
  'Orbit, Today: one row for each line a person settled, kept so the Settled tab can list the last thirty days with Undo. Not the record of the decision itself, which stays where it always was.';
COMMENT ON COLUMN public.orbit_today_settled.undo IS
  'What Undo needs: which change it was and the stamp the record carried. NULL where there is no way back, or once an Undo was refused because the record had moved on.';

CREATE INDEX IF NOT EXISTS orbit_today_settled_person_idx
  ON public.orbit_today_settled (team_id, user_id, settled_at DESC);

ALTER TABLE public.orbit_today_settled ENABLE ROW LEVEL SECURITY;

-- Nothing for a visitor who is not signed in.
REVOKE ALL ON public.orbit_today_settled FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orbit_today_settled TO authenticated;
GRANT ALL ON public.orbit_today_settled TO service_role;

-- A person reads and writes their own lines, in a team they belong to.
DROP POLICY IF EXISTS orbit_today_settled_own_select ON public.orbit_today_settled;
CREATE POLICY orbit_today_settled_own_select ON public.orbit_today_settled
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.is_team_member(team_id));

DROP POLICY IF EXISTS orbit_today_settled_own_write ON public.orbit_today_settled;
CREATE POLICY orbit_today_settled_own_write ON public.orbit_today_settled
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.is_team_member(team_id))
  WITH CHECK (user_id = auth.uid() AND public.is_team_member(team_id));

NOTIFY pgrst, 'reload schema';
