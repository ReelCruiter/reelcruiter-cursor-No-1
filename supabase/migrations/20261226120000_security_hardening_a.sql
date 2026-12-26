-- Security hardening A (apply BEFORE the client deploy that reads
-- public_profiles; safe with the old client). Muhammad approved
-- 2026-12-26. Rewritten against live schema CSV 2026-12-26: block flag
-- is profiles.is_suspended (no admin_blocked column), buckets are
-- avatars/chat-attachments/post-videos/resumes/support-attachments.
-- Idempotent where practical; one transaction.
BEGIN;

-- 1) Admin = immutable auth UUID allowlist, not an email claim.
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_users FROM PUBLIC, anon, authenticated;
INSERT INTO public.admin_users (user_id)
SELECT id FROM auth.users
WHERE lower(email) IN ('mabbas89k@gmail.com','support@reelcruiter.com')
  AND email_confirmed_at IS NOT NULL
ON CONFLICT DO NOTHING;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.admin_users) < 1 THEN
    RAISE EXCEPTION 'admin_users empty: seed confirmed admin UUID first';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_admin_blocked(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT pr.is_suspended FROM public.profiles pr
                   WHERE pr.user_id = p_user), false);
$$;
REVOKE ALL ON FUNCTION public.is_admin_blocked(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin_blocked(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(p_user_id uuid, p_blocked boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not admin' USING ERRCODE = '42501'; END IF;
  UPDATE public.profiles SET is_suspended = p_blocked WHERE user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile not found'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.admin_set_user_blocked(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_blocked(uuid, boolean) TO authenticated;

-- 2) Public profile view: no resume paths, whatsapp, age/admin/welcome,
-- notification prefs. Blocked users hidden from others.
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_barrier = true, security_invoker = false) AS
SELECT user_id, full_name, avatar_url, bio, location, role, active_mode,
       company_name, company_description, company_logo_url, company_website,
       company_industry, company_size, company_location, company_linkedin,
       company_twitter, company_instagram, company_facebook, company_tiktok,
       company_youtube, intro_video_url, last_active_at, languages,
       availability, availability_date, created_at, updated_at,
       (resume_url IS NOT NULL AND resume_url <> '') AS has_resume
FROM public.profiles
WHERE NOT COALESCE(is_suspended, false);
REVOKE ALL ON public.public_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_profiles TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_company_whatsapp(p_user_id uuid)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL
              ELSE (SELECT company_whatsapp FROM public.profiles
                    WHERE user_id = p_user_id AND NOT COALESCE(is_suspended,false))
         END $$;
REVOKE ALL ON FUNCTION public.get_company_whatsapp(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_company_whatsapp(uuid) TO authenticated;

-- 3) Apply integrity helper.
CREATE OR REPLACE FUNCTION public.can_apply_to_post(p_post_id uuid, p_applicant_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = p_post_id
      AND p.user_id <> p_applicant_id
      AND (p.post_kind = 'hiring'
           OR (p.post_kind IS NULL AND NOT COALESCE(p.is_workplace_video,false)
               AND p.tag = 'hiring'))
      AND p.is_public AND NOT p.hidden_from_feed AND NOT p.is_hidden
      AND COALESCE(p.expires_at,
            ((p.deadline + 1)::timestamp AT TIME ZONE 'Europe/Amsterdam'),
            p.created_at + interval '30 days') > now()
      AND NOT public.is_admin_blocked(p.user_id)
      AND NOT public.is_admin_blocked(p_applicant_id)
      AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_user_id = p.user_id AND b.blocked_user_id = p_applicant_id)
           OR (b.blocker_user_id = p_applicant_id AND b.blocked_user_id = p.user_id)));
