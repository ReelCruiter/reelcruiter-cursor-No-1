-- CEO admin dashboard: server-side allowlist + RLS.
-- Live tables only: profiles, posts (jobs), job_applications,
-- user_reports, support_messages, contact_inquiries.
-- There is no public.jobs / applications / support_tickets table.
-- Safe to run again: every step is IF NOT EXISTS / OR REPLACE.
BEGIN;
-- Only these two accounts are admin. Hiding the button in the app is
-- not the security; every policy below checks is_admin() in the DB.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) IN (
    'mabbas89k@gmail.com',
    'support@reelcruiter.com'
  );
$$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_blocked boolean NOT NULL DEFAULT false;

ALTER TABLE public.contact_inquiries
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open';

-- Admin read/write policies (in addition to existing user policies).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','posts','job_applications','user_reports','support_messages','contact_inquiries']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Admin full access" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Admin full access" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())', t);
  END LOOP;
END $$;

-- Delete a user account (auth row cascades to profile/posts/etc).
-- Storage files are not removed here; block/hide first for normal cases.
CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not admin';
  END IF;
  IF target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'cannot delete yourself';
  END IF;
  DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

COMMIT;
