-- Orbit PR 9: the brief. One email to an investigator, every few weeks, with
-- up to three opportunities. Nothing here sends anything by itself: the brief
-- is off for every team until `teams.orbit_brief` is set to 'on' by hand, and
-- a person approves the first one to each investigator.
--
-- Both tables are server only: row-level security on, no policy, and access
-- withdrawn from `anon` and `authenticated`. `investigator_briefs.covered_ids`
-- can differ from what a strategist is shown, by an investigator's private
-- answers, so no signed-in user may read it.

ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS orbit_brief TEXT NOT NULL DEFAULT 'off';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teams_orbit_brief_check') THEN
    ALTER TABLE public.teams ADD CONSTRAINT teams_orbit_brief_check CHECK (orbit_brief IN ('off', 'on'));
  END IF;
END $$;

COMMENT ON COLUMN public.teams.orbit_brief IS
  'Whether the scheduled brief may send for this team. off (default) | on. Set by hand.';

CREATE TABLE IF NOT EXISTS public.investigator_brief_settings (
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  -- How often the investigator gets the brief. They choose; 'never' stops it.
  cadence TEXT NOT NULL DEFAULT 'four_weeks' CHECK (cadence IN ('four_weeks', 'twelve_weeks', 'never')),
  cadence_set_at TIMESTAMPTZ,
  -- A person approved this investigator's first brief, having seen it.
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  last_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, investigator_id)
);

CREATE TABLE IF NOT EXISTS public.investigator_briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  link_id UUID REFERENCES public.investigator_links (id) ON DELETE SET NULL,
  -- The opportunities this brief used up: what was in it, and what was left
  -- out of it because of a private answer. None of them goes in a later brief.
  covered_ids UUID[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  error TEXT,
  provider_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS investigator_briefs_person_idx
  ON public.investigator_briefs (team_id, investigator_id, created_at DESC);

ALTER TABLE public.investigator_brief_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investigator_briefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_brief_settings FROM anon, authenticated;
REVOKE ALL ON public.investigator_briefs FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
