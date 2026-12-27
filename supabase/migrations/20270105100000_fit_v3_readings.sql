-- The plain-English reading of a stored Fit-v3 assessment, for Orbit's
-- Evidence panel (src/lib/fit/v3/reader.ts).
--
-- Why a new table. A stored assessment is read through the view
-- fit_v3_results, which builds each row from fit_v3_jobs. A reading is a
-- second piece of writing about one of those assessments. Keeping it here,
-- and not in fit_v3_jobs, means nothing about a stored grade, its token or
-- the view changes, and dropping this table puts the panel back exactly as it
-- was.
--
--   investigator_id, opportunity_id   the pair. One reading for each pair.
--   of        which answer it was written from: 24 hex characters worked out
--             from the answer's own text and the records it cites
--             (readingKey in src/lib/fit/v3/readings.ts). The panel shows a
--             reading only while this matches the answer it holds, so a new
--             grade, a second review or a person's ruling hides a stale one
--             with no extra work.
--   protocol  the version of the reading instructions it was written under.
--   model     what wrote it, as reported.
--   at        when.
--   text      the reading itself, with {first} and {name} where the person
--             is named. Their name is never stored here.
--
-- Who can read it. Every signed-in user, as with the assessments themselves.
-- Only the service role can write: a reading is saved by
-- scripts/fit-v3-readings.ts after it has passed every check.
--
-- The app reads this table tolerantly: on a database without it, and for any
-- pair without a row, the panel shows the assessment as it does today. So the
-- code can be deployed before this is applied.

create table if not exists public.fit_v3_readings (
  investigator_id uuid not null references public.investigators on delete cascade,
  opportunity_id uuid not null references public.funding_opportunities on delete cascade,
  "of" text not null check ("of" ~ '^[0-9a-f]{24}$'),
  protocol text not null check (char_length(protocol) between 1 and 60),
  model text not null check (char_length(model) between 1 and 120),
  at timestamptz not null default now(),
  text jsonb not null check (jsonb_typeof(text) = 'object'),
  primary key (investigator_id, opportunity_id)
);

comment on table public.fit_v3_readings is
  'The plain-English reading of one stored Fit-v3 assessment, shown in Orbit''s Evidence panel while "of" matches the answer on file. Never changes a grade. Written only by scripts/fit-v3-readings.ts after every check passes.';

create index if not exists fit_v3_readings_opportunity on public.fit_v3_readings (opportunity_id);

alter table public.fit_v3_readings enable row level security;
revoke all on public.fit_v3_readings from public, anon, authenticated;
grant select on public.fit_v3_readings to authenticated;
grant all on public.fit_v3_readings to service_role;
drop policy if exists fit_v3_readings_read on public.fit_v3_readings;
create policy fit_v3_readings_read on public.fit_v3_readings for select to authenticated using (true);
