-- Where pair-fit grading reads an investigator's public records from:
-- Prospera's own tables (investigator_publications, investigator_nih_grants,
-- investigator_clinical_trials) or Prospera's copy of Atlas (atlas_*).
--
-- One row for the whole database, not one per team: Fit-v3's grades are
-- shared by every team, and each grade is tied to the exact text it was
-- given. Two teams on two sources would undo each other's grades every day.
--
-- It starts as 'prospera', so applying this changes nothing. Setting it to
-- 'atlas' changes the text for every investigator at once: at the next daily
-- run every existing grade is set aside and each pair is graded again, which
-- costs money. That switch is a person's decision, made once, in SQL:
--
--   update public.fit_evidence_source set source = 'atlas', changed_at = now(), note = '...' where id;
--
-- and the same statement with 'prospera' puts it back; the old grades are
-- kept and come back with it.

create table if not exists public.fit_evidence_source (
  id boolean primary key default true check (id),
  source text not null default 'prospera' check (source in ('prospera', 'atlas')),
  changed_at timestamptz not null default now(),
  note text
);

insert into public.fit_evidence_source (id) values (true) on conflict (id) do nothing;

comment on table public.fit_evidence_source is
  'One row: where pair-fit grading reads investigator records from. prospera = Prospera''s own evidence tables; atlas = the atlas_* copy. Changing it re-grades every pair (paid). See src/lib/fit/evidence-source.ts.';

alter table public.fit_evidence_source enable row level security;
drop policy if exists "fit evidence source readable by signed-in users" on public.fit_evidence_source;
create policy "fit evidence source readable by signed-in users" on public.fit_evidence_source for select to authenticated using (true);
-- Signed-in users may read it and nothing else. Row security already refuses
-- their writes (there is no policy for one); taking the table rights away as
-- well says so plainly. Only the service role and SQL run by a person change it.
revoke all on public.fit_evidence_source from public, anon, authenticated;
grant select on public.fit_evidence_source to authenticated;
grant all on public.fit_evidence_source to service_role;

notify pgrst, 'reload schema';
