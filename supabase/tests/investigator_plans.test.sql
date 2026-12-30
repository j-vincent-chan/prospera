-- Checks migration 20270115100000 (an investigator's own plans) in a real Postgres. Never run
-- this against a real project: it writes. In an empty local database, from the repository root:
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/beta_access.stub.sql \
--        -f supabase/migrations/20270106100000_beta_access.sql \
--        -f supabase/tests/investigator_plans.test.sql  <an empty local database>
--
-- It applies the migration itself, twice. Every check raises on failure.

CREATE FUNCTION public.t(p_name TEXT, p_ok BOOLEAN) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_name; END IF;
  RETURN 'ok  ' || p_name;
END $$;
CREATE FUNCTION public.refused(p_sql TEXT, p_state TEXT) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE = p_state;
END $$;
\pset tuples_only on
\set p '00000000-0000-0000-0000-0000000000d1'
\set n '00000000-0000-0000-0000-0000000000e1'

CREATE TABLE IF NOT EXISTS public.investigators (id uuid primary key);
CREATE TABLE IF NOT EXISTS public.funding_opportunities (id uuid primary key);
INSERT INTO public.investigators (id) VALUES (:'p');
INSERT INTO public.funding_opportunities (id) VALUES (:'n');

\i supabase/migrations/20270115100000_investigator_plans.sql
\i supabase/migrations/20270115100000_investigator_plans.sql

INSERT INTO public.investigator_away_weeks (investigator_id, week_start) VALUES (:'p', '2027-01-04');
SELECT t('a week is named by its Monday', refused(format('INSERT INTO public.investigator_away_weeks VALUES (%L, %L)', :'p', '2027-01-05'), '23514'));
SELECT t('a week is marked once', refused(format('INSERT INTO public.investigator_away_weeks VALUES (%L, %L)', :'p', '2027-01-04'), '23505'));
INSERT INTO public.investigator_notice_notes (investigator_id, opportunity_id, checks) VALUES (:'p', :'n', '{"room":"yes"}');
SELECT t('one row for a person on a notice', refused(format('INSERT INTO public.investigator_notice_notes (investigator_id, opportunity_id) VALUES (%L, %L)', :'p', :'n'), '23505'));
SELECT t('answers are an object', refused(format('UPDATE public.investigator_notice_notes SET checks = %L', '["yes"]'), '23514'));
SELECT t('row-level security is on', (SELECT bool_and(relrowsecurity) FROM pg_class WHERE relname IN ('investigator_away_weeks', 'investigator_notice_notes')));
SELECT t('no policy lets anyone in', NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('investigator_away_weeks', 'investigator_notice_notes') AND permissive = 'PERMISSIVE'));
SELECT t('and both joined the invite-only gate', (SELECT count(*) FROM pg_policies WHERE tablename IN ('investigator_away_weeks', 'investigator_notice_notes') AND policyname = 'beta_gate') = 2);
SET ROLE authenticated;
SELECT public.t('a signed-in user cannot read the weeks', public.refused('SELECT * FROM public.investigator_away_weeks', '42501'));
SELECT public.t('or the notes', public.refused('SELECT * FROM public.investigator_notice_notes', '42501'));
SELECT public.t('or write one', public.refused('DELETE FROM public.investigator_notice_notes', '42501'));
RESET ROLE;
SET ROLE anon;
SELECT public.t('nor can a visitor', public.refused('SELECT * FROM public.investigator_notice_notes', '42501'));
RESET ROLE;
DELETE FROM public.funding_opportunities;
SELECT t('a removed notice takes its notes with it', NOT EXISTS (SELECT 1 FROM public.investigator_notice_notes));