$$;
REVOKE ALL ON FUNCTION public.can_apply_to_post(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_apply_to_post(uuid,uuid) TO authenticated;

-- 4) Identity/tamper guards. current_user is anon/authenticated only for
-- direct API calls; definer functions (signup, admin RPC) run as owner
-- and service_role bypasses.
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.is_suspended := false; NEW.is_admin := false;
    NEW.welcome_email_sent_at := NULL; NEW.age_verified := false; RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'profile identity fields are immutable' USING ERRCODE = '42501';
  END IF;
  IF (NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
      OR NEW.is_admin IS DISTINCT FROM OLD.is_admin) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'is_suspended/is_admin are admin-only' USING ERRCODE = '42501';
  END IF;
  IF NEW.welcome_email_sent_at IS DISTINCT FROM OLD.welcome_email_sent_at THEN
    RAISE EXCEPTION 'welcome_email_sent_at is server-only' USING ERRCODE = '42501';
  END IF;
  IF OLD.age_verified AND NOT NEW.age_verified THEN
    RAISE EXCEPTION 'age_verified cannot be unset' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_profile_privileged_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_columns();

CREATE OR REPLACE FUNCTION public.guard_post() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF public.is_admin_blocked(auth.uid()) AND TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'account blocked';
  END IF;
  IF TG_OP = 'INSERT' THEN NEW.created_at := now(); RETURN NEW; END IF;
  IF NOT public.is_admin() AND public.is_admin_blocked(auth.uid()) THEN
    RAISE EXCEPTION 'account blocked';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.tag IS DISTINCT FROM OLD.tag
     OR NEW.post_kind IS DISTINCT FROM OLD.post_kind
     OR NEW.is_workplace_video IS DISTINCT FROM OLD.is_workplace_video THEN
    RAISE EXCEPTION 'post identity fields are immutable';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_post_trg ON public.posts;
CREATE TRIGGER guard_post_trg BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.guard_post();

CREATE OR REPLACE FUNCTION public.guard_conversation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF public.is_admin_blocked(NEW.user1_id) OR public.is_admin_blocked(NEW.user2_id) THEN
      RAISE EXCEPTION 'account blocked';
    END IF;
    NEW.last_message := NULL; NEW.created_at := now(); NEW.last_message_at := now();
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user1_id IS DISTINCT FROM OLD.user1_id
     OR NEW.user2_id IS DISTINCT FROM OLD.user2_id
     OR NEW.role_context IS DISTINCT FROM OLD.role_context
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'conversation identity fields are immutable';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_conversation_trg ON public.conversations;
CREATE TRIGGER guard_conversation_trg BEFORE INSERT OR UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.guard_conversation();

CREATE OR REPLACE FUNCTION public.guard_message() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF public.is_admin_blocked(NEW.sender_id) OR public.is_admin_blocked(NEW.recipient_id) THEN
      RAISE EXCEPTION 'account blocked';
    END IF;
    NEW.created_at := now(); NEW.read := false; RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.content IS DISTINCT FROM OLD.content
     OR NEW.attachment_url IS DISTINCT FROM OLD.attachment_url
     OR NEW.attachment_name IS DISTINCT FROM OLD.attachment_name
     OR NEW.attachment_type IS DISTINCT FROM OLD.attachment_type
     OR NEW.attachment_size IS DISTINCT FROM OLD.attachment_size
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.read AND NOT NEW.read) THEN
    RAISE EXCEPTION 'messages are immutable except read receipt';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_message_trg ON public.messages;
CREATE TRIGGER guard_message_trg BEFORE INSERT OR UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_message();

CREATE OR REPLACE FUNCTION public.sync_conversation_preview() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.conversations SET
    last_message = left(COALESCE(NULLIF(NEW.content,''),
      CASE WHEN NEW.attachment_name IS NOT NULL
           THEN 'Attachment: ' || NEW.attachment_name ELSE 'Attachment' END), 200),
    last_message_at = NEW.created_at
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_sync_conversation_preview ON public.messages;
CREATE TRIGGER trg_sync_conversation_preview AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.sync_conversation_preview();

