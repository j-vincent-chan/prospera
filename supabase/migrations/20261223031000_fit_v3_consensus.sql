-- Ratings stay immutable. Return a scientific consensus only when all
-- three grades recommend outreach. A dissent needs a strategist decision.
create function public.fit_v3_consensus(d text,s text,c text) returns text
language sql immutable strict parallel safe as $$
 select case when d in ('Strong','Moderate') and s in ('Strong','Moderate') and c in ('Strong','Moderate')
 then case when d=s or d=c then d else s end end
$$;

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
from public.fit_v3_jobs j join public.funding_opportunities f on f.id=j.opportunity_id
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

-- Retain existing column order so existing recommendation readers keep working.
create or replace view public.fit_v3_ranked with (security_invoker=true) as
select r.*,
 case r.eligibility_status when 'Confirmed' then 0 when 'Likely eligible' then 1 else 2 end eligibility_priority,
 r.components#>>'{v3,reviews,state}' review_state
from public.fit_v3_results r;
notify pgrst, 'reload schema';
