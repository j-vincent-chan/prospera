-- Preserve the existing direct run, its screening and its original evidence key.
alter table public.fit_v3_jobs add column structured jsonb, add column challenge jsonb,
 add column science_reviews jsonb not null default '[]'::jsonb,
 add constraint fit_v3_stage_chain check (
 (structured is null and challenge is null) or
 (structured is not null and run#>>'{answer,grade}' in ('Strong','Moderate')
 and structured#>>'{run,mode}'='structured'
 and structured#>>'{run,answer,grade}' in ('Strong','Moderate','Exploratory','Poor')
 and structured#>>'{run,token}' ~ '^[0-9a-f]{24}$'
 and (challenge is null or (challenge#>>'{run,mode}'='challenge'
   and challenge#>>'{run,answer,grade}' in ('Strong','Moderate','Exploratory','Poor')
   and challenge#>>'{run,focus}'='Overall judgment'
   and challenge#>>'{run,parent}'=structured#>>'{run,token}'))
 and (not initial or (structured#>'{run,inputTokens}'='null'::jsonb and structured#>'{run,outputTokens}'='null'::jsonb
   and (challenge is null or (challenge#>'{run,inputTokens}'='null'::jsonb and challenge#>'{run,outputTokens}'='null'::jsonb))))) is true
 );

create function public.fit_v3_save_stages(items jsonb,browser_only boolean) returns integer
language plpgsql set search_path=public,pg_temp as $$
declare n integer;
begin
 update fit_v3_jobs j
 set structured=coalesce(j.structured,x.structured),challenge=coalesce(j.challenge,x.challenge)
 from jsonb_to_recordset(items) x(investigator_id uuid,opportunity_id uuid,token text,structured jsonb,challenge jsonb)
 where (j.investigator_id,j.opportunity_id,j.token)=(x.investigator_id,x.opportunity_id,x.token)
 and j.active and j.initial=browser_only and j.run is not null
 and (not browser_only or (x.structured is not null and x.challenge is not null))
 and (x.structured is not null or x.challenge is not null)
 and (j.structured is null or x.structured is null or j.structured=x.structured)
 and (j.challenge is null or x.challenge is null or j.challenge=x.challenge);
 get diagnostics n=row_count;
 if n<>jsonb_array_length(items) then raise exception 'Stale or conflicting review stage'; end if;
 return n;
end $$;
revoke all on function public.fit_v3_save_stages(jsonb,boolean) from public,anon,authenticated;
grant execute on function public.fit_v3_save_stages(jsonb,boolean) to service_role;

-- Only non-launch jobs can enter a paid queue. Recheck the exact stage
-- under the shared budget lock. A request key can only be reserved once.
create view public.fit_v3_next with (security_invoker=true) as
select j.investigator_id,j.opportunity_id,j.token,j.priority,j.created_at,k.job_key,s.stage
from public.fit_v3_jobs j
cross join lateral (select case
 when j.run is null then 'direct'
 when j.run#>>'{answer,grade}' in ('Strong','Moderate') then
   case when j.structured is null then 'structured' when j.challenge is null then 'challenge' end
 end stage) s
cross join lateral (select j.investigator_id::text||'/'||j.opportunity_id::text||'/'||j.token||
 case when s.stage='direct' then '' else '/'||s.stage end job_key) k
where j.active and not j.initial and s.stage is not null
and not exists(select from public.fit_v3_ledger l where l.job_key=k.job_key);
revoke all on public.fit_v3_next from public,anon,authenticated;
grant select on public.fit_v3_next to service_role;
create or replace function public.fit_v3_reserve(amount bigint, job text default null) returns uuid
language plpgsql set search_path=public,pg_temp as $$
declare b jsonb; committed bigint; urgent boolean:=false; ticket uuid;
begin
 perform pg_advisory_xact_lock(826122201);
 b:=fit_v3_budget();
 if not (b->>'ready')::boolean or amount is null or amount<1 or amount>200000000 then return null; end if;
 if job is not null then
 select priority into urgent from fit_v3_next where job_key=job;
 if not found then return null; end if;
 end if;
 committed:=(b->>'spent')::bigint+(b->>'held')::bigint;
 if committed+amount > (case when urgent then 200000000 else 180000000 end) then return null; end if;
 insert into fit_v3_ledger(reserved,job_key,priority) values(amount,job,urgent)
 on conflict(job_key) do nothing returning id into ticket;
 return ticket;
end $$;
notify pgrst, 'reload schema';
