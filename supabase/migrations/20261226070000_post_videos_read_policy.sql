-- Re-assert signed-in read on private post-videos (videos + posters).
-- Playback signs bare paths in this bucket; signing requires SELECT.
-- Idempotent: safe if security hardening A already created it.
BEGIN;
DROP POLICY IF EXISTS "post videos signed-in read" ON storage.objects;
CREATE POLICY "post videos signed-in read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'post-videos');
COMMIT;
