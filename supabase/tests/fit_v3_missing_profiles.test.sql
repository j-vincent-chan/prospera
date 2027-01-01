-- psql -X -v ON_ERROR_STOP=1 -f supabase/tests/fit_v3_missing_profiles.test.sql
-- Use a new private local cluster with listen_addresses='' and no application data.
\ir fit_v3_missing_profiles.stub.sql
begin;
insert into public.investigators(id) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid from generate_series(1,4) n;
insert into public.atlas_person_links(investigator_id,person_id,method)
  select id,'p'||right(id::text,1),'manual' from public.investigators;
insert into public.atlas_sync_state(results_sha256,page_sha256,generation,contract_version,columns_minor)
  values (repeat('a',64),repeat('b',64),100,'1.2',2);
insert into public.atlas_investigators(generation,person_id,case_id)
  select 100,person_id,'case' from public.atlas_person_links;
insert into public.atlas_profiles(person_id,case_id) select person_id,'case' from public.atlas_person_links;
insert into public.atlas_papers(person_id,case_id,generation,pmid,title,author_role,accepted_by,corrects_pmids,is_correction_notice,retracted)
  select person_id,'case',100,'123','Synthetic study','last','rule','{}',false,person_id='p4' from public.atlas_person_links;
update public.fit_evidence_source set source='atlas' where id;
insert into public.fit_atlas_records(investigator_id,person_id,records,search_text)
  select investigator_id,person_id,'{"P1":"Original"}','saved' from public.atlas_person_links where person_id='p1';
insert into public.fit_v3_jobs(investigator_id,opportunity_id,token,initial,run)
  select investigator_id,gen_random_uuid(),repeat('a',24),true,'{"answer":{"grade":"Strong"}}'
  from public.atlas_person_links where person_id='p2';
create temporary table examples as
select l.person_id, jsonb_build_object('investigator_id',investigator_id,'person_id',person_id,'linked_at',linked_at,
  'active_keys',(select coalesce(jsonb_agg(j.opportunity_id::text||'/'||j.token||'/'),'[]'::jsonb)
                   from public.fit_v3_jobs j where j.investigator_id=l.investigator_id),
  'records',jsonb_build_object('P1','Synthetic study | last | PMID 123'),'awards','{}'::jsonb,'limited',false,
  'search_text','Synthetic study','search_hash',encode(extensions.digest('Synthetic study','sha1'),'hex'),'atlas_generation',100) item
  from public.atlas_person_links l;
grant select on examples to service_role;

create function pg_temp.reject(s jsonb,items jsonb,reason text) returns void language plpgsql as $$
begin
  begin
    perform public.fit_v3_add_missing_profiles(s,items);
  exception when others then
    if sqlerrm=reason then return; end if;
    raise;
  end;
  raise exception 'Accepted invalid profile: %', reason;
end $$;

set local role service_role;
do $$
declare
  s jsonb := (select to_jsonb(t) from public.atlas_sync_state t);
  p1 jsonb := (select item from examples where person_id='p1');
  p2 jsonb := (select item from examples where person_id='p2');
  p3 jsonb := (select item from examples where person_id='p3');
  p4 jsonb := (select item from examples where person_id='p4');
  jobs jsonb := (select jsonb_agg(j) from public.fit_v3_jobs j);
  earlier jsonb := (select to_jsonb(f) from public.fit_atlas_records f where person_id='p1');
begin
  if has_function_privilege('authenticated','public.fit_v3_add_missing_profiles(jsonb,jsonb)','execute')
     or has_function_privilege('anon','public.fit_v3_add_missing_profiles(jsonb,jsonb)','execute') then
    raise exception 'The add function is not service-only';
  end if;
  perform pg_temp.reject(s,'[]','Invalid Fit profile batch');
  perform pg_temp.reject(s,jsonb_build_array(p2,p2),'Missing or duplicate Fit identity');
  perform pg_temp.reject(s||'{"generation":99}',jsonb_build_array(p2),'Fit evidence copy changed');
  perform pg_temp.reject(s||'{"page_sha256":"old"}',jsonb_build_array(p2),'Fit evidence copy changed');
  perform pg_temp.reject(s,jsonb_build_array(p1),'A different Fit profile already exists');
  perform pg_temp.reject(s,jsonb_build_array(p2||'{"person_id":"p3"}'),'Fit identity or evidence changed');
  perform pg_temp.reject(s,jsonb_build_array(p2-'linked_at'),'Fit identity or evidence changed');
  perform pg_temp.reject(s,jsonb_build_array(p2||'{"active_keys":[]}'),'Fit decisions changed during preparation');
  perform pg_temp.reject(s,jsonb_build_array(p2||'{"search_text":"other"}'),'Incomplete Fit profile');
  perform pg_temp.reject(s,jsonb_build_array(p2||'{"records":{}}'),'Incomplete Fit record lines');
  perform pg_temp.reject(s,jsonb_build_array(p2||'{"records":{"P2":"wrong key"}}'),'Incomplete Fit record lines');
  perform pg_temp.reject(s,jsonb_build_array(p2,p4),'Incomplete Fit profile');
  if exists(select from public.fit_atlas_records where person_id='p2') then raise exception 'Partial insert'; end if;
  update public.investigators set archived_at=now() where id=(p3->>'investigator_id')::uuid;
  perform pg_temp.reject(s,jsonb_build_array(p3),'Fit identity or evidence changed');
  update public.fit_evidence_source set source='prospera' where id;
  perform pg_temp.reject(s,jsonb_build_array(p2),'Fit source changed');
  update public.fit_evidence_source set source='atlas' where id;
  if public.fit_v3_add_missing_profiles(s,jsonb_build_array(p2))<>1 then raise exception 'Expected one fill'; end if;
  if public.fit_v3_add_missing_profiles(s,jsonb_build_array(p2))<>0 then raise exception 'Duplicate fill'; end if;
  if not exists(select from public.fit_atlas_records where person_id='p2' and embedding_deferred and records=p2->'records') then
    raise exception 'Unexpected inserted evidence or paid embedding enabled';
  end if;
  if earlier is distinct from (select to_jsonb(f) from public.fit_atlas_records f where person_id='p1')
     or jobs is distinct from (select jsonb_agg(j) from public.fit_v3_jobs j) then
    raise exception 'A saved grade or profile changed';
  end if;
end $$;
reset role;
update public.investigators set archived_at=null where archived_at is not null;
insert into public.fit_v3_jobs(investigator_id,opportunity_id,token,initial,run)
  select investigator_id,gen_random_uuid(),repeat('b',24),false,'{"answer":{"grade":"Moderate"}}'
  from public.atlas_person_links where person_id='p3';
set local role service_role;
select pg_temp.reject(to_jsonb(s),jsonb_build_array(e.item),'Unfinished Fit request')
from public.atlas_sync_state s cross join examples e where e.person_id='p3';
rollback;
