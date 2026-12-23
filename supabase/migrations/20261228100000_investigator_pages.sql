-- Orbit, plan PR 10: an investigator's Pursuits, Search and My research.
--
-- Three things:
--
--   1. `outreach_recipients.origin` gains 'investigator': the person found
--      the notice by searching from their own page and said they are
--      interested. It is the same row Outreach and Discover read, so the
--      office sees it where it sees every answer. Nothing existing changes:
--      'you' and 'suggested' stay as they are.
--
--   2. `investigator_private_answers.outside_work`: with a private "Not for
--      me", the person can say it is outside their work. Their own page then
--      shows others that rest on the same records of theirs later. They can
--      clear it. It is private, like the answer it sits on.
--
--   3. `investigator_directions`: where the person says they are headed.
--      Private unless they choose to share one. Not a taxonomy term, never
--      read by the matching engine, and not in `investigators.aspirations`
--      (which any signed-in user can read).
--
-- Server only: row-level security on, no policy, no grant to anon or
-- authenticated. Applied by a person, never by a script.

ALTER TABLE public.outreach_recipients
  DROP CONSTRAINT IF EXISTS outreach_recipients_origin_check;
ALTER TABLE public.outreach_recipients
  ADD CONSTRAINT outreach_recipients_origin_check
  CHECK (origin IN ('you', 'suggested', 'investigator'));

ALTER TABLE public.investigator_private_answers
  ADD COLUMN IF NOT EXISTS outside_work BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.investigator_private_answers.outside_work IS
  'The investigator said this one is outside their work. Used only to order their own page. Never shown to anyone else.';

CREATE TABLE IF NOT EXISTS public.investigator_directions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 160),
  shared BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

COMMENT ON TABLE public.investigator_directions IS
  'Where an investigator says they are headed, in their own words, written from their personal link. Private to them unless `shared`, which shows it to an office that gave them a link. Server only: no policy, no grant to anon or authenticated.';

CREATE INDEX IF NOT EXISTS investigator_directions_person_idx
  ON public.investigator_directions (investigator_id, created_at DESC);

ALTER TABLE public.investigator_directions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_directions FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
