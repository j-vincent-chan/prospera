-- Orbit: a Prospera account that is also an investigator.
--
-- Most investigators have no account and open their pages from a personal
-- link (20261226100000_investigator_links.sql). A few people have both: they
-- work in research development and are in the directory as faculty. A row
-- here lets such an account open that person's own pages at /orbit/me, from
-- the sign-in it already has, with no link.
--
--   user_id          the account. One account is at most one investigator.
--   investigator_id  the person in the directory. At most one account each.
--   team_id          the office their answers go to. The pages open only while
--                    this is the account's current team and it is a member.
--
-- Those pages show and change what the person keeps private ("Not now", "Not
-- for me", reasons, directions). So a row is written by hand, for a person
-- whose identity is known: never from a name or an email that happens to
-- match, and no screen in the app writes one.
--
-- Who can read it. Nobody, through the API: row-level security is on, there
-- is no policy of its own, and every grant to the public roles is withdrawn.
-- Only the server reads it, in src/lib/orbit/links/account.ts.
--
-- The app reads it tolerantly: on a database without it nobody has the
-- Investigator view and nothing else changes. So the code can be deployed
-- before this is applied.
--
-- Undo: DROP TABLE public.investigator_accounts;

CREATE TABLE IF NOT EXISTS public.investigator_accounts (
  user_id UUID PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  investigator_id UUID NOT NULL UNIQUE REFERENCES public.investigators (id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.investigator_accounts IS
  'An account that is also an investigator in the directory, and so may open that person''s own pages at /orbit/me. Written by hand. Server only: no policy, no grant to anon or authenticated.';

ALTER TABLE public.investigator_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_accounts FROM PUBLIC, anon, authenticated;

SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
