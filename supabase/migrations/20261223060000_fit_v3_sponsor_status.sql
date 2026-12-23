-- An explicit sponsor suspension takes precedence over a placeholder
-- Grants.gov date. Re-evaluate when the source document is replaced.
create or replace view public.funding_catalog with (security_invoker=true) as
 select f.*,
 case when s.reason is not null then 'closed' else w.availability end availability,
 case when s.reason is null then w.current_due end current_due,
 coalesce(s.reason, w.window_reason) window_reason
 from public.funding_opportunities f
 cross join lateral public.funding_window(f.status,f.forecasted,f.close_date,f.next_due,
 f.expiration_date,f.receipt_cycles,f.raw_payload_json#>>'{summary,close_date_description}',
 (now() at time zone 'America/Los_Angeles')::date) w
 cross join lateral (select case
   when w.availability not in ('review','open') then null
   when lower(trim(f.title))='testing the grant submission process from start to finish'
     then 'Submission test only'
   when f.opportunity_number like 'RFA-%-18-000'
     and trim(f.raw_payload_json#>>'{summary,summary_description}') ilike 'Submit application as necessary for Type 6 Applications%'
     then 'Administrative submission only'
   when f.agency_code='NSF' and f.guide_source='landing_page' then
     case when f.guide_sections#>>'{0,text}' ilike '%is currently waiting for a new publication%'
     then 'Sponsor reports no upcoming dates and is awaiting a new publication' end
 end as reason offset 0) s;
notify pgrst, 'reload schema';
