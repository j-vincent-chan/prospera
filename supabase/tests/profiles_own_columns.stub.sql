-- A stand-in for the parts of a Supabase project that
-- 20270107100000_profiles_own_columns.sql touches, for a local Postgres.
-- Run on an empty database, before the migration:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/profiles_own_columns.stub.sql \
--        -f supabase/migrations/20270107100000_profiles_own_columns.sql \
--        -f supabase/tests/profiles_own_columns.test.sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE TABLE public.teams (id uuid PRIMARY KEY);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email text,
  full_name text,
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  current_team_id uuid REFERENCES public.teams (id) ON DELETE SET NULL,
  title text,
  department text,
  institution_roles text[] NOT NULL DEFAULT '{}',
  digest_time text NOT NULL DEFAULT '07:30',
  digest_weekdays_only boolean NOT NULL DEFAULT true,
  last_digest_sent_at timestamptz,
  last_home_visit_at timestamptz,
  review_exploratory boolean NOT NULL DEFAULT false
);
CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
CREATE TRIGGER tr_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_select_authenticated ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);
-- What a Supabase project grants on every table in `public`.
GRANT ALL ON public.profiles, public.teams TO anon, authenticated, service_role;

CREATE TABLE public.notification_defaults_made (user_id uuid);
CREATE FUNCTION public.default_notification_preferences(p_user uuid) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.notification_defaults_made VALUES (p_user) $$;
-- The function as 20260903120000_teams_and_memberships.sql left it.
CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)), COALESCE(NULLIF(NEW.raw_user_meta_data->>'role', ''), 'staff'));
  PERFORM public.default_notification_preferences(NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Two accounts from before the migration, one of them an administrator.
INSERT INTO public.teams VALUES ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
INSERT INTO auth.users VALUES
  ('00000000-0000-0000-0000-000000000001', 'ann@example.edu', '{"full_name":"Ann","role":"admin"}'),
  ('00000000-0000-0000-0000-000000000002', 'ben@example.edu', '{}');
UPDATE public.profiles SET current_team_id = '00000000-0000-0000-0000-00000000000a';
