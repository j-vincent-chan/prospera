-- Automatic readings (src/lib/fit/v3/reading-worker.ts): reserve one paid
-- request in the matching ledger.
--
-- A reading's job key is 'reading/<investigator>/<notice>/<answer key>'. The
-- ledger's job key is unique, so one answer is paid for at most once.
--
-- Two limits, both checked under the lock grading uses:
--   - the readings' own amount for the month, passed by the caller and never
--     more than $20 whatever is passed;
--   - the matching budget's ordinary ceiling ($180), which readings share.
--
-- Adds a function and changes nothing that exists. Until the server settings
-- that switch the step on are present, nothing calls it.
create or replace function public.fit_v3_reserve_reading(amount bigint, job text, cap bigint) returns uuid
language plpgsql set search_path=public,pg_temp as $$
declare b jsonb; used bigint; ticket uuid;
begin
 perform pg_advisory_xact_lock(826122201);
 b:=fit_v3_budget();
 if not (b->>'ready')::boolean or amount is null or amount<1 or cap is null or cap<1
    or job is null or job not like 'reading/%' then return null; end if;
 select coalesce(sum(coalesce(actual,reserved)),0) into used from fit_v3_ledger
  where job_key like 'reading/%' and (settled_at is null or settled_at >= date_trunc('month',now(),'UTC'));
 if used+amount > least(cap,20000000) then return null; end if;
 if (b->>'spent')::bigint+(b->>'held')::bigint+amount > 180000000 then return null; end if;
 insert into fit_v3_ledger(reserved,job_key,priority) values(amount,job,false)
 on conflict(job_key) do nothing returning id into ticket;
 return ticket;
end $$;
revoke all on function public.fit_v3_reserve_reading(bigint,text,bigint) from public,anon,authenticated;
grant execute on function public.fit_v3_reserve_reading(bigint,text,bigint) to service_role;
notify pgrst, 'reload schema';
