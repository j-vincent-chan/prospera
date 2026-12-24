-- Prospera's copy of Atlas's read-only share (contract 1.1).
--
-- Atlas is a separate project with its own database. It shows Prospera sixteen
-- views of investigator evidence: who the investigators are, their accepted
-- papers, and everything on Atlas's People page (profile line, research
-- brief, communities, education, themes, subjects, connections, the map,
-- NIH grants and clinical trials). Atlas's heavier views take seconds to
-- answer, so no Prospera page asks Atlas for anything. A daily sync copies
-- the views into the tables below, and pages read the copy.
--
-- What is here:
--   * sixteen tables, one per view, named atlas_<view>, with exactly the
--     view's columns and types. Nothing is added to them, so a row can be
--     stored as Atlas sent it;
--   * atlas_sync_state: one row, the two fingerprints of what the copy holds
--     (results_sha256 and page_sha256). The sync does nothing while Atlas
--     still shows the same two;
--   * atlas_sync_stage: where a sync puts the new rows while it is still
--     writing. Pages never read it;
--   * atlas_share_publish(): replaces the whole copy from one staged batch
--     in a single transaction, so nobody ever sees a half-written copy. If
--     it fails, or the sync never reaches it, the old copy stays as it was;
--   * atlas_person_links: which Prospera investigator each Atlas person is.
--
-- The copy holds no email, do-not-contact flag, consent or self-declared
-- interest: those stay on Prospera's own investigators row and never go to
-- Atlas. Nothing here changes or deletes an existing table.
--
-- Access: signed-in users read the copy; only the server's service role
-- writes it. The staging table is the service role's alone.

-- ---------------------------------------------------------------------------
-- The three views from Atlas's results
-- ---------------------------------------------------------------------------

create table if not exists public.atlas_version (
  contract_version text not null,
  results_sha256 text not null,
  generation bigint not null,
  results_created_at timestamptz,
  stored_at timestamptz not null,
  investigator_count integer not null,
  page_sha256 text,
  page_built_at timestamptz,
  page_results_date date,
  page_stored_at timestamptz
);
-- One row, as in Atlas.
create unique index if not exists atlas_version_one_row on public.atlas_version ((true));

create table if not exists public.atlas_investigators (
  generation bigint not null,
  person_id text not null,
  case_id text not null,
  name text,
  orcid text,
  profile_url text,
  primary key (person_id)
);

create table if not exists public.atlas_papers (
  generation bigint not null,
  person_id text not null,
  case_id text not null,
  pmid text not null,
  title text,
  year integer,
  journal text,
  doi text,
  author_count integer,
  author_position integer,
  author_role text not null,
  accepted_by text not null,
  acceptance_basis text,
  is_correction_notice boolean not null,
  corrects_pmids text[] not null,
  retracted boolean not null,
  primary key (person_id, pmid)
);
create index if not exists atlas_papers_pmid_idx on public.atlas_papers (pmid);

-- ---------------------------------------------------------------------------
-- The thirteen People page views
-- ---------------------------------------------------------------------------

create table if not exists public.atlas_profiles (
  person_id text not null,
  case_id text not null,
  degrees text,
  title text,
  department text,
  position_line text,
  research_brief text,
  research_brief_source text,
  nih_profile text,
  grants_checked_on date,
  trials_checked_on date,
  primary key (person_id)
);

create table if not exists public.atlas_community_members (
  person_id text not null,
  case_id text not null,
  community text not null,
  community_name text,
  membership text,
  left_community boolean not null,
  primary key (person_id, community)
);
create index if not exists atlas_community_members_community_idx on public.atlas_community_members (community);

create table if not exists public.atlas_education (
  person_id text not null,
  case_id text not null,
  "position" integer not null,
  label text,
  detail text,
  organization text,
  years text,
  source text not null,
  years_source text,
  primary key (person_id, "position")
);

create table if not exists public.atlas_themes (
  person_id text not null,
  case_id text not null,
  community text not null,
  is_primary boolean not null,
  theme_index integer not null,
  name text not null,
  is_other boolean not null,
  subjects text[] not null,
  methods text[] not null,
  paper_count integer,
  summary text,
  key_pmids text[] not null,
  field text,
  color text,
  primary key (person_id, community, theme_index)
);

