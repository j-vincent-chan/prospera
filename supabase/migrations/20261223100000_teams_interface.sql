-- Orbit (plan PR 1): which interface a team sees.
--
-- Orbit is a redesigned interface built beside the current one, under /orbit.
-- This column is its switch. Every team starts on 'classic', and nothing
-- changes for a team until someone sets 'orbit_preview' on its row by hand:
--
--   UPDATE public.teams SET interface = 'orbit_preview' WHERE id = '<team id>';
--
-- 'orbit_preview' adds one link to /orbit in the current navigation and lets
-- the team's members open /orbit. The current screens stay as they are, and
-- both interfaces read and write the same records. Setting 'classic' again
-- removes the link and makes every /orbit address a 404 for that team.
--
-- The app reads the column the way it reads teams.fit_engine
-- (src/lib/orbit/interface.ts): a database without the column, or a value
-- outside the list, reads as 'classic'. So the code can be deployed before
-- this file is applied, and applying it changes nothing on screen.

ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS interface TEXT NOT NULL DEFAULT 'classic';

ALTER TABLE public.teams DROP CONSTRAINT IF EXISTS teams_interface_check;
ALTER TABLE public.teams
  ADD CONSTRAINT teams_interface_check CHECK (interface IN ('classic', 'orbit_preview'));

COMMENT ON COLUMN public.teams.interface IS
  'Which interface the team sees: classic (default) or orbit_preview, which adds the /orbit preview beside the classic screens. Read by src/lib/orbit/interface.ts; a missing column reads as classic.';

NOTIFY pgrst, 'reload schema';
