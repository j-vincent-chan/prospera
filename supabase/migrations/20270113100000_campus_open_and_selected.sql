-- Orbit, Today's morning brief (step 2 of 5): two more things the campus
-- Limited Submission Program can say about a notice.
--
--   open      UCSF teams can still apply, and the program has not given an
--             internal deadline yet. Different from 'known', which has a
--             date, and from 'none', which means no selection is planned.
--   selected  a campus team is already chosen, so nobody new is asked.
--
-- Neither carries a date, which limited_submission_checks_due already holds
-- to: reported_due is set for 'known' only.
--
-- Changes no row. Until this is applied the app reads as before, and saving
-- either answer says this file needs applying.

ALTER TABLE public.limited_submission_checks
  DROP CONSTRAINT IF EXISTS limited_submission_checks_state_check;
ALTER TABLE public.limited_submission_checks
  ADD CONSTRAINT limited_submission_checks_state_check
  CHECK (state IN ('asked', 'known', 'passed', 'none', 'not_limited', 'open', 'selected'));

COMMENT ON COLUMN public.limited_submission_checks.state IS
  'asked | known | passed | none | not_limited | open (UCSF teams can apply, no internal deadline reported yet) | selected (a campus team is already chosen). No row means the program has not been asked.';

NOTIFY pgrst, 'reload schema';
