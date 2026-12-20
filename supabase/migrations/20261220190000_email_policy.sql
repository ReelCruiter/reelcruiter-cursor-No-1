-- Email policy (Muhammad, 2026-12-20): email goes out ONLY for a
-- job invite, a new application and an unread message, to both
-- sides. Shortlisted, rejected, new follower, likes, comments and
-- withdrawn notifications stay in-app and push only, so email never
-- feels like spam. Push is a separate system and never sends email.
--
-- This replaces queue_notification_email() with the live body from
-- 20261220140000_job_invites.sql, narrowed to the three emailable
-- types. Everything else is preserved: message rows are due 15
-- minutes after the notification, the rest at once; the insert is
-- ON CONFLICT DO NOTHING; the function signature and the trigger
-- wiring (trg_queue_notification_email) are unchanged.
--
-- Type labels must match the notification_type enum exactly
-- (follow, message, like, comment, application,
-- application_shortlisted, application_rejected, invite,
-- application_withdrawn). A wrong label makes every notification
-- insert fail with an enum error, so only real labels appear here.
--
-- Rows already queued for types that no longer email need no
-- cleanup here: the email edge function closes them as
-- "type not emailable" on its next drain pass.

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
  'Email policy 2026-12-20: queue an email outbox row only for message, application and invite notifications. Message rows are due in 15 minutes, the rest at once. Shortlisted, rejected, follow, like, comment and withdrawn notifications are in-app and push only. Sending is done by the every-minute pg_cron drain, not by this trigger. Type labels must match the notification_type enum exactly.';
