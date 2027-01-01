-- Whether the office is told of an answer (owner's request, 2027-01-01).
--
-- An investigator answering something Prospera found now has a switch, "Tell
-- <office>", on unless they turn it off. It covers all three answers. Until
-- now only "Interested" was shared, and "Not now" and "Not for me" never were.
--
--   told_office  true   they answered with the switch on: the office that gave
--                       them their pages sees the answer and the day.
--                false  they answered with it off: theirs alone.
--                NULL   answered before the switch existed. The rule they were
--                       shown then still holds: "Interested" was shared, and
--                       the other two stay private. Do not fill these in.
--
-- The reason, and "outside my work", are never shared, whatever this says.
-- No new table, no policy and no grant: the table stays server only.
-- Applied by a person, never by a script, before the code that writes it.

ALTER TABLE public.investigator_private_answers
  ADD COLUMN IF NOT EXISTS told_office BOOLEAN;

COMMENT ON COLUMN public.investigator_private_answers.told_office IS
  'Whether the person chose to tell their office this answer. NULL: answered before the choice existed, when only ''interested'' was shared. Never covers the reason or outside_work.';
COMMENT ON TABLE public.investigator_private_answers IS
  'What an investigator answered, from their own pages, about a notice nobody wrote to them about. The office that gave them the pages sees an answer only where told_office allows it, and never the reason. Server only: no policy, no grant to anon or authenticated.';

NOTIFY pgrst, 'reload schema';
