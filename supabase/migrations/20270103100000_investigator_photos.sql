-- Orbit: a photo of an investigator that someone in the office uploaded.
--
-- The owner asked (2026-12-24) for small round photos of people. Where a
-- photo comes from, first to last:
--
--   1. one uploaded here;
--   2. the person's UCSF Profiles photo, whose address the regular refresh
--      already stores (investigator_sources.meta.photo_url). Nothing new is
--      fetched for it;
--   3. neither: the ring, drawn round.
--
-- This migration is for (1) only: one row for each person who has an
-- uploaded photo, and a private bucket for the files. Any strategist can
-- upload, replace or remove one. Removing it puts the person back to (2) or
-- (3). The files are not public: a page shows one through a short-lived
-- signed address.
--
-- The app reads this table tolerantly: on a database without it people have
-- their Profiles photo or the ring, and an upload answers that this has not
-- been applied. So the code can be deployed before this is applied.

CREATE TABLE IF NOT EXISTS public.investigator_photos (
  investigator_id UUID PRIMARY KEY REFERENCES public.investigators (id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  uploaded_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.investigator_photos IS
  'Orbit: the uploaded photo of an investigator, one each. It is shown before the UCSF Profiles photo. The file is in the private bucket investigator-photos.';

ALTER TABLE public.investigator_photos ENABLE ROW LEVEL SECURITY;

-- Nothing for a visitor who is not signed in. A signed-in person can read
-- which people have a photo, as they can read the directory. Nobody writes
-- with the session client: uploads go through a server action that checks
-- the person is on a team using Orbit, and writes with the service role.
REVOKE ALL ON public.investigator_photos FROM PUBLIC, anon;
GRANT SELECT ON public.investigator_photos TO authenticated;
GRANT ALL ON public.investigator_photos TO service_role;

DROP POLICY IF EXISTS investigator_photos_select ON public.investigator_photos;
CREATE POLICY investigator_photos_select ON public.investigator_photos
  FOR SELECT TO authenticated
  USING (true);

-- A private bucket: 5 MB a file, JPEG, PNG or WebP.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('investigator-photos', 'investigator-photos', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- A signed-in person can read a file in this bucket, which is what lets a
-- page make its short-lived address. No policy lets them add, change or
-- remove one.
DROP POLICY IF EXISTS investigator_photos_read ON storage.objects;
CREATE POLICY investigator_photos_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'investigator-photos');

NOTIFY pgrst, 'reload schema';
