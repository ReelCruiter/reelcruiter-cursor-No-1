-- Security hardening B: apply ONLY after the client that reads
-- public_profiles is deployed live and verified. Restricts the base
-- profiles table to own row + admin, column-grants writable fields.
BEGIN;
DROP POLICY IF EXISTS "Profiles viewable unless admin blocked" ON public.profiles;
DROP POLICY IF EXISTS "Profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
CREATE POLICY "Users can view their own profile" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.profiles FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT INSERT (user_id, full_name, bio, bio_user_edited, location, company_location,
  avatar_url, company_name, company_description, company_website, company_industry,
  company_size, company_logo_url, company_linkedin, company_twitter, company_instagram,
  company_facebook, company_tiktok, company_youtube, company_whatsapp, intro_video_url,
  resume_url, resume_blurred_url, blur_phone_on_cv, languages, availability,
  availability_date, active_mode, last_active_at,
  email_notifications_enabled, push_notifications_enabled)
  ON public.profiles TO authenticated;
GRANT UPDATE (full_name, bio, bio_user_edited, location, company_location,
  avatar_url, company_name, company_description, company_website, company_industry,
  company_size, company_logo_url, company_linkedin, company_twitter, company_instagram,
  company_facebook, company_tiktok, company_youtube, company_whatsapp, intro_video_url,
  resume_url, resume_blurred_url, blur_phone_on_cv, languages, availability,
  availability_date, active_mode, last_active_at,
  email_notifications_enabled, push_notifications_enabled, age_verified)
  ON public.profiles TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';
