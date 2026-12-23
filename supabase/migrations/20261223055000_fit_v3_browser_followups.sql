-- A launch Parent held by existing rules has no paid stage due. New browser
-- imports already have both results when they are published.
-- Aggregate public notice counts only. Access through the team-gated page.
create or replace view public.fit_v3_coverage with (security_invoker=true) as
with progress as (
 select opportunity_id, count(*) shortlist, count(run) assessed,
 count(*) filter(where run#>>'{answer,grade}' in ('Strong','Moderate')
   and challenge is null and not initial) followups
 from public.fit_v3_jobs where active group by opportunity_id
)
select f.*,coalesce(p.shortlist,0) shortlist,coalesce(p.assessed,0) assessed,
 case
 when availability='review' then 'Check dates'
 when availability<>'open' then 'Excluded'
 when copy_number>1 then 'Duplicate'
 when not has_sections or nullif(trim(opportunity_number),'') is null then 'Missing evidence'
 when browser_only then 'Browser review'
 when p.assessed is null or p.assessed<p.shortlist then 'Pending'
 when p.followups>0 then 'Follow-up'
 else 'Assessed' end coverage
from public.fit_v3_inventory f left join progress p on p.opportunity_id=f.id;
revoke all on public.fit_v3_coverage from public,anon,authenticated;
grant select on public.fit_v3_coverage to service_role;
notify pgrst, 'reload schema';
