-- Profile view determination: does a candidate have a stored CV?
--
-- The public profile view for other viewers follows candidate
-- signals (seeker role, Open to Work post, stored CV) instead
-- of the owner's active_mode, so a dual-mode candidate stays
-- invitable. The CV signal must be a boolean only: the CV
-- path itself stays gated behind can_view_candidate_contact
-- (Step 1.2) and is never returned here.

CREATE OR REPLACE FUNCTION public.candidate_has_resume(candidate_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE user_id = candidate_id
      AND resume_url IS NOT NULL
      AND resume_url <> ''
  );
$$;

REVOKE ALL ON FUNCTION public.candidate_has_resume(uuid) FROM PUBLIC;
-- Signed-out visitors also need the boolean to pick the right
-- profile view; it reveals nothing beyond "a CV exists".
GRANT EXECUTE ON FUNCTION public.candidate_has_resume(uuid) TO anon, authenticated;

-- Verification (run after applying; read-only):
--   SELECT public.candidate_has_resume('<candidate uuid with a CV>');  -- expect: true
--   SELECT public.candidate_has_resume('<candidate uuid without>');    -- expect: false
