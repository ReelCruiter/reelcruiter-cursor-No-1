-- Message alert missing in employer Alerts (audit 2026-12-25).
--
-- notify_new_message copied the conversation role_context onto
-- the recipient's notification. That context is the sender
-- side: a seeker messaging an employer creates a job_seeker
-- conversation, so the employer's message notification was
-- stamped job_seeker and mode-separated Alerts hid it in
-- hiring view (only the Messages badge showed). Stamp the
-- recipient side instead: the opposite of the conversation
-- context, falling back to the recipient's active mode.
-- Client also treats message notifications as neutral, so
-- existing rows show immediately; this keeps new rows right.
--
-- NEEDS LIVE APPLY in the Supabase SQL editor.

CREATE OR REPLACE FUNCTION public.notify_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  conv_role TEXT;
  preview TEXT;
BEGIN
  IF NEW.sender_id = NEW.recipient_id THEN
    RETURN NEW;
  END IF;

  SELECT role_context INTO conv_role FROM public.conversations WHERE id = NEW.conversation_id;

  preview := COALESCE(
    NULLIF(TRIM(NEW.content), ''),
    CASE
      WHEN NEW.attachment_type LIKE 'image/%' THEN 'Sent you a photo'
      WHEN NEW.attachment_type LIKE 'video/%' THEN 'Sent you a video'
      WHEN NEW.attachment_name IS NOT NULL THEN 'Sent you an attachment'
      ELSE 'Sent you a message'
    END
  );

  INSERT INTO public.notifications (recipient_id, actor_id, type, message, role_context)
  VALUES (
    NEW.recipient_id,
    NEW.sender_id,
    'message',
    LEFT(preview, 140),
    CASE conv_role
      WHEN 'job_seeker' THEN 'hiring'
      WHEN 'hiring' THEN 'job_seeker'
      ELSE public.notification_role_for_user(NEW.recipient_id)
    END
  );

  RETURN NEW;
END;
$$;
