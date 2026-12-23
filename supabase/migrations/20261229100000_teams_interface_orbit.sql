-- Orbit (plan PR 11): let a team make Orbit its default interface.
--
-- teams.interface gains a third value:
--
--   'classic'        the current screens only (still the default for every team)
--   'orbit_preview'  the current screens, plus a link to the Orbit preview
--   'orbit'          Orbit is where the team lands; old addresses that Orbit
--                    can show lead to it, and the classic screens stay one
--                    click away for one release
--
-- Applying this file changes nothing on screen: no team's value changes. A
-- team is moved by hand, and moved back the same way:
--
--   UPDATE public.teams SET interface = 'orbit' WHERE id = '<team id>';
--   UPDATE public.teams SET interface = 'orbit_preview' WHERE id = '<team id>';
--
-- The app reads the column in src/lib/orbit/interface.ts. Until this file is
-- applied the database refuses the value 'orbit', and everything else works
-- as before.

ALTER TABLE public.teams DROP CONSTRAINT IF EXISTS teams_interface_check;
ALTER TABLE public.teams
  ADD CONSTRAINT teams_interface_check CHECK (interface IN ('classic', 'orbit_preview', 'orbit'));

COMMENT ON COLUMN public.teams.interface IS
  'Which interface the team sees: classic (default), orbit_preview (classic plus a link to the Orbit preview) or orbit (Orbit is the default and the classic screens stay available). Read by src/lib/orbit/interface.ts; a missing column reads as classic.';

NOTIFY pgrst, 'reload schema';
