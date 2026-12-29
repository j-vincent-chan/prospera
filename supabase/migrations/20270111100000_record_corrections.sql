-- Corrections an investigator makes to their own record (profile redesign,
-- step 7: "Your record").
--
-- An investigator opens /i/<token>/record, or /orbit/me/record when their
-- account is also an investigator, and says what is wrong with a paper, a
-- grant or a study: it is not theirs, their part, the theme, the end date,
-- how a grant is counted, where a study stands, something else, or one that
-- is missing. Each answer is one row here.
--
-- What a row is used for:
--   - It is shown at once, marked as the person's change, on their own page
--     and on the profile of the office that gave them the link (team_id).
--     No other office reads it.
--   - It is sent to Atlas, the source of record, where a person looks at it.
--     The sent_at, undo_sent_at and send_* columns are the outbox: a row
--     that could not be sent stays here and is tried again, so a correction
--     is never lost when Atlas cannot be reached. Sending is switched off
--     until Atlas has a way in for corrections.
--   - What Atlas decided is written back into atlas_status, atlas_reason and
--     atlas_decided_at.
--
-- Matching never reads this table. A correction reaches matching only by
-- being accepted in Atlas and coming back in the daily copy.
--
-- Server only: row level security is on with no policy, and every grant to
-- the public roles is withdrawn. The one file that names the table is
-- src/lib/orbit/record/store.ts, and it filters every read and write by the
-- investigator the link or the account resolves to.
--
-- The app reads it tolerantly: on a database without it the page says
-- corrections cannot be kept yet, and nothing else changes. So the code can
-- be deployed before this is applied.
--
-- Undo: DROP TABLE public.record_corrections;

CREATE TABLE IF NOT EXISTS public.record_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  -- The office whose link or account the correction was made under. Only this office's profile shows it.
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  record_kind TEXT NOT NULL CHECK (record_kind IN ('paper', 'grant', 'trial')),
  -- The PubMed number, the award's key in Atlas, or the registry number. Null for a record to add.
  record_key TEXT CHECK (record_key IS NULL OR char_length(record_key) BETWEEN 1 AND 200),
  -- The record's title as it stood, so the list of changes reads without the record.
  record_label TEXT NOT NULL CHECK (char_length(record_label) BETWEEN 1 AND 400),
  field TEXT NOT NULL CHECK (field IN ('not_mine', 'part', 'theme', 'end_date', 'counted_as', 'status', 'other', 'add')),
  -- What the source said when the correction was made, and what the person says. Both are read from the server's own copy and the form's fixed choices.
  old_value TEXT CHECK (old_value IS NULL OR char_length(old_value) <= 400),
  new_value TEXT CHECK (new_value IS NULL OR char_length(new_value) <= 400),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 600),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Undone by the person, or replaced by a later correction of the same field (replaced_by then names it).
  undone_at TIMESTAMPTZ,
  replaced_by UUID REFERENCES public.record_corrections (id) ON DELETE SET NULL,
  -- The outbox to Atlas.
  sent_at TIMESTAMPTZ,
  undo_sent_at TIMESTAMPTZ,
  send_attempts INTEGER NOT NULL DEFAULT 0 CHECK (send_attempts >= 0),
  send_error TEXT CHECK (send_error IS NULL OR char_length(send_error) <= 300),
  send_after TIMESTAMPTZ,
  -- What Atlas decided, read back from the share.
  atlas_status TEXT CHECK (atlas_status IS NULL OR atlas_status IN ('accepted', 'declined', 'asked')),
  atlas_reason TEXT CHECK (atlas_reason IS NULL OR char_length(atlas_reason) <= 600),
  atlas_decided_at TIMESTAMPTZ,
  CHECK ((field = 'add') = (record_key IS NULL))
);

COMMENT ON TABLE public.record_corrections IS
  'What an investigator says is wrong with their own papers, grants and studies. Shown at once, marked, to them and to the office that gave them the link; sent to Atlas for a person to look at. Never read by matching. Server only: no policy, no grant to anon or authenticated.';

-- A person's changes, newest first.
CREATE INDEX IF NOT EXISTS record_corrections_person_idx ON public.record_corrections (investigator_id, created_at DESC);

-- One correction in force for each field of each record: a later one replaces the earlier.
CREATE UNIQUE INDEX IF NOT EXISTS record_corrections_one_in_force_idx
  ON public.record_corrections (investigator_id, record_kind, record_key, field)
  WHERE undone_at IS NULL AND record_key IS NOT NULL AND field <> 'other';

-- What is waiting to go to Atlas: a correction not yet sent, or an undo of one that was.
CREATE INDEX IF NOT EXISTS record_corrections_outbox_idx
  ON public.record_corrections (created_at)
  WHERE (sent_at IS NULL AND undone_at IS NULL) OR (sent_at IS NOT NULL AND undone_at IS NOT NULL AND undo_sent_at IS NULL);

ALTER TABLE public.record_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.record_corrections FROM PUBLIC, anon, authenticated;

SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
