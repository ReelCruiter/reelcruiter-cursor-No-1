-- CEO admin dashboard v2 (Muhammad, 2026-12-26): the first admin
-- page showed names and counts only, which is useless for running
-- the app. This adds two admin-only reads:
--   admin_users_overview(): email, email confirmation and last
--     sign-in per account (auth.users is never client-readable).
--   admin_stats(): headline numbers for the overview, including
--     message and conversation COUNTS only, never message content.
-- Both re-check is_admin() (admin_users UUID allowlist) inside the
-- function. Safe to run again: OR REPLACE / IF NOT EXISTS only.
-- New enum value must be added outside the transaction that uses it.
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'system';

BEGIN;

-- A wrong version of this migration was entered by hand on
-- 2026-12-26 and created admin_* functions with different return
-- types and possibly different argument types, so CREATE OR
-- REPLACE fails (42P13, e.g. admin_list_admins) or would leave
-- stray overloads behind. Drop every public.admin_* function,
-- whatever its signature, before recreating them all below.
-- CASCADE only removes admin policies that call
-- admin_has_permission(); those policies are recreated at the
-- end of this file. public.is_admin() is not an admin_* name
-- and is left alone, so user policies using it stay intact.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname LIKE 'admin\_%'
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', r.sig);
  END LOOP;
END $$;

ALTER TABLE public.support_messages
  ADD COLUMN IF NOT EXISTS admin_notes text;
ALTER TABLE public.support_messages
  ADD COLUMN IF NOT EXISTS replied_at timestamptz;
ALTER TABLE public.contact_inquiries
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open';
ALTER TABLE public.contact_inquiries
  ADD COLUMN IF NOT EXISTS admin_notes text;
ALTER TABLE public.contact_inquiries
  ADD COLUMN IF NOT EXISTS replied_at timestamptz;

-- Admin read/write on the dashboard tables, restated so a fresh
-- database gets the same rules. Existing user policies stay.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','posts','job_applications',
    'user_reports','support_messages','contact_inquiries']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Admin full access" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Admin full access" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())', t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.admin_users_overview()
