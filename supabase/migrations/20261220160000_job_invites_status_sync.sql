-- Invite to apply (sync): converge job_invites status with the
-- repo definition in 20261220140000_job_invites.sql.
--
-- The live table was first created during live application with a
-- divergent status default/check ('pending'/'dismissed'), then
-- aligned live to the repo definition. Because 20261220140000 uses
-- CREATE TABLE IF NOT EXISTS, re-running it cannot converge a
-- divergent table. This migration syncs any existing job_invites
-- table to the repo definition: status default 'sent', check
-- (status in ('sent', 'applied', 'declined')), and the exact
-- notify_job_invite() / queue_notification_email() bodies from
-- 20261220140000. Safe to run more than once.

-- Normalise any divergent status values before tightening the check.
UPDATE public.job_invites SET status = 'sent' WHERE status = 'pending';
UPDATE public.job_invites SET status = 'declined' WHERE status = 'dismissed';

ALTER TABLE public.job_invites
  ALTER COLUMN status SET DEFAULT 'sent';

ALTER TABLE public.job_invites
  DROP CONSTRAINT IF EXISTS job_invites_status_check;

ALTER TABLE public.job_invites
  ADD CONSTRAINT job_invites_status_check
  CHECK (status IN ('sent', 'applied', 'declined'));

-- Re-assert the exact function bodies from 20261220140000.

CREATE OR REPLACE FUNCTION public.notify_job_invite()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job_title TEXT;
BEGIN
  IF NEW.status <> 'sent' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'sent' THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT p.job_title INTO v_job_title
    FROM public.posts p
    WHERE p.id = NEW.job_id;

    INSERT INTO public.notifications (recipient_id, actor_id, type, post_id, message, role_context)
    VALUES (
      NEW.candidate_id,
      NEW.employer_id,
      'invite'::public.notification_type,
      NEW.job_id,
      LEFT(NULLIF(TRIM(v_job_title), ''), 140),
      'job_seeker'
    );
  EXCEPTION WHEN OTHERS THEN
    -- A notification failure must never roll back the invite.
    RETURN NEW;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_job_invite ON public.job_invites;
CREATE TRIGGER trg_notify_job_invite
  AFTER INSERT OR UPDATE OF status ON public.job_invites
  FOR EACH ROW EXECUTE FUNCTION public.notify_job_invite();

CREATE OR REPLACE FUNCTION public.queue_notification_email()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.type NOT IN (
    'message',
    'application',
    'follow',
    'application_shortlisted',
    'application_rejected',
    'invite'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notification_email_outbox (notification_id, not_before)
  VALUES (
    NEW.id,
    CASE
      WHEN NEW.type = 'message' THEN now() + interval '15 minutes'
      ELSE now()
    END
  )
  ON CONFLICT (notification_id) DO NOTHING;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.queue_notification_email() IS
  'Phase 5 + invite: queue an email outbox row for message, application, follow, application_shortlisted, application_rejected and invite notifications. Message rows are due in 15 minutes, the rest at once. Sending is done by the every-minute pg_cron drain, not by this trigger. Type labels must match the notification_type enum exactly.';
