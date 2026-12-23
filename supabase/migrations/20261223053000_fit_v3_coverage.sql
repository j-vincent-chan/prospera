-- One Pacific calendar for catalog, paid reservations and outreach. Never
-- overwrite the source dates. A Guide page need not change for a cycle to roll.
create function public.funding_window(
 state text, forecast boolean, closes date, stored date, expires date,
 cycles jsonb, note text, today date
) returns table(availability text,current_due date,window_reason text)
language plpgsql immutable parallel safe set search_path=public,pg_temp as $$
declare upcoming date; last_date date;
begin
 availability:='closed';
 if state in ('closed','archived') then window_reason:='Closed by sponsor';
 elsif forecast or state='forecasted' then availability:='forecasted'; window_reason:='Forecast';
 elsif expires<today then window_reason:='Expired';
 elsif note ~* '(opportunity is archived|proposals are not accepted|no applications are being accepted|not a request for applications|notice of intent only|agreement (already |already been )?awarded|already awarded|waiting for new publication)' then
   window_reason:='Sponsor is not accepting applications';
 elsif closes<today then window_reason:='Closed';
 else
   if jsonb_typeof(cycles)='array' and jsonb_array_length(cycles)>0 then
     select (array_agg(d order by case k when 'new' then 1 when 'renewal' then 2 else 3 end,d)
         filter(where d>=today and (expires is null or d<=expires)))[1], max(d)
       into upcoming,last_date
       from (select (v->>'due')::date d,coalesce(v->>'kind','new') k
         from jsonb_array_elements(cycles) v where pg_input_is_valid(v->>'due','date')
           and (v->>'due') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') dates;
   end if;
   if upcoming is not null then
     availability:='open';current_due:=upcoming;window_reason:='Upcoming application cycle';
   elsif last_date is not null then
     availability:='review';window_reason:='No future application cycle';
   elsif (coalesce(stored,closes) is null or coalesce(stored,closes)>today+3650)
     and note ~* '(proposals accepted anytime|accepted (on (an? )?)?(continuing|ongoing|rolling|a rolling|year-round|continuously)|rolling applications|open until superseded|no (application )?submission deadlines|reviewed on a rolling basis)' then
     availability:='open';window_reason:='Rolling applications';
   elsif coalesce(stored,closes) is null then
     availability:='review';window_reason:='Missing application date';
   elsif coalesce(stored,closes)>today+3650 then
     availability:='review';window_reason:='Verify distant deadline';
   elsif coalesce(stored,closes)<today or coalesce(stored,closes)>expires then
     availability:='review';window_reason:='Conflicting dates';
   else
     availability:='open'; current_due:=coalesce(stored,closes);window_reason:='Dated posting';
   end if;
 end if;
 return next;
end $$;
alter function public.funding_window(text,boolean,date,date,date,jsonb,text,date) rows 1;

create view public.funding_catalog with (security_invoker=true) as
 select f.*,w.availability,w.current_due,w.window_reason
 from public.funding_opportunities f
 cross join lateral public.funding_window(f.status,f.forecasted,f.close_date,f.next_due,
 f.expiration_date,f.receipt_cycles,f.raw_payload_json#>>'{summary,close_date_description}',
 (now() at time zone 'America/Los_Angeles')::date) w;
grant select on public.funding_catalog to authenticated,service_role;

-- Freeze pre-existing missed records separately from the original launch.
-- A later recovery of a missing document must never create a paid first review.
create table public.fit_v3_browser_backlog(
 opportunity_id uuid primary key references public.funding_opportunities on delete cascade,
 registered_at timestamptz not null default now(), completed_at timestamptz
);
alter table public.fit_v3_browser_backlog enable row level security;
revoke all on public.fit_v3_browser_backlog from public,anon,authenticated;
grant select,insert,update on public.fit_v3_browser_backlog to service_role;
insert into public.fit_v3_browser_backlog(opportunity_id)
 select f.id from public.funding_opportunities f
 where f.status is distinct from 'forecasted' and not f.forecasted and
 (f.status is null or f.status not in ('closed','archived'))
 and coalesce(f.next_due,f.close_date,'infinity'::date)>='2026-12-22'
 and not exists(select from public.fit_v3_jobs j where j.opportunity_id=f.id);

-- Prefer the most recently revised copy of the same agency/number/title.
-- Expose every copy in coverage, while assessing a single current record.
create view public.fit_v3_inventory with (security_invoker=true) as
 select f.id, f.availability,f.current_due,f.window_reason,f.opportunity_number,
 f.agency_code,f.title,f.guide_fetch_status,
 (b.opportunity_id is not null and b.completed_at is null) browser_only,
 case when f.availability='open' then row_number() over(
 partition by f.availability,f.agency_code,nullif(upper(trim(f.opportunity_number)),''),lower(trim(f.title))
 order by f.source_updated_at desc nulls last, f.created_at desc, f.id) else 1 end copy_number,
 f.guide_sections is not null has_sections
 from public.funding_catalog f left join public.fit_v3_browser_backlog b on b.opportunity_id=f.id;
revoke all on public.fit_v3_inventory from public,anon,authenticated;
grant select on public.fit_v3_inventory to service_role;

-- Independently protect reservations, including work already queued before
-- a deadline changed. fit_v3_reserve rechecks this view under the budget lock.
alter view public.fit_v3_next rename to fit_v3_stage_candidates;
create view public.fit_v3_next with (security_invoker=true) as
 select q.* from public.fit_v3_stage_candidates q join public.fit_v3_inventory f on f.id=q.opportunity_id
 where f.availability='open' and f.copy_number=1 and not f.browser_only;
revoke all on public.fit_v3_next from public,anon,authenticated;
grant select on public.fit_v3_next to service_role;

-- A completed browser notice is published atomically, after the intake has
-- validated all direct answers, eligibility screens and both required reviews.
create function public.fit_v3_browser_publish(notice uuid, items jsonb) returns integer
language plpgsql set search_path=public,pg_temp as $$
declare n integer;
begin
 perform pg_advisory_xact_lock(826122201);
 if not exists(select from fit_v3_inventory where id=notice and browser_only and copy_number=1 and availability='open')
 or jsonb_array_length(items)<1 then raise exception 'Not a pending open browser notice'; end if;
 update fit_v3_jobs set active=false where opportunity_id=notice and active and run is null;
 insert into fit_v3_jobs as j(investigator_id,opportunity_id,token,initial,priority,active,run,citations,screening,structured,challenge)
 select x.investigator_id,notice,x.token,true,false,true,x.run,x.citations,x.screening,x.structured,x.challenge
 from jsonb_to_recordset(items) x(investigator_id uuid,opportunity_id uuid,token text,run jsonb,citations jsonb,screening jsonb,structured jsonb,challenge jsonb)
 where x.opportunity_id=notice and x.run->>'model' like 'Claude %'
 and x.run->'inputTokens'='null'::jsonb and x.run->'outputTokens'='null'::jsonb
 and x.screening->>'source'='browser'
 and (x.run#>>'{answer,grade}' in ('Exploratory','Poor') or
 (x.structured#>>'{run,model}' like 'Claude %' and x.challenge#>>'{run,model}' like 'Claude %'))
 on conflict(investigator_id,opportunity_id,token) do update
 set initial=true,active=true,run=excluded.run,citations=excluded.citations,screening=excluded.screening,
 structured=excluded.structured,challenge=excluded.challenge where j.run is null;
 get diagnostics n=row_count;
 if n<>jsonb_array_length(items) then raise exception 'Invalid or conflicting browser results'; end if;
 update fit_v3_browser_backlog set completed_at=now() where opportunity_id=notice;
 return n;
end $$;
revoke all on function public.fit_v3_browser_publish(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fit_v3_browser_publish(uuid,jsonb) to service_role;

-- Apply availability before releasing any outreach, including prior recommendations.
create or replace view public.fit_v3_results with (security_invoker=true) as
select j.investigator_id,j.opportunity_id,'fit-v3'::text engine_version,
 jsonb_build_object('v3',jsonb_build_object(
 'answer',picked.opinion->'answer','model',picked.opinion->>'model','citations',picked.citations,
 'source',case when j.initial then 'browser' else 'batch' end,
 'screening',j.screening,'review',j.eligibility_reviews->-1,'status',e.status,'parent',e.parent,'route',r.route,
 'reviews',jsonb_build_object('direct',g.d,'structured',g.s,'challenge',g.c,'state',decision.state,
 'selected',picked.opinion->>'mode','decision',j.science_reviews->-1,'version',jsonb_array_length(j.science_reviews))),
 'E',case when e.status='Ineligible' then 0 end) components,
 '{}'::text[] caps, case decision.grade when 'Strong' then 3 when 'Moderate' then 2 when 'Exploratory' then 1 else 0 end score,
 lower(decision.grade) tier,jsonb_build_object('engine','fit-v3') provenance,
 null::jsonb adjudication,picked.opinion#>>'{answer,reason}' rationale,
 case when decision.grade='Poor' then picked.opinion#>>'{answer,reason}' end why_not,
 picked.opinion#>>'{answer,gap}' gap,array['fit-v3'] flags,(picked.opinion->>'at')::timestamptz computed_at,
 e.parent is_parent,e.status eligibility_status,r.route outreach_status,j.token,
 jsonb_array_length(j.eligibility_reviews) review_version
from public.fit_v3_jobs j join public.funding_catalog f on f.id=j.opportunity_id
cross join lateral (select
 j.run#>>'{answer,grade}' d,j.structured#>>'{run,answer,grade}' s,j.challenge#>>'{run,answer,grade}' c,
 j.science_reviews->-1->>'grade' manual
) g
cross join lateral (select
 coalesce(f.title ~* '\((Type [0-9]+ +)?Parent\M',false) parent,
 coalesce(j.eligibility_reviews->-1->>'status',
 case when 'excluded' in (j.structured#>>'{run,answer,eligibility}',j.challenge#>>'{run,answer,eligibility}')
   and coalesce(j.screening->>'status','') not in ('Likely ineligible','Ineligible') then 'Verification needed' end,
 j.screening->>'status',case j.run#>>'{answer,eligibility}' when 'supported' then 'Likely eligible' when 'excluded' then 'Ineligible' end) status,
 coalesce(f.title ~* '\(Parent +K[0-9]{2}\M' and
 length(trim(coalesce(j.eligibility_reviews->-1->>'career_timing',j.screening->>'career_timing','')))>0,false) career
) e
cross join lateral (select public.fit_v3_route(e.parent,e.career,e.status) route,
 public.fit_v3_consensus(g.d,g.s,g.c) majority) base
cross join lateral (select
 case when g.d not in ('Strong','Moderate') then 'Direct only'
 when g.c is null and j.initial and base.route<>'Pass' then 'Direct only'
 when g.c is null then 'Pending'
 when g.manual is not null then 'Resolved'
 when base.majority is null then 'Needs review'
 else 'Reviewed' end state,
 coalesce(g.manual,base.majority,g.d) grade
) decision
cross join lateral (select case
 when f.availability<>'open' then 'Hold'
 when base.route<>'Pass' then base.route
 when decision.state in ('Pending','Needs review') then 'Review'
 when decision.state='Resolved' and decision.grade not in ('Strong','Moderate') then 'Suppress'
 else 'Pass' end route) r
cross join lateral (select
 case when decision.state in ('Reviewed','Resolved') and g.c=decision.grade then j.challenge->'run'
      when decision.state in ('Reviewed','Resolved') and g.s=decision.grade then j.structured->'run'
      else j.run end opinion,
 case when decision.state in ('Reviewed','Resolved') and g.c=decision.grade then j.challenge->'citations'
      when decision.state in ('Reviewed','Resolved') and g.s=decision.grade then j.structured->'citations'
      else j.citations end citations
) picked
where j.active and j.run is not null;

notify pgrst, 'reload schema';
