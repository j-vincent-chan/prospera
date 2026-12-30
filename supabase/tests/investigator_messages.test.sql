-- Checks migration 20270117100000 (messages and the shared checklist) in a real Postgres. Never run
-- this against a real project: it writes. In an empty local database, from the repository root:
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/beta_access.stub.sql \
--        -f supabase/migrations/20270106100000_beta_access.sql \
--        -f supabase/tests/investigator_messages.test.sql  <an empty local database>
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

\set m '00000000-0000-0000-0000-0000000000f1'

CREATE TABLE IF NOT EXISTS public.teams (id uuid primary key);
CREATE TABLE IF NOT EXISTS public.investigators (id uuid primary key);
CREATE TABLE IF NOT EXISTS public.funding_opportunities (id uuid primary key);
INSERT INTO public.teams (id) VALUES (:'m');
INSERT INTO public.investigators (id) VALUES (:'p');
INSERT INTO public.funding_opportunities (id) VALUES (:'n');

\i supabase/migrations/20270117100000_investigator_messages.sql
\i supabase/migrations/20270117100000_investigator_messages.sql

INSERT INTO public.investigator_messages (team_id, investigator_id, opportunity_id, from_side, body, author_id) VALUES (:'m', :'p', :'n', 'office', 'Hello', '00000000-0000-0000-0000-00000000000b');
INSERT INTO public.investigator_tasks (team_id, investigator_id, opportunity_id, from_side, body) VALUES (:'m', :'p', :'n', 'investigator', 'Draft the aims');
SELECT t('a message has words', refused(format('INSERT INTO public.investigator_messages (team_id, investigator_id, opportunity_id, from_side, body) VALUES (%L, %L, %L, %L, %L)', :'m', :'p', :'n', 'office', '  '), '23514'));
SELECT t('and not too many', refused(format('INSERT INTO public.investigator_messages (team_id, investigator_id, opportunity_id, from_side, body) VALUES (%L, %L, %L, %L, repeat(%L, 2001))', :'m', :'p', :'n', 'office', 'a'), '23514'));
SELECT t('it is from one of two sides', refused(format('INSERT INTO public.investigator_messages (team_id, investigator_id, opportunity_id, from_side, body) VALUES (%L, %L, %L, %L, %L)', :'m', :'p', :'n', 'someone', 'a'), '23514'));
SELECT t('it belongs to an office', refused(format('INSERT INTO public.investigator_messages (investigator_id, opportunity_id, from_side, body) VALUES (%L, %L, %L, %L)', :'p', :'n', 'office', 'a'), '23502'));
SELECT t('row-level security is on', (SELECT bool_and(relrowsecurity) FROM pg_class WHERE relname IN ('investigator_messages', 'investigator_tasks')));
SELECT t('no policy lets anyone in', NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('investigator_messages', 'investigator_tasks') AND permissive = 'PERMISSIVE'));
SELECT t('and both joined the invite-only gate', (SELECT count(*) FROM pg_policies WHERE tablename IN ('investigator_messages', 'investigator_tasks') AND policyname = 'beta_gate') = 2);
SET ROLE authenticated;
SELECT public.t('a signed-in user cannot read the messages', public.refused('SELECT * FROM public.investigator_messages', '42501'));
SELECT public.t('or the checklist', public.refused('SELECT * FROM public.investigator_tasks', '42501'));
SELECT public.t('or write one', public.refused('DELETE FROM public.investigator_messages', '42501'));
RESET ROLE;
SET ROLE anon;
SELECT public.t('nor can a visitor', public.refused('SELECT * FROM public.investigator_messages', '42501'));
RESET ROLE;
DELETE FROM auth.users WHERE id = '00000000-0000-0000-0000-00000000000b';
SELECT t('a message outlives the account that wrote it', (SELECT author_id IS NULL FROM public.investigator_messages));
DELETE FROM public.funding_opportunities;
SELECT t('a removed notice takes both with it', NOT EXISTS (SELECT 1 FROM public.investigator_messages) AND NOT EXISTS (SELECT 1 FROM public.investigator_tasks));
