-- A first dated Fit profile is independent of activating a shortlist.
-- This migration does not populate profiles, submit requests or alter jobs.
alter table public.fit_atlas_records
  add column if not exists embedding_deferred boolean not null default false;

comment on column public.fit_atlas_records.embedding_deferred is
  'True for missing-only additions. Automatic embedding refresh must leave these rows alone.';

-- The service builds public lines with the same TypeScript formatters as an
-- explicit refresh. Commit a bounded batch only while its source and links
-- are still current. No links, earlier rows or decisions are written here.
create or replace function public.fit_v3_add_missing_profiles(p_source jsonb, p_profiles jsonb)
returns integer language plpgsql security invoker
set search_path = pg_catalog, extensions, public, pg_temp
set lock_timeout = '2s'
as $$
declare
  r record;
  saved public.fit_atlas_records%rowtype;
  src public.atlas_sync_state%rowtype;
  n integer := 0;
  papers integer;
  grants integer;
  trials integer;
begin
  if jsonb_typeof(p_profiles) is distinct from 'array'
     or jsonb_array_length(p_profiles) not between 1 and 50
     or jsonb_typeof(p_source) is distinct from 'object' then
    raise exception 'Invalid Fit profile batch';
  end if;
  -- Same locks as publication of the Prospera copy and Fit job activation.
  -- Do not delay either job. An interrupted check is retried on the next sync.
  if not pg_try_advisory_xact_lock(hashtext('atlas_share_publish'))
     or not pg_try_advisory_xact_lock(826122201) then
    raise exception 'Fit profile source busy';
  end if;
  perform 1 from public.fit_evidence_source where id and source = 'atlas' for share;
  if not found then raise exception 'Fit source changed'; end if;
  select * into src from public.atlas_sync_state where id for share;
  if not found or src.generation <= 0 or src.columns_minor < 2 or src.page_sha256 is null
     or src.contract_version !~ '^1[.][0-9]+$' or split_part(src.contract_version, '.', 2)::int < 2
     or src.generation is distinct from (p_source->>'generation')::bigint
     or src.columns_minor is distinct from (p_source->>'columns_minor')::int
     or src.contract_version is distinct from (p_source->>'contract_version')
     or src.results_sha256 is distinct from (p_source->>'results_sha256')
     or src.page_sha256 is distinct from (p_source->>'page_sha256')
     or src.synced_at is distinct from (p_source->>'synced_at')::timestamptz then
    raise exception 'Fit evidence copy changed';
  end if;
  if (select count(distinct investigator_id) <> jsonb_array_length(p_profiles)
             or count(distinct person_id) <> jsonb_array_length(p_profiles)
        from jsonb_to_recordset(p_profiles) p(investigator_id uuid, person_id text)) then
    raise exception 'Missing or duplicate Fit identity';
  end if;

  -- Serialize with explicit profile refreshes. This lock allows normal readers.
  lock table public.fit_atlas_records in share row exclusive mode;
  for r in
    select * from jsonb_to_recordset(p_profiles) p(
      investigator_id uuid, person_id text, linked_at timestamptz, records jsonb, limited boolean,
      awards jsonb, search_text text, search_hash text, atlas_generation bigint, active_keys jsonb
    ) order by investigator_id
  loop
    perform 1 from public.investigators i
      join public.atlas_person_links l on l.investigator_id=i.id
      join public.atlas_investigators a on a.person_id=l.person_id
      join public.atlas_profiles p on p.person_id=a.person_id
      where i.id=r.investigator_id and i.archived_at is null
        and l.person_id=r.person_id and l.linked_at=r.linked_at and a.generation=src.generation
      for share of i,l;
    if not found or r.atlas_generation is distinct from src.generation then
      raise exception 'Fit identity or evidence changed';
    end if;
    if exists (select from public.fit_atlas_records f
      where f.person_id=r.person_id and f.investigator_id<>r.investigator_id) then
      raise exception 'This source identity is already in use';
    end if;
    select * into saved from public.fit_atlas_records f where f.investigator_id=r.investigator_id;
    if found then
      if (saved.person_id,saved.records,saved.limited,saved.awards,saved.search_text,saved.search_hash,saved.atlas_generation)
         is distinct from (r.person_id,r.records,r.limited,r.awards,r.search_text,r.search_hash,r.atlas_generation) then
        raise exception 'A different Fit profile already exists';
      end if;
      continue;
    end if;

    -- A previously stalled request must not become payable because a
    -- profile appeared. In particular the hourly poll can advance a review.
    if exists (select from public.fit_v3_jobs j where j.investigator_id=r.investigator_id and j.active and
      (nullif(j.run#>>'{answer,grade}','') is null or (not j.initial and j.run#>>'{answer,grade}' in ('Strong','Moderate')
        and (nullif(j.structured#>>'{run,answer,grade}','') is null or nullif(j.challenge#>>'{run,answer,grade}','') is null)))) then
      raise exception 'Unfinished Fit request';
    end if;
    -- Compare identifiers only. Existing judgments retain their own
    -- evidence keys, even if the new public records have since changed.
    if r.active_keys is distinct from (
      select coalesce(jsonb_agg(j.opportunity_id::text||'/'||j.token||'/'||coalesce(j.screening->>'request','')
                                 order by j.opportunity_id,j.token), '[]'::jsonb)
        from public.fit_v3_jobs j where j.active and j.investigator_id=r.investigator_id
    ) then raise exception 'Fit decisions changed during preparation';
    end if;

    select count(*) into papers from public.atlas_papers p where p.person_id=r.person_id
      and p.generation=src.generation and not p.retracted and not p.is_correction_notice;
    select count(*) into grants from public.atlas_grants g where g.person_id=r.person_id;
    select count(*) into trials from public.atlas_trials t where t.person_id=r.person_id;
    if papers+grants+trials=0 or jsonb_typeof(r.records) is distinct from 'object'
       or jsonb_typeof(r.awards) is distinct from 'object'
       or r.limited is distinct from (papers>100 or grants>50 or trials>50)
       or not (length(btrim(coalesce(r.search_text,''))) between 1 and 8000)
       or r.search_hash is distinct from encode(digest(r.search_text,'sha1'),'hex') then
      raise exception 'Incomplete Fit profile';
    end if;
    -- Same caps as atlasRecordLines. Require precisely P1..Pn, G1..Gn,
    -- T1..Tn and one award line per grant. Never store an empty placeholder.
    if (select count(*) from jsonb_object_keys(r.records)) <> least(papers,100)+least(grants,50)+least(trials,50)
       or (select count(*) from jsonb_object_keys(r.awards)) <> least(grants,50)
       or exists (
         select from (values ('P',least(papers,100),r.records),('G',least(grants,50),r.records),
           ('T',least(trials,50),r.records),('A',least(grants,50),r.awards)) line(prefix,nlines,doc)
         cross join lateral generate_series(1,nlines) k
         where jsonb_typeof(doc->(prefix||k)) is distinct from 'string'
           or length(btrim(doc->>(prefix||k)))=0
       ) then raise exception 'Incomplete Fit record lines';
    end if;
    insert into public.fit_atlas_records
      (investigator_id,person_id,records,limited,awards,search_text,search_hash,atlas_generation,embedding_deferred)
    values (r.investigator_id,r.person_id,r.records,r.limited,r.awards,r.search_text,r.search_hash,src.generation,true);
    n := n+1;
  end loop;
  return n;
end $$;

revoke all on function public.fit_v3_add_missing_profiles(jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.fit_v3_add_missing_profiles(jsonb,jsonb) to service_role;
notify pgrst, 'reload schema';
