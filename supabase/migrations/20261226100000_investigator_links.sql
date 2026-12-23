-- Orbit (plan PR 8): personal links for investigators, and their own answers.
--
-- An investigator has no Prospera account. A strategist makes a personal
-- link for one investigator and sends it to them. The link opens that
-- person's own page at /i/<token> and nothing else.
--
-- investigator_links
--   token_hash       SHA-256 of the token, in hex. The token itself is shown
--                    once to the strategist who made the link and is stored
--                    nowhere. A copy of this table opens nobody's page.
--   investigator_id  whose page the link opens. Every read and write behind
--                    the link takes the person from this row, never from
--                    the request.
--   team_id          the office that made it. An answer the person chooses
--                    to share goes to this office.
--   expires_at       sixty days after it was made. Nothing extends it.
--   revoked_at       set when a strategist withdraws the link, or when the
--                    person who opened it says "This isn't me".
--
-- investigator_private_answers
--   One row for one investigator on one notice that nobody wrote to them
--   about: what they said to themselves about it.
--   answer           'interested', 'not_now' or 'not_for_me'.
--   reason           their own words, optional, only with the last two.
--
--   "Not now" and "Not for me", and any reason, are private to the
--   investigator. No strategist screen, export, activity row, notification
--   or log reads them. "Interested" is the one answer the person is told
--   will be shared: the office that made their link can see that they are
--   interested, and nothing else from this table.
--
--   An answer to a message a strategist sent does not live here. It goes
--   where answers to messages already go (outreach_message_recipients and
--   outreach_recipients), because the sender is told.
--
-- Who can read these tables. Nobody, through the API: row-level security is
-- on, there is no policy, and every grant to the public roles is withdrawn.
-- Only the server reads them, with the service role, in two modules
-- (src/lib/orbit/links and src/lib/orbit/investigator). A test fails if any
-- other file names either table.
--
-- The app reads both tolerantly: on a database without them a person's page
-- says personal links are not set up, and /i/<token> shows the same page as
-- for a link that is not valid. So the code can be deployed before this is
-- applied.

CREATE TABLE IF NOT EXISTS public.investigator_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

COMMENT ON TABLE public.investigator_links IS
  'A personal link that opens one investigator''s own page at /i/<token>. Holds the SHA-256 of the token, never the token. Server only: no policy, no grant to anon or authenticated.';
COMMENT ON COLUMN public.investigator_links.revoked_at IS
  'Set when a strategist withdraws the link, or when the person who opened it says it is not theirs. A withdrawn link shows the same page as one that never existed.';

-- A person's page lists one team's links for one person, newest first.
CREATE INDEX IF NOT EXISTS investigator_links_person_idx
  ON public.investigator_links (team_id, investigator_id, created_at DESC);

ALTER TABLE public.investigator_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_links FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.investigator_private_answers (
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  answer TEXT NOT NULL CHECK (answer IN ('interested', 'not_now', 'not_for_me')),
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 500),
  answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (investigator_id, opportunity_id)
);

COMMENT ON TABLE public.investigator_private_answers IS
  'What an investigator answered, through their personal link, about a notice nobody wrote to them about. Private to them, except that ''interested'' is shown to the office that made their link. Server only: no policy, no grant to anon or authenticated.';
COMMENT ON COLUMN public.investigator_private_answers.reason IS
  'The investigator''s own words. Never shown to anyone else, never logged, never sent.';

ALTER TABLE public.investigator_private_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_private_answers FROM anon, authenticated;

-- An answer to a message gains its third value. 'pass' has always meant
-- "Not this time", which Orbit calls "Not now". 'not_for_me' is new, and
-- sets the match to declined, as a strategist logging "Not for me" does.
ALTER TABLE public.outreach_message_recipients
  DROP CONSTRAINT IF EXISTS outreach_message_recipients_response_check;
ALTER TABLE public.outreach_message_recipients
  ADD CONSTRAINT outreach_message_recipients_response_check
  CHECK (response IS NULL OR response IN ('interested', 'pass', 'not_for_me'));

NOTIFY pgrst, 'reload schema';
