-- Read-only checks for the decision function and active review gates.
do $$
declare d text; s text; c text; expected text;
begin
 foreach d in array array['Strong','Moderate'] loop
 foreach s in array array['Strong','Moderate','Exploratory','Poor',null] loop
 foreach c in array array['Strong','Moderate','Exploratory','Poor',null] loop
  expected:=null;
  if s in ('Strong','Moderate') and c in ('Strong','Moderate') then
   expected:=case when (d='Strong')::int+(s='Strong')::int+(c='Strong')::int>=2 then 'Strong' else 'Moderate' end;
  end if;
  if public.fit_v3_consensus(d,s,c) is distinct from expected then raise exception 'Incorrect consensus'; end if;
 end loop;
 end loop;
 end loop;
 if exists(select from public.fit_v3_recommendations where tier in ('strong','moderate')
    and coalesce(components#>>'{v3,reviews,state}','') not in ('Reviewed','Resolved'))
 then raise exception 'Premature recommendation'; end if;
 if exists(select from public.fit_v3_next q join public.fit_v3_jobs j using(investigator_id,opportunity_id,token) where j.initial)
 then raise exception 'Browser-only job in paid queue'; end if;
end $$;
