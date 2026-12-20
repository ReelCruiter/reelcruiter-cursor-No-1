-- Invite to apply (2 of 2): job_invites table, RLS, triggers,
-- and the email queue update. Apply AFTER
-- 20261220130000_invite_notification_type.sql (the 'invite' enum
-- label must exist before the notification trigger can use it).
--
-- How it works:
-- - An employer invites a candidate to apply to one or more of
--   their active jobs. One row per employer + candidate + job.
-- - Inserting (or re-sending after a decline) notifies the
--   candidate in Alerts and queues an email. The notification
--   trigger is failure-contained: a notification problem can
--   never roll back the invite itself.
-- - When the candidate applies, matching invites flip to
--   'applied' (also failure-contained, so applying can never
--   break). Applying is what unlocks the CV (Step 1.2), so an
--   'applied' invite needs no further card.
-- - The candidate can decline from Alerts or the job page.
--   Re-inviting upserts the row back to 'sent'.
--
-- Trigger variables use the v_ prefix and alias-qualified column
-- references so no variable can shadow a column (Step 3.2 lesson:
-- a variable named job_title made shortlisting fail live).

CREATE TABLE IF NOT EXISTS public.job_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employer_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  candidate_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES public.posts (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'applied', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employer_id, candidate_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_job_invites_candidate
  ON public.job_invites (candidate_id, status);
CREATE INDEX IF NOT EXISTS idx_job_invites_employer
  ON public.job_invites (employer_id, candidate_id);

ALTER TABLE public.job_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Employers can view their invites" ON public.job_invites;
CREATE POLICY "Employers can view their invites"
  ON public.job_invites FOR SELECT
  USING (employer_id = auth.uid());

DROP POLICY IF EXISTS "Employers can send invites" ON public.job_invites;
CREATE POLICY "Employers can send invites"
  ON public.job_invites FOR INSERT
  WITH CHECK (employer_id = auth.uid());

-- Re-inviting after a decline upserts the row, which needs an
-- UPDATE policy for the employer who owns the row.
DROP POLICY IF EXISTS "Employers can resend their invites" ON public.job_invites;
CREATE POLICY "Employers can resend their invites"
  ON public.job_invites FOR UPDATE
  USING (employer_id = auth.uid())
  WITH CHECK (employer_id = auth.uid());

DROP POLICY IF EXISTS "Candidates can view their invites" ON public.job_invites;
CREATE POLICY "Candidates can view their invites"
  ON public.job_invites FOR SELECT
  USING (candidate_id = auth.uid());

DROP POLICY IF EXISTS "Candidates can decline their invites" ON public.job_invites;
CREATE POLICY "Candidates can decline their invites"
  ON public.job_invites FOR UPDATE
  USING (candidate_id = auth.uid())
  WITH CHECK (candidate_id = auth.uid());

CREATE OR REPLACE FUNCTION public.set_job_invite_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_job_invite_updated_at ON public.job_invites;
CREATE TRIGGER trg_job_invite_updated_at
  BEFORE UPDATE ON public.job_invites
  FOR EACH ROW EXECUTE FUNCTION public.set_job_invite_updated_at();

-- Notify the candidate when an invite is sent (first send or a
-- re-send after a decline). Failure-contained: the invite row
-- must survive even if the notification insert fails.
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

-- Applying flips matching invites to 'applied'. Failure-contained
-- so applying itself can never break (Step 3.2 lesson).
CREATE OR REPLACE FUNCTION public.mark_invite_applied()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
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
  AFTER INSERT ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.mark_invite_applied();

-- Email queue: 'invite' joins the emailable types. Body matches
-- the live function synced in 20261220020000_phase5_queue_sync.sql,
-- with 'invite' added to the type list. Type labels must match
-- the notification_type enum exactly.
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
