-- Checks migration 20270119100000 (what Insights set aside, and what was seen)
-- in a real Postgres. Never run this against a real project: it writes.
--
-- In an empty local database, from the repository root:
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/beta_access.stub.sql \
--        -f supabase/migrations/20270106100000_beta_access.sql \
--        -f supabase/tests/orbit_insights_settled.test.sql  <an empty local database>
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
CREATE FUNCTION public.as_user(p_id TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', p_id, true), set_config('role', 'authenticated', true);
$$;
\pset tuples_only on
\set a '00000000-0000-0000-0000-00000000000a'
\set b '00000000-0000-0000-0000-00000000000b'
\set c '00000000-0000-0000-0000-00000000000c'
\set team '00000000-0000-0000-0000-0000000000f1'
\set other '00000000-0000-0000-0000-0000000000f2'

-- What the migration refers to. a and b share a team; c is in another.
CREATE TABLE public.teams (id uuid primary key);
INSERT INTO teams VALUES (:'team'), (:'other');
DELETE FROM team_memberships;
INSERT INTO team_memberships VALUES (:'team', :'a'), (:'team', :'b'), (:'other', :'c');
CREATE FUNCTION public.is_team_member(p_team UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.team_memberships WHERE team_id = p_team AND user_id = auth.uid());
$$;

\ir ../migrations/20270119100000_orbit_insights_settled.sql
\ir ../migrations/20270119100000_orbit_insights_settled.sql

BEGIN; SELECT as_user(:'a');
INSERT INTO orbit_insights_set_aside (team_id, user_id, finding_key, reason, signature) VALUES (:'team', :'a', 'unasked:all', 'in_hand', 's');
INSERT INTO orbit_insights_seen VALUES (:'team', :'a', 'all', '2026-12-21', '{"unasked:all":"3.x"}');
SELECT t('nobody writes under another name', refused(format($$INSERT INTO orbit_insights_set_aside (team_id, user_id, finding_key, reason, signature) VALUES (%L, %L, 'k', 'in_hand', 's')$$, :'team', :'b'), '42501'));
SELECT t('or in a team they are not in', refused(format($$INSERT INTO orbit_insights_set_aside (team_id, user_id, finding_key, reason, signature) VALUES (%L, %L, 'k', 'in_hand', 's')$$, :'other', :'a'), '42501'));
SELECT t('a subject needs its kind', refused(format($$INSERT INTO orbit_insights_set_aside (team_id, user_id, finding_key, subject_id, reason, signature) VALUES (%L, %L, 'k', 'x', 'in_hand', 's')$$, :'team', :'a'), '23514'));
SELECT t('an unknown reason is refused', refused(format($$INSERT INTO orbit_insights_set_aside (team_id, user_id, finding_key, reason, signature) VALUES (%L, %L, 'k', 'because', 's')$$, :'team', :'a'), '23514'));
SELECT t('a reason cannot be rewritten', refused($$UPDATE orbit_insights_set_aside SET reason = 'not_now'$$, '42501'));
SELECT t('nor a row deleted', refused($$DELETE FROM orbit_insights_set_aside$$, '42501'));
COMMIT;

BEGIN; SELECT as_user(:'b');
SELECT t('a teammate reads what was set aside', (SELECT count(*) FROM orbit_insights_set_aside) = 1);
SELECT t('and not what another person saw', (SELECT count(*) FROM orbit_insights_seen) = 0);
SELECT t('an undo is under one''s own name', refused(format($$UPDATE orbit_insights_set_aside SET undone_at = now(), undone_by = %L$$, :'a'), '42501'));
UPDATE orbit_insights_set_aside SET undone_at = now(), undone_by = :'b';
SELECT t('a teammate can undo it', (SELECT undone_by = :'b' FROM orbit_insights_set_aside));
COMMIT;

-- c is in another team, and has the same access to the app as the others.
UPDATE auth.users SET email_confirmed_at = now() WHERE id = :'c';
BEGIN; SELECT as_user(:'c');
SELECT t('another team reads neither', (SELECT count(*) FROM orbit_insights_set_aside) = 0 AND (SELECT count(*) FROM orbit_insights_seen) = 0);
COMMIT;

BEGIN; SELECT set_config('role', 'anon', true);
SELECT t('a visitor is refused both', refused('SELECT 1 FROM orbit_insights_set_aside', '42501') AND refused('SELECT 1 FROM orbit_insights_seen', '42501'));
COMMIT;

SELECT t('both tables have the invite-only gate', (SELECT count(DISTINCT tablename) FROM pg_policies WHERE tablename LIKE 'orbit_insights_%' AND permissive = 'RESTRICTIVE') = 2);
\echo all checks passed
