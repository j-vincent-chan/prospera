-- What a funding announcement asks for, as one stored answer per notice.
--
-- Before this, three separate tests named a notice a parent announcement or
-- a targeted one, and they disagreed:
--   * rd_announcement_class called every PA- and PAR- number 'parent_notice'
--     (508 notices on 2026-12-25, of which 54 carry the sponsor's Parent
--     designation);
--   * fit_v3_results.is_parent and Orbit tested the title;
--   * Orbit's "Targeted" tag tested for an RFA- number.
-- From here on every reader uses funding_opportunities.announcement_scope.
-- See src/lib/funding-opportunities/announcement-scope.ts for how it is
-- reached. Only 'parent' keeps a notice out of routine matching; a notice
-- with no answer yet (null) is matched.

alter table public.funding_opportunities
  add column if not exists announcement_scope text,
  add column if not exists announcement_scope_basis text,
  add column if not exists announcement_scope_reason text,
  add column if not exists announcement_scope_evidence jsonb,
  add column if not exists announcement_scope_text_hash text,
  add column if not exists announcement_scope_at timestamptz;

alter table public.funding_opportunities
  drop constraint if exists funding_opportunities_announcement_scope_check,
  add constraint funding_opportunities_announcement_scope_check
    check (announcement_scope is null or announcement_scope in ('parent','broad_targeted','scientific','eligibility','uncertain')),
  drop constraint if exists funding_opportunities_announcement_scope_basis_check,
  add constraint funding_opportunities_announcement_scope_basis_check
    check (announcement_scope_basis is null or announcement_scope_basis in ('sponsor_designation','assessment','reviewer')),
  -- A parent announcement always says on what ground it is one.
  drop constraint if exists funding_opportunities_announcement_scope_parent_check,
  add constraint funding_opportunities_announcement_scope_parent_check
    check (announcement_scope is distinct from 'parent' or announcement_scope_basis is not null);

comment on column public.funding_opportunities.announcement_scope is
  'What the notice asks for: parent (an award type and nothing else; kept out of routine matching), broad_targeted, scientific, eligibility, uncertain. Null = not yet classified, and matched.';
comment on column public.funding_opportunities.announcement_scope_basis is
  'Why: sponsor_designation (the sponsor names it a Parent announcement in the title), assessment (a reading of the announcement text, with a quotation in announcement_scope_evidence), reviewer (a person decided).';

-- The number series is its own fact. 'parent_notice' stays a permitted value
-- so that the code deployed before this migration can still write it.
alter table public.funding_opportunities
  drop constraint if exists funding_opportunities_rd_announcement_class_check,
  add constraint funding_opportunities_rd_announcement_class_check
    check (rd_announcement_class in ('unknown','parent_notice','program_announcement','targeted_rfa','nos','other'));

-- Every change of scope is kept, with what stood before it.
create table if not exists public.funding_announcement_scope_log (
  id bigint generated always as identity primary key,
  opportunity_id uuid not null references public.funding_opportunities(id) on delete cascade,
  changed_at timestamptz not null default now(),
  source text not null default 'update',
  prior jsonb not null,
  next jsonb not null
);
create index if not exists funding_announcement_scope_log_opportunity_idx on public.funding_announcement_scope_log (opportunity_id, changed_at);
alter table public.funding_announcement_scope_log enable row level security;
drop policy if exists funding_announcement_scope_log_read on public.funding_announcement_scope_log;
create policy funding_announcement_scope_log_read on public.funding_announcement_scope_log for select to authenticated using (true);
revoke all on public.funding_announcement_scope_log from public, anon, authenticated;
grant select on public.funding_announcement_scope_log to authenticated;
grant all on public.funding_announcement_scope_log to service_role;

-- The classification as it stood before this migration, once, for every
-- notice either old test called a parent. This is the record to roll back to.
insert into public.funding_announcement_scope_log (opportunity_id, source, prior, next)
select f.id, 'baseline 2026-12-25',
  jsonb_build_object('rd_announcement_class', f.rd_announcement_class,
    'fit_v3_is_parent', f.title ~* '\((Type [0-9]+ +)?Parent\M',
    'announcement_scope', f.announcement_scope),
  jsonb_build_object('rd_announcement_class', case when f.rd_announcement_class = 'parent_notice' then 'program_announcement' else f.rd_announcement_class end,
    'announcement_scope', case when f.title ~* '\((Type [0-9]+ +)?Parent\M' then 'parent' end,
    'announcement_scope_basis', case when f.title ~* '\((Type [0-9]+ +)?Parent\M' then 'sponsor_designation' end)
