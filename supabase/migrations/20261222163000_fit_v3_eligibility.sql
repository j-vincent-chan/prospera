-- Keep the original direct judgment and browser cohort immutable.
alter table public.fit_v3_jobs add column screening jsonb,
 add column eligibility_reviews jsonb not null default '[]'::jsonb,
 add constraint fit_v3_screening_valid check (screening is null or
  (run is not null and screening->>'status' in ('Confirmed','Likely eligible','Verification needed','Likely ineligible','Ineligible')
   and jsonb_array_length(screening->'checks') > 0
   and screening->>'source'=case when initial then 'browser' else 'batch' end) is true);

-- Re-importing the same evidence is safe. A partial or stale import rolls back.
create function public.fit_v3_screen(items jsonb) returns integer
language plpgsql set search_path=public,pg_temp as $$
declare n integer;
begin
 update fit_v3_jobs j set screening=x.screening
 from jsonb_to_recordset(items) x(investigator_id uuid,opportunity_id uuid,token text,screening jsonb)
 where (j.investigator_id,j.opportunity_id,j.token)=(x.investigator_id,x.opportunity_id,x.token)
 and j.initial and j.active and j.run is not null and x.screening is not null
 and (j.screening is null or j.screening=x.screening);
 get diagnostics n=row_count;
 if n<>jsonb_array_length(items) then raise exception 'Stale or conflicting screening'; end if;
 return n;
end $$;
revoke all on function public.fit_v3_screen(jsonb) from public,anon,authenticated;
grant execute on function public.fit_v3_screen(jsonb) to service_role;

-- Save a new scientific rating and eligibility screen in the same write.
create or replace function public.fit_v3_save(results jsonb, browser_only boolean) returns integer
language plpgsql set search_path=public,pg_temp as $$
declare n integer;
begin
 update fit_v3_jobs j set run=x.run, citations=x.citations, screening=x.screening
 from jsonb_to_recordset(results) x(investigator_id uuid, opportunity_id uuid, token text, run jsonb, citations jsonb, screening jsonb)
 where (j.investigator_id,j.opportunity_id,j.token)=(x.investigator_id,x.opportunity_id,x.token)
 and j.initial=browser_only and j.run is null;
 get diagnostics n=row_count;
 return n;
end $$;

-- Restrict the exception to explicit evidence for a timely Parent K award.
create function public.fit_v3_route(parent boolean,career boolean,eligibility text) returns text
language sql immutable parallel safe as $$
 select case when eligibility='Ineligible' then 'Suppress'
 when eligibility='Likely ineligible' then 'Hold'
 when eligibility is null or eligibility not in ('Confirmed','Likely eligible') then 'Review'
 when parent and not (career and eligibility='Confirmed') then 'Parent only'
 else 'Pass' end
$$;

-- Open the full inventory only for explicit browsing. Leave pending older
-- judgments unclassified so missing screens do not invent sponsor restrictions.
create or replace view public.fit_v3_results with (security_invoker=true) as
select j.investigator_id,j.opportunity_id,'fit-v3'::text engine_version,
 jsonb_build_object('v3',jsonb_build_object('answer',j.run->'answer','model',j.run->>'model','citations',j.citations,
 'source',case when j.initial then 'browser' else 'batch' end,
 'screening',j.screening,'review',j.eligibility_reviews->-1,'status',e.status,'parent',e.parent,'route',r.route),
 'E',case when e.status='Ineligible' then 0 end) components,
 '{}'::text[] caps, case j.run#>>'{answer,grade}' when 'Strong' then 3 when 'Moderate' then 2 when 'Exploratory' then 1 else 0 end score,
 lower(j.run#>>'{answer,grade}') tier, jsonb_build_object('engine','fit-v3') provenance,
 null::jsonb adjudication,j.run#>>'{answer,reason}' rationale,
 case when j.run#>>'{answer,grade}'='Poor' then j.run#>>'{answer,reason}' end why_not,
 j.run#>>'{answer,gap}' gap,array['fit-v3'] flags,(j.run->>'at')::timestamptz computed_at,
 e.parent is_parent,e.status eligibility_status,r.route outreach_status,j.token,
 jsonb_array_length(j.eligibility_reviews) review_version
from public.fit_v3_jobs j join public.funding_opportunities f on f.id=j.opportunity_id
cross join lateral (select
 coalesce(f.title ~* '\((Type [0-9]+ +)?Parent\M',false) parent,
 coalesce(j.eligibility_reviews->-1->>'status',j.screening->>'status',
 case j.run#>>'{answer,eligibility}' when 'supported' then 'Likely eligible' when 'excluded' then 'Ineligible' end) status,
 coalesce(f.title ~* '\(Parent +K[0-9]{2}\M' and
 length(trim(coalesce(j.eligibility_reviews->-1->>'career_timing',j.screening->>'career_timing','')))>0,false) career
) e
cross join lateral (select public.fit_v3_route(e.parent,e.career,e.status) route) r
where j.active and j.run is not null;

create view public.fit_v3_recommendations with (security_invoker=true) as
 select * from public.fit_v3_results where outreach_status='Pass';
revoke all on public.fit_v3_recommendations from public,anon,authenticated;
grant select on public.fit_v3_recommendations to authenticated,service_role;
notify pgrst, 'reload schema';