RETURNS TABLE (
  user_id uuid,
  email text,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  auth_created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT u.id, u.email::text, u.email_confirmed_at,
           u.last_sign_in_at, u.created_at
    FROM auth.users u
    ORDER BY u.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_users_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_users_overview() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not admin' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'users_total', (SELECT count(*) FROM public.profiles),
    'users_seekers', (SELECT count(*) FROM public.profiles
      WHERE role = 'job_seeker'),
    'users_employers', (SELECT count(*) FROM public.profiles
      WHERE role IN ('hiring', 'employer', 'hirer', 'recruiter')),
    'users_blocked', (SELECT count(*) FROM public.profiles
      WHERE is_suspended),
    'users_email_confirmed', (SELECT count(*) FROM auth.users
      WHERE email_confirmed_at IS NOT NULL),
    'users_email_unconfirmed', (SELECT count(*) FROM auth.users
      WHERE email_confirmed_at IS NULL),
    'users_new_7d', (SELECT count(*) FROM public.profiles
      WHERE created_at > now() - interval '7 days'),
    'users_new_30d', (SELECT count(*) FROM public.profiles
      WHERE created_at > now() - interval '30 days'),
    'users_with_cv', (SELECT count(*) FROM public.profiles
      WHERE resume_url IS NOT NULL),
    'users_with_video', (SELECT count(*) FROM public.profiles
      WHERE intro_video_url IS NOT NULL),
    'jobs_total', (SELECT count(*) FROM public.posts
      WHERE post_kind = 'hiring'
         OR (post_kind IS NULL AND tag = 'hiring'
             AND NOT is_workplace_video)),
    'jobs_live', (SELECT count(*) FROM public.posts
      WHERE (post_kind = 'hiring'
         OR (post_kind IS NULL AND tag = 'hiring'
             AND NOT is_workplace_video))
        AND is_public AND NOT hidden_from_feed
        AND (expires_at IS NULL OR expires_at > now())),
    'posts_total', (SELECT count(*) FROM public.posts),
    'applications_total', (SELECT count(*) FROM public.job_applications),
    'applications_new_7d', (SELECT count(*) FROM public.job_applications
      WHERE created_at > now() - interval '7 days'),
    'applications_shortlisted', (SELECT count(*) FROM public.job_applications
      WHERE status = 'shortlisted'),
    'conversations_total', (SELECT count(*) FROM public.conversations),
    'messages_total', (SELECT count(*) FROM public.messages),
    'reports_total', (SELECT count(*) FROM public.user_reports),
    'reports_open', (SELECT count(*) FROM public.user_reports
      WHERE status IN ('open', 'pending', 'new')),
    'support_total', (SELECT count(*) FROM public.support_messages),
    'support_open', (SELECT count(*) FROM public.support_messages
      WHERE status IN ('open', 'pending', 'new')),
    'contact_total', (SELECT count(*) FROM public.contact_inquiries),
    'contact_open', (SELECT count(*) FROM public.contact_inquiries
      WHERE status IN ('open', 'pending', 'new'))
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_stats() TO authenticated;


-- Verified / featured flags the owner controls from Admin.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_verified boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;

-- Public profile view gains the two flags. Still no resume paths
-- or whatsapp. DROP first, not CREATE OR REPLACE: the live view's
-- column names/order differ from this definition, and OR REPLACE
-- cannot rename or reorder existing view columns (error 42P16,
-- seen live 2026-12-26). No database object depends on this view
-- (only client queries read it), so no CASCADE: if a dependent
-- ever appears, this fails safe and rolls back instead of
-- silently dropping it. Grants are restored right after.
DROP VIEW IF EXISTS public.public_profiles;
CREATE VIEW public.public_profiles
WITH (security_barrier = true, security_invoker = false) AS
SELECT user_id, full_name, avatar_url, bio, location, role, active_mode,
       company_name, company_description, company_logo_url, company_website,
       company_industry, company_size, company_location, company_linkedin,
       company_twitter, company_instagram, company_facebook, company_tiktok,
       company_youtube, intro_video_url, last_active_at, languages,
       availability, availability_date, created_at, updated_at,
       (resume_url IS NOT NULL AND resume_url <> '') AS has_resume,
       is_verified, is_featured
FROM public.profiles
WHERE NOT COALESCE(is_suspended, false);
REVOKE ALL ON public.public_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- Audit log: every admin action the dashboard takes.
CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL,
  action text NOT NULL,
  target_type text,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin reads audit log" ON public.admin_audit_log;
CREATE POLICY "Admin reads audit log" ON public.admin_audit_log
  FOR SELECT TO authenticated USING (public.is_admin());
REVOKE ALL ON public.admin_audit_log FROM PUBLIC, anon;
GRANT SELECT ON public.admin_audit_log TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_log_action(
  p_action text,
  p_target_type text DEFAULT NULL,
  p_target_id text DEFAULT NULL,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not admin' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.admin_audit_log
    (admin_user_id, action, target_type, target_id, details)
  VALUES (auth.uid(), left(p_action, 120), p_target_type,
          p_target_id, COALESCE(p_details, '{}'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_log_action(text, text, text, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_log_action(text, text, text, jsonb)
  TO authenticated;

-- Add or remove admins. Guards: only an admin can call it, you
-- cannot remove yourself, and the last admin can never be removed,
-- so the owner can never lock himself out.
CREATE OR REPLACE FUNCTION public.admin_set_admin(
  p_user_id uuid,
  p_is_admin boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not admin' USING ERRCODE = '42501';
  END IF;
  IF p_is_admin THEN
    INSERT INTO public.admin_users (user_id) VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;
  ELSE
    IF p_user_id = auth.uid() THEN
      RAISE EXCEPTION 'You cannot remove your own admin access.';
    END IF;
    IF (SELECT count(*) FROM public.admin_users) <= 1 THEN
      RAISE EXCEPTION 'The last admin cannot be removed.';
    END IF;
    DELETE FROM public.admin_users WHERE user_id = p_user_id;
  END IF;
  UPDATE public.profiles SET is_admin = p_is_admin
  WHERE user_id = p_user_id;
  INSERT INTO public.admin_audit_log
    (admin_user_id, action, target_type, target_id, details)
  VALUES (auth.uid(),
          CASE WHEN p_is_admin THEN 'admin_added' ELSE 'admin_removed' END,
          'user', p_user_id::text, '{}'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_admin(uuid, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_admin(uuid, boolean)
  TO authenticated;

-- Send one user an in-app notification from Reelcruiter. Shows in
-- Alerts and by push; never by email (email policy stays intact).
CREATE OR REPLACE FUNCTION public.admin_send_notification(
  p_recipient_id uuid,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean text := left(trim(COALESCE(p_message, '')), 500);
  recipient_mode text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not admin' USING ERRCODE = '42501';
  END IF;
  IF clean = '' THEN
    RAISE EXCEPTION 'Write a message first.';
  END IF;
  SELECT active_mode INTO recipient_mode
  FROM public.profiles WHERE user_id = p_recipient_id;
  IF recipient_mode IS NULL THEN
    RAISE EXCEPTION 'That user was not found.';
  END IF;
  INSERT INTO public.notifications
    (recipient_id, actor_id, type, message, role_context)
  VALUES (p_recipient_id, auth.uid(), 'system', clean,
          CASE WHEN recipient_mode = 'hiring' THEN 'hiring'
               ELSE 'job_seeker' END);
  INSERT INTO public.admin_audit_log
    (admin_user_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'notification_sent', 'user',
          p_recipient_id::text,
          jsonb_build_object('message', clean));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_send_notification(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_send_notification(uuid, text)
  TO authenticated;


-- Users must never verify or feature themselves.
CREATE OR REPLACE FUNCTION public.guard_admin_flags()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') OR public.is_admin() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.is_featured := false;
    IF TG_TABLE_NAME = 'profiles' THEN NEW.is_verified := false; END IF;
    RETURN NEW;
  END IF;
  IF NEW.is_featured IS DISTINCT FROM OLD.is_featured THEN
    RAISE EXCEPTION 'is_featured is admin-only' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_profile_admin_flags ON public.profiles;
CREATE TRIGGER trg_guard_profile_admin_flags
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_admin_flags();
DROP TRIGGER IF EXISTS trg_guard_post_admin_flags ON public.posts;
CREATE TRIGGER trg_guard_post_admin_flags
  BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.guard_admin_flags();

-- Profile verified flag needs its own guard: posts has no such column.
CREATE OR REPLACE FUNCTION public.guard_profile_verified()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user NOT IN ('anon','authenticated') OR public.is_admin() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.is_verified IS DISTINCT FROM OLD.is_verified THEN
    RAISE EXCEPTION 'is_verified is admin-only' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_profile_verified ON public.profiles;
CREATE TRIGGER trg_guard_profile_verified
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_verified();


-- Roles and permissions (Owner / Admin / Moderator / Support /
-- Viewer) with per-admin custom toggles and optional access expiry.
-- Enforced here in the database; the dashboard only hides buttons.
ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'admin';
ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS access_expires_at timestamptz;
DO $$ BEGIN
  ALTER TABLE public.admin_users
    ADD CONSTRAINT admin_users_role_check
    CHECK (role IN ('owner','admin','moderator','support','viewer'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
-- The two existing full admins become owners.
UPDATE public.admin_users SET role = 'owner' WHERE role = 'admin';

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.user_id = auth.uid()
      AND (a.access_expires_at IS NULL OR a.access_expires_at > now()));
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_default_permissions(p_role text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_role
    WHEN 'owner' THEN '{"stats_view":true,"users_view":true,"users_contact_view":true,"users_block":true,"users_delete":true,"users_verify_feature":true,"users_notify":true,"reports_manage":true,"support_manage":true,"jobs_manage":true,"applications_view":true,"export_data":true,"admins_manage":true}'::jsonb
    WHEN 'admin' THEN '{"stats_view":true,"users_view":true,"users_contact_view":true,"users_block":true,"users_delete":true,"users_verify_feature":true,"users_notify":true,"reports_manage":true,"support_manage":true,"jobs_manage":true,"applications_view":true,"export_data":true,"admins_manage":false}'::jsonb
    WHEN 'moderator' THEN '{"stats_view":true,"users_view":true,"users_contact_view":false,"users_block":true,"users_delete":false,"users_verify_feature":false,"users_notify":false,"reports_manage":true,"support_manage":false,"jobs_manage":true,"applications_view":true,"export_data":false,"admins_manage":false}'::jsonb
    WHEN 'support' THEN '{"stats_view":false,"users_view":false,"users_contact_view":false,"users_block":false,"users_delete":false,"users_verify_feature":false,"users_notify":false,"reports_manage":false,"support_manage":true,"jobs_manage":false,"applications_view":false,"export_data":false,"admins_manage":false}'::jsonb
    ELSE '{"stats_view":true,"users_view":true,"users_contact_view":false,"users_block":false,"users_delete":false,"users_verify_feature":false,"users_notify":false,"reports_manage":false,"support_manage":false,"jobs_manage":false,"applications_view":true,"export_data":false,"admins_manage":false}'::jsonb
  END;
$$;

CREATE OR REPLACE FUNCTION public.admin_has_permission(p_key text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me public.admin_users%ROWTYPE;
  granted boolean;
BEGIN
  SELECT * INTO me FROM public.admin_users WHERE user_id = auth.uid();
  IF NOT FOUND THEN RETURN false; END IF;
  IF me.access_expires_at IS NOT NULL AND me.access_expires_at <= now() THEN
    RETURN false;
  END IF;
  IF me.role = 'owner' THEN RETURN true; END IF;
  -- Hard caps no custom toggle can lift.
  IF p_key = 'admins_manage' THEN RETURN false; END IF;
  IF me.role = 'support' AND p_key IN
     ('users_block','users_delete','users_verify_feature','users_notify',
      'jobs_manage','reports_manage') THEN RETURN false; END IF;
  IF me.role IN ('moderator','viewer') AND p_key = 'users_delete' THEN
    RETURN false;
  END IF;
  IF me.role = 'viewer' AND p_key IN
     ('users_block','users_verify_feature','users_notify',
      'reports_manage','support_manage','jobs_manage') THEN RETURN false; END IF;
  granted := COALESCE(
    (me.permissions ->> p_key)::boolean,
    (public.admin_default_permissions(me.role) ->> p_key)::boolean,
    false);
  RETURN granted;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_has_permission(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_my_permissions()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE me public.admin_users%ROWTYPE;
BEGIN
  SELECT * INTO me FROM public.admin_users WHERE user_id = auth.uid();
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'role', me.role,
    'access_expires_at', me.access_expires_at,
    'expired', me.access_expires_at IS NOT NULL AND me.access_expires_at <= now(),
    'permissions', CASE WHEN me.role = 'owner'
      THEN public.admin_default_permissions('owner')
      ELSE public.admin_default_permissions(me.role) || me.permissions END);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_my_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_my_permissions() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_admins()
RETURNS TABLE (user_id uuid, role text, permissions jsonb,
               access_expires_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('admins_manage') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT a.user_id, a.role, a.permissions, a.access_expires_at
    FROM public.admin_users a ORDER BY a.created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_admins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_admins() TO authenticated;

-- Set role, custom toggles and optional expiry. Only an owner
-- (admins_manage) can call it; nobody can change their own access,
-- and the last owner can never be demoted or expired.
CREATE OR REPLACE FUNCTION public.admin_set_role(
  p_user_id uuid,
  p_role text,
  p_permissions jsonb DEFAULT '{}'::jsonb,
  p_access_expires_at timestamptz DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE target public.admin_users%ROWTYPE;
BEGIN
  IF NOT public.admin_has_permission('admins_manage') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot change your own admin access.';
  END IF;
  IF p_role NOT IN ('owner','admin','moderator','support','viewer') THEN
    RAISE EXCEPTION 'Unknown role.';
  END IF;
  SELECT * INTO target FROM public.admin_users WHERE user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'That user is not an admin yet.'; END IF;
  IF target.role = 'owner' AND p_role <> 'owner'
     AND (SELECT count(*) FROM public.admin_users WHERE role = 'owner') <= 1 THEN
    RAISE EXCEPTION 'The last owner cannot be demoted.';
  END IF;
  IF target.role = 'owner' AND p_access_expires_at IS NOT NULL
     AND (SELECT count(*) FROM public.admin_users
          WHERE role = 'owner'
            AND (access_expires_at IS NULL OR access_expires_at > now())) <= 1 THEN
    RAISE EXCEPTION 'The last owner cannot be given an expiry date.';
  END IF;
  UPDATE public.admin_users
  SET role = p_role,
      permissions = COALESCE(p_permissions, '{}'::jsonb),
      access_expires_at = p_access_expires_at
  WHERE user_id = p_user_id;
  INSERT INTO public.admin_audit_log
    (admin_user_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'admin_role_set', 'user', p_user_id::text,
          jsonb_build_object('role', p_role,
                             'access_expires_at', p_access_expires_at));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_role(uuid, text, jsonb, timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_role(uuid, text, jsonb, timestamptz)
  TO authenticated;

-- Replace the earlier add/remove with the permission-checked version.
CREATE OR REPLACE FUNCTION public.admin_set_admin(
  p_user_id uuid,
  p_is_admin boolean
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE target public.admin_users%ROWTYPE;
BEGIN
  IF NOT public.admin_has_permission('admins_manage') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_is_admin THEN
    INSERT INTO public.admin_users (user_id, role) VALUES (p_user_id, 'admin')
    ON CONFLICT (user_id) DO NOTHING;
  ELSE
    IF p_user_id = auth.uid() THEN
      RAISE EXCEPTION 'You cannot remove your own admin access.';
    END IF;
    SELECT * INTO target FROM public.admin_users WHERE user_id = p_user_id;
    IF target.role = 'owner'
       AND (SELECT count(*) FROM public.admin_users WHERE role = 'owner') <= 1 THEN
      RAISE EXCEPTION 'The last owner cannot be removed.';
    END IF;
    DELETE FROM public.admin_users WHERE user_id = p_user_id;
  END IF;
  UPDATE public.profiles SET is_admin = p_is_admin WHERE user_id = p_user_id;
  INSERT INTO public.admin_audit_log
    (admin_user_id, action, target_type, target_id, details)
  VALUES (auth.uid(),
          CASE WHEN p_is_admin THEN 'admin_added' ELSE 'admin_removed' END,
          'user', p_user_id::text, '{}'::jsonb);
END;
$$;

-- Permission-checked versions of the dashboard reads. Email and
-- last sign-in only with users_contact_view; support hires never
-- see private contact or CV details unless the owner grants it.
CREATE OR REPLACE FUNCTION public.admin_users_overview()
RETURNS TABLE (user_id uuid, email text, email_confirmed_at timestamptz,
               last_sign_in_at timestamptz, auth_created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE can_contact boolean := public.admin_has_permission('users_contact_view');
BEGIN
  IF NOT (public.admin_has_permission('users_view')
          OR public.admin_has_permission('reports_manage')
          OR public.admin_has_permission('support_manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT u.id,
           CASE WHEN can_contact THEN u.email::text ELSE NULL END,
           u.email_confirmed_at,
           CASE WHEN can_contact THEN u.last_sign_in_at ELSE NULL END,
           u.created_at
    FROM auth.users u ORDER BY u.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_stats()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.admin_has_permission('stats_view') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'users_total', (SELECT count(*) FROM public.profiles),
    'users_seekers', (SELECT count(*) FROM public.profiles WHERE role = 'job_seeker'),
    'users_employers', (SELECT count(*) FROM public.profiles
      WHERE role IN ('hiring','employer','hirer','recruiter')),
    'users_blocked', (SELECT count(*) FROM public.profiles WHERE is_suspended),
    'users_email_confirmed', (SELECT count(*) FROM auth.users
      WHERE email_confirmed_at IS NOT NULL),
    'users_email_unconfirmed', (SELECT count(*) FROM auth.users
      WHERE email_confirmed_at IS NULL),
    'users_new_7d', (SELECT count(*) FROM public.profiles
      WHERE created_at > now() - interval '7 days'),
    'users_new_30d', (SELECT count(*) FROM public.profiles
      WHERE created_at > now() - interval '30 days'),
    'users_with_cv', (SELECT count(*) FROM public.profiles WHERE resume_url IS NOT NULL),
    'users_with_video', (SELECT count(*) FROM public.profiles WHERE intro_video_url IS NOT NULL),
    'jobs_total', (SELECT count(*) FROM public.posts
      WHERE post_kind = 'hiring'
         OR (post_kind IS NULL AND tag = 'hiring' AND NOT is_workplace_video)),
    'jobs_live', (SELECT count(*) FROM public.posts
      WHERE (post_kind = 'hiring'
         OR (post_kind IS NULL AND tag = 'hiring' AND NOT is_workplace_video))
        AND is_public AND NOT hidden_from_feed
        AND (expires_at IS NULL OR expires_at > now())),
    'posts_total', (SELECT count(*) FROM public.posts),
    'applications_total', (SELECT count(*) FROM public.job_applications),
    'applications_new_7d', (SELECT count(*) FROM public.job_applications
      WHERE created_at > now() - interval '7 days'),
    'applications_shortlisted', (SELECT count(*) FROM public.job_applications
      WHERE status = 'shortlisted'),
    'conversations_total', (SELECT count(*) FROM public.conversations),
    'messages_total', (SELECT count(*) FROM public.messages),
    'reports_total', (SELECT count(*) FROM public.user_reports),
    'reports_open', (SELECT count(*) FROM public.user_reports
      WHERE status IN ('open','pending','new')),
    'support_total', (SELECT count(*) FROM public.support_messages),
    'support_open', (SELECT count(*) FROM public.support_messages
      WHERE status IN ('open','pending','new')),
    'contact_total', (SELECT count(*) FROM public.contact_inquiries),
    'contact_open', (SELECT count(*) FROM public.contact_inquiries
      WHERE status IN ('open','pending','new'))
  ) INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_send_notification(
  p_recipient_id uuid, p_message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  clean text := left(trim(COALESCE(p_message, '')), 500);
  recipient_mode text;
BEGIN
  IF NOT public.admin_has_permission('users_notify') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF clean = '' THEN RAISE EXCEPTION 'Write a message first.'; END IF;
  SELECT active_mode INTO recipient_mode
  FROM public.profiles WHERE user_id = p_recipient_id;
  IF recipient_mode IS NULL THEN RAISE EXCEPTION 'That user was not found.'; END IF;
  INSERT INTO public.notifications
    (recipient_id, actor_id, type, message, role_context)
  VALUES (p_recipient_id, auth.uid(), 'system', clean,
          CASE WHEN recipient_mode = 'hiring' THEN 'hiring' ELSE 'job_seeker' END);
  INSERT INTO public.admin_audit_log
    (admin_user_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'notification_sent', 'user', p_recipient_id::text,
          jsonb_build_object('message', clean));
END;
$$;

-- Block and delete re-check their own permissions. Support hires
-- hit the hard cap in admin_has_permission and can never do either.
CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(
  p_user_id uuid, p_blocked boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.admin_has_permission('users_block')
          OR public.admin_has_permission('reports_manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profiles SET is_suspended = p_blocked WHERE user_id = p_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_user_blocked(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_blocked(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF NOT public.admin_has_permission('users_delete') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'cannot delete yourself';
  END IF;
  DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

-- Support lookup: enough to answer "is this person on Reelcruiter
-- and is their account OK", never email, CV or contact details.
CREATE OR REPLACE FUNCTION public.admin_support_lookup(p_query text)
RETURNS TABLE (user_id uuid, display_name text, account_type text,
               email_confirmed boolean, blocked boolean, joined_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE q text := '%' || lower(trim(COALESCE(p_query, ''))) || '%';
BEGIN
  IF NOT (public.admin_has_permission('support_manage')
          OR public.admin_has_permission('users_view')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF length(trim(COALESCE(p_query, ''))) < 2 THEN RETURN; END IF;
  RETURN QUERY
    SELECT p.user_id,
           COALESCE(p.full_name, p.company_name, 'No name yet'),
           CASE WHEN p.role IN ('hiring','employer','hirer','recruiter')
                THEN 'Employer' ELSE 'Job seeker' END,
           u.email_confirmed_at IS NOT NULL,
           COALESCE(p.is_suspended, false),
           p.created_at
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.user_id
    WHERE lower(COALESCE(p.full_name, '')) LIKE q
       OR lower(COALESCE(p.company_name, '')) LIKE q
       OR lower(u.email) LIKE q
    ORDER BY p.created_at DESC
    LIMIT 10;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_support_lookup(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_support_lookup(text) TO authenticated;

-- Table policies by permission, replacing blanket admin access.
-- Profiles: reading full rows (incl. CV paths) needs contact
-- permission; verify/feature updates need their own permission.
DROP POLICY IF EXISTS "Admin full access" ON public.profiles;
DROP POLICY IF EXISTS "Admin contact read" ON public.profiles;
CREATE POLICY "Admin contact read" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.admin_has_permission('users_contact_view'));
DROP POLICY IF EXISTS "Admin verify feature" ON public.profiles;
CREATE POLICY "Admin verify feature" ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.admin_has_permission('users_verify_feature'))
  WITH CHECK (public.admin_has_permission('users_verify_feature'));

DROP POLICY IF EXISTS "Admin full access" ON public.posts;
DROP POLICY IF EXISTS "Admin jobs manage" ON public.posts;
CREATE POLICY "Admin jobs manage" ON public.posts
  FOR ALL TO authenticated
  USING (public.admin_has_permission('jobs_manage'))
  WITH CHECK (public.admin_has_permission('jobs_manage'));

DROP POLICY IF EXISTS "Admin full access" ON public.job_applications;
DROP POLICY IF EXISTS "Admin applications read" ON public.job_applications;
CREATE POLICY "Admin applications read" ON public.job_applications
  FOR SELECT TO authenticated
  USING (public.admin_has_permission('applications_view')
         OR public.admin_has_permission('jobs_manage'));

DROP POLICY IF EXISTS "Admin full access" ON public.user_reports;
DROP POLICY IF EXISTS "Admin reports manage" ON public.user_reports;
CREATE POLICY "Admin reports manage" ON public.user_reports
  FOR ALL TO authenticated
  USING (public.admin_has_permission('reports_manage'))
  WITH CHECK (public.admin_has_permission('reports_manage'));

DROP POLICY IF EXISTS "Admin full access" ON public.support_messages;
DROP POLICY IF EXISTS "Admin support manage" ON public.support_messages;
CREATE POLICY "Admin support manage" ON public.support_messages
  FOR ALL TO authenticated
  USING (public.admin_has_permission('support_manage'))
  WITH CHECK (public.admin_has_permission('support_manage'));

DROP POLICY IF EXISTS "Admin full access" ON public.contact_inquiries;
DROP POLICY IF EXISTS "Admin contact manage" ON public.contact_inquiries;
CREATE POLICY "Admin contact manage" ON public.contact_inquiries
  FOR ALL TO authenticated
  USING (public.admin_has_permission('support_manage'))
  WITH CHECK (public.admin_has_permission('support_manage'));

DROP POLICY IF EXISTS "Admin reads audit log" ON public.admin_audit_log;
CREATE POLICY "Admin reads audit log" ON public.admin_audit_log
  FOR SELECT TO authenticated
  USING (public.admin_has_permission('admins_manage'));



-- Masked profile rows for the dashboard. Private CV paths and
-- WhatsApp are removed unless users_contact_view is granted, so a
-- support hire can never receive them from the API either.
CREATE OR REPLACE FUNCTION public.admin_profiles_overview()
RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE can_contact boolean := public.admin_has_permission('users_contact_view');
BEGIN
  IF NOT (public.admin_has_permission('users_view')
          OR public.admin_has_permission('reports_manage')
          OR public.admin_has_permission('support_manage')
          OR public.admin_has_permission('admins_manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT CASE WHEN can_contact THEN to_jsonb(p)
                ELSE to_jsonb(p) - 'resume_url' - 'resume_blurred_url'
                     - 'company_whatsapp' END
    FROM public.profiles p
    ORDER BY p.created_at DESC
    LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_profiles_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_profiles_overview() TO authenticated;

COMMIT;
