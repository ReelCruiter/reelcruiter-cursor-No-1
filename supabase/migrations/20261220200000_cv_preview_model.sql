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

-- 1b) Paid-era plumbing (Muhammad, 2026-12-20), server side. While
--     paywall_enabled() is false every feature check passes, so the
--     pilot behaves exactly as before. Switching charging on later
--     means: replace paywall_enabled() to return true and assign
--     plans in employer_plans. No app rebuild.
CREATE TABLE IF NOT EXISTS public.employer_plans (
  user_id uuid PRIMARY KEY,
  plan text NOT NULL DEFAULT 'pilot' CHECK (plan IN ('pilot', 'paid', 'free')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.employer_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Employers can read their own plan" ON public.employer_plans;
CREATE POLICY "Employers can read their own plan"
  ON public.employer_plans FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.paywall_enabled()
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$ SELECT false $$;

CREATE OR REPLACE FUNCTION public.employer_has_feature(p_user uuid, p_feature text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    NOT public.paywall_enabled()
    OR COALESCE(
      (SELECT plan FROM public.employer_plans WHERE user_id = p_user),
      'pilot'
    ) IN ('pilot', 'paid');
$$;

REVOKE ALL ON FUNCTION public.employer_has_feature(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.employer_has_feature(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.employer_has_feature(uuid, text) TO authenticated;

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
    -- who may see contact details (paid era: contactUnlock; pilot:
    -- everyone, because paywall_enabled() is false)
    OR (
      public.employer_has_feature(auth.uid(), 'contactUnlock')
      AND EXISTS (
        SELECT 1
        FROM public.job_applications ja
        JOIN public.posts p ON p.id = ja.post_id
        WHERE ja.applicant_id::text = (storage.foldername(name))[1]
          AND p.user_id = auth.uid()
          AND ja.status IN ('new', 'viewed', 'shortlisted', 'pending')
      )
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

  -- Paid-era gate: with the paywall on, the full CV also needs the
  -- contactUnlock feature, so an application alone no longer reveals
  -- phone and email. With the paywall off this is the pilot rule.
  IF public.can_view_candidate_contact(candidate_id)
     AND public.employer_has_feature(auth.uid(), 'contactUnlock') THEN
    RETURN jsonb_build_object(
      'access', 'full', 'path', v_resume, 'blurred_path', v_blurred);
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
-- 4) Chat replies (paid era): employers read free but need chatReply
--    to send, including replies to applicants. Job seekers always
--    send free. With the paywall off this policy is behaviourally
--    identical to the one it replaces.
DROP POLICY IF EXISTS "Users can send messages in their conversations" ON public.messages;
CREATE POLICY "Users can send messages in their conversations"
  ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
        AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
        AND (c.user1_id = recipient_id OR c.user2_id = recipient_id)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.user_blocks
      WHERE (blocker_user_id = recipient_id AND blocked_user_id = auth.uid())
         OR (blocker_user_id = auth.uid() AND blocked_user_id = recipient_id)
    )
    AND (
      public.employer_has_feature(auth.uid(), 'chatReply')
      OR NOT EXISTS (
        SELECT 1 FROM public.profiles pr
        WHERE pr.user_id = auth.uid() AND pr.active_mode = 'hiring'
      )
    )
  );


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