CREATE OR REPLACE FUNCTION public.guard_job_application() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') OR public.is_admin() THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT public.can_apply_to_post(NEW.post_id, NEW.applicant_id) THEN
      RAISE EXCEPTION 'This job is no longer accepting applications';
    END IF;
    NEW.created_at := now(); NEW.decided_at := NULL; RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.post_id IS DISTINCT FROM OLD.post_id
     OR NEW.applicant_id IS DISTINCT FROM OLD.applicant_id
     OR (NEW.decided_at IS DISTINCT FROM OLD.decided_at
         AND NEW.status IS NOT DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'application identity fields are immutable';
  END IF;
  IF auth.uid() = OLD.applicant_id THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'withdrawn'
       AND OLD.status <> 'withdrawn' THEN
      IF NEW.cover_note IS DISTINCT FROM OLD.cover_note
         OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'only status may change on withdraw';
      END IF;
    ELSIF OLD.status IN ('rejected','withdrawn') AND NEW.status = 'new' THEN
      IF NOT public.can_apply_to_post(NEW.post_id, NEW.applicant_id) THEN
        RAISE EXCEPTION 'This job is no longer accepting applications';
      END IF;
      NEW.created_at := now();
    ELSIF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.cover_note IS DISTINCT FROM OLD.cover_note
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'applicants may only withdraw or re-apply';
    END IF;
  ELSE
    IF (OLD.status = 'withdrawn' AND NEW.status IS DISTINCT FROM OLD.status)
       OR (NEW.status = 'new' AND OLD.status <> 'new')
       OR NEW.cover_note IS DISTINCT FROM OLD.cover_note
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'employers may only change application status';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS aaa_guard_job_application_trg ON public.job_applications;
CREATE TRIGGER aaa_guard_job_application_trg BEFORE INSERT OR UPDATE ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_job_application();

-- 5) Policies: drop non-admin policies on guarded tables, recreate canonical.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profiles','posts','conversations','messages','job_applications','notifications')
      AND policyname <> 'Admin full access'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- Profiles phase A: still readable (old client), blocked hidden.
-- Phase B migration restricts base table to own row + admin.
CREATE POLICY "Profiles viewable unless admin blocked" ON public.profiles
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin()
                    OR NOT public.is_admin_blocked(user_id));
CREATE POLICY "Users can insert their own profile" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Public posts viewable unless author admin blocked" ON public.posts
  FOR SELECT USING (((is_public AND NOT is_hidden) OR auth.uid() = user_id OR public.is_admin())
    AND (auth.uid() = user_id OR public.is_admin()
         OR NOT public.is_admin_blocked(user_id)));
CREATE POLICY "Users can create their own posts" ON public.posts
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND NOT public.is_admin_blocked(auth.uid()));
CREATE POLICY "Users can update their own posts" ON public.posts
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own posts" ON public.posts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Participants can view their conversations" ON public.conversations
  FOR SELECT TO authenticated USING (auth.uid() = user1_id OR auth.uid() = user2_id);
CREATE POLICY "Users can create conversations they are part of" ON public.conversations
  FOR INSERT TO authenticated WITH CHECK (
    (auth.uid() = user1_id OR auth.uid() = user2_id)
    AND NOT public.is_admin_blocked(user1_id)
    AND NOT public.is_admin_blocked(user2_id)
    AND NOT EXISTS (SELECT 1 FROM public.user_blocks
      WHERE (blocker_user_id = user1_id AND blocked_user_id = user2_id)
         OR (blocker_user_id = user2_id AND blocked_user_id = user1_id)));
-- No client UPDATE on conversations: preview trigger owns it.

CREATE POLICY "Participants can view messages" ON public.messages
  FOR SELECT TO authenticated USING (auth.uid() = sender_id OR auth.uid() = recipient_id);
CREATE POLICY "Users can send messages in their conversations" ON public.messages
  FOR INSERT TO authenticated WITH CHECK (
    auth.uid() = sender_id
    AND NOT public.is_admin_blocked(sender_id)
    AND NOT public.is_admin_blocked(recipient_id)
    AND EXISTS (SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
        AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
        AND (c.user1_id = recipient_id OR c.user2_id = recipient_id))
    AND NOT EXISTS (SELECT 1 FROM public.user_blocks
      WHERE (blocker_user_id = recipient_id AND blocked_user_id = auth.uid())
         OR (blocker_user_id = auth.uid() AND blocked_user_id = recipient_id))
    AND (public.employer_has_feature(auth.uid(), 'chatReply')
         OR NOT EXISTS (SELECT 1 FROM public.profiles pr
           WHERE pr.user_id = auth.uid() AND pr.active_mode = 'hiring')));
CREATE POLICY "Recipients can mark messages read" ON public.messages
  FOR UPDATE TO authenticated
  USING (auth.uid() = recipient_id) WITH CHECK (auth.uid() = recipient_id);

