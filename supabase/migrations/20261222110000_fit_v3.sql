-- Direct judgments. The prior engine's tables remain intact for rollback.
alter table public.teams drop constraint if exists teams_fit_engine_check;
alter table public.teams add constraint teams_fit_engine_check check (fit_engine in ('legacy','fit-v1','fit-v3'));
alter table public.teams alter column fit_engine set default 'fit-v3';
comment on column public.teams.fit_engine is 'fit-v3 reads verified direct judgments. fit-v1 retains the previous structured engine for rollback. legacy uses embeddings.';

create table if not exists public.fit_v3_jobs (
 investigator_id uuid not null references public.investigators on delete cascade,
 opportunity_id uuid not null references public.funding_opportunities on delete cascade,
 token text not null check (token ~ '^[0-9a-f]{24}$'),
 initial boolean not null, active boolean not null default true,
 priority boolean not null, created_at timestamptz not null default now(),
 run jsonb, citations jsonb,
 primary key(investigator_id, opportunity_id, token),
 check (run is null or ((run->>'token'=token and run->>'mode'='direct' and
 run#>>'{answer,grade}' in ('Strong','Moderate','Exploratory','Poor') and
 (run#>>'{answer,eligibility}' <> 'excluded' or run#>>'{answer,grade}'='Poor') and
 (not initial or run->'inputTokens'='null'::jsonb) and citations is not null) is true))
);
create unique index if not exists fit_v3_current on public.fit_v3_jobs(investigator_id,opportunity_id) where active;
alter table public.fit_v3_jobs enable row level security;
revoke all on public.fit_v3_jobs from public,anon,authenticated;
grant select on public.fit_v3_jobs to authenticated;
drop policy if exists fit_v3_read on public.fit_v3_jobs;
create policy fit_v3_read on public.fit_v3_jobs for select to authenticated using (active and run is not null);

-- The compatibility score only orders categorical grades. The JSON contains the evidence, no synthetic component scores.
create or replace view public.fit_v3_results with (security_invoker=true) as
select investigator_id,opportunity_id, 'fit-v3'::text engine_version,
 jsonb_build_object('v3',jsonb_build_object('answer',run->'answer','model',run->>'model','citations',citations,'source',case when initial then 'browser' else 'batch' end),
 'E',case when run#>>'{answer,eligibility}'='excluded' then 0 end) components,
 '{}'::text[] caps, case run#>>'{answer,grade}' when 'Strong' then 3 when 'Moderate' then 2 when 'Exploratory' then 1 else 0 end score,
 lower(run#>>'{answer,grade}') tier, jsonb_build_object('engine','fit-v3') provenance,
 null::jsonb adjudication,run#>>'{answer,reason}' rationale,
 case when run#>>'{answer,grade}'='Poor' then run#>>'{answer,reason}' end why_not,
 run#>>'{answer,gap}' gap,array['fit-v3'] flags,(run->>'at')::timestamptz computed_at
from public.fit_v3_jobs where active and run is not null;
revoke all on public.fit_v3_results from public,anon,authenticated;
grant select on public.fit_v3_results to authenticated,service_role;

create table if not exists public.fit_v3_ledger (
 id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
 reserved bigint not null check(reserved>0), actual bigint check(actual>=0), settled_at timestamptz,
 job_key text unique, batch_id text, processed_at timestamptz, priority boolean not null,
 check ((settled_at is null)=(actual is null))
);
alter table public.fit_v3_ledger enable row level security;
revoke all on public.fit_v3_ledger from public,anon,authenticated;
grant all on public.fit_v3_ledger,public.fit_v3_jobs to service_role;

-- Bootstrap is one transaction. Until every initial request has a verified
-- browser result neither the paid queue nor on-demand reviews can spend.
create or replace function public.fit_v3_sync(items jsonb, bootstrap boolean) returns integer
language plpgsql set search_path = public,pg_temp as $$
declare n integer;
begin
 perform pg_advisory_xact_lock(826122201);
 if jsonb_array_length(items)<1 then raise exception 'Empty selection'; end if;
 if bootstrap and exists(select from fit_v3_jobs) then raise exception 'Already initialized'; end if;
 if not bootstrap and (not exists(select from fit_v3_jobs where initial) or exists(select from fit_v3_jobs where initial and run is null)) then raise exception 'Browser import incomplete'; end if;
 update fit_v3_jobs set active=false where active;
 insert into fit_v3_jobs as j(investigator_id,opportunity_id,token,initial,priority)
 select x.investigator_id,x.opportunity_id,x.token,bootstrap,
 not exists(select from fit_v3_jobs old where old.opportunity_id=x.opportunity_id)
 from jsonb_to_recordset(items) x(investigator_id uuid,opportunity_id uuid,token text)
 on conflict(investigator_id,opportunity_id,token) do update set active=true;
 get diagnostics n=row_count;
 return n;
end $$;
create index if not exists fit_v3_by_notice on public.fit_v3_jobs(opportunity_id);

-- Global USD microdollars. Carry open reservations across UTC month boundaries.
-- Count cross-month completions conservatively in both months.
create or replace function public.fit_v3_budget() returns jsonb language sql stable set search_path=public,pg_temp as $$
 with ledger as (
 select coalesce(sum(actual),0) spent,coalesce(sum(reserved) filter(where actual is null),0) held
 from fit_v3_ledger where settled_at is null or settled_at >= date_trunc('month',now(),'UTC')
 ), initial as (select count(*) total,count(run) done from fit_v3_jobs where initial)
 select jsonb_build_object('spent',spent,'held',held,'total',total,'done',done,
 'pending',(select count(*) from fit_v3_jobs where active and run is null),
 'ready',total>0 and total=done and exists(select from teams where archived_at is null and fit_engine='fit-v3'))
 from ledger,initial
$$;
create or replace function public.fit_v3_reserve(amount bigint, job text default null) returns uuid
language plpgsql set search_path=public,pg_temp as $$
declare b jsonb; committed bigint; urgent boolean:=false; ticket uuid;
begin
 perform pg_advisory_xact_lock(826122201);
 b:=fit_v3_budget();
 if not (b->>'ready')::boolean or amount is null or amount<1 or amount>200000000 then return null; end if;
 if job is not null then
 select priority into urgent from fit_v3_jobs where active and not initial and run is null and
 investigator_id::text||'/'||opportunity_id::text||'/'||token=job;
 if not found then return null; end if;
 end if;
 committed:=(b->>'spent')::bigint+(b->>'held')::bigint;
 if committed+amount > (case when urgent then 200000000 else 180000000 end) then return null; end if;
 insert into fit_v3_ledger(reserved,job_key,priority) values(amount,job,urgent)
 on conflict(job_key) do nothing returning id into ticket;
 return ticket;
end $$;
revoke all on function public.fit_v3_sync(jsonb,boolean), public.fit_v3_budget(), public.fit_v3_reserve(bigint,text) from public,anon,authenticated;
grant execute on function public.fit_v3_sync(jsonb,boolean), public.fit_v3_budget(), public.fit_v3_reserve(bigint,text) to service_role;

-- Service workers verify every quotation and record before this write. No
-- upsert: a late response must never create a job or replace a prior answer.
create or replace function public.fit_v3_save(results jsonb, browser_only boolean) returns integer
language plpgsql set search_path=public,pg_temp as $$
declare n integer;
begin
 update fit_v3_jobs j set run=x.run, citations=x.citations
 from jsonb_to_recordset(results) x(investigator_id uuid, opportunity_id uuid, token text, run jsonb, citations jsonb)
 where (j.investigator_id,j.opportunity_id,j.token)=(x.investigator_id,x.opportunity_id,x.token)
 and j.initial=browser_only and j.run is null;
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.fit_v3_save(jsonb,boolean) from public,anon,authenticated;
grant execute on function public.fit_v3_save(jsonb,boolean) to service_role;
