-- Source status reconciliation.
--
-- funding_opportunities.status holds the sponsor's official status as
-- Simpler.Grants.gov reports it (posted, forecasted, closed, archived). Until
-- now the sync only ever wrote the first two: a notice that Simpler later
-- closed, archived or took down kept the last status Prospera had seen. The
-- sync now reconciles every stored notice against the source's full listing
-- and stores what the source says, plus one word of Prospera's own:
-- "removed", for a record Simpler no longer publishes at all.
--
-- Nothing here deletes or rewrites a notice. Assessments, watches, outreach
-- and decisions hang off the notice's id, which does not change.

alter table public.funding_opportunities
  add column if not exists source_last_seen_at timestamptz,
  add column if not exists source_status_checked_at timestamptz;

comment on column public.funding_opportunities.status is
  'Source status: the sponsor''s official status from Simpler.Grants.gov (posted, forecasted, closed, archived), or removed when Simpler no longer publishes the record. Whether the notice is actionable is a separate question, answered by funding_catalog.availability.';
comment on column public.funding_opportunities.source_last_seen_at is
  'When the notice was last present in the source''s listing of current (open or forecast) notices.';
comment on column public.funding_opportunities.source_status_checked_at is
  'When the source status was last confirmed against the source, by its listing or by asking about the notice directly.';

create index if not exists funding_opportunities_source_status_idx
  on public.funding_opportunities (source_system, status);

-- One row for each change in a notice's place in the source's listings:
-- first seen, status moved (a forecast opened; a notice closed, was archived
-- or removed; a closed notice listed again), or revised by the source (with
-- the old and new deadline when that is what moved). The audit trail behind
-- Data sources, and how a status can be traced without the sync's own logs.
create table if not exists public.funding_source_events (
  id bigint generated always as identity primary key,
  opportunity_id uuid not null references public.funding_opportunities on delete cascade,
  run_id uuid references public.sync_job_logs on delete set null,
  kind text not null check (kind in ('added', 'status', 'updated')),
  from_status text,
  to_status text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists funding_source_events_created_idx on public.funding_source_events (created_at desc);
create index if not exists funding_source_events_opportunity_idx on public.funding_source_events (opportunity_id, created_at desc);
create index if not exists funding_source_events_run_idx on public.funding_source_events (run_id);

alter table public.funding_source_events enable row level security;
revoke all on public.funding_source_events from public, anon, authenticated;
grant select on public.funding_source_events to authenticated;
grant select, insert on public.funding_source_events to service_role;
drop policy if exists read_funding_source_events on public.funding_source_events;
create policy read_funding_source_events on public.funding_source_events for select to authenticated using (true);

-- The window function, unchanged except for one branch: a notice the source
-- no longer publishes is not actionable, and says why. Every other branch is
-- as 20261223053000 left it.
create or replace function public.funding_window(
 state text, forecast boolean, closes date, stored date, expires date,
 cycles jsonb, note text, today date
) returns table(availability text,current_due date,window_reason text)
language plpgsql immutable parallel safe rows 1 set search_path=public,pg_temp as $$
declare upcoming date; last_date date;
begin
 availability:='closed';
 if state in ('closed','archived') then window_reason:='Closed by sponsor';
 elsif state='removed' then window_reason:='No longer listed by the sponsor';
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

notify pgrst, 'reload schema';
