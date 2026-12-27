-- Run after 20270107100000_profiles_own_columns.sql, with psql -v ON_ERROR_STOP=1.
-- On a local Postgres, after profiles_own_columns.stub.sql (see its header).
-- Everything runs in one transaction that is rolled back: nothing is kept.
BEGIN;

-- Runs `statement` as the signed-in account `who` and says how it went:
-- 'denied', or the number of rows it changed.
CREATE FUNCTION pg_temp.try(who uuid, statement text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', who::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    EXECUTE statement;
    GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    RETURN 'denied';
  END;
  RESET ROLE;
  RETURN n::text;
END $$;

CREATE FUNCTION pg_temp.expect(name text, got text, wanted text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM wanted THEN RAISE EXCEPTION 'FAILED: % (got %, wanted %)', name, got, wanted; END IF;
END $$;

DO $$
DECLARE
  ann CONSTANT uuid := '00000000-0000-0000-0000-000000000001';
  ben CONSTANT uuid := '00000000-0000-0000-0000-000000000002';
  cat CONSTANT uuid := '00000000-0000-0000-0000-000000000003';
  mine CONSTANT text := ' WHERE id = auth.uid()';
BEGIN
  -- Existing rows are as they were.
  PERFORM pg_temp.expect('an existing administrator stays one', (SELECT role FROM public.profiles WHERE id = ann), 'admin');
  PERFORM pg_temp.expect('an existing ordinary account stays one', (SELECT role FROM public.profiles WHERE id = ben), 'staff');

  -- What an account may not change on its own row.
  PERFORM pg_temp.expect('role', pg_temp.try(ben, 'UPDATE public.profiles SET role = ''admin''' || mine), 'denied');
  PERFORM pg_temp.expect('institution_roles', pg_temp.try(ben, 'UPDATE public.profiles SET institution_roles = ''{curator}''' || mine), 'denied');
  PERFORM pg_temp.expect('current_team_id', pg_temp.try(ben, 'UPDATE public.profiles SET current_team_id = ''00000000-0000-0000-0000-00000000000b''' || mine), 'denied');
  PERFORM pg_temp.expect('email', pg_temp.try(ben, 'UPDATE public.profiles SET email = ''ann@example.edu''' || mine), 'denied');
  PERFORM pg_temp.expect('id', pg_temp.try(ben, 'UPDATE public.profiles SET id = id' || mine), 'denied');
  PERFORM pg_temp.expect('last_digest_sent_at', pg_temp.try(ben, 'UPDATE public.profiles SET last_digest_sent_at = now()' || mine), 'denied');
  PERFORM pg_temp.expect('a name and a role together', pg_temp.try(ben, 'UPDATE public.profiles SET full_name = ''Ben'', role = ''admin''' || mine), 'denied');
  PERFORM pg_temp.expect('nothing changed', (SELECT role || ' ' || institution_roles::text || ' ' || current_team_id::text || ' ' || email FROM public.profiles WHERE id = ben), 'staff {} 00000000-0000-0000-0000-00000000000a ben@example.edu');

  -- What it may.
  PERFORM pg_temp.expect('full_name', pg_temp.try(ben, 'UPDATE public.profiles SET full_name = ''Ben B''' || mine), '1');
  PERFORM pg_temp.expect('title and department', pg_temp.try(ben, 'UPDATE public.profiles SET title = ''Analyst'', department = ''Medicine''' || mine), '1');
  PERFORM pg_temp.expect('preferences', pg_temp.try(ben, 'UPDATE public.profiles SET digest_time = ''12:00'', digest_weekdays_only = false, review_exploratory = true, last_home_visit_at = now()' || mine), '1');
  PERFORM pg_temp.expect('the name was saved', (SELECT full_name FROM public.profiles WHERE id = ben), 'Ben B');

  -- Still only its own row, and still no way to add or remove one.
  PERFORM pg_temp.expect('someone else''s name', pg_temp.try(ben, 'UPDATE public.profiles SET full_name = ''x'' WHERE id <> auth.uid()'), '0');
  PERFORM pg_temp.expect('someone else''s role', pg_temp.try(ben, 'UPDATE public.profiles SET role = ''staff'' WHERE id <> auth.uid()'), 'denied');

  -- Not signed in.
  SET LOCAL ROLE anon;
  BEGIN
    UPDATE public.profiles SET full_name = 'x';
    RAISE EXCEPTION 'FAILED: a visitor who is not signed in updated profiles';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;

  -- The server writes as before.
  SET LOCAL ROLE service_role;
  UPDATE public.profiles SET role = 'admin', institution_roles = '{curator}', current_team_id = '00000000-0000-0000-0000-00000000000b' WHERE id = ben;
  RESET ROLE;
  PERFORM pg_temp.expect('the server can grant a role', (SELECT role || ' ' || institution_roles::text FROM public.profiles WHERE id = ben), 'admin {curator}');

  -- A new account cannot choose its role.
  INSERT INTO auth.users VALUES (cat, 'cat@example.edu', '{"full_name":"Cat","role":"admin"}');
  PERFORM pg_temp.expect('a new account starts ordinary', (SELECT role FROM public.profiles WHERE id = cat), 'staff');
  PERFORM pg_temp.expect('and keeps the name it gave', (SELECT full_name FROM public.profiles WHERE id = cat), 'Cat');
  PERFORM pg_temp.expect('and its email', (SELECT email FROM public.profiles WHERE id = cat), 'cat@example.edu');
END $$;

-- The grants are the list and nothing else.
DO $$
DECLARE granted text;
BEGIN
  SELECT string_agg(column_name, ',' ORDER BY column_name) INTO granted
  FROM information_schema.column_privileges
  WHERE table_schema = 'public' AND table_name = 'profiles' AND privilege_type = 'UPDATE' AND grantee IN ('anon', 'authenticated', 'PUBLIC');
  PERFORM pg_temp.expect('granted columns', granted, 'department,digest_time,digest_weekdays_only,full_name,last_home_visit_at,review_exploratory,title');
  PERFORM pg_temp.expect('no table-wide grant', has_table_privilege('authenticated', 'public.profiles', 'UPDATE')::text, 'false');
END $$;

ROLLBACK;
SELECT 'all checks passed' AS profiles_own_columns;
