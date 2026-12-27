-- Checks the private-beta gate (migration 20270106100000_beta_access.sql) in a real Postgres.
--
-- It needs a database that has: the roles `anon`, `authenticated`, `service_role`; `auth.users`
-- (id, email, email_confirmed_at) and `auth.uid()` reading `request.jwt.claim.sub`; `storage.objects`
-- with one permissive policy; `public.profiles`, `public.team_memberships`, and a table `public.notes`
-- that `authenticated` may read and write; three accounts (a: confirmed, in a team; b: confirmed, no
-- team; c: not confirmed, in a team); and the migration applied. `supabase/tests/beta_access.stub.sql`
-- builds exactly that in an empty local database. Never run this against a real project: it writes.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/beta_access.stub.sql \
--        -f supabase/migrations/20270106100000_beta_access.sql \
--        -f supabase/tests/beta_access.test.sql  <an empty local database>
--
-- Every check raises on failure, so the run stops at the first one that does not hold.

CREATE OR REPLACE FUNCTION public.t(p_name TEXT, p_ok BOOLEAN) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_name; END IF;
  RETURN 'ok  ' || p_name;
END $$;
CREATE OR REPLACE FUNCTION public.as_user(p_id TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', p_id, true), set_config('role', 'authenticated', true);
$$;
\set a '00000000-0000-0000-0000-00000000000a'
\set b '00000000-0000-0000-0000-00000000000b'
\set c '00000000-0000-0000-0000-00000000000c'
\set d '00000000-0000-0000-0000-00000000000d'
\set e '00000000-0000-0000-0000-00000000000e'
\set f '00000000-0000-0000-0000-00000000000f'
\pset tuples_only on

-- Existing accounts ---------------------------------------------------------
SELECT t('a member with a confirmed address was kept', (SELECT status = 'accepted' AND user_id = :'a'::uuid FROM beta_access WHERE normalized_email = 'alice@ucsf.edu'));
SELECT t('an account with no team was listed, not let in', (SELECT status = 'pending' AND user_id IS NULL FROM beta_access WHERE normalized_email = 'bob@ucsf.edu'));
SELECT t('an account whose address was never confirmed was listed, not let in', (SELECT status = 'pending' FROM beta_access WHERE normalized_email = 'cy@ucsf.edu'));

-- Fresh from the migration nothing has changed for anyone: the gate starts off --
SELECT t('the database gate starts off', (SELECT NOT invite_only FROM beta_settings));
BEGIN; SELECT as_user(:'b');
SELECT t('gate not yet on: an account without access reads as it did before', (SELECT count(*) FROM notes) = 1 AND (SELECT count(*) FROM profiles) = 3);
SELECT t('gate not yet on: the app is still told the truth about the account', beta_access_check() = 'pending');
ROLLBACK;
BEGIN; SELECT as_user(:'a');
SELECT t('gate not yet on: an account with access reads as it did before', (SELECT count(*) FROM notes) = 1);
ROLLBACK;

-- An administrator turns the gate on ----------------------------------------
UPDATE beta_settings SET invite_only = true;

-- Someone with access sees what they saw before ----------------------------
BEGIN; SELECT as_user(:'a');
SELECT t('a: the check says granted', beta_access_check() = 'granted');
SELECT t('a: reads a table', (SELECT count(*) FROM notes) = 1);
SELECT t('a: reads files', (SELECT count(*) FROM storage.objects) = 1);
SELECT t('a: reads every profile', (SELECT count(*) FROM profiles) = 3);
INSERT INTO notes VALUES (2, 'written by a');
UPDATE profiles SET email = email WHERE id = :'a'::uuid;
SELECT t('a: writes a table', (SELECT count(*) FROM notes) = 2);
ROLLBACK;

-- Someone signed in without access sees nothing ----------------------------
BEGIN; SELECT as_user(:'b');
SELECT t('b: the check says pending', beta_access_check() = 'pending');
SELECT t('b: no rows from a table', (SELECT count(*) FROM notes) = 0);
SELECT t('b: no files', (SELECT count(*) FROM storage.objects) = 0);
SELECT t('b: only their own profile', (SELECT count(*) = 1 AND bool_and(id = :'b'::uuid) FROM profiles));
SELECT t('b: has_beta_access is false', NOT has_beta_access());
DO $$ BEGIN INSERT INTO public.notes VALUES (3, 'x'); RAISE EXCEPTION 'FAILED: b wrote a table'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ DECLARE n INT; BEGIN UPDATE public.profiles SET email = email WHERE id = auth.uid(); GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'FAILED: b changed their own profile'; END IF; END $$;
DO $$ BEGIN PERFORM 1 FROM public.beta_access; RAISE EXCEPTION 'FAILED: b read the access list'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN PERFORM public.beta_waitlist_join('x@y.org'); RAISE EXCEPTION 'FAILED: b called the form function'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN PERFORM public.beta_rate_limit_hit('x', 'y', 1, 1); RAISE EXCEPTION 'FAILED: b called the rate limiter'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN PERFORM public.beta_gate_remove(); RAISE EXCEPTION 'FAILED: b removed the gate'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
ROLLBACK;
SELECT t('b: the check wrote nothing', (SELECT status = 'pending' AND user_id IS NULL FROM beta_access WHERE normalized_email = 'bob@ucsf.edu'));

-- Approval, then the first sign-in ------------------------------------------
UPDATE beta_access SET status = 'invited', approved_at = now(), invited_at = now(), invite_expires_at = now() + INTERVAL '30 days' WHERE normalized_email = 'bob@ucsf.edu';
BEGIN; SELECT as_user(:'b');
SELECT t('b, invited: the check says granted', beta_access_check() = 'granted');
SELECT t('b, invited: reads a table', (SELECT count(*) FROM notes) = 1);
SELECT t('b, invited: asking again is still granted', beta_access_check() = 'granted');
COMMIT;
SELECT t('b: the row now belongs to the account', (SELECT status = 'accepted' AND user_id = :'b'::uuid AND accepted_at IS NOT NULL FROM beta_access WHERE normalized_email = 'bob@ucsf.edu'));
SELECT t('b: taking it up was logged once', (SELECT count(*) = 1 FROM beta_access_events e JOIN beta_access a ON a.id = e.access_id WHERE a.normalized_email = 'bob@ucsf.edu' AND e.action = 'accepted'));

-- Taking access away ---------------------------------------------------------
UPDATE beta_access SET status = 'revoked', revoked_at = now() WHERE normalized_email = 'bob@ucsf.edu';
BEGIN; SELECT as_user(:'b');
SELECT t('b, revoked: the check says revoked', beta_access_check() = 'revoked');
SELECT t('b, revoked: no rows, in the same session', (SELECT count(*) FROM notes) = 0);
ROLLBACK;
-- A revoked account that moves to another approved address is still revoked.
INSERT INTO beta_access (email, normalized_email, status, invite_expires_at) VALUES ('bob2@ucsf.edu', 'bob2@ucsf.edu', 'invited', now() + INTERVAL '30 days');
UPDATE auth.users SET email = 'bob2@ucsf.edu' WHERE id = :'b'::uuid;
BEGIN; SELECT as_user(:'b');
SELECT t('b, revoked, new address: still revoked', beta_access_check() = 'revoked');
ROLLBACK;
SELECT t('b: the other approval was not used', (SELECT user_id IS NULL AND status = 'invited' FROM beta_access WHERE normalized_email = 'bob2@ucsf.edu'));

-- An approved address that was never confirmed -------------------------------
UPDATE beta_access SET status = 'approved', invite_expires_at = now() + INTERVAL '30 days' WHERE normalized_email = 'cy@ucsf.edu';
BEGIN; SELECT as_user(:'c');
SELECT t('c, approved but unconfirmed: the check says unverified', beta_access_check() = 'unverified');
SELECT t('c: no rows', (SELECT count(*) FROM notes) = 0);
ROLLBACK;
SELECT t('c: the row was not taken', (SELECT user_id IS NULL AND status = 'approved' FROM beta_access WHERE normalized_email = 'cy@ucsf.edu'));

-- An approval that ran out, an address nobody approved, and a second account --
INSERT INTO auth.users VALUES (:'d', 'Dana@Example.org', now()), (:'e', 'eve@example.org', now()), (:'f', 'ALICE@ucsf.edu', now());
INSERT INTO beta_access (email, normalized_email, status, invite_expires_at) VALUES ('Dana@Example.org', 'dana@example.org', 'invited', now() - INTERVAL '1 minute');
BEGIN; SELECT as_user(:'d');
SELECT t('d, approval ran out: the check says expired', beta_access_check() = 'expired');
SELECT t('d: no rows', (SELECT count(*) FROM notes) = 0);
ROLLBACK;
UPDATE beta_access SET invite_expires_at = now() + INTERVAL '30 days' WHERE normalized_email = 'dana@example.org';
BEGIN; SELECT as_user(:'d');
SELECT t('d, sent again: granted, matching the address whatever its capitals', beta_access_check() = 'granted');
ROLLBACK;
BEGIN; SELECT as_user(:'e');
SELECT t('e, nothing on file: the check says none', beta_access_check() = 'none');
ROLLBACK;
BEGIN; SELECT as_user(:'f');
SELECT t('f, same address as an account that holds access: none', beta_access_check() = 'none');
SELECT t('f: no rows', (SELECT count(*) FROM notes) = 0);
ROLLBACK;
SELECT t('a: still holds their own row', (SELECT user_id = :'a'::uuid FROM beta_access WHERE normalized_email = 'alice@ucsf.edu'));
BEGIN; SELECT set_config('role', 'authenticated', true), set_config('request.jwt.claim.sub', '', true);
SELECT t('nobody signed in: signed_out', beta_access_check() = 'signed_out');
ROLLBACK;

-- The public form --------------------------------------------------------------
SELECT beta_waitlist_join('  New.Person@Example.org ');
SELECT beta_waitlist_join('new.person@example.ORG');
SELECT t('the form: one row for one address, however it is typed', (SELECT count(*) = 1 FROM beta_access WHERE normalized_email = 'new.person@example.org'));
SELECT t('the form: pending, asked twice, typed form kept', (SELECT status = 'pending' AND request_count = 2 AND email = 'New.Person@Example.org' AND source = 'waitlist' FROM beta_access WHERE normalized_email = 'new.person@example.org'));
SELECT t('the form: logged once', (SELECT count(*) = 1 FROM beta_access_events e JOIN beta_access a ON a.id = e.access_id WHERE a.normalized_email = 'new.person@example.org'));
SELECT beta_waitlist_join('alice@ucsf.edu');
SELECT beta_waitlist_join('bob@ucsf.edu');
SELECT t('the form: an address with access keeps it', (SELECT status = 'accepted' AND user_id IS NOT NULL FROM beta_access WHERE normalized_email = 'alice@ucsf.edu'));
SELECT t('the form: a revoked address stays revoked', (SELECT status = 'revoked' FROM beta_access WHERE normalized_email = 'bob@ucsf.edu'));

-- The rate limiter ---------------------------------------------------------------
SELECT t('limit: first three pass', beta_rate_limit_hit('form', 'k1', 3, 60) AND beta_rate_limit_hit('form', 'k1', 3, 60) AND beta_rate_limit_hit('form', 'k1', 3, 60));
SELECT t('limit: the fourth does not', NOT beta_rate_limit_hit('form', 'k1', 3, 60));
SELECT t('limit: another caller is not affected', beta_rate_limit_hit('form', 'k2', 3, 60));
SELECT t('limit: another form is not affected', beta_rate_limit_hit('link', 'k1', 3, 60));
UPDATE beta_rate_limits SET created_at = now() - INTERVAL '2 minutes' WHERE bucket = 'form' AND key = 'k1';
SELECT t('limit: passes again once the window has gone by', beta_rate_limit_hit('form', 'k1', 3, 60));

-- The switch, and the undo ---------------------------------------------------------
UPDATE beta_settings SET invite_only = false;
BEGIN; SELECT as_user(:'b');
SELECT t('gate off: a revoked account reads again', (SELECT count(*) FROM notes) = 1);
SELECT t('gate off: the check still reports the list as it is', beta_access_check() = 'revoked');
ROLLBACK;
UPDATE beta_settings SET invite_only = true;
SELECT t('undo: reports what it took off', beta_gate_remove() > 0);
SELECT t('undo: no gate policy is left', NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname LIKE 'beta\_gate%'));
BEGIN; SELECT as_user(:'b');
SELECT t('undo: a revoked account reads again', (SELECT count(*) FROM notes) = 1);
ROLLBACK;
CREATE TABLE public.added_later (id INT PRIMARY KEY);
ALTER TABLE public.added_later ENABLE ROW LEVEL SECURITY;
CREATE POLICY added_later_all ON public.added_later FOR ALL TO authenticated USING (true) WITH CHECK (true);
INSERT INTO public.added_later VALUES (1);
SELECT t('apply again: reports what it covered', beta_gate_apply() > 0);
SELECT t('apply again: covers a table added since', EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'added_later' AND policyname = 'beta_gate'));
BEGIN; SELECT as_user(:'b');
SELECT t('apply again: a revoked account is shut out of it', (SELECT count(*) FROM added_later) = 0 AND (SELECT count(*) FROM notes) = 0);
ROLLBACK;
DELETE FROM beta_settings;
BEGIN; SELECT as_user(:'e');
SELECT t('no settings row: the gate is closed, not open', NOT has_beta_access());
ROLLBACK;
BEGIN; SELECT set_config('role', 'anon', true);
DO $$ BEGIN PERFORM 1 FROM public.beta_access; RAISE EXCEPTION 'FAILED: a visitor read the access list'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN PERFORM public.beta_access_check(); RAISE EXCEPTION 'FAILED: a visitor called the check'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
ROLLBACK;
SELECT 'all checks passed';