CREATE POLICY "Applicants can view their own applications" ON public.job_applications
  FOR SELECT TO authenticated USING (auth.uid() = applicant_id);
CREATE POLICY "Post owners can view applications to their posts" ON public.job_applications
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid()));
CREATE POLICY "Users can apply to posts" ON public.job_applications
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = applicant_id
              AND public.can_apply_to_post(post_id, applicant_id));
CREATE POLICY "Applicants can update their own application status" ON public.job_applications
  FOR UPDATE TO authenticated
  USING (auth.uid() = applicant_id) WITH CHECK (auth.uid() = applicant_id);
CREATE POLICY "Post owners can update application status" ON public.job_applications
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.posts p
                 WHERE p.id = post_id AND p.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.posts p
                 WHERE p.id = post_id AND p.user_id = auth.uid()));
CREATE POLICY "Applicants can withdraw their applications" ON public.job_applications
  FOR DELETE TO authenticated USING (auth.uid() = applicant_id);

-- Notifications: triggers/service only, recipient read/seen only.
CREATE POLICY "Users can view their notifications" ON public.notifications
  FOR SELECT TO authenticated USING (auth.uid() = recipient_id);
CREATE POLICY "Users can update their notifications" ON public.notifications
  FOR UPDATE TO authenticated
  USING (auth.uid() = recipient_id) WITH CHECK (auth.uid() = recipient_id);
CREATE POLICY "Users can delete their notifications" ON public.notifications
  FOR DELETE TO authenticated USING (auth.uid() = recipient_id);
REVOKE INSERT ON public.notifications FROM PUBLIC, anon, authenticated;
REVOKE UPDATE ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT UPDATE (read, seen) ON public.notifications TO authenticated;