from public.funding_opportunities f
where (f.rd_announcement_class = 'parent_notice' or f.title ~* '\((Type [0-9]+ +)?Parent\M')
  and not exists (select 1 from public.funding_announcement_scope_log l where l.opportunity_id = f.id and l.source like 'baseline%');

-- The sponsor's designation, for the notices already stored. The same test
-- is sponsorParentDesignation() in the application, which keeps it true for
-- notices that arrive later.
update public.funding_opportunities f set
  announcement_scope = 'parent',
  announcement_scope_basis = 'sponsor_designation',
  announcement_scope_reason = 'The sponsor names this a parent announcement in its title: “' || regexp_replace((regexp_match(f.title, '\((?:Type\s+\d+\s+)?Parent[^)]*\)?', 'i'))[1], '\s+', ' ', 'g') || '”. It sets out an award type and no research area of its own.',
  announcement_scope_evidence = jsonb_build_object('designation', regexp_replace((regexp_match(f.title, '\((?:Type\s+\d+\s+)?Parent[^)]*\)?', 'i'))[1], '\s+', ' ', 'g')),
  announcement_scope_at = now()
where f.title ~* '\((Type [0-9]+ +)?Parent\M' and f.announcement_scope is null;

-- A PA or PAR number is a program announcement, not a parent announcement.
update public.funding_opportunities set rd_announcement_class = 'program_announcement' where rd_announcement_class = 'parent_notice';

create or replace function public.funding_announcement_scope_audit() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  insert into public.funding_announcement_scope_log (opportunity_id, prior, next)
  values (new.id,
    jsonb_build_object('announcement_scope', old.announcement_scope, 'announcement_scope_basis', old.announcement_scope_basis,
      'announcement_scope_reason', old.announcement_scope_reason, 'announcement_scope_evidence', old.announcement_scope_evidence,
      'announcement_scope_text_hash', old.announcement_scope_text_hash, 'announcement_scope_at', old.announcement_scope_at,
      'rd_announcement_class', old.rd_announcement_class),
    jsonb_build_object('announcement_scope', new.announcement_scope, 'announcement_scope_basis', new.announcement_scope_basis,
      'announcement_scope_reason', new.announcement_scope_reason, 'announcement_scope_evidence', new.announcement_scope_evidence,
      'announcement_scope_text_hash', new.announcement_scope_text_hash, 'announcement_scope_at', new.announcement_scope_at,
      'rd_announcement_class', new.rd_announcement_class));
  return new;
end $$;
drop trigger if exists tr_funding_announcement_scope_audit on public.funding_opportunities;
create trigger tr_funding_announcement_scope_audit
  after update of announcement_scope, announcement_scope_basis, announcement_scope_reason, announcement_scope_evidence on public.funding_opportunities
  for each row when (old.announcement_scope is distinct from new.announcement_scope
    or old.announcement_scope_basis is distinct from new.announcement_scope_basis
    or old.announcement_scope_reason is distinct from new.announcement_scope_reason
    or old.announcement_scope_evidence is distinct from new.announcement_scope_evidence)
  execute function public.funding_announcement_scope_audit();

