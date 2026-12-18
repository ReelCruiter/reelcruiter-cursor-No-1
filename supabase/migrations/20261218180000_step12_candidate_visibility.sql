-- Step 1.2 — Candidate data visibility
--
-- Problem: CVs (which contain candidate contact details) sit in a PUBLIC
-- storage bucket with a world-readable SELECT policy, so anyone — signed
-- in or not — could open any candidate's CV from a copied link. A leftover
-- public SELECT policy on post-videos may also still exist.
--
-- This migration is policy-only and reversible (see rollback notes at the
-- bottom). It changes no table data. Existing profiles.resume_url values
-- (legacy public URLs) keep working in code: the app parses them back to
-- storage paths and opens them via short-lived signed URLs, which this
-- policy now gates.
--
-- Access rule (Muhammad's decision, 2026-12-18): a CV is readable only by
--   * the candidate themself, or
--   * an employer the candidate has an ACTIVE application with.
-- Withdrawing deletes the application row; "rejected" ends access.
-- Active statuses: 'new', 'viewed', 'shortlisted' (plus legacy 'pending').

-- 1) Make the resumes bucket private (direct/public URLs stop working).
UPDATE storage.buckets SET public = false WHERE id = 'resumes';

-- 2) Replace the world-readable CV policy with owner-or-employer access.
DROP POLICY IF EXISTS "Resumes are publicly viewable" ON storage.objects;
DROP POLICY IF EXISTS "CV readable by owner or employer with active application" ON storage.objects;
CREATE POLICY "CV readable by owner or employer with active application"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'resumes'
  AND (
    -- The candidate themself (files live under <auth user id>/...)
    auth.uid()::text = (storage.foldername(name))[1]
    -- Or an employer with an active application from this candidate
    OR EXISTS (
      SELECT 1
      FROM public.job_applications ja
      JOIN public.posts p ON p.id = ja.post_id
      WHERE ja.applicant_id::text = (storage.foldername(name))[1]
        AND p.user_id = auth.uid()
        AND ja.status IN ('new', 'viewed', 'shortlisted', 'pending')
    )
  )
);
-- Owner INSERT/UPDATE/DELETE policies from 20260522212702 stay unchanged.

-- 3) Remove the leftover public read policy on post-videos, if it still
--    exists (it was created in 20260426213654 and never dropped).
--    "Authenticated users can read post videos" stays: signed-in users can
--    still watch videos; signed-out access ends.
DROP POLICY IF EXISTS "Post videos are publicly viewable" ON storage.objects;

-- 4) One shared access check for the UI (same predicate as the policy).
CREATE OR REPLACE FUNCTION public.can_view_candidate_contact(candidate_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      auth.uid() = candidate_id
      OR EXISTS (
        SELECT 1
        FROM public.job_applications ja
        JOIN public.posts p ON p.id = ja.post_id
        WHERE ja.applicant_id = candidate_id
          AND p.user_id = auth.uid()
          AND ja.status IN ('new', 'viewed', 'shortlisted', 'pending')
      )
    );
$$;

REVOKE ALL ON FUNCTION public.can_view_candidate_contact(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_candidate_contact(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.can_view_candidate_contact(uuid) TO authenticated;

-- Verification (run after applying; all read-only):
--   SELECT public FROM storage.buckets WHERE id = 'resumes';            -- expect: false
--   SELECT policyname FROM pg_policies
--    WHERE schemaname = 'storage' AND tablename = 'objects'
--      AND (qual LIKE '%resumes%' OR qual LIKE '%post-videos%');        -- expect: no "publicly viewable" rows
--   SELECT public.can_view_candidate_contact('<some candidate uuid>');  -- as an employer without an application: false
--
-- Rollback (only if something breaks; restores the old open behaviour):
--   UPDATE storage.buckets SET public = true WHERE id = 'resumes';
--   DROP POLICY IF EXISTS "CV readable by owner or employer with active application" ON storage.objects;
--   CREATE POLICY "Resumes are publicly viewable" ON storage.objects FOR SELECT USING (bucket_id = 'resumes');
--   DROP FUNCTION IF EXISTS public.can_view_candidate_contact(uuid);