-- A paper in atlas_papers with no row here is one Atlas has not grouped yet
-- (accepted after the page was built, undated, or a correction notice). It
-- is shown without a theme; nothing requires a row here.
create table if not exists public.atlas_paper_themes (
  person_id text not null,
  case_id text not null,
  community text not null,
  is_primary boolean not null,
  pmid text not null,
  theme_index integer not null,
  theme_subjects text[] not null,
  primary key (person_id, community, pmid)
);

create table if not exists public.atlas_subjects (
  person_id text not null,
  case_id text not null,
  community text not null,
  is_primary boolean not null,
  subject text not null,
  paper_count integer,
  first_year integer,
  last_year integer,
  led_count integer,
  description text,
  primary key (person_id, community, subject)
);

create table if not exists public.atlas_paper_subjects (
  pmid text not null,
  subjects text[] not null,
  primary key (pmid)
);

create table if not exists public.atlas_connections (
  person_id_a text not null,
  case_id_a text not null,
  person_id_b text not null,
  case_id_b text not null,
  papers_together integer,
  papers_through_group integer,
  similarity integer,
  shared_subjects text[] not null,
  a_brings text[] not null,
  b_brings text[] not null,
  a_methods text[] not null,
  b_methods text[] not null,
  a_example_pmids text[] not null,
  b_example_pmids text[] not null,
  suggested boolean not null,
  suggested_subjects jsonb not null,
  suggested_a_pmids text[] not null,
  suggested_b_pmids text[] not null,
  primary key (person_id_a, person_id_b)
);
create index if not exists atlas_connections_b_idx on public.atlas_connections (person_id_b);

create table if not exists public.atlas_shared_papers (
  person_id text not null,
  case_id text not null,
  pmid text not null,
  other_person_id text not null,
  other_case_id text not null,
  through_group boolean not null,
  primary key (person_id, pmid, other_person_id)
);

create table if not exists public.atlas_map_positions (
  person_id text not null,
  case_id text not null,
  x double precision not null,
  y double precision not null,
  ring_position integer,
  primary key (person_id)
);

create table if not exists public.atlas_grants (
  person_id text not null,
  case_id text not null,
  award_key text not null,
  title text,
  core_projects text[] not null,
  kind text,
  years text,
  last_funded_year integer,
  status text,
  project_end date,
  organization text,
  roles text[] not null,
  yearly_records integer,
  first_new_year integer,
  reporter_appl_id bigint,
  primary key (person_id, award_key)
);

-- No primary key: the contract promises no column of this view that names a
-- row (award_key and appl_id may be null).
create table if not exists public.atlas_grant_years (
  person_id text not null,
  case_id text not null,
  award_key text,
  fiscal_year integer,
  project_number text,
  title text,
  role text,
  organization text,
  appl_id bigint
);
create index if not exists atlas_grant_years_award_idx on public.atlas_grant_years (person_id, award_key);

create table if not exists public.atlas_trials (
  person_id text not null,
  case_id text not null,
  nct text not null,
  title text,
  status text,
  start_date text,
  end_date text,
  phases text[] not null,
  conditions text[] not null,
  sponsor text,
  role text,
  listed_name text,
  affiliation text,
  facility text,
  accepted_by text,
  acceptance_basis text,
  primary key (person_id, nct)
);

-- ---------------------------------------------------------------------------
-- What the copy holds, and the staging area
-- ---------------------------------------------------------------------------

create table if not exists public.atlas_sync_state (
  id boolean primary key default true check (id),
  results_sha256 text not null,
  page_sha256 text,
  contract_version text not null,
  generation bigint not null,
  row_counts jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now(),
  checked_at timestamptz not null default now()
);
comment on table public.atlas_sync_state is
  'One row: the fingerprints of what the atlas_* copy holds. results_sha256 names Atlas''s results, page_sha256 its People page data. synced_at is when the copy was last replaced; checked_at is when Atlas was last asked.';

create table if not exists public.atlas_sync_stage (
  batch_id uuid not null,
  view text not null,
  seq integer not null,
  "row" jsonb not null,
  created_at timestamptz not null default now(),
  primary key (batch_id, view, seq)
);
comment on table public.atlas_sync_stage is
  'Rows a sync is still writing, before atlas_share_publish() moves them into the copy. Empty between syncs. Never read by a page.';

-- ---------------------------------------------------------------------------
-- Which Prospera investigator each Atlas person is
-- ---------------------------------------------------------------------------

