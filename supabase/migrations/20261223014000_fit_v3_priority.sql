-- Order eligibility inside each scientific tier. Keep the scientific score,
-- original assessment, and all existing screening gates unchanged.
create view public.fit_v3_ranked with (security_invoker=true) as
select r.*,
  case r.eligibility_status
    when 'Confirmed' then 0
    when 'Likely eligible' then 1
    else 2
  end as eligibility_priority
from public.fit_v3_results r;

revoke all on public.fit_v3_ranked from public,anon,authenticated;
grant select on public.fit_v3_ranked to authenticated,service_role;

create or replace view public.fit_v3_recommendations with (security_invoker=true) as
select * from public.fit_v3_ranked where outreach_status='Pass';

notify pgrst, 'reload schema';
