-- Applicant count on the public job page (audit 2026-12-25).
--
-- fetchApplicantCount counted job_applications rows visible
-- under RLS: a seeker/public viewer only sees their own row,
-- so the job page said "1 applicant" while the employer's
-- My Jobs list showed 2. This RPC returns the real
-- non-withdrawn count for one post. It reveals a count only,
-- never who applied.

CREATE OR REPLACE FUNCTION public.job_applicant_count(p_post_id uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT COUNT(*)::integer
  FROM public.job_applications
  WHERE post_id = p_post_id
    AND status <> 'withdrawn';
$$;

REVOKE ALL ON FUNCTION public.job_applicant_count(uuid) FROM PUBLIC;
-- Signed-out visitors see the count on the public job page;
-- it reveals nothing beyond "N people applied".
GRANT EXECUTE ON FUNCTION public.job_applicant_count(uuid) TO anon, authenticated;

-- Verification (run after applying; read-only):
--   SELECT public.job_applicant_count('<post uuid with 2 active applications>');  -- expect: 2
--   SELECT public.job_applicant_count('<post uuid with none>');                    -- expect: 0
