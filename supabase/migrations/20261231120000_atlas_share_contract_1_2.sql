-- Atlas's contract 1.2: the person's own profile statement and listed
-- interests, as four more columns of atlas_share.profiles.
--
--   * atlas_profiles gains the four columns, named and typed as the contract
--     gives them. Rows already in the copy get an empty statement and an
--     empty list until the next sync fills them.
--   * atlas_sync_state.columns_minor records which contract minor the copy's
--     columns were written with. A copy written before 1.2 says 1, and the
--     sync replaces a copy whose number is behind the reader's even when
--     Atlas's two fingerprints are unchanged. That is how the new columns
--     get filled without anyone forcing a run.
--   * atlas_share_publish() is the same function with that one number added
--     to the state row it writes.
--
-- These are their words from UCSF Profiles, served by Atlas. They are not
-- the self-declared interests Prospera collects itself, which stay on the
-- investigators row. Nothing existing is changed or deleted.

alter table public.atlas_profiles
  add column if not exists profile_statement text[] not null default '{}',
  add column if not exists profile_statement_is_excerpt boolean,
  add column if not exists profile_interests text[] not null default '{}',
  add column if not exists profile_retrieved_on date;

alter table public.atlas_sync_state
  add column if not exists columns_minor integer not null default 1;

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

  delete from public.atlas_version where true;
  insert into public.atlas_version select r.* from jsonb_populate_record(null::public.atlas_version, p_version) r;

  foreach v in array views loop
    execute format('delete from public.%I where true', 'atlas_' || v);
    execute format(
      'insert into public.%1$I select r.* from public.atlas_sync_stage s cross join lateral jsonb_populate_record(null::public.%1$I, s."row") r where s.batch_id = $1 and s.view = $2 order by s.seq',
      'atlas_' || v
    ) using p_batch, v;
  end loop;

  insert into public.atlas_sync_state (id, results_sha256, page_sha256, contract_version, generation, row_counts, columns_minor, synced_at, checked_at)
  values (true, p_version ->> 'results_sha256', p_version ->> 'page_sha256', p_version ->> 'contract_version', (p_version ->> 'generation')::bigint, p_counts,
          coalesce((p_version ->> 'columns_minor')::integer, 1), now(), now())
  on conflict (id) do update set
    columns_minor = excluded.columns_minor,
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
