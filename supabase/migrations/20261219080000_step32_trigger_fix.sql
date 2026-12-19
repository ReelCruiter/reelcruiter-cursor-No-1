-- Step 3.2 fix — decision-notification trigger: ambiguous column reference.
--
-- Bug (found live 2026-12-19): notify_application_decision() from
-- 20261218220000_step32_notifications.sql declared a plpgsql variable
-- named `job_title`. Inside the function, `job_title` in the
-- SELECT ... INTO therefore matched both the variable and the
-- posts.job_title column, and Postgres raised:
--   column reference "job_title" is ambiguous
-- The error aborted the whole job_applications UPDATE, so shortlisting
-- or rejecting an applicant failed and rolled back — no status change,
-- no notification.
--
-- Fix: rename the variables to v_owner_id / v_job_title (owner_id was
-- not ambiguous today, renamed too so no variable can shadow a column)
-- and alias-qualify the lookup (p.user_id, p.job_title). The decision
-- logic is unchanged and still mirrors decisionNotificationFor() in
-- src/lib/notificationCopy.ts.
--
-- A hotfix with this exact function body was applied to the live
-- project on 2026-12-19; this migration records it in the repo so the
-- two match. CREATE OR REPLACE makes it safe to run again. The trigger
-- trg_notify_application_decision already points at this function and
-- needs no change.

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
  IF NEW.status NOT IN ('shortlisted', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT p.user_id, p.job_title INTO v_owner_id, v_job_title
  FROM public.posts p
  WHERE p.id = NEW.post_id;

  IF v_owner_id IS NULL OR v_owner_id = NEW.applicant_id THEN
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
