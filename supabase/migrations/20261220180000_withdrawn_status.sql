-- Withdrawn application status (2026-12-20).
--
-- Bug (found live 2026-12-20): withdrawing an application
-- hard-deleted the job_applications row. A candidate who was
-- shortlisted and then withdrew vanished from the employer's
-- applicants list with no trace, and the candidate profile
-- showed a locked card with no invite action.
--
-- Fix: withdrawing sets status = 'withdrawn'. The row stays so
-- the employer sees the withdrawal (Withdrawn list + an in-app
-- notification), CV/contact access ends exactly like a
-- rejection, and re-applying reactivates the same row.
--
-- This migration:
--   1. Adds the 'application_withdrawn' notification type.
--   2. Extends status validation with 'withdrawn' and actor
--      guards (applicants may only withdraw or re-apply;
--      employers may never set 'withdrawn').
--   3. RLS: applicants get an UPDATE policy for withdraw and
--      re-apply, the applicant DELETE policy is removed, and
--      the post-owner UPDATE policy can no longer produce
--      'withdrawn'.
--   4. decided_at stamps on withdraw; the 28-day cleanup also
--      removes withdrawn rows.
--   5. Notifications: entering 'withdrawn' notifies the
--      employer in-app (type application_withdrawn, hiring
--      context); re-applying (rejected/withdrawn -> new)
--      notifies the employer like a fresh application. Both
--      branches are failure-contained so a notification
--      problem can never roll back the candidate's action.
--      Email is untouched: queue_notification_email() lists
--      its types explicitly and 'application_withdrawn' is
--      not one of them.
--   6. Invite flip: re-applying by status update also flips
--      pending invites to 'applied' (previously INSERT only).
--
-- NEEDS LIVE APPLY: the parent applies this migration in the
-- Supabase SQL editor and reads back the probes at the end.

-- ---------------------------------------------------------------------------
-- 1. Notification type for withdrawals
-- ---------------------------------------------------------------------------
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'application_withdrawn';

-- ---------------------------------------------------------------------------
-- 2. Status validation: allow 'withdrawn', guard who may set what
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_application_status()
RETURNS TRIGGER AS $$
DECLARE
  v_actor UUID;
BEGIN
  IF NEW.status NOT IN ('new', 'viewed', 'shortlisted', 'rejected', 'withdrawn') THEN
    RAISE EXCEPTION 'Invalid application status: %', NEW.status;
  END IF;

  v_actor := auth.uid();
  IF v_actor IS NOT NULL THEN
    IF v_actor = NEW.applicant_id THEN
      -- The applicant themself: a fresh application starts at
      -- 'new', and later updates may only withdraw or re-apply.
      IF TG_OP = 'INSERT' AND NEW.status <> 'new' THEN
        RAISE EXCEPTION 'Applicants can only apply with status new';
      END IF;
      IF TG_OP = 'UPDATE'
         AND NEW.status IS DISTINCT FROM OLD.status
         AND NEW.status NOT IN ('withdrawn', 'new') THEN
        RAISE EXCEPTION 'Applicants can only withdraw or re-apply';
      END IF;
    ELSE
      -- Anyone else (the post owner reviewing applicants) may
      -- never mark an application withdrawn; only the
      -- candidate withdraws their own application.
      IF NEW.status = 'withdrawn' THEN
        RAISE EXCEPTION 'Only the applicant can withdraw an application';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS validate_application_status_trg ON public.job_applications;
CREATE TRIGGER validate_application_status_trg
BEFORE INSERT OR UPDATE ON public.job_applications
FOR EACH ROW EXECUTE FUNCTION public.validate_application_status();

-- ---------------------------------------------------------------------------
-- 3. RLS: withdraw and re-apply by UPDATE, no more hard delete
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Applicants can withdraw their applications" ON public.job_applications;
DROP POLICY IF EXISTS "Applicants can update their own application status" ON public.job_applications;
CREATE POLICY "Applicants can update their own application status"
ON public.job_applications
FOR UPDATE
TO authenticated
USING (auth.uid() = applicant_id)
WITH CHECK (auth.uid() = applicant_id AND status IN ('withdrawn', 'new'));

DROP POLICY IF EXISTS "Post owners can update application status" ON public.job_applications;
CREATE POLICY "Post owners can update application status"
ON public.job_applications
FOR UPDATE
TO authenticated
USING (EXISTS (SELECT 1 FROM public.posts p WHERE p.id = job_applications.post_id AND p.user_id = auth.uid()))
WITH CHECK (
  EXISTS (SELECT 1 FROM public.posts p WHERE p.id = job_applications.post_id AND p.user_id = auth.uid())
  AND status <> 'withdrawn'
);

-- ---------------------------------------------------------------------------
-- 4. decided_at + 28-day cleanup cover withdrawn like rejected
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_application_decided_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF lower(NEW.status) IN ('rejected', 'withdrawn')
     AND lower(COALESCE(OLD.status, '')) <> lower(NEW.status) THEN
    NEW.decided_at := now();
  ELSIF lower(NEW.status) NOT IN ('rejected', 'withdrawn') THEN
    -- Re-applying (status moved back) cancels the deletion clock.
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

