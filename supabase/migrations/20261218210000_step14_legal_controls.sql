-- Step 1.4: legal pages + promised controls (database side).
--
-- 1. profiles.age_verified — the ONLY age data stored. The date of birth a
--    user types at sign-up is checked in the browser and never persisted
--    (profiles is readable by other users, so a DOB column here would leak).
-- 2. job_applications.decided_at + trigger — records when an application was
--    rejected so it can be deleted 28 days later, as the Privacy Policy
--    promises. Withdrawn applications are already deleted immediately by
--    the withdraw action, which is stricter than the 28-day promise.
-- 3. delete_expired_applications() + daily pg_cron job.
--
-- Everything here is additive and reversible: drop the columns/trigger/
-- function/cron job to undo. No existing rows are modified except that
-- already-rejected applications get decided_at = their created_at (so the
-- 28-day clock for old rejections starts from the application date — the
-- most privacy-friendly reading; they will be deleted on the first run if
-- already older than 28 days).

-- ---------------------------------------------------------------------------
-- 1. Age-verified flag
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS age_verified boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.age_verified IS
  'Step 1.4: true once the user confirmed they are 18+. The date of birth itself is never stored.';

-- New sign-ups pass age_verified=true in auth metadata after the browser-side
-- DOB check; OAuth sign-ups have no metadata and get false, so the in-app
-- AgeGate prompt asks them once. Existing accounts stay false until they
-- confirm in the app.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  signup_role TEXT;
  signup_mode TEXT;
BEGIN
  signup_role := COALESCE(NEW.raw_user_meta_data->>'role', 'job_seeker');
  signup_mode := CASE
    WHEN signup_role IN ('employer','hiring','hirer','recruiter') THEN 'hiring'
    ELSE 'job_seeker'
  END;
  INSERT INTO public.profiles (user_id, full_name, role, active_mode, age_verified)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    signup_role,
    signup_mode,
    COALESCE((NEW.raw_user_meta_data->>'age_verified')::boolean, false)
  );
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Application decision timestamp
-- ---------------------------------------------------------------------------
ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS decided_at timestamptz;

COMMENT ON COLUMN public.job_applications.decided_at IS
  'Step 1.4: when the application was rejected. Rejected applications are deleted 28 days after this timestamp.';

-- Backfill: applications already rejected before this migration.
UPDATE public.job_applications
SET decided_at = created_at
WHERE lower(status) = 'rejected' AND decided_at IS NULL;

CREATE OR REPLACE FUNCTION public.set_application_decided_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF lower(NEW.status) = 'rejected' AND lower(COALESCE(OLD.status, '')) <> 'rejected' THEN
    NEW.decided_at := now();
  ELSIF lower(NEW.status) <> 'rejected' THEN
    -- Un-rejecting (status moved back) cancels the deletion clock.
    NEW.decided_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_application_decided_at ON public.job_applications;
CREATE TRIGGER trg_application_decided_at
  BEFORE UPDATE OF status ON public.job_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_application_decided_at();

-- ---------------------------------------------------------------------------
-- 3. 28-day deletion of rejected applications
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_expired_applications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM public.job_applications
  WHERE lower(status) = 'rejected'
    AND decided_at IS NOT NULL
    AND decided_at < now() - interval '28 days';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

COMMENT ON FUNCTION public.delete_expired_applications() IS
  'Step 1.4: deletes rejected applications 28 days after the decision (Privacy Policy retention promise). CV access already ended at rejection via the Step 1.2 policy.';

-- Schedule it daily at 03:00 UTC. pg_cron ships with Supabase; if the
-- extension is unavailable the function still exists and can be scheduled
-- from the dashboard (Database -> Cron) instead.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule('delete-expired-applications')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'delete-expired-applications');
  PERFORM cron.schedule(
    'delete-expired-applications',
    '0 3 * * *',
    'SELECT public.delete_expired_applications()'
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped (%). Schedule public.delete_expired_applications() daily from the Supabase dashboard instead.', SQLERRM;
END;
$$;
