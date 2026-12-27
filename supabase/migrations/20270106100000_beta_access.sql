-- Private beta: an invite-only gate in front of Prospera.
--
-- What this adds
--
--   beta_access         One row per email address that has asked for access
--                       or been given it. `status` says where it stands:
--                         pending   asked, nobody has decided
--                         approved  an administrator said yes; no email went out
--                         invited   an administrator said yes and the email went out
--                         accepted  the person signed in; the row is tied to
--                                   their account (`user_id`) from then on
--                         rejected  an administrator said no
--                         revoked   access taken away
--   beta_access_events  What happened to a row and who did it: the audit log.
--   beta_rate_limits    Counts requests to the public form, by a keyed hash
--                       of the caller's address. No raw IP address is stored.
--   beta_settings       One row. `invite_only` turns the database's side of
--                       the gate on and off. It starts OFF: applying this
--                       migration changes nothing for anyone. An
--                       administrator turns it on from /admin/waitlist
--                       once the app's own switch (INVITE_ONLY_MODE) is on.
--
-- How access is decided
--
--   `has_beta_access()` is true for an account whose row is `accepted`, and
--   for everyone while `beta_settings.invite_only` is false. Every table in
--   `public` that has row-level security gets one extra, RESTRICTIVE policy
--   that asks it (`beta_gate_apply()`), and so does file storage. A
--   restrictive policy is ANDed with the ones already there, so nothing an
--   approved person can do changes, and an account that is signed in but not
--   approved can read and write nothing through the API, whatever page or
--   address it uses. The server's own reads (the service role) are not
--   affected.
--
--   `beta_access_check()` is what the app asks on each request. It answers
--   for the caller only. The first time an approved address signs in it ties
--   the row to that account. It takes the address from `auth.users`, which
--   only the sign-in service writes, and only when that address has been
--   confirmed. It never looks at `profiles.email`, which a person can edit.
--
-- Who can read these tables. Nobody, through the API: row-level security is
-- on, there is no policy, and every grant to the public roles is withdrawn.
-- The server reads them with the service role after checking in code that
-- the caller is a beta administrator (`src/lib/beta`).
--
-- Existing accounts. Every account that exists when this runs, has a
-- confirmed address and belongs to a team is recorded here as having access,
-- so nobody who uses Prospera today is locked out when the gate is turned
-- on. An account with no team is added as `pending` for an administrator to
-- decide. An account made after this runs is not on the list.
--
-- Undo. `SELECT public.beta_gate_remove();` takes the extra policies off
-- every table at once. `UPDATE public.beta_settings SET invite_only = false;`
-- leaves them in place and lets everyone through. The full undo is in
-- docs/beta/INVITE_ONLY.md.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.beta_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  -- Off until an administrator turns it on, so the app's switch and this one are turned on together.
  invite_only BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL
);
INSERT INTO public.beta_settings (id, invite_only) VALUES (true, false) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.beta_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- As the person typed it, trimmed. Shown to administrators and used to send the invitation.
  email TEXT NOT NULL,
  -- Trimmed and lower-cased. The one key an address is known by.
  normalized_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'invited', 'accepted', 'rejected', 'revoked')),
  -- waitlist: the public form. manual: added by an administrator. existing_account: here before the gate.
  source TEXT NOT NULL DEFAULT 'waitlist'
    CHECK (source IN ('waitlist', 'manual', 'existing_account')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The form again from the same address changes nothing but these two.
  last_requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  request_count INTEGER NOT NULL DEFAULT 1,
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ,
  -- An approval nobody has used stops working at this time. Sending the invitation again renews it.
  invite_expires_at TIMESTAMPTZ,
  invite_send_count INTEGER NOT NULL DEFAULT 0,
  accepted_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  -- The account this access belongs to, once it has been used. Access follows the account, not the address.
  user_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  CONSTRAINT beta_access_normalized_email_key UNIQUE (normalized_email),
  CONSTRAINT beta_access_normalized_email_form
    CHECK (normalized_email = lower(btrim(normalized_email)) AND char_length(normalized_email) BETWEEN 3 AND 254)
);