-- 6) Outboxes internal only + push claim table.
ALTER TABLE public.notification_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_email_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.notification_email_outbox TO service_role;
CREATE TABLE IF NOT EXISTS public.notification_push_outbox (
  notification_id UUID PRIMARY KEY
    REFERENCES public.notifications(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  sent_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
ALTER TABLE public.notification_push_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_push_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.notification_push_outbox TO service_role;
INSERT INTO public.notification_push_outbox (notification_id, sent_at, last_error)
SELECT id, now(), 'backfilled before push claim rollout'
FROM public.notifications
ON CONFLICT (notification_id) DO NOTHING;

-- Server dispatchers send service-role key from Vault (same as email cron).
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'service_role_key') THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.dispatch_notification_push()
      RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
      AS $body$
      DECLARE v_key TEXT;
      BEGIN
        SELECT decrypted_secret INTO v_key
        FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;
        IF v_key IS NULL THEN RETURN NEW; END IF;
        BEGIN
          PERFORM net.http_post(
            url := 'https://qubhkwpuqkmezvvphsvw.supabase.co/functions/v1/process-notification-push',
            headers := jsonb_build_object(
              'Content-Type', 'application/json',
              'Authorization', 'Bearer ' || v_key,
              'apikey', v_key),
            body := jsonb_build_object('notification_id', NEW.id));
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        RETURN NEW;
      END;
      $body$;
    $fn$;
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.drain_notification_email_outbox()
      RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
      AS $body$
      DECLARE v_key TEXT;
      BEGIN
        SELECT decrypted_secret INTO v_key
        FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;
        IF v_key IS NULL THEN RETURN; END IF;
        BEGIN
          PERFORM net.http_post(
            url := 'https://qubhkwpuqkmezvvphsvw.supabase.co/functions/v1/process-notification-email',
            headers := jsonb_build_object(
              'Content-Type', 'application/json',
              'Authorization', 'Bearer ' || v_key,
              'apikey', v_key),
            body := jsonb_build_object('process_due', true));
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
      END;
      $body$;
  ELSE
    RAISE NOTICE 'Vault secret service_role_key missing: dispatch functions left unchanged';
  END IF;
END;
$do$;
REVOKE ALL ON FUNCTION public.drain_notification_email_outbox() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispatch_notification_push() FROM PUBLIC, anon, authenticated;

-- 7) Storage: buckets + limits + canonical policies.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('avatars', 'avatars', true, 2097152, ARRAY['image/jpeg','image/png','image/webp']),
  ('chat-attachments', 'chat-attachments', false, 20971520,
   ARRAY['image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif',
         'image/avif','image/bmp','image/tiff',
         'video/mp4','video/webm','video/quicktime','video/x-m4v','video/x-matroska',
         'video/x-msvideo','video/3gpp','video/hevc','video/ogg','video/mpeg',
         'application/pdf','application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'text/plain','application/octet-stream']),
  ('post-videos', 'post-videos', false, 52428800,
   ARRAY['video/mp4','video/webm','video/quicktime','video/x-m4v','video/x-matroska',
         'video/x-msvideo','video/3gpp','video/hevc','video/ogg','video/mpeg',
         'image/jpeg']),
  ('resumes', 'resumes', false, 26214400,
   ARRAY['application/pdf',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.oasis.opendocument.text',
         'application/rtf','text/rtf','text/plain','text/plain;charset=utf-8',
         'text/html','text/html;charset=utf-8',
         'image/jpeg','image/png','image/heic','image/heif','image/webp',
         'application/octet-stream']),
  ('support-attachments', 'support-attachments', false, 10485760,
   ARRAY['image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif',
         'image/avif','image/bmp','image/tiff',
         'video/mp4','video/webm','video/quicktime','video/x-m4v','video/x-matroska',
         'video/x-msvideo','video/3gpp','video/hevc','video/ogg','video/mpeg',
         'application/pdf','application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'text/plain','application/octet-stream'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
     WHERE schemaname = 'storage' AND tablename = 'objects'
       AND (coalesce(qual, '') || coalesce(with_check, ''))
           ~ '(chat-attachments|post-videos|resumes|support-attachments|avatars)'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', p.policyname);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_messages_attachment_url
  ON public.messages (attachment_url) WHERE attachment_url IS NOT NULL;

CREATE POLICY "chat attachments participant read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'chat-attachments' AND (
  EXISTS (SELECT 1 FROM public.messages m
           WHERE m.attachment_url = name
             AND auth.uid() IN (m.sender_id, m.recipient_id))
  OR EXISTS (SELECT 1 FROM public.conversations c
           WHERE c.id::text = (storage.foldername(name))[2]
             AND (storage.foldername(name))[1] IN (c.user1_id::text, c.user2_id::text)
             AND auth.uid() IN (c.user1_id, c.user2_id))));
CREATE POLICY "chat attachments participant upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'chat-attachments'
  AND auth.uid()::text = (storage.foldername(name))[1]
  AND (array_length(storage.foldername(name), 1) = 1
    OR EXISTS (SELECT 1 FROM public.conversations c
           WHERE c.id::text = (storage.foldername(name))[2]
             AND auth.uid() IN (c.user1_id, c.user2_id))));
CREATE POLICY "chat attachments owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'chat-attachments'
       AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "post videos signed-in read"
ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'post-videos');
CREATE POLICY "post videos owner upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'post-videos'
            AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "post videos owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'post-videos' AND auth.uid()::text = (storage.foldername(name))[1])
WITH CHECK (bucket_id = 'post-videos' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "post videos owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'post-videos' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "cv preview readable signed in, original gated"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'resumes' AND (
  (storage.filename(name)) LIKE 'resume-blurred-%'
  OR auth.uid()::text = (storage.foldername(name))[1]
  OR (public.employer_has_feature(auth.uid(), 'contactUnlock')
      AND EXISTS (SELECT 1 FROM public.job_applications ja
        JOIN public.posts p ON p.id = ja.post_id
        WHERE ja.applicant_id::text = (storage.foldername(name))[1]
          AND p.user_id = auth.uid()
          AND ja.status IN ('new','viewed','shortlisted','pending')))));
CREATE POLICY "resumes owner upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "resumes owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1])
WITH CHECK (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "resumes owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'resumes' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "support attachments owner read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'support-attachments' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "support attachments owner upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'support-attachments' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "support attachments owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'support-attachments' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "avatars owner read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'avatars' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "avatars owner upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'avatars' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "avatars owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'avatars' AND auth.uid()::text = (storage.foldername(name))[1])
WITH CHECK (bucket_id = 'avatars' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "avatars owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'avatars' AND auth.uid()::text = (storage.foldername(name))[1]);

COMMIT;
NOTIFY pgrst, 'reload schema';
