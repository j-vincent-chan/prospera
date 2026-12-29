-- Orbit: which accounts may open the Investigator view of anyone in the
-- directory, at /orbit/as.
--
-- A row lets one account, while it is an owner or admin of this team and
-- this is its current team, see the pages an investigator sees. It only
-- looks: nothing can be answered or changed from there, and what the person
-- keeps private ("Not now" and "Not for me" on what nobody sent them, their
-- reasons, directions they did not share) is not read
-- (src/lib/orbit/investigator/view-as.ts).
--
-- Being an admin is not enough by itself, so that the office decides person
-- by person. A row is written by hand, and no screen in the app writes one.
--
-- Who can read it. Nobody, through the API: row-level security is on, there
-- is no policy of its own, and every grant to the public roles is withdrawn.
--
-- The app reads it tolerantly: on a database without it nobody has this
-- view and nothing else changes. So the code can be deployed before this is
-- applied.
--
-- Undo: DROP TABLE public.investigator_viewers;

CREATE TABLE IF NOT EXISTS public.investigator_viewers (
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, team_id)
);

COMMENT ON TABLE public.investigator_viewers IS
  'An account that may look at any investigator''s own pages at /orbit/as, read only and without what the person keeps private. Written by hand. Server only: no policy, no grant to anon or authenticated.';

ALTER TABLE public.investigator_viewers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_viewers FROM PUBLIC, anon, authenticated;

SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
