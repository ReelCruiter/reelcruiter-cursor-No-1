-- Back-navigation round 4 (2026-12-20): duplicate
-- application notifications still visible after the
-- ten-minute guard (20261220030000).
--
-- Live DB evidence: one applicant produced six
-- "applied" notifications for the same post across
-- about twenty hours. Each came from a separate
-- job_applications INSERT (apply, withdraw, apply
-- again cycles), all more than ten minutes apart, so
-- the ten-minute guard never collapsed them. The
-- employer only needs the newest alert per applicant
-- and post per day.
--
-- Fix: widen the idempotency window in
-- notify_job_application() from ten minutes to 24
-- hours. Body is otherwise identical to
-- 20261220030000. Mirrors NOTIFICATION_DEDUPE_WINDOW_MS
-- in src/lib/notificationDisplay.ts.
--
-- NEEDS LIVE APPLY: the parent applies this migration
-- in the Supabase SQL editor and reads back the
-- function definition afterwards. Additive and
-- reversible: rollback is re-applying
-- 20261220030000_notification_dedupe_guard.sql.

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
  -- applicant and post per 24 hours.
  IF EXISTS (
    SELECT 1
    FROM public.notifications n
    WHERE n.recipient_id = owner_id
      AND n.actor_id = NEW.applicant_id
      AND n.type = 'application'
      AND n.post_id = NEW.post_id
      AND n.created_at > now() - interval '24 hours'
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
