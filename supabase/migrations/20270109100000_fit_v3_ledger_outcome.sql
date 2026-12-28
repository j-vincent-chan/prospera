-- Automatic readings (src/lib/fit/v3/reading-worker.ts): what became of each
-- request.
--
-- When the hourly job takes a reply back it marks the request's ledger row as
-- processed. Until now it kept no word on whether the reading was saved or
-- why it was not, so the only way to find out was to fetch the reply again.
--
-- `outcome` is 'saved', or one fixed sentence: the message of the check the
-- reply failed, or the kind of failure. It never holds text from a reading.
-- Grading rows leave it empty.
--
-- Adds one empty column and changes nothing that exists.
alter table public.fit_v3_ledger add column if not exists outcome text;
comment on column public.fit_v3_ledger.outcome is 'Automatic readings only: saved, or the one sentence that says why the reply was not saved.';
notify pgrst, 'reload schema';
