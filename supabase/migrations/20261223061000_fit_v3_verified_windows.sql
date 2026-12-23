-- Public sponsor findings tied to the source version. The service role
-- writes only public reasons and source links. No change to raw source dates.
create table public.funding_window_checks(
 opportunity_id uuid primary key references public.funding_opportunities on delete cascade,
 source_version timestamptz, document_version text,
 finding text not null check(finding in ('closed','review','rolling')),
 reason text not null check(length(trim(reason))>0),
 source_url text not null check(source_url like 'https://%'),
 checked_at timestamptz not null default now()
);
alter table public.funding_window_checks enable row level security;
revoke all on public.funding_window_checks from public,anon,authenticated;
grant select on public.funding_window_checks to authenticated;
grant select,insert,update,delete on public.funding_window_checks to service_role;
create policy read_public_window_checks on public.funding_window_checks for select to authenticated using(true);

create or replace view public.funding_catalog with (security_invoker=true) as
 select f.*,
 case when s.reason is not null then 'closed'
      when w.availability in ('open','review') and c.finding is not null
      then case when c.finding='rolling' then 'open' else c.finding end
      else w.availability end availability,
 case when s.reason is null and c.finding is null then w.current_due end current_due,
 coalesce(s.reason,case when w.availability in ('open','review') then
   case when c.finding='rolling' then 'Rolling applications' else c.reason end end,w.window_reason) window_reason
 from public.funding_opportunities f
 left join public.funding_window_checks c
   on c.opportunity_id=f.id and c.source_version is not distinct from f.source_updated_at
   and c.document_version is not distinct from f.announcement_text_hash
 cross join lateral public.funding_window(f.status,f.forecasted,f.close_date,f.next_due,
 f.expiration_date,f.receipt_cycles,f.raw_payload_json#>>'{summary,close_date_description}',
 (now() at time zone 'America/Los_Angeles')::date) w
 cross join lateral (select case
   when w.availability not in ('review','open') then null
   when lower(trim(f.title))='testing the grant submission process from start to finish'
     then 'Submission test only'
   when f.opportunity_number like 'RFA-%-18-000'
     and trim(regexp_replace(f.raw_payload_json#>>'{summary,summary_description}','<[^>]*>','','g')) ilike 'Submit application as necessary for Type 6 Applications%'
     then 'Administrative submission only'
   when f.agency_code='NSF' and f.guide_source='landing_page' then
     case when f.guide_sections#>>'{0,text}' ilike '%is currently waiting for a new publication%'
          then 'Sponsor reports no upcoming dates and is awaiting a new publication'
          when f.guide_sections#>>'{0,text}' ilike '%Archived funding opportunity%'
          then 'Sponsor archived the announcement' end
 end as reason offset 0) s;
notify pgrst, 'reload schema';
