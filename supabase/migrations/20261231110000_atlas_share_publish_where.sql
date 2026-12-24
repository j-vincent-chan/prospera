-- Lets atlas_share_publish() run through Supabase's Data API.
--
-- The first version of the function (20261231100000) emptied each table of
-- the copy with a bare "delete from <table>". Supabase's Data API loads a
-- safety rule (the safeupdate extension) that refuses any DELETE or UPDATE
-- with no WHERE clause, so the first real sync was refused at its last step:
-- "DELETE requires a WHERE clause". Nothing was lost: the function runs as
-- one transaction, so the copy stayed as it was (empty) and the staged rows
-- were cleared.
--
-- This replaces the function with the same one, its two deletes written as
-- "delete ... where true". They still empty the table; the rule only wants a
-- WHERE clause to be present. Nothing else changes: no table, no data, no
-- access rule.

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
