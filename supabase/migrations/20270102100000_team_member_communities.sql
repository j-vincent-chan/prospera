-- Orbit: which communities each member of a team serves.
--
-- A research development strategist works with some communities and not
-- others. The owner asked (2026-12-24) that a person sees only the
-- communities they serve: the others are hidden from that person's picker,
-- lists and search, and what they see by default is their own communities
-- together. The owner and the team's admins choose them for each person, and
-- can add one back at any time.
--
-- One row says: this person, on this team, serves this community.
--
-- NO ROWS FOR A PERSON MEANS EVERY COMMUNITY. That is how everyone starts,
-- and it is how an admin puts someone back to seeing everything: clear the
-- list. A person can never be left with nothing to see. Where every
-- community on someone's list has since stopped being monitored, the app
-- shows them everything again (src/lib/orbit/served.ts).
--
-- This changes what a person is shown in Orbit. It is not a permission: the
-- records are the team's, and the classic screens are unchanged.
--
-- The app reads this table tolerantly: on a database without it everyone
-- sees every community, as before. So the code can be deployed before this
-- is applied.

CREATE TABLE IF NOT EXISTS public.team_member_communities (
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  community_id UUID NOT NULL REFERENCES public.pipeline_communities (id) ON DELETE CASCADE,
  set_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id, community_id)
);

COMMENT ON TABLE public.team_member_communities IS
  'Orbit: the communities a member of a team serves. That person sees only these in Orbit. No rows for a person means every community. Set by the team''s owner and admins.';

CREATE INDEX IF NOT EXISTS team_member_communities_community_idx
  ON public.team_member_communities (community_id);

ALTER TABLE public.team_member_communities ENABLE ROW LEVEL SECURITY;

-- Nothing for a visitor who is not signed in.
REVOKE ALL ON public.team_member_communities FROM PUBLIC, anon;
GRANT SELECT ON public.team_member_communities TO authenticated;
GRANT ALL ON public.team_member_communities TO service_role;

-- A member of the team can read the team's rows: a page reads its viewer's
-- own list with the session client, and the admin page reads everyone's.
-- Nobody writes with the session client. Changes go through a server action
-- that checks the person is an owner or an admin, and writes with the
-- service role.
DROP POLICY IF EXISTS team_member_communities_team_select ON public.team_member_communities;
CREATE POLICY team_member_communities_team_select ON public.team_member_communities
  FOR SELECT TO authenticated
  USING (public.is_team_member(team_id));

NOTIFY pgrst, 'reload schema';
