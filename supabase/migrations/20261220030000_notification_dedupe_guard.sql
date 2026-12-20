-- Re-audit round 2 (2026-12-20): duplicate application
-- notifications ("X applied to Y" twice in a row).
--
-- Root cause: notify_job_application() inserts one
-- notification per job_applications row, and a retried or
-- re-sent application (withdraw + apply again, or a client
-- retry after a transient error) creates a second row and
-- therefore a second, identical notification minutes later.
-- The UI dedupe window hides these, but the database should
-- not store them either: a duplicate row also queues a
-- duplicate email and push.
--
-- Fix: make notify_job_application() idempotent. If an
-- identical application notification for the same recipient,
-- actor and post already exists from the last ten minutes,
-- skip the insert. A genuine new application after that
-- window still notifies. Mirrors NOTIFICATION_DEDUPE_WINDOW_MS
-- in src/lib/notificationDisplay.ts.
--
-- NEEDS LIVE APPLY: the parent applies this migration in the
-- Supabase SQL editor and reads back the function definition
-- afterwards. Additive and reversible: rollback is the
-- CREATE OR REPLACE from 20260608120000_notification_delivery.sql.

CREATE OR REPLACE FUNCTION public.notify_job_application()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  owner_id UUID;
BEGIN
  SELECT user_id INTO owner_id FROM public.posts WHERE id = NEW.post_id;
  IF owner_id IS NULL OR owner_id = NEW.applicant_id THEN
    RETURN NEW;
  END IF;

  -- Idempotency guard: one application notification per
  -- applicant and post per ten minutes.
  IF EXISTS (
    SELECT 1
    FROM public.notifications n
    WHERE n.recipient_id = owner_id
      AND n.actor_id = NEW.applicant_id
      AND n.type = 'application'
      AND n.post_id = NEW.post_id
      AND n.created_at > now() - interval '10 minutes'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (recipient_id, actor_id, type, post_id, message, role_context)
  VALUES (
    owner_id,
    NEW.applicant_id,
    'application',
    NEW.post_id,
    COALESCE(LEFT(NEW.cover_note, 140), 'Applied to your job'),
    'hiring'
  );
  RETURN NEW;
END;
$$;
