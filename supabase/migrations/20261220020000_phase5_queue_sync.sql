-- Phase 5 queue sync: make the repo match the live database.
--
-- During the live Phase 5 repair on 2026-12-20, the production
-- queue_notification_email() was corrected directly in Supabase.
-- This migration records that exact live body in the repo so the
-- two never drift apart again. It is idempotent (CREATE OR REPLACE)
-- and does not need to be applied to production, which already
-- matches. Applying it anywhere is a no-op.
--
-- What the live repair settled:
-- 1. The emailable type list uses the exact notification_type enum
--    labels: message, application, follow, application_shortlisted,
--    application_rejected. Enum labels must match notification_type
--    exactly. A wrong label such as message_received makes inserts
--    fail with an enum error, which broke apply and message send
--    during the repair until it was corrected.
-- 2. Message emails are due 15 minutes after the notification;
--    everything else is due at once (not_before).
-- 3. There is NO instant net.http_post dispatch from this trigger.
--    The every-minute pg_cron job process-notification-emails posts
--    {"process_due": true} directly to the edge function with an
--    Authorization header read from the vault secret
--    service_role_key. The cron job and vault secret are managed
--    in the Supabase dashboard, not in this migration.
--
-- The older migration 20261219220000_phase5_outbox_fix.sql is left
-- untouched as history; this file supersedes its queue function.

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
    'application_rejected'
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
  'Phase 5 (synced to live 2026-12-20): queue an email outbox row for message, application, follow, application_shortlisted and application_rejected notifications. Message rows are due in 15 minutes, the rest at once. Sending is done by the every-minute pg_cron drain, not by this trigger. Type labels must match the notification_type enum exactly.';