CREATE UNIQUE INDEX IF NOT EXISTS beta_access_user_key ON public.beta_access (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS beta_access_status_created_idx ON public.beta_access (status, created_at DESC);
CREATE INDEX IF NOT EXISTS beta_access_created_idx ON public.beta_access (created_at DESC);

COMMENT ON TABLE public.beta_access IS
  'Private beta: one row per email address that asked for access or was given it. Server only: no policy, no grant to anon or authenticated.';

CREATE TABLE IF NOT EXISTS public.beta_access_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  access_id UUID REFERENCES public.beta_access (id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  actor_id UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  -- The administrator's sign-in address when they acted, kept so the log still reads after an account is gone.
  actor_email TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS beta_access_events_access_idx ON public.beta_access_events (access_id, created_at DESC);
CREATE INDEX IF NOT EXISTS beta_access_events_created_idx ON public.beta_access_events (created_at DESC);

COMMENT ON TABLE public.beta_access_events IS
  'Private beta: what happened to a beta_access row and who did it. Server only.';

CREATE TABLE IF NOT EXISTS public.beta_rate_limits (
  bucket TEXT NOT NULL,
  key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS beta_rate_limits_lookup_idx ON public.beta_rate_limits (bucket, key, created_at DESC);
CREATE INDEX IF NOT EXISTS beta_rate_limits_created_idx ON public.beta_rate_limits (created_at);

COMMENT ON TABLE public.beta_rate_limits IS
  'Private beta: one row per counted request to a public form. `key` is a keyed hash, never a raw IP address. Rows older than a day are removed as new ones arrive. Server only.';

DROP TRIGGER IF EXISTS beta_access_touch_updated_at ON public.beta_access;
CREATE TRIGGER beta_access_touch_updated_at
  BEFORE UPDATE ON public.beta_access
  FOR EACH ROW EXECUTE PROCEDURE public.touch_updated_at();

ALTER TABLE public.beta_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beta_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beta_access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beta_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.beta_settings, public.beta_access, public.beta_access_events, public.beta_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.beta_settings, public.beta_access, public.beta_access_events, public.beta_rate_limits TO service_role;

-- ---------------------------------------------------------------------------
-- Who has access
-- ---------------------------------------------------------------------------

-- True for an account with accepted access, and for everyone while the gate is off.
-- A missing settings row counts as "on": the gate fails closed.
CREATE OR REPLACE FUNCTION public.has_beta_access()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT COALESCE((SELECT s.invite_only FROM public.beta_settings s LIMIT 1), true)
      OR EXISTS (
        SELECT 1 FROM public.beta_access a
        WHERE a.user_id = auth.uid() AND a.status = 'accepted'
      );
$$;

-- What the app asks on each request, for the caller only. Answers:
--   granted     this account has access (and now holds the row, if it did not)
--   pending     the address asked and nobody has decided
--   expired     approved, but the approval ran out before it was used
--   unverified  approved, but the account's address has not been confirmed
--   rejected / revoked
--   none        nothing on file for this account
--   signed_out  no caller
-- It reports the table as it is, whatever `beta_settings.invite_only` says:
-- the app decides from its own switch whether to ask.
CREATE OR REPLACE FUNCTION public.beta_access_check()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.beta_access%ROWTYPE;
  v_email TEXT;
  v_confirmed TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 'signed_out';
  END IF;

  -- Access follows the account. Once a row belongs to this account its status is the whole answer,
  -- so taking access away holds even if the person changes the address they sign in with.
  SELECT * INTO v_row FROM public.beta_access WHERE user_id = v_uid;
  IF FOUND THEN
    RETURN CASE v_row.status WHEN 'accepted' THEN 'granted' WHEN 'revoked' THEN 'revoked' WHEN 'rejected' THEN 'rejected' ELSE 'pending' END;
  END IF;

  -- First visit: look the account's own address up. auth.users is written by the sign-in service only.
  SELECT u.email, u.email_confirmed_at INTO v_email, v_confirmed FROM auth.users u WHERE u.id = v_uid;
  IF v_email IS NULL OR btrim(v_email) = '' THEN
    RETURN 'none';
  END IF;

  SELECT * INTO v_row FROM public.beta_access WHERE normalized_email = lower(btrim(v_email)) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'none';
  END IF;

  IF v_row.user_id IS NOT NULL THEN
    -- Two requests from the same first visit: the other one got here first.
    IF v_row.user_id = v_uid AND v_row.status = 'accepted' THEN
      RETURN 'granted';
    END IF;
    -- The row belongs to another account. It cannot give access to this one.
    RETURN 'none';
  END IF;

  -- `accepted` with no account is a row whose account was deleted: the same address may take it up again.
  IF v_row.status IN ('approved', 'invited', 'accepted') THEN
    IF v_confirmed IS NULL THEN
      RETURN 'unverified';
    END IF;
    IF v_row.status <> 'accepted' AND v_row.invite_expires_at IS NOT NULL AND v_row.invite_expires_at < now() THEN
      RETURN 'expired';
    END IF;
    UPDATE public.beta_access
       SET user_id = v_uid, status = 'accepted', accepted_at = COALESCE(accepted_at, now())
     WHERE id = v_row.id;
    INSERT INTO public.beta_access_events (access_id, action, detail)
    VALUES (v_row.id, 'accepted', jsonb_build_object('from', v_row.status));
    RETURN 'granted';
  END IF;

  RETURN v_row.status;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_beta_access() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.beta_access_check() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_beta_access() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.beta_access_check() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The public form
-- ---------------------------------------------------------------------------

-- One request from the waitlist form. A new address becomes a pending row; an address already on
-- file, whatever its status, only has its "asked again" marks moved. One statement, so two
-- requests for the same address at the same moment still make one row.
CREATE OR REPLACE FUNCTION public.beta_waitlist_join(p_email TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_new BOOLEAN;
BEGIN
  INSERT INTO public.beta_access (email, normalized_email, status, source)
  VALUES (btrim(p_email), lower(btrim(p_email)), 'pending', 'waitlist')
  ON CONFLICT (normalized_email) DO UPDATE
    SET last_requested_at = now(), request_count = public.beta_access.request_count + 1
  RETURNING id, (xmax = 0) INTO v_id, v_new;
  IF v_new THEN
    INSERT INTO public.beta_access_events (access_id, action) VALUES (v_id, 'requested');
  END IF;
END;
$$;

-- Counts one request against a limit. True when the request is within the limit (and is now
-- counted), false when the limit was already reached. Rows older than a day are cleared here.
CREATE OR REPLACE FUNCTION public.beta_rate_limit_hit(p_bucket TEXT, p_key TEXT, p_max INTEGER, p_window_seconds INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  -- One caller at a time per key, so a burst cannot slip past the count.
  PERFORM pg_advisory_xact_lock(hashtext(p_bucket || ':' || p_key));
  DELETE FROM public.beta_rate_limits WHERE created_at < now() - INTERVAL '1 day';
  SELECT count(*) INTO v_count
    FROM public.beta_rate_limits
   WHERE bucket = p_bucket AND key = p_key AND created_at > now() - make_interval(secs => p_window_seconds);
  IF v_count >= p_max THEN
    RETURN false;
  END IF;
  INSERT INTO public.beta_rate_limits (bucket, key) VALUES (p_bucket, p_key);
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.beta_waitlist_join(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.beta_rate_limit_hit(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.beta_waitlist_join(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.beta_rate_limit_hit(TEXT, TEXT, INTEGER, INTEGER) TO service_role;

-- ---------------------------------------------------------------------------
-- The gate on the data
-- ---------------------------------------------------------------------------

-- Puts the extra policy on every table in `public` that has row-level security, and on file
-- storage. Safe to run again: it replaces its own policies and touches no others. A migration
-- that adds a table must call it again (`src/lib/beta/migrations.test.ts` holds that).
-- Returns how many tables it covered.
CREATE OR REPLACE FUNCTION public.beta_gate_apply()
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r RECORD;
  n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT c.relname, c.relrowsecurity
      FROM pg_class c
      JOIN pg_namespace ns ON ns.oid = c.relnamespace
     WHERE ns.nspname = 'public'
       AND c.relkind IN ('r', 'p')
       AND c.relname NOT IN ('profiles', 'beta_settings', 'beta_access', 'beta_access_events', 'beta_rate_limits')
     ORDER BY c.relname
  LOOP
    IF NOT r.relrowsecurity THEN
      -- Nothing to add a policy to. Such a table is open or closed by its grants alone, as before.
      RAISE NOTICE 'beta_gate_apply: public.% has no row-level security; not covered', r.relname;
      CONTINUE;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS beta_gate ON public.%I', r.relname);
    EXECUTE format(
      'CREATE POLICY beta_gate ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.has_beta_access())) WITH CHECK ((SELECT public.has_beta_access()))',
      r.relname
    );
    n := n + 1;
  END LOOP;

  -- profiles: a signed-in person can always read their own row (the "access pending" page names
  -- them), and nothing else without access.
  DROP POLICY IF EXISTS beta_gate ON public.profiles;
  DROP POLICY IF EXISTS beta_gate_read ON public.profiles;
  DROP POLICY IF EXISTS beta_gate_insert ON public.profiles;
  DROP POLICY IF EXISTS beta_gate_update ON public.profiles;
  DROP POLICY IF EXISTS beta_gate_delete ON public.profiles;
  CREATE POLICY beta_gate_read ON public.profiles AS RESTRICTIVE FOR SELECT TO authenticated
    USING ((SELECT public.has_beta_access()) OR id = auth.uid());
  CREATE POLICY beta_gate_insert ON public.profiles AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.has_beta_access()));
  CREATE POLICY beta_gate_update ON public.profiles AS RESTRICTIVE FOR UPDATE TO authenticated
    USING ((SELECT public.has_beta_access())) WITH CHECK ((SELECT public.has_beta_access()));
  CREATE POLICY beta_gate_delete ON public.profiles AS RESTRICTIVE FOR DELETE TO authenticated
    USING ((SELECT public.has_beta_access()));
  n := n + 1;

  -- Files. A bucket marked public is still served by its public address, as before.
  DROP POLICY IF EXISTS beta_gate ON storage.objects;
  CREATE POLICY beta_gate ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
    USING ((SELECT public.has_beta_access())) WITH CHECK ((SELECT public.has_beta_access()));

  RETURN n;
END;
$$;

-- Takes every one of those policies off again. The tables and the list of who has access stay.
CREATE OR REPLACE FUNCTION public.beta_gate_remove()
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r RECORD;
  n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT p.schemaname, p.tablename, p.policyname
      FROM pg_policies p
     WHERE p.policyname IN ('beta_gate', 'beta_gate_read', 'beta_gate_insert', 'beta_gate_update', 'beta_gate_delete')
       AND ((p.schemaname = 'public') OR (p.schemaname = 'storage' AND p.tablename = 'objects'))
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.beta_gate_apply() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.beta_gate_remove() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Existing accounts keep their access. This runs before the gate goes on.
-- ---------------------------------------------------------------------------
WITH kept AS (
  INSERT INTO public.beta_access (email, normalized_email, status, source, approved_at, accepted_at, user_id)
  SELECT btrim(u.email), lower(btrim(u.email)), 'accepted', 'existing_account', now(), now(), u.id
    FROM auth.users u
   WHERE u.email IS NOT NULL AND btrim(u.email) <> ''
     AND u.email_confirmed_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.team_memberships m WHERE m.user_id = u.id)
  ON CONFLICT (normalized_email) DO NOTHING
  RETURNING id
)
INSERT INTO public.beta_access_events (access_id, action, detail)
SELECT id, 'kept_existing_account', jsonb_build_object('reason', 'member of a team before the gate') FROM kept;

-- An account with no team was never let into anyone's workspace. It is listed for a decision.
WITH listed AS (
  INSERT INTO public.beta_access (email, normalized_email, status, source)
  SELECT btrim(u.email), lower(btrim(u.email)), 'pending', 'existing_account'
    FROM auth.users u
   WHERE u.email IS NOT NULL AND btrim(u.email) <> ''
     AND NOT EXISTS (SELECT 1 FROM public.team_memberships m WHERE m.user_id = u.id AND u.email_confirmed_at IS NOT NULL)
  ON CONFLICT (normalized_email) DO NOTHING
  RETURNING id
)
INSERT INTO public.beta_access_events (access_id, action, detail)
SELECT id, 'requested', jsonb_build_object('reason', 'account existed before the gate, with no team') FROM listed;

SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
