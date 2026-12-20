-- CV preview model (Muhammad, 2026-12-20)
--
-- New rule: signed-in viewers can read a candidate's CV in a preview
-- copy with the contact line (phone, email, and anything else on that
-- line) blurred. An employer with an ACTIVE application from the
-- candidate sees the full CV automatically. Withdrawing or being
-- rejected returns the employer to the preview copy. Signed-out
-- visitors cannot open any CV. The old blur toggle is gone: the
-- preview is always blurred, the unlock is always automatic.
--
-- Storage layout (resumes bucket, private):
--   <user_id>/resume-<ts>.pdf           original CV
--   <user_id>/resume-blurred-<ts>.pdf   preview copy, contact line blurred
-- profiles.resume_url keeps pointing at the original;
-- profiles.resume_blurred_url points at the preview copy (NULL until
-- one exists; the app then shows the locked card, never the original).
--
-- This migration is additive and reversible (rollback notes at the
-- bottom). blur_phone_on_cv is left in place, unused by the app.

-- 1) Preview-copy pointer on profiles.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS resume_blurred_url text;

-- 2) Storage policy: preview copies readable by any signed-in user;
--    originals stay owner-or-active-application only.
DROP POLICY IF EXISTS "CV readable by owner or employer with active application" ON storage.objects;
DROP POLICY IF EXISTS "CV preview readable signed in, original gated" ON storage.objects;
CREATE POLICY "CV preview readable signed in, original gated"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'resumes'
  AND (
    -- Preview copies: any signed-in user may sign them. The filename
    -- prefix is the gate, so originals can never match this branch.
    (storage.filename(name)) LIKE 'resume-blurred-%'
    -- The candidate themself (files live under <auth user id>/...)
    OR auth.uid()::text = (storage.foldername(name))[1]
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
-- Owner INSERT/UPDATE/DELETE policies stay unchanged.

-- 3) One access check for the UI: which CV copy may this viewer open?
--    Returns {"access": "full"|"blurred"|"locked"|"none", "path": ...}.
--    The original path is returned only to the owner or an employer
--    with an active application; everyone else signed in gets the
--    preview path or no path at all.
CREATE OR REPLACE FUNCTION public.candidate_cv_access(candidate_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_resume text;
  v_blurred text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('access', 'none', 'path', NULL);
  END IF;

  SELECT resume_url, resume_blurred_url
    INTO v_resume, v_blurred
    FROM public.profiles
   WHERE user_id = candidate_id;

  IF v_resume IS NULL THEN
    RETURN jsonb_build_object('access', 'none', 'path', NULL);
  END IF;

  IF public.can_view_candidate_contact(candidate_id) THEN
    RETURN jsonb_build_object('access', 'full', 'path', v_resume);
  END IF;

  IF v_blurred IS NOT NULL THEN
    RETURN jsonb_build_object('access', 'blurred', 'path', v_blurred);
  END IF;

  RETURN jsonb_build_object('access', 'locked', 'path', NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.candidate_cv_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.candidate_cv_access(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.candidate_cv_access(uuid) TO authenticated;

-- Verification (run after applying; all read-only):
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'profiles'
--      AND column_name = 'resume_blurred_url';                       -- expect: 1 row
--   SELECT policyname FROM pg_policies
--    WHERE schemaname = 'storage' AND tablename = 'objects'
--      AND policyname LIKE 'CV %';                                   -- expect: only the new policy
--   SELECT public.candidate_cv_access('<some candidate uuid>');
--     -- as an employer without an application: blurred (or locked
--     -- until a preview copy exists); with an active application: full
--
-- Backfill: existing candidates get a preview copy automatically the
-- next time they open their CV section (the app builds it from the
-- stored original), or on their next CV upload. CVs stored by the old
-- phone-only blur are image-only and cannot be verified, so those
-- candidates are asked to replace the PDF once; until then their CV
-- stays locked until application (safe, never leaking).
--
-- Rollback (restores the Step 1.2 gate; preview copies become
-- unreachable but harmless):
--   DROP FUNCTION IF EXISTS public.candidate_cv_access(uuid);
--   DROP POLICY IF EXISTS "CV preview readable signed in, original gated" ON storage.objects;
--   CREATE POLICY "CV readable by owner or employer with active application"
--   ON storage.objects FOR SELECT TO authenticated
--   USING (
--     bucket_id = 'resumes'
--     AND (
--       auth.uid()::text = (storage.foldername(name))[1]
--       OR EXISTS (
--         SELECT 1 FROM public.job_applications ja
--         JOIN public.posts p ON p.id = ja.post_id
--         WHERE ja.applicant_id::text = (storage.foldername(name))[1]
--           AND p.user_id = auth.uid()
--           AND ja.status IN ('new', 'viewed', 'shortlisted', 'pending')
--       )
--     )
--   );
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS resume_blurred_url;