COMMENT ON COLUMN public.job_applications.decided_at IS
  'When the application was rejected or withdrawn. Closed applications are deleted 28 days after this timestamp.';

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
  WHERE lower(status) IN ('rejected', 'withdrawn')
    AND decided_at IS NOT NULL
    AND decided_at < now() - interval '28 days';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

COMMENT ON FUNCTION public.delete_expired_applications() IS
  'Deletes rejected and withdrawn applications 28 days after the decision (Privacy Policy retention promise). CV access already ended at rejection or withdrawal via the Step 1.2 policy.';

-- ---------------------------------------------------------------------------
-- 5. Notifications on withdraw and on re-apply
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_application_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_id UUID;
  v_job_title TEXT;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT p.user_id, p.job_title INTO v_owner_id, v_job_title
  FROM public.posts p
  WHERE p.id = NEW.post_id;

  IF v_owner_id IS NULL OR v_owner_id = NEW.applicant_id THEN
    RETURN NEW;
  END IF;

  -- Candidate withdrew: tell the employer (in-app + push, no
  -- email). Failure-contained: a notification problem must
  -- never trap the candidate in an application they left.
  IF NEW.status = 'withdrawn' THEN
    BEGIN
      INSERT INTO public.notifications (recipient_id, actor_id, type, post_id, message, role_context)
      VALUES (
        v_owner_id,
        NEW.applicant_id,
        'application_withdrawn'::public.notification_type,
        NEW.post_id,
        LEFT(NULLIF(TRIM(v_job_title), ''), 140),
        'hiring'
      );
    EXCEPTION WHEN OTHERS THEN
      RETURN NEW;
    END;
    RETURN NEW;
  END IF;

  -- Candidate applied again after a rejection or withdrawal:
  -- the row was reactivated by UPDATE, so no INSERT trigger
  -- fired. Notify the employer like a fresh application, with
  -- the same 24-hour idempotency guard as
  -- notify_job_application().
  IF NEW.status = 'new' AND OLD.status IN ('rejected', 'withdrawn') THEN
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM public.notifications n
        WHERE n.recipient_id = v_owner_id
          AND n.actor_id = NEW.applicant_id
          AND n.type = 'application'
          AND n.post_id = NEW.post_id
          AND n.created_at > now() - interval '24 hours'
      ) THEN
        INSERT INTO public.notifications (recipient_id, actor_id, type, post_id, message, role_context)
        VALUES (
          v_owner_id,
          NEW.applicant_id,
          'application'::public.notification_type,
          NEW.post_id,
          COALESCE(LEFT(NEW.cover_note, 140), 'Applied to your job'),
          'hiring'
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RETURN NEW;
    END;
    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('shortlisted', 'rejected') THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (recipient_id, actor_id, type, post_id, message, role_context)
  VALUES (
    NEW.applicant_id,
    v_owner_id,
    CASE
      WHEN NEW.status = 'shortlisted'
        THEN 'application_shortlisted'::public.notification_type
      ELSE 'application_rejected'::public.notification_type
    END,
    NEW.post_id,
    LEFT(NULLIF(TRIM(v_job_title), ''), 140),
    'job_seeker'
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_application_decision ON public.job_applications;
CREATE TRIGGER trg_notify_application_decision
AFTER UPDATE OF status ON public.job_applications
FOR EACH ROW EXECUTE FUNCTION public.notify_application_decision();

-- ---------------------------------------------------------------------------
-- 6. Re-applying by UPDATE also flips pending invites
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_invite_applied()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only a live application counts: fresh inserts arrive as
  -- 'new', and re-applying reactivates the row to 'new'.
  IF NEW.status <> 'new' THEN
    RETURN NEW;
  END IF;
  BEGIN
    UPDATE public.job_invites ji
    SET status = 'applied'
    WHERE ji.candidate_id = NEW.applicant_id
      AND ji.job_id = NEW.post_id
      AND ji.status = 'sent';
  EXCEPTION WHEN OTHERS THEN
    RETURN NEW;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mark_invite_applied ON public.job_applications;
CREATE TRIGGER trg_mark_invite_applied
  AFTER INSERT OR UPDATE OF status ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.mark_invite_applied();

-- Verification (run after applying; all read-only):
--   SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
--    WHERE t.typname = 'notification_type' ORDER BY e.enumsortorder;
--    -- expect application_withdrawn present
--   SELECT pg_get_functiondef(oid) LIKE '%withdrawn%' AS validate_knows_withdrawn
--     FROM pg_proc WHERE proname = 'validate_application_status';
--   SELECT policyname, cmd FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'job_applications'
--    ORDER BY policyname;
--    -- expect: no DELETE policy; applicant UPDATE policy present
--   SELECT tgname FROM pg_trigger
--    WHERE tgrelid = 'public.job_applications'::regclass AND NOT tgisinternal
--    ORDER BY tgname;
--    -- expect trg_mark_invite_applied, trg_notify_application_decision,
--    -- trg_application_decided_at, validate_application_status_trg
--   SELECT pg_get_functiondef(oid) LIKE '%application_withdrawn%' AS decision_knows_withdrawn
--     FROM pg_proc WHERE proname = 'notify_application_decision';
