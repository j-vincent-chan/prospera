-- One row per Atlas person with the handful of numbers a list of people
-- needs: how many accepted papers, over which years, how many they led, how
-- many award families and trials, the last year an award was funded, and
-- how many awards are active and the latest day one of those ends ("active"
-- as Atlas worked it out on the day it fetched the grants, not today).
--
-- The People list must not read 8,000 papers to print 88 rows, so the
-- database counts them. The counts follow Atlas's own page: a correction
-- notice and a retracted paper are not counted, and "led" means first, last
-- or sole author.
--
-- investigator_id is Prospera's own record for the person, from
-- atlas_person_links; null until the sync has linked or made one.
--
-- A view over the copy: it holds nothing of its own, and it is read with the
-- reader's own rights (security_invoker), so the copy's access rules apply.

create or replace view public.atlas_people_summary
with (security_invoker = true) as
select
  i.person_id,
  i.case_id,
  i.name,
  i.orcid,
  i.profile_url,
  l.investigator_id,
  p.degrees,
  p.title,
  p.department,
  p.position_line,
  p.research_brief,
  p.nih_profile,
  p.grants_checked_on,
  p.trials_checked_on,
  coalesce(w.accepted_papers, 0)::integer as accepted_papers,
  coalesce(w.led_papers, 0)::integer as led_papers,
  w.first_year,
  w.last_year,
  coalesce(g.award_families, 0)::integer as award_families,
  coalesce(g.active_awards, 0)::integer as active_awards,
  g.latest_active_project_end,
  g.last_funded_year,
  coalesce(t.trials, 0)::integer as trials
from public.atlas_investigators i
left join public.atlas_person_links l on l.person_id = i.person_id
left join public.atlas_profiles p on p.person_id = i.person_id
left join (
  select person_id,
         count(*) as accepted_papers,
         count(*) filter (where author_role in ('first', 'last', 'sole')) as led_papers,
         min(year) as first_year,
         max(year) as last_year
  from public.atlas_papers
  where not is_correction_notice and not retracted
  group by person_id
) w on w.person_id = i.person_id
left join (
  select person_id,
         count(*) as award_families,
         count(*) filter (where status = 'active') as active_awards,
         max(project_end) filter (where status = 'active') as latest_active_project_end,
         max(last_funded_year) as last_funded_year
  from public.atlas_grants
  group by person_id
) g on g.person_id = i.person_id
left join (
  select person_id, count(*) as trials
  from public.atlas_trials
  group by person_id
) t on t.person_id = i.person_id;

comment on view public.atlas_people_summary is
  'One row per Atlas person for lists: name, position, Prospera investigator_id (from atlas_person_links), and counts taken from the copy the way Atlas''s own page counts them (no correction notices, no retracted papers; led = first, last or sole author). Holds nothing of its own.';

revoke all on public.atlas_people_summary from public, anon;
grant select on public.atlas_people_summary to authenticated, service_role;

notify pgrst, 'reload schema';