-- The catalog view lists its columns one by one, so the new ones are added
-- at its end. Everything before them is the view as it stood.
create or replace view public.funding_catalog with (security_invoker=true) as
 SELECT f.id,
    f.source_system,
    f.source_opportunity_id,
    f.opportunity_number,
    f.title,
    f.agency,
    f.agency_code,
    f.posted_date,
    f.close_date,
    f.forecasted,
    f.status,
    f.funding_instrument,
    f.category,
    f.applicant_types,
    f.award_floor,
    f.award_ceiling,
    f.description,
    f.raw_payload_json,
    f.nih_bias_score,
    f.is_nih_relevant,
    f.created_at,
    f.updated_at,
    f.activity_families,
    f.clinical_trial_mode,
    f.nih_ic_tokens,
    f.rd_announcement_class,
    f.rd_research_pathway,
    f.rd_investigator_tags,
    f.rd_mechanism_type,
    f.rd_collaboration,
    f.rd_human_subjects,
    f.opportunity_class,
    f.receipt_cycles,
    f.cycles_source,
    f.standard_dates_apply,
    f.next_due,
    f.open_date,
    f.loi_due,
    f.loi_note,
    f.expiration_date,
    f.earliest_start,
    f.activity_code,
    f.activity_title,
    f.reissue_of,
    f.companion_of,
    f.related_notices,
    f.clinical_trial_note,
    f.guide_url,
    f.guide_fetched_at,
    f.guide_fetch_status,
    f.guide_last_change,
    f.exemplars_fetched_at,
    f.exemplars_fetch_status,
    f.exemplars_count,
    f.exemplars_lineage,
    f.guide_sections,
    f.clinical_trial_designation,
    f.program_division,
    f.guide_html_hash,
    f.guide_source,
    f.source_updated_at,
    f.announcement_kind,
    f.announcement_text_hash,
    f.nih_ic_source,
    f.nih_ic_reason,
        CASE
            WHEN s.reason IS NOT NULL THEN 'closed'::text
            WHEN (w.availability = ANY (ARRAY['open'::text, 'review'::text])) AND c.finding IS NOT NULL THEN
            CASE
                WHEN c.finding = 'rolling'::text THEN 'open'::text
                ELSE c.finding
            END
            ELSE w.availability
        END AS availability,
        CASE
            WHEN s.reason IS NULL AND c.finding IS NULL THEN w.current_due
            ELSE NULL::date
        END AS current_due,
    COALESCE(s.reason,
        CASE
            WHEN w.availability = ANY (ARRAY['open'::text, 'review'::text]) THEN
            CASE
                WHEN c.finding = 'rolling'::text THEN 'Rolling applications'::text
                ELSE c.reason
            END
            ELSE NULL::text
        END, w.window_reason) AS window_reason,
    f.announcement_scope,
    f.announcement_scope_basis,
    f.announcement_scope_reason
   FROM funding_opportunities f
     LEFT JOIN funding_window_checks c ON c.opportunity_id = f.id AND NOT c.source_version IS DISTINCT FROM f.source_updated_at AND NOT c.document_version IS DISTINCT FROM f.announcement_text_hash
     CROSS JOIN LATERAL funding_window(f.status, f.forecasted, f.close_date, f.next_due, f.expiration_date, f.receipt_cycles, f.raw_payload_json #>> '{summary,close_date_description}'::text[], (now() AT TIME ZONE 'America/Los_Angeles'::text)::date) w(availability, current_due, window_reason)
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN w.availability <> ALL (ARRAY['review'::text, 'open'::text]) THEN NULL::text
                    WHEN lower(TRIM(BOTH FROM f.title)) = 'testing the grant submission process from start to finish'::text THEN 'Submission test only'::text
                    WHEN f.opportunity_number ~~ 'RFA-%-18-000'::text AND TRIM(BOTH FROM regexp_replace(f.raw_payload_json #>> '{summary,summary_description}'::text[], '<[^>]*>'::text, ''::text, 'g'::text)) ~~* 'Submit application as necessary for Type 6 Applications%'::text THEN 'Administrative submission only'::text
                    WHEN f.agency_code = 'NSF'::text AND f.guide_source = 'landing_page'::text THEN
                    CASE
                        WHEN (f.guide_sections #>> '{0,text}'::text[]) ~~* '%is currently waiting for a new publication%'::text THEN 'Sponsor reports no upcoming dates and is awaiting a new publication'::text
                        WHEN (f.guide_sections #>> '{0,text}'::text[]) ~~* '%Archived funding opportunity%'::text THEN 'Sponsor archived the announcement'::text
                        ELSE NULL::text
                    END
                    ELSE NULL::text
                END AS reason
         OFFSET 0) s;

-- The one change to the results view: a pair is a parent pair when the
-- notice's stored scope says so, not when its title matches a pattern.
create or replace view public.fit_v3_results with (security_invoker=true) as
 SELECT j.investigator_id,
    j.opportunity_id,
    'fit-v3'::text AS engine_version,
    jsonb_build_object('v3', jsonb_build_object('answer', picked.opinion -> 'answer'::text, 'model', picked.opinion ->> 'model'::text, 'citations', picked.citations, 'source',
        CASE
            WHEN j.initial THEN 'browser'::text
            ELSE 'batch'::text
        END, 'screening', j.screening, 'review', j.eligibility_reviews -> '-1'::integer, 'status', e.status, 'parent', e.parent, 'route', r.route, 'reviews', jsonb_build_object('direct', g.d, 'structured', g.s, 'challenge', g.c, 'state', decision.state, 'selected', picked.opinion ->> 'mode'::text, 'decision', j.science_reviews -> '-1'::integer, 'version', jsonb_array_length(j.science_reviews))), 'E',
        CASE
            WHEN e.status = 'Ineligible'::text THEN 0
            ELSE NULL::integer
        END) AS components,
    '{}'::text[] AS caps,
        CASE decision.grade
            WHEN 'Strong'::text THEN 3
            WHEN 'Moderate'::text THEN 2
            WHEN 'Exploratory'::text THEN 1
            ELSE 0
        END AS score,
    lower(decision.grade) AS tier,
    jsonb_build_object('engine', 'fit-v3') AS provenance,
    NULL::jsonb AS adjudication,
    picked.opinion #>> '{answer,reason}'::text[] AS rationale,
        CASE
            WHEN decision.grade = 'Poor'::text THEN picked.opinion #>> '{answer,reason}'::text[]
            ELSE NULL::text
        END AS why_not,
    picked.opinion #>> '{answer,gap}'::text[] AS gap,
    ARRAY['fit-v3'::text] AS flags,
    (picked.opinion ->> 'at'::text)::timestamp with time zone AS computed_at,
    e.parent AS is_parent,
    e.status AS eligibility_status,
    r.route AS outreach_status,
    j.token,
    jsonb_array_length(j.eligibility_reviews) AS review_version
   FROM fit_v3_jobs j
     JOIN funding_catalog f ON f.id = j.opportunity_id
     CROSS JOIN LATERAL ( SELECT j.run #>> '{answer,grade}'::text[] AS d,
            j.structured #>> '{run,answer,grade}'::text[] AS s,
            j.challenge #>> '{run,answer,grade}'::text[] AS c,
            (j.science_reviews -> '-1'::integer) ->> 'grade'::text AS manual) g
     CROSS JOIN LATERAL ( SELECT COALESCE(f.announcement_scope = 'parent'::text, false) AS parent,
            COALESCE((j.eligibility_reviews -> '-1'::integer) ->> 'status'::text,
                CASE
                    WHEN ('excluded'::text = ANY (ARRAY[j.structured #>> '{run,answer,eligibility}'::text[], j.challenge #>> '{run,answer,eligibility}'::text[]])) AND (COALESCE(j.screening ->> 'status'::text, ''::text) <> ALL (ARRAY['Likely ineligible'::text, 'Ineligible'::text])) THEN 'Verification needed'::text
                    ELSE NULL::text
                END, j.screening ->> 'status'::text,
                CASE j.run #>> '{answer,eligibility}'::text[]
                    WHEN 'supported'::text THEN 'Likely eligible'::text
                    WHEN 'excluded'::text THEN 'Ineligible'::text
                    ELSE NULL::text
                END) AS status,
            COALESCE(f.title ~* '\(Parent +K[0-9]{2}\M'::text AND length(TRIM(BOTH FROM COALESCE((j.eligibility_reviews -> '-1'::integer) ->> 'career_timing'::text, j.screening ->> 'career_timing'::text, ''::text))) > 0, false) AS career) e
     CROSS JOIN LATERAL ( SELECT fit_v3_route(e.parent, e.career, e.status) AS route,
            fit_v3_consensus(g.d, g.s, g.c) AS majority) base
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN g.d <> ALL (ARRAY['Strong'::text, 'Moderate'::text]) THEN 'Direct only'::text
                    WHEN g.c IS NULL AND j.initial AND base.route <> 'Pass'::text THEN 'Direct only'::text
                    WHEN g.c IS NULL THEN 'Pending'::text
                    WHEN g.manual IS NOT NULL THEN 'Resolved'::text
                    WHEN base.majority IS NULL THEN 'Needs review'::text
                    ELSE 'Reviewed'::text
                END AS state,
            COALESCE(g.manual, base.majority, g.d) AS grade) decision
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN f.availability <> 'open'::text THEN 'Hold'::text
                    WHEN base.route <> 'Pass'::text THEN base.route
                    WHEN decision.state = ANY (ARRAY['Pending'::text, 'Needs review'::text]) THEN 'Review'::text
                    WHEN decision.state = 'Resolved'::text AND (decision.grade <> ALL (ARRAY['Strong'::text, 'Moderate'::text])) THEN 'Suppress'::text
                    ELSE 'Pass'::text
                END AS route) r
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN (decision.state = ANY (ARRAY['Reviewed'::text, 'Resolved'::text])) AND g.c = decision.grade THEN j.challenge -> 'run'::text
                    WHEN (decision.state = ANY (ARRAY['Reviewed'::text, 'Resolved'::text])) AND g.s = decision.grade THEN j.structured -> 'run'::text
                    ELSE j.run
                END AS opinion,
                CASE
                    WHEN (decision.state = ANY (ARRAY['Reviewed'::text, 'Resolved'::text])) AND g.c = decision.grade THEN j.challenge -> 'citations'::text
                    WHEN (decision.state = ANY (ARRAY['Reviewed'::text, 'Resolved'::text])) AND g.s = decision.grade THEN j.structured -> 'citations'::text
                    ELSE j.citations
                END AS citations) picked
  WHERE j.active AND j.run IS NOT NULL;

notify pgrst, 'reload schema';
