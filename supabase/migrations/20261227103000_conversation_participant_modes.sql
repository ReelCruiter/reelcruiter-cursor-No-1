-- Separate employer and job-seeker inboxes for the same person
-- (Muhammad, 2026-12-27).
--
-- conversations.role_context only stored the initiator side, so
-- one thread merged both sides. Store each participant's side:
-- user1_mode belongs to user1_id, user2_mode to user2_id. The
-- same pair can now have distinct threads per side pairing.
-- No messages are deleted or moved.

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS user1_mode text,
  ADD COLUMN IF NOT EXISTS user2_mode text;

-- Backfill 1: first sender was the initiator, so they keep
-- role_context and the recipient gets the opposite side.
WITH first_message AS (
  SELECT DISTINCT ON (conversation_id)
    conversation_id, sender_id
  FROM public.messages
  ORDER BY conversation_id, created_at ASC, id ASC
)
UPDATE public.conversations c
SET
  user1_mode = CASE
    WHEN fm.sender_id = c.user1_id THEN c.role_context
    ELSE CASE c.role_context WHEN 'hiring' THEN 'job_seeker' ELSE 'hiring' END
  END,
  user2_mode = CASE
    WHEN fm.sender_id = c.user2_id THEN c.role_context
    ELSE CASE c.role_context WHEN 'hiring' THEN 'job_seeker' ELSE 'hiring' END
  END
FROM first_message fm
WHERE fm.conversation_id = c.id
  AND (c.user1_mode IS NULL OR c.user2_mode IS NULL);

-- Backfill 2: application threads are applicant=job_seeker and
-- job owner=hiring, whatever side started the chat.
UPDATE public.conversations c
SET
  user1_mode = CASE WHEN c.user1_id = a.applicant_id THEN 'job_seeker' ELSE 'hiring' END,
  user2_mode = CASE WHEN c.user2_id = a.applicant_id THEN 'job_seeker' ELSE 'hiring' END
FROM public.job_applications a
JOIN public.posts p ON p.id = a.post_id
WHERE (
    (c.user1_id = a.applicant_id AND c.user2_id = p.user_id)
    OR (c.user2_id = a.applicant_id AND c.user1_id = p.user_id)
  );

-- Backfill 3: invite threads are candidate=job_seeker and
-- employer=hiring.
UPDATE public.conversations c
SET
  user1_mode = CASE WHEN c.user1_id = i.candidate_id THEN 'job_seeker' ELSE 'hiring' END,
  user2_mode = CASE WHEN c.user2_id = i.candidate_id THEN 'job_seeker' ELSE 'hiring' END
FROM public.job_invites i
WHERE (
    (c.user1_id = i.candidate_id AND c.user2_id = i.employer_id)
    OR (c.user2_id = i.candidate_id AND c.user1_id = i.employer_id)
  );

-- Backfill 4: empty legacy threads use each profile's active
-- mode when known, else role_context/opposite. An empty thread
-- appearing on one side only is safer than leaking to both.
UPDATE public.conversations c
SET
  user1_mode = COALESCE(
    c.user1_mode,
    (SELECT pr.active_mode FROM public.profiles pr WHERE pr.user_id = c.user1_id),
    c.role_context
  ),
  user2_mode = COALESCE(
    c.user2_mode,
    (SELECT pr.active_mode FROM public.profiles pr WHERE pr.user_id = c.user2_id),
    CASE c.role_context WHEN 'hiring' THEN 'job_seeker' ELSE 'hiring' END
  )
WHERE c.user1_mode IS NULL OR c.user2_mode IS NULL;

ALTER TABLE public.conversations
  ALTER COLUMN user1_mode SET NOT NULL,
  ALTER COLUMN user2_mode SET NOT NULL;

ALTER TABLE public.conversations
  DROP CONSTRAINT IF EXISTS conversations_user1_mode_check,
  DROP CONSTRAINT IF EXISTS conversations_user2_mode_check;
ALTER TABLE public.conversations
  ADD CONSTRAINT conversations_user1_mode_check
    CHECK (user1_mode IN ('hiring', 'job_seeker')),
  ADD CONSTRAINT conversations_user2_mode_check
    CHECK (user2_mode IN ('hiring', 'job_seeker'));

