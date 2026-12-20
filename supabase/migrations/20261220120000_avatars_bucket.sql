-- Performance PR A: avatars storage bucket
--
-- Problem: profile photos and company logos are stored as
-- full-size base64 data URLs inside profiles.avatar_url /
-- company_logo_url, so every feed payload carries whole photos
-- inline. The app now resizes picks to at most 256px, uploads
-- them here on save, and stores the storage path instead.
--
-- Avatars are public profile photos (the profiles row itself
-- is publicly readable), so the bucket is public for reads.
-- Writes stay owner-only: files live under <auth user id>/...
-- matching the post-videos and resumes policy shape.
--
-- Idempotent: safe to run when the bucket already exists (an
-- avatars bucket with objects was seen in the live inventory)
-- and safe to re-run. Legacy data: URLs in avatar_url keep
-- rendering in code until each user's silent self-migration
-- swaps them for paths.
--
-- NEEDS LIVE APPLY: run this in the Supabase SQL editor (or
-- supabase db push) before relying on avatar uploads. Until
-- then the app keeps saving resized data URLs, so nothing
-- breaks if this lands after the code.

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Public read (bucket is public; policy kept explicit so reads
-- also work if the bucket flag is ever flipped).
DROP POLICY IF EXISTS "Avatars are publicly readable" ON storage.objects;
CREATE POLICY "Avatars are publicly readable"
ON storage.objects
FOR SELECT
USING (bucket_id = 'avatars');

-- Owners upload into their own folder: <user_id>/...
DROP POLICY IF EXISTS "Owners can upload avatars" ON storage.objects;
CREATE POLICY "Owners can upload avatars"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'avatars'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

DROP POLICY IF EXISTS "Owners can update avatars" ON storage.objects;
CREATE POLICY "Owners can update avatars"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'avatars'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

DROP POLICY IF EXISTS "Owners can delete avatars" ON storage.objects;
CREATE POLICY "Owners can delete avatars"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'avatars'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

-- Verify after applying:
--   SELECT id, public FROM storage.buckets WHERE id = 'avatars';  -- expect: avatars | true
-- Rollback (keeps uploaded files, blocks new uploads):
--   DROP POLICY IF EXISTS "Owners can upload avatars" ON storage.objects;
--   DROP POLICY IF EXISTS "Owners can update avatars" ON storage.objects;
--   DROP POLICY IF EXISTS "Owners can delete avatars" ON storage.objects;
