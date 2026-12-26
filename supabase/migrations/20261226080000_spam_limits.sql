-- Spam limits (Muhammad approved 2026-12-26): stop fake or abusive
-- accounts flooding messages, new conversations, applications, posts
-- and uploads, while normal users never reach these generous limits.
-- Server side BEFORE INSERT triggers, so direct API calls are limited
-- too, not only the app screens. Admins and system/service writes
-- (auth.uid() is null) are exempt. One transaction, idempotent.
BEGIN;

CREATE INDEX IF NOT EXISTS idx_messages_sender_created
  ON public.messages (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_user1_created
  ON public.conversations (user1_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_user2_created
  ON public.conversations (user2_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_job_applications_applicant_created
  ON public.job_applications (applicant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_user_created
  ON public.posts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_storage_objects_owner_created
  ON storage.objects (owner, created_at DESC);

-- Messages: 30 in 5 minutes, 300 in a day, per sender.
CREATE OR REPLACE FUNCTION public.spam_limit_messages() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('spam:messages:' || NEW.sender_id::text));
  IF (SELECT count(*) FROM public.messages
      WHERE sender_id = NEW.sender_id
        AND created_at > now() - interval '5 minutes') >= 30
     OR (SELECT count(*) FROM public.messages
      WHERE sender_id = NEW.sender_id
        AND created_at > now() - interval '1 day') >= 300 THEN
    RAISE EXCEPTION 'You have sent many messages in a short time. Please wait a few minutes and try again.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS spam_limit_messages_trg ON public.messages;
CREATE TRIGGER spam_limit_messages_trg BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.spam_limit_messages();

-- New conversations: 10 in an hour, 30 in a day, per starter.
-- Stops one account messaging hundreds of different people.
CREATE OR REPLACE FUNCTION public.spam_limit_conversations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE starter uuid := auth.uid();
BEGIN
  IF starter IS NULL OR public.is_admin() THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('spam:conversations:' || starter::text));
  IF (SELECT count(*) FROM public.conversations
      WHERE (user1_id = starter OR user2_id = starter)
        AND created_at > now() - interval '1 hour') >= 10
     OR (SELECT count(*) FROM public.conversations
      WHERE (user1_id = starter OR user2_id = starter)
        AND created_at > now() - interval '1 day') >= 30 THEN
    RAISE EXCEPTION 'You have started many conversations in a short time. Please wait a while and try again.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS spam_limit_conversations_trg ON public.conversations;
CREATE TRIGGER spam_limit_conversations_trg BEFORE INSERT ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.spam_limit_conversations();

-- Applications: 20 in an hour, 50 in a day, per applicant.
-- Re-applying after withdrawn or rejected counts the same way.
CREATE OR REPLACE FUNCTION public.spam_limit_applications() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE'
     AND NOT (OLD.status IN ('withdrawn', 'rejected') AND NEW.status = 'new') THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('spam:applications:' || NEW.applicant_id::text));
  IF (SELECT count(*) FROM public.job_applications
      WHERE applicant_id = NEW.applicant_id
        AND created_at > now() - interval '1 hour') >= 20
     OR (SELECT count(*) FROM public.job_applications
      WHERE applicant_id = NEW.applicant_id
        AND created_at > now() - interval '1 day') >= 50 THEN
    RAISE EXCEPTION 'You have applied to many jobs in a short time. Please wait a while and try again.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS spam_limit_applications_trg ON public.job_applications;
CREATE TRIGGER spam_limit_applications_trg
  BEFORE INSERT OR UPDATE OF status ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.spam_limit_applications();

-- Posts (jobs, community, workplace): 15 in an hour, 30 in a day.
CREATE OR REPLACE FUNCTION public.spam_limit_posts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('spam:posts:' || NEW.user_id::text));
  IF (SELECT count(*) FROM public.posts
      WHERE user_id = NEW.user_id
        AND created_at > now() - interval '1 hour') >= 15
     OR (SELECT count(*) FROM public.posts
      WHERE user_id = NEW.user_id
        AND created_at > now() - interval '1 day') >= 30 THEN
    RAISE EXCEPTION 'You have posted many times in a short time. Please wait a while and try again.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS spam_limit_posts_trg ON public.posts;
CREATE TRIGGER spam_limit_posts_trg BEFORE INSERT ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.spam_limit_posts();

-- Uploads (all buckets: CV, videos, photos, chat and support files):
-- 60 in an hour, 200 in a day, per owner.
CREATE OR REPLACE FUNCTION public.spam_limit_uploads() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uploader uuid := COALESCE(NEW.owner, auth.uid());
BEGIN
  IF auth.uid() IS NULL OR uploader IS NULL OR public.is_admin() THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('spam:uploads:' || uploader::text));
  IF (SELECT count(*) FROM storage.objects
      WHERE owner = uploader
        AND created_at > now() - interval '1 hour') >= 60
     OR (SELECT count(*) FROM storage.objects
      WHERE owner = uploader
        AND created_at > now() - interval '1 day') >= 200 THEN
    RAISE EXCEPTION 'You have uploaded many files in a short time. Please wait a while and try again.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS spam_limit_uploads_trg ON storage.objects;
CREATE TRIGGER spam_limit_uploads_trg BEFORE INSERT ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.spam_limit_uploads();

COMMIT;
