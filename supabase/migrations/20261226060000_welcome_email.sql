-- One welcome email after sign-up (approved 2026-12-26).
-- welcome_email_sent_at is the atomic once-only claim: the
-- process-notification-email function sets it only while NULL,
-- so onboarding revisits can never resend the welcome email.
BEGIN;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS welcome_email_sent_at TIMESTAMPTZ;
COMMENT ON COLUMN public.profiles.welcome_email_sent_at IS
  'When the one welcome email was claimed/sent. NULL = not sent yet.';
COMMIT;