create table if not exists public.atlas_person_links (
  person_id text primary key,
  investigator_id uuid not null unique references public.investigators (id) on delete cascade,
  method text not null check (method in ('orcid', 'profile_url', 'name', 'manual')),
  detail text,
  linked_by uuid references auth.users (id) on delete set null,
  linked_at timestamptz not null default now()
);
comment on table public.atlas_person_links is
  'Ties an Atlas person_id (stable, from atlas_investigators) to Prospera''s own investigators row, which keeps email, do-not-contact, consent and self-declared interests. One Atlas person to one Prospera investigator. method says how the tie was made: the same ORCID iD, the same UCSF Profiles page, the same name with nobody else sharing it, or a person''s decision (manual). A link is never changed by the sync once made.';

-- ---------------------------------------------------------------------------
-- Replacing the copy in one step
-- ---------------------------------------------------------------------------

-- Moves one staged batch into the copy. Everything below happens in one
-- transaction: a reader sees the old copy until it commits and the new copy
-- after, never a mixture. It refuses a batch that is not whole (p_counts
-- says how many rows the sync read for each view), and any error leaves the
-- old copy untouched. "delete", not "truncate": a page reading the copy at
-- that moment keeps seeing the rows it started with.
create or replace function public.atlas_share_publish(p_batch uuid, p_version jsonb, p_counts jsonb)
returns jsonb
language plpgsql
set search_path = public, pg_temp
set statement_timeout = '120s'
as $$
declare
  views constant text[] := array[
    'investigators', 'papers', 'profiles', 'community_members', 'education', 'themes', 'paper_themes', 'subjects',
    'paper_subjects', 'connections', 'shared_papers', 'map_positions', 'grants', 'grant_years', 'trials'];
  v text;
  staged bigint;
  expected bigint;
begin
  -- one publish at a time
  perform pg_advisory_xact_lock(hashtext('atlas_share_publish'));

  if p_version is null or p_version ->> 'results_sha256' is null then
    raise exception 'atlas_share_publish: no version row was given';
  end if;

  foreach v in array views loop
    select count(*) into staged from public.atlas_sync_stage s where s.batch_id = p_batch and s.view = v;
    expected := (p_counts ->> v)::bigint;
    if expected is null or staged <> expected then
      raise exception 'atlas_share_publish: view % has % staged rows, expected %', v, staged, coalesce(expected::text, 'a count');
    end if;
  end loop;

  delete from public.atlas_version;
  insert into public.atlas_version select r.* from jsonb_populate_record(null::public.atlas_version, p_version) r;

  foreach v in array views loop
    execute format('delete from public.%I', 'atlas_' || v);
    execute format(
      'insert into public.%1$I select r.* from public.atlas_sync_stage s cross join lateral jsonb_populate_record(null::public.%1$I, s."row") r where s.batch_id = $1 and s.view = $2 order by s.seq',
      'atlas_' || v
    ) using p_batch, v;
  end loop;

  insert into public.atlas_sync_state (id, results_sha256, page_sha256, contract_version, generation, row_counts, synced_at, checked_at)
  values (true, p_version ->> 'results_sha256', p_version ->> 'page_sha256', p_version ->> 'contract_version', (p_version ->> 'generation')::bigint, p_counts, now(), now())
  on conflict (id) do update set
    results_sha256 = excluded.results_sha256,
    page_sha256 = excluded.page_sha256,
    contract_version = excluded.contract_version,
    generation = excluded.generation,
    row_counts = excluded.row_counts,
    synced_at = excluded.synced_at,
    checked_at = excluded.checked_at;

  delete from public.atlas_sync_stage where batch_id = p_batch;
  return p_counts;
end;
$$;

revoke all on function public.atlas_share_publish(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.atlas_share_publish(uuid, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'atlas_version', 'atlas_investigators', 'atlas_papers', 'atlas_profiles', 'atlas_community_members', 'atlas_education',
    'atlas_themes', 'atlas_paper_themes', 'atlas_subjects', 'atlas_paper_subjects', 'atlas_connections', 'atlas_shared_papers',
    'atlas_map_positions', 'atlas_grants', 'atlas_grant_years', 'atlas_trials', 'atlas_sync_state', 'atlas_person_links']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', 'read_' || t, t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', 'read_' || t, t);
  end loop;
end $$;

-- The staging table: the service role only, and no policy for anyone else.
alter table public.atlas_sync_stage enable row level security;
revoke all on public.atlas_sync_stage from public, anon, authenticated;
grant select, insert, delete on public.atlas_sync_stage to service_role;
