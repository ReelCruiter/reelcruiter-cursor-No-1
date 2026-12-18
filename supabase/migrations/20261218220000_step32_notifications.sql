-- Step 3.2 — Notifications (Claude D + decision notifications).
--
-- 1. `seen` flag: opening Alerts marks notifications seen (badge clears)
--    while they stay highlighted until tapped (read).
-- 2. Decision notifications: when an employer shortlists or rejects an
--    application, the candidate gets an in-app notification. Created by
--    a database trigger so it happens no matter which client made the
--    decision. The job title is stored as a snapshot in `message`.
--
-- Additive and reversible. Rollback:
--   DROP TRIGGER IF EXISTS trg_notify_application_decision ON public.job_applications;
--   DROP FUNCTION IF EXISTS public.notify_application_decision();
--   ALTER TABLE public.notifications DROP COLUMN IF EXISTS seen;
--   (Enum values cannot be dropped in Postgres; leaving
--    'application_shortlisted'/'application_rejected' unused is harmless.)

-- New notification types for application decisions.
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'application_shortlisted';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'application_rejected';

-- Seen flag (badge clears on Alerts open; highlight lasts until read).
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS seen BOOLEAN NOT NULL DEFAULT false;

-- Anything already read was necessarily seen.
UPDATE public.notifications SET seen = true WHERE read = true AND seen = false;

CREATE INDEX IF NOT EXISTS idx_notifications_unseen
  ON public.notifications (recipient_id)
  WHERE read = false AND seen = false;

-- Notify the candidate when their application is shortlisted or rejected.
-- Only a genuine status change INTO a decision notifies: re-saving the
-- same status, or moving to new/viewed, never does. Mirrors
-- decisionNotificationFor() in src/lib/notificationCopy.ts.
CREATE OR REPLACE FUNCTION public.notify_application_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  owner_id UUID;
  job_title TEXT;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status NOT IN ('shortlisted', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT user_id, job_title INTO owner_id, job_title
  FROM public.posts
  WHERE id = NEW.post_id;

  IF owner_id IS NULL OR owner_id = NEW.applicant_id THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (recipient_id, actor_id, type, post_id, message, role_context)
  VALUES (
    NEW.applicant_id,
    owner_id,
    CASE
      WHEN NEW.status = 'shortlisted'
        THEN 'application_shortlisted'::public.notification_type
      ELSE 'application_rejected'::public.notification_type
    END,
    NEW.post_id,
    LEFT(NULLIF(TRIM(job_title), ''), 140),
    'job_seeker'
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_application_decision ON public.job_applications;
CREATE TRIGGER trg_notify_application_decision
AFTER UPDATE OF status ON public.job_applications
FOR EACH ROW EXECUTE FUNCTION public.notify_application_decision();
