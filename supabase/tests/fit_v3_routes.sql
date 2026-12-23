-- Run after the Fit-v3 migrations, with psql -v ON_ERROR_STOP=1.
do $$
begin
 if exists (
 select from (values
  (false,false,'Likely eligible','Pass'),(false,false,'Confirmed','Pass'),
  (false,false,'Verification needed','Review'),(false,false,null,'Review'),
  (false,false,'Likely ineligible','Hold'),(false,false,'Ineligible','Suppress'),
  (true,false,'Confirmed','Parent only'),(true,true,'Likely eligible','Parent only'),
  (true,true,'Confirmed','Pass'),(true,true,'Verification needed','Review'),
  (true,true,'Ineligible','Suppress')
 ) v(parent,career,status,expected)
 where public.fit_v3_route(parent,career,status) is distinct from expected
 ) then raise exception 'Unexpected outreach decision'; end if;
 if exists(select from public.fit_v3_recommendations where eligibility_status is null or eligibility_status not in ('Confirmed','Likely eligible'))
 then raise exception 'An unscreened pair reached outreach'; end if;
end $$;

-- Confirmed eligibility takes precedence only within a scientific grade.
do $$
begin
 if exists (
   select from public.fit_v3_recommendations
   where eligibility_priority is distinct from
     case eligibility_status when 'Confirmed' then 0 when 'Likely eligible' then 1 end
 ) then raise exception 'Unexpected eligibility priority'; end if;
 if exists (
   select from public.fit_v3_results r
   where r.outreach_status='Pass' and not exists (
     select from public.fit_v3_recommendations m
     where m.investigator_id=r.investigator_id and m.opportunity_id=r.opportunity_id
       and m.tier=r.tier and m.score=r.score
   )
 ) then raise exception 'Priority changed a scientific grade or dropped a recommendation'; end if;
end $$;
