-- The records pair-fit grading reads for each investigator Atlas holds, as
-- they stood on the day they were last taken from Prospera's copy of Atlas.
--
-- Why grading does not read the copy directly: every grade is tied to the
-- exact text it was given. The copy follows Atlas every day, and Atlas adds
-- papers all the time. Read live, one new paper would set aside every grade
-- that person has (hundreds, for some) the next morning and queue each for a
-- paid review. So the People pages read the copy, which is always current,
-- and grading reads this dated copy of it, which changes only when someone
-- refreshes it (`npm run fit:evidence-switch -- refresh`). A refresh costs a
-- re-grade of the people whose records changed, and is a decision.
--
-- One row a person: the record lines (P1.., G1.., T1..), the award lines the
-- eligibility screen reads (A1..), and the text whose embedding shortlists
-- them. Nothing private: titles, years, ids and roles, all public.

create table if not exists public.fit_atlas_records (
  investigator_id uuid primary key references public.investigators (id) on delete cascade,
  person_id text not null,
  records jsonb not null default '{}'::jsonb,
  limited boolean not null default false,
  awards jsonb not null default '{}'::jsonb,
  search_text text not null default '',
  search_hash text not null default '',
  atlas_generation bigint,
  taken_at timestamptz not null default now()
);

comment on table public.fit_atlas_records is
  'Dated copy of each Atlas person''s grading records, read by pair-fit grading when fit_evidence_source = atlas. Refreshed deliberately, not daily: a change here re-grades that person''s pairs. See src/lib/atlas-share/fit-records.ts.';

alter table public.fit_atlas_records enable row level security;
drop policy if exists "fit atlas records readable by signed-in users" on public.fit_atlas_records;
create policy "fit atlas records readable by signed-in users" on public.fit_atlas_records for select to authenticated using (true);
revoke all on public.fit_atlas_records from public, anon, authenticated;
grant select on public.fit_atlas_records to authenticated;
grant all on public.fit_atlas_records to service_role;

notify pgrst, 'reload schema';
