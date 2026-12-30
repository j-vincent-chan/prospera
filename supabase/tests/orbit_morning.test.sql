-- Checks migrations 20270113100000 (campus open and selected) and 20270114100000 (a person's own
-- morning records) in a real Postgres. Never run this against a real project: it writes.
--
-- In an empty local database, from the repository root:
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/beta_access.stub.sql \
--        -f supabase/migrations/20270106100000_beta_access.sql \
--        -f supabase/tests/orbit_morning.test.sql  <an empty local database>
--
-- It applies the two migrations itself, each twice, after building the few tables they refer to.
-- Every check raises on failure, so the run stops at the first one that does not hold.

CREATE FUNCTION public.t(p_name TEXT, p_ok BOOLEAN) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_name; END IF;
  RETURN 'ok  ' || p_name;
END $$;
-- Whether a statement is refused, and by what kind of refusal.
CREATE FUNCTION public.refused(p_sql TEXT, p_state TEXT) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE = p_state;
END $$;
CREATE FUNCTION public.as_user(p_id TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', p_id, true), set_config('role', 'authenticated', true);
$$;
\pset tuples_only on
\set a '00000000-0000-0000-0000-00000000000a'
\set b '00000000-0000-0000-0000-00000000000b'
\set c '00000000-0000-0000-0000-00000000000c'
\set team '00000000-0000-0000-0000-0000000000f1'
\set other '00000000-0000-0000-0000-0000000000f2'
\set n '00000000-0000-0000-0000-0000000000e1'
\set p '00000000-0000-0000-0000-0000000000d1'

-- What the migrations refer to. a and b share a team; c is in another.
CREATE TABLE public.teams (id uuid primary key);
CREATE TABLE public.funding_opportunities (id uuid primary key);
CREATE TABLE public.investigators (id uuid primary key);
INSERT INTO teams VALUES (:'team'), (:'other');
INSERT INTO funding_opportunities VALUES (:'n');
INSERT INTO investigators VALUES (:'p');
DELETE FROM team_memberships;
INSERT INTO team_memberships VALUES (:'team', :'a'), (:'team', :'b'), (:'other', :'c');
CREATE FUNCTION public.is_team_member(p_team UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.team_memberships WHERE team_id = p_team AND user_id = auth.uid());
$$;
-- The checks table as the live database has it.
CREATE TABLE public.limited_submission_checks (
  team_id UUID NOT NULL, opportunity_id UUID NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('asked', 'known', 'passed', 'none', 'not_limited')),
  reported_due DATE,
  PRIMARY KEY (team_id, opportunity_id),
  CONSTRAINT limited_submission_checks_due CHECK ((state = 'known') = (reported_due IS NOT NULL))
);
INSERT INTO limited_submission_checks VALUES (:'team', :'n', 'asked', NULL);
SELECT t('before: open is refused, by the constraint the app looks for', refused($$UPDATE limited_submission_checks SET state = 'open'$$, '23514')
  AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'limited_submission_checks_state_check'));

\ir ../migrations/20270113100000_campus_open_and_selected.sql
\ir ../migrations/20270113100000_campus_open_and_selected.sql
\ir ../migrations/20270114100000_orbit_morning_records.sql
\ir ../migrations/20270114100000_orbit_morning_records.sql

SELECT t('the row that was there is unchanged', (SELECT state = 'asked' FROM limited_submission_checks));
UPDATE limited_submission_checks SET state = 'open';
UPDATE limited_submission_checks SET state = 'selected';
SELECT t('neither new state takes a date', refused($$UPDATE limited_submission_checks SET reported_due = '2027-01-05'$$, '23514'));
SELECT t('an unknown state is still refused', refused($$UPDATE limited_submission_checks SET state = 'chosen'$$, '23514'));

-- A person's own rows -------------------------------------------------------
BEGIN; SELECT as_user(:'a');
INSERT INTO orbit_morning_records (team_id, user_id, opportunity_id, note) VALUES (:'team', :'a', :'n', 'Mine');
INSERT INTO orbit_morning_actions (team_id, user_id, opportunity_id, label, investigator_id, question) VALUES (:'team', :'a', :'n', 'Question', :'p', 'Forming a team?');
SELECT t('a person reads their own', (SELECT count(*) FROM orbit_morning_records) = 1 AND (SELECT count(*) FROM orbit_morning_actions) = 1);
SELECT t('and cannot write as a teammate', refused(format($$INSERT INTO orbit_morning_records (team_id, user_id, opportunity_id) VALUES (%L, %L, %L)$$, :'team', :'b', :'n'), '42501'));
SELECT t('or in a team they are not in', refused(format($$INSERT INTO orbit_morning_records (team_id, user_id, opportunity_id) VALUES (%L, %L, %L)$$, :'other', :'a', :'n'), '42501'));
COMMIT;
BEGIN; SELECT as_user(:'b');
SELECT t('a teammate sees none of it', (SELECT count(*) FROM orbit_morning_records) = 0 AND (SELECT count(*) FROM orbit_morning_actions) = 0);
WITH gone AS (DELETE FROM orbit_morning_records RETURNING 1) SELECT t('and can delete none of it', (SELECT count(*) FROM gone) = 0);
COMMIT;
BEGIN; SELECT set_config('role', 'anon', true);
SELECT t('a visitor is refused outright', refused('SELECT * FROM orbit_morning_records', '42501') AND refused('SELECT * FROM orbit_morning_actions', '42501'));
COMMIT;

-- What a row may hold -------------------------------------------------------
SELECT t('a reminder has the day it was set', refused($$UPDATE orbit_morning_records SET remind_on = '2027-01-05'$$, '23514'));
SELECT t('and falls after it', refused($$UPDATE orbit_morning_records SET remind_on = '2027-01-05', remind_set_on = '2027-01-05'$$, '23514'));
SELECT t('a question names a person', refused($$UPDATE orbit_morning_actions SET investigator_id = NULL$$, '23514'));
SELECT t('one question for each person and notice', refused($$INSERT INTO orbit_morning_actions (team_id, user_id, opportunity_id, label, investigator_id, question) SELECT team_id, user_id, opportunity_id, 'Again', investigator_id, 'Again?' FROM orbit_morning_actions$$, '23505'));
UPDATE orbit_morning_actions SET removed_at = now();
INSERT INTO orbit_morning_actions (team_id, user_id, opportunity_id, label, investigator_id, question) VALUES (:'team', :'a', :'n', 'Again', :'p', 'Again?');
SELECT t('a removed question does not stand in the way of a new one', (SELECT count(*) FROM orbit_morning_actions) = 2);

-- The invite-only gate covers both -------------------------------------------
SELECT t('both tables carry the gate', (SELECT count(DISTINCT tablename) FROM pg_policies WHERE permissive = 'RESTRICTIVE' AND tablename IN ('orbit_morning_records', 'orbit_morning_actions')) = 2);
