-- Phase 5 fix — match the LIVE notification_email_outbox schema.
--
-- The first Phase 5 migration (20261219210000_phase5_emails.sql) failed
-- against the live database and rolled back: the live outbox table has
-- ONLY notification_id (PK), created_at, sent_at (NULL = unsent) and
-- last_error. There are no extra tracking columns. This
-- migration is written against that real schema:
--
-- 1. not_before (due timestamp) is added. Message emails are due 15
--    minutes after the notification; everything else is due at once.
-- 2. queue_notification_email() also queues the two decision types
--    (application_shortlisted / application_rejected) and dispatches
--    instantly for non-message types only.
-- 3. drain_notification_email_outbox() + a pg_cron job every minute
--    ask the edge function to send due rows ({"process_due": true}).
--
-- Retry rule (deliberate): the drain only picks rows with
-- sent_at IS NULL AND last_error IS NULL. A failed send records
-- last_error and is then excluded forever, so stale rows (for example
-- old test sends to example.com addresses) can never resend in a loop.
-- Mirrors src/lib/notificationEmailCopy.ts.
--
-- Rollback:
--   SELECT cron.unschedule('process-notification-emails');
--   DROP FUNCTION IF EXISTS public.drain_notification_email_outbox();
--   -- restore queue_notification_email() from 20260608120000
--   ALTER TABLE public.notification_email_outbox DROP COLUMN IF EXISTS not_before;

-- 1. Due timestamp for delayed sends.
ALTER TABLE public.notification_email_outbox
  ADD COLUMN IF NOT EXISTS not_before TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_notification_email_outbox_due
  ON public.notification_email_outbox (not_before)
  WHERE sent_at IS NULL AND last_error IS NULL;

-- 2. Queue decision emails too; delay message emails by 15 minutes.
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

  -- Message emails wait for the drain (due in 15 minutes, read state
  -- re-checked then). Everything else dispatches instantly.
  IF NEW.type <> 'message' THEN
    BEGIN
      PERFORM net.http_post(
        url := 'https://qubhkwpuqkmezvvphsvw.supabase.co/functions/v1/process-notification-email',
        headers := jsonb_build_object('Content-Type', 'application/json'),
        body := jsonb_build_object('notification_id', NEW.id)
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Drain: ask the edge function to process every due outbox row.
CREATE OR REPLACE FUNCTION public.drain_notification_email_outbox()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM net.http_post(
      url := 'https://qubhkwpuqkmezvvphsvw.supabase.co/functions/v1/process-notification-email',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('process_due', true)
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
END;
$$;

COMMENT ON FUNCTION public.drain_notification_email_outbox() IS
  'Phase 5: every minute, ask process-notification-email to send due outbox rows (sent_at IS NULL, last_error IS NULL, not_before reached). Failed rows keep last_error and are never retried.';

-- Schedule the drain every minute. pg_cron ships with Supabase; if the
-- extension is unavailable the function still exists and can be
-- scheduled from the dashboard (Database -> Cron) instead.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule('process-notification-emails')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-notification-emails');
  PERFORM cron.schedule(
    'process-notification-emails',
    '* * * * *',
    'SELECT public.drain_notification_email_outbox()'
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped (%). Schedule public.drain_notification_email_outbox() every minute from the Supabase dashboard instead.', SQLERRM;
END;
$$;
