-- Fix live 2026-12-27: every post-videos upload (job edit replace,
-- intro video, open-to-work/community post) failed with
-- "new row violates row-level security policy", while profile/avatar
-- saves worked. Re-assert the private bucket and the exact owner
-- policies idempotently so live drift cannot leave the bucket
-- without a working owner INSERT policy. Security unchanged:
-- signed-in users may read (playback signing), only the owner whose
-- uid is the first path folder may upload/update/delete.
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'post-videos', 'post-videos', false, 52428800,
  ARRAY['video/mp4','video/webm','video/quicktime','video/x-m4v','video/x-matroska',
        'video/x-msvideo','video/3gpp','video/hevc','video/ogg','video/mpeg',
        'image/jpeg']
)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Drop every known current/legacy post-videos policy name, then
-- recreate the canonical set. Names verified from the live schema
-- export 2026-12-26 and security hardening migration A.
DROP POLICY IF EXISTS "post videos signed-in read" ON storage.objects;
DROP POLICY IF EXISTS "post videos owner upload" ON storage.objects;
DROP POLICY IF EXISTS "post videos owner update" ON storage.objects;
DROP POLICY IF EXISTS "post videos owner delete" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can read post videos" ON storage.objects;
DROP POLICY IF EXISTS "Owners can upload post videos" ON storage.objects;
DROP POLICY IF EXISTS "Owners can update post videos" ON storage.objects;
DROP POLICY IF EXISTS "Owners can delete post videos" ON storage.objects;
DROP POLICY IF EXISTS "Users can upload videos to their own folder" ON storage.objects;
DROP POLICY IF EXISTS "Users can update their own video files" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete their own video files" ON storage.objects;
DROP POLICY IF EXISTS "post-videos public read" ON storage.objects;

CREATE POLICY "post videos signed-in read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'post-videos');

CREATE POLICY "post videos owner upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'post-videos'
            AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "post videos owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'post-videos'
       AND auth.uid()::text = (storage.foldername(name))[1])
WITH CHECK (bucket_id = 'post-videos'
            AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "post videos owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'post-videos'
       AND auth.uid()::text = (storage.foldername(name))[1]);

-- Fail loudly inside the transaction if the owner upload policy
-- did not land, instead of reporting a silent success.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'storage'
       AND tablename = 'objects'
       AND policyname = 'post videos owner upload'
       AND cmd = 'INSERT'
  ) THEN
    RAISE EXCEPTION 'post videos owner upload policy missing after migration';
  END IF;
END $$;

COMMIT;
