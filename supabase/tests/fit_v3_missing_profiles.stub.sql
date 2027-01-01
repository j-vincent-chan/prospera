-- Empty, private test database only. Stop before doing anything on an existing project.
\set ON_ERROR_STOP on
do $$
begin
  if inet_server_addr() is not null or current_setting('listen_addresses') <> ''
     or to_regclass('public.investigators') is not null or to_regnamespace('auth') is not null then
    raise exception 'Use an empty local test cluster with no TCP listener';
  end if;
end $$;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema extensions;
grant usage on schema extensions to service_role;
create extension pgcrypto with schema extensions;
create table auth.users (id uuid primary key);
create table public.investigators (id uuid primary key, archived_at timestamptz);
create table public.fit_v3_jobs (
  investigator_id uuid, opportunity_id uuid, token text, active boolean default true, initial boolean,
  run jsonb, screening jsonb, structured jsonb, challenge jsonb, primary key(investigator_id,opportunity_id,token)
);
grant select, update on public.investigators to service_role;
grant select on public.fit_v3_jobs to service_role;

\ir ../migrations/20261231100000_atlas_share_copy.sql
\ir ../migrations/20261231120000_atlas_share_contract_1_2.sql
\ir ../migrations/20261231130000_atlas_person_links_created.sql
\ir ../migrations/20261231140000_atlas_people_summary.sql
\ir ../migrations/20261231150000_fit_evidence_source.sql
\ir ../migrations/20261231160000_fit_atlas_records.sql
\ir ../migrations/20270127100000_fit_v3_missing_profiles.sql
\ir ../migrations/20270127100000_fit_v3_missing_profiles.sql
