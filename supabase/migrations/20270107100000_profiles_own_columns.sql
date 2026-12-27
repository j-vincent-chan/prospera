-- What an account may change on its own profile.
--
-- `profiles_update_own` (April 2026) lets a signed-in account update its own
-- row, and the table grant behind it covered every column. The row holds more
-- than a name: `role`, `institution_roles`, `current_team_id` and `email` are
-- read by the server to decide what the account may do. Those are the
-- server's to write. Every profile write in the app already goes through the
-- service-role client (settings, team and institution-role actions, the
-- digest), so nothing the app does changes here.
--
-- 1. The table-wide UPDATE grant to the API roles is replaced by a grant on
--    the columns that are a person's own to edit: their name, title,
--    department and their own preferences. It is a list of what is allowed,
--    so a column added later is closed until a migration opens it.
-- 2. A new account's profile always starts at the ordinary role. The sign-up
--    details an account supplies about itself no longer choose it.
--
-- Existing rows are not changed. The service role, the SQL Editor and
-- functions that run with their owner's rights write as before.
--
-- Idempotent. To undo:
--   GRANT UPDATE ON public.profiles TO authenticated;
--   and restore `handle_new_user` from 20260903120000_teams_and_memberships.sql.

-- ---------------------------------------------------------------------------
-- 1. Column grants
-- ---------------------------------------------------------------------------
REVOKE UPDATE ON public.profiles FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  own_columns CONSTANT TEXT[] := ARRAY[
    'full_name',
    'title',
    'department',
    'digest_time',
    'digest_weekdays_only',
    'review_exploratory',
    'last_home_visit_at'
  ];
  col TEXT;
BEGIN
  -- A column-level grant left by an earlier run, or made by hand, is taken
  -- back first, so the list above is the whole of what is allowed.
  FOR col IN
    SELECT a.attname
    FROM pg_attribute a
    WHERE a.attrelid = 'public.profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped
  LOOP
    EXECUTE format('REVOKE UPDATE (%I) ON public.profiles FROM PUBLIC, anon, authenticated', col);
  END LOOP;

  -- Only the columns that exist here: the list is the same on a database that
  -- has not had every later migration.
  FOR col IN
    SELECT a.attname
    FROM pg_attribute a
    WHERE a.attrelid = 'public.profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND a.attname = ANY (own_columns)
  LOOP
    EXECUTE format('GRANT UPDATE (%I) ON public.profiles TO authenticated', col);
  END LOOP;
END $$;

COMMENT ON TABLE public.profiles IS
  'One row per account. A signed-in account may update only the columns granted in 20270107100000_profiles_own_columns.sql (name, title, department, own preferences); role, institution_roles, current_team_id and email are written by the server. A new column is closed to the account until a migration grants it.';

-- ---------------------------------------------------------------------------
-- 2. New accounts start at the ordinary role
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    'staff'
  );
  PERFORM public.default_notification_preferences(NEW.id);
  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
