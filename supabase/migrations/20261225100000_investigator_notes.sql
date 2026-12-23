-- Orbit (plan PR 6): a team's own notes about one investigator.
--
-- Why a new table. A note about a person on a notice already has a place:
-- Outreach keeps it in outreach_activity, tied to the notice, and Orbit
-- writes those through the same action the Outreach board uses. A note about
-- the person in general ("prefers a call to a long email") had nowhere to
-- go. This table is that place.
--
--   team_id          whose note it is. A note is for one office only.
--   investigator_id  who it is about.
--   body             the note, in the strategist's own words.
--   author_id        who wrote it. Kept when the author's account is removed
--                    only as NULL, so the note itself stays.
--   deleted_at       set when the author removes the note. The row is kept,
--                    so removing can be undone, and no page lists it.
--
-- Who can read it. Members of the team that wrote it, and nobody else: not
-- another team, not the investigator, not a visitor who is not signed in.
-- Most tables in this database let every signed-in user read every row.
-- This one does not, on purpose.
--
-- Nothing here is shown to an investigator, sent in a message, or read by
-- matching.
--
-- The app reads this table tolerantly: on a database without it, a person's
-- page says notes are not set up, and adding one says this file needs
-- applying. So the code can be deployed before this is applied.

CREATE TABLE IF NOT EXISTS public.investigator_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  author_id UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

COMMENT ON TABLE public.investigator_notes IS
  'One team''s own notes about one investigator, in a strategist''s words. Read by members of that team only. Never shown to the investigator, never sent, never read by matching. A note tied to a notice lives in outreach_activity instead.';
COMMENT ON COLUMN public.investigator_notes.deleted_at IS
  'Set when the author removes the note. The row is kept so the removal can be undone; no page lists a removed note.';

-- A person's page reads one team's notes about one person, newest first.
CREATE INDEX IF NOT EXISTS investigator_notes_person_idx
  ON public.investigator_notes (team_id, investigator_id, created_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE public.investigator_notes ENABLE ROW LEVEL SECURITY;

-- Nothing for a visitor who is not signed in.
REVOKE ALL ON public.investigator_notes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.investigator_notes TO authenticated;
GRANT ALL ON public.investigator_notes TO service_role;

-- A team reads and writes its own rows. Writes go through the service-role
-- client in server actions, as every other team table's do; the policies are
-- what let a page read with the session client, and what keep another team
-- out.
DROP POLICY IF EXISTS investigator_notes_team_select ON public.investigator_notes;
CREATE POLICY investigator_notes_team_select ON public.investigator_notes
  FOR SELECT TO authenticated
  USING (public.is_team_member(team_id));

DROP POLICY IF EXISTS investigator_notes_team_write ON public.investigator_notes;
CREATE POLICY investigator_notes_team_write ON public.investigator_notes
  FOR ALL TO authenticated
  USING (public.is_team_member(team_id))
  WITH CHECK (public.is_team_member(team_id));

NOTIFY pgrst, 'reload schema';