-- Same pair, different side pairings are different threads.
ALTER TABLE public.conversations
  DROP CONSTRAINT IF EXISTS conversations_unique_pair_role;
ALTER TABLE public.conversations
  DROP CONSTRAINT IF EXISTS conversations_unique_pair_modes;
ALTER TABLE public.conversations
  ADD CONSTRAINT conversations_unique_pair_modes
  UNIQUE (user1_id, user2_id, user1_mode, user2_mode);

CREATE INDEX IF NOT EXISTS idx_conversations_user1_mode
  ON public.conversations (user1_id, user1_mode);
CREATE INDEX IF NOT EXISTS idx_conversations_user2_mode
  ON public.conversations (user2_id, user2_mode);

-- Guard: fill modes for legacy-shaped inserts, keep them
-- immutable afterwards. RLS participant policies are unchanged.
CREATE OR REPLACE FUNCTION public.guard_conversation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.user1_mode IS NULL OR NEW.user2_mode IS NULL THEN
      IF auth.uid() = NEW.user2_id THEN
        NEW.user2_mode := COALESCE(NEW.user2_mode, NEW.role_context);
        NEW.user1_mode := COALESCE(
          NEW.user1_mode,
          CASE NEW.role_context WHEN 'hiring' THEN 'job_seeker' ELSE 'hiring' END
        );
      ELSE
        NEW.user1_mode := COALESCE(NEW.user1_mode, NEW.role_context);
        NEW.user2_mode := COALESCE(
          NEW.user2_mode,
          CASE NEW.role_context WHEN 'hiring' THEN 'job_seeker' ELSE 'hiring' END
        );
      END IF;
    END IF;
    IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
    IF public.is_admin_blocked(NEW.user1_id) OR public.is_admin_blocked(NEW.user2_id) THEN
      RAISE EXCEPTION 'account blocked';
    END IF;
    NEW.last_message := NULL; NEW.created_at := now(); NEW.last_message_at := now();
    RETURN NEW;
  END IF;
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user1_id IS DISTINCT FROM OLD.user1_id
     OR NEW.user2_id IS DISTINCT FROM OLD.user2_id
     OR NEW.role_context IS DISTINCT FROM OLD.role_context
     OR NEW.user1_mode IS DISTINCT FROM OLD.user1_mode
     OR NEW.user2_mode IS DISTINCT FROM OLD.user2_mode
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'conversation identity fields are immutable';
  END IF;
  RETURN NEW;
END $$;

-- Message alerts belong to the recipient participant side.
CREATE OR REPLACE FUNCTION public.notify_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recipient_mode TEXT;
  preview TEXT;
BEGIN
  IF NEW.sender_id = NEW.recipient_id THEN
    RETURN NEW;
  END IF;

  SELECT CASE
           WHEN user1_id = NEW.recipient_id THEN user1_mode
           WHEN user2_id = NEW.recipient_id THEN user2_mode
         END
    INTO recipient_mode
  FROM public.conversations
  WHERE id = NEW.conversation_id;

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
    COALESCE(recipient_mode, public.notification_role_for_user(NEW.recipient_id))
  );

  RETURN NEW;
END;
$$;

-- Restamp existing message alerts where the pair has exactly
-- one conversation, so Alerts separation is correct at once.
-- Ambiguous pairs keep their current stamp rather than guessing.
WITH single_pair AS (
  SELECT
    LEAST(user1_id, user2_id) AS a,
    GREATEST(user1_id, user2_id) AS b,
    (ARRAY_AGG(id))[1] AS conversation_id
  FROM public.conversations
  GROUP BY LEAST(user1_id, user2_id), GREATEST(user1_id, user2_id)
  HAVING count(*) = 1
)
UPDATE public.notifications n
SET role_context = CASE
  WHEN c.user1_id = n.recipient_id THEN c.user1_mode
  ELSE c.user2_mode
END
FROM single_pair sp
JOIN public.conversations c ON c.id = sp.conversation_id
WHERE n.type = 'message'
  AND LEAST(n.recipient_id, n.actor_id) = sp.a
  AND GREATEST(n.recipient_id, n.actor_id) = sp.b;
