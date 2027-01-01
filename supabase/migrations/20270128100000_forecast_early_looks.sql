-- An early look at a forecast notice: is it one to flag to this person now,
-- to watch for when it opens (src/lib/fit/v3/early-look.ts).
--
-- Why a new table. Fit-v3 grades a notice only once it is open and the
-- sponsor's full text is on file, so a forecast has no grade and a notice
-- page says so. An early look is a smaller answer, made from the sponsor's
-- short summary alone: one of the four grade words and one sentence, with no
-- evidence, no quotation and no eligibility reading. It must never be taken
-- for a Fit-v3 grade, so it is kept here and not in fit_v3_jobs. Nothing
-- about a stored grade, its token or the result views changes, and dropping
-- this table puts every page back exactly as it was.
--
--   investigator_id, opportunity_id   the pair. One early look for each pair.
--   grade       Strong, Moderate, Exploratory or Poor, in Fit-v3's meaning of
--               each word.
--   why         one sentence: the closest documented capability and the main
--               gap. No person's name is stored here: a sentence that names
--               its person is not saved.
--   notice_key  which summary it was made from: 24 hex characters of the
--               text the request held for the notice (noticeText). A summary
--               the sponsor revises gives another key, so a stale look is
--               known and can be made again.
--   person_key  the same for the person's description (personText).
--   protocol    the version of the instructions it was made under.
--   model       what gave it, as reported.
--   at          when.
--
-- Who can read it. Every signed-in user, as with the assessments themselves
-- (fit_v3_jobs, fit_v3_readings). Only the service role can write: an early
-- look is saved by scripts/forecast-early-looks.ts after its reply has
-- passed every check.
--
-- Nothing reads this table yet. The pages that will show an early look read
-- it tolerantly, so code can be deployed before this is applied.
--
-- Undo: DROP TABLE public.forecast_early_looks;

create table if not exists public.forecast_early_looks (
  investigator_id uuid not null references public.investigators on delete cascade,
  opportunity_id uuid not null references public.funding_opportunities on delete cascade,
  grade text not null check (grade in ('Strong', 'Moderate', 'Exploratory', 'Poor')),
  why text not null check (char_length(why) between 1 and 400),
  notice_key text not null check (notice_key ~ '^[0-9a-f]{24}$'),
  person_key text not null check (person_key ~ '^[0-9a-f]{24}$'),
  protocol text not null check (char_length(protocol) between 1 and 60),
  model text not null check (char_length(model) between 1 and 120),
  at timestamptz not null default now(),
  primary key (investigator_id, opportunity_id)
);

comment on table public.forecast_early_looks is
  'An early look at a forecast notice for one person: one of the four grade words and one sentence, made from the sponsor''s summary alone. Not a Fit-v3 grade and never shown as one. Written only by scripts/forecast-early-looks.ts after its reply passes every check.';

create index if not exists forecast_early_looks_opportunity on public.forecast_early_looks (opportunity_id);

alter table public.forecast_early_looks enable row level security;
revoke all on public.forecast_early_looks from public, anon, authenticated;
grant select on public.forecast_early_looks to authenticated;
grant all on public.forecast_early_looks to service_role;
drop policy if exists forecast_early_looks_read on public.forecast_early_looks;
create policy forecast_early_looks_read on public.forecast_early_looks for select to authenticated using (true);

-- Every new table joins the invite-only gate.
select public.beta_gate_apply();

notify pgrst, 'reload schema';
