-- Step 1.3 (phone-blur toggle persistence): store the "Blur phone number
-- on CV" preference on the profile. Until now the toggle was throwaway
-- browser state: it reset on every reload, and the Replace-CV path ignored
-- it, so users who thought their number was hidden could have an unblurred
-- CV live on their profile.
--
-- Additive only: one new boolean column. No existing data is changed or
-- removed. Existing profiles get the privacy-safe default (true = blur
-- on); their already-stored CV files are NOT modified by this migration —
-- the app re-processes a stored CV only when the user switches the toggle
-- on in the UI.
--
-- The app code works before this migration is applied: profile load/save
-- retry without the column while it is missing, and the preference
-- resolves to ON in the meantime.
--
-- Verification (run after applying):
--   SELECT column_name, data_type, column_default, is_nullable
--   FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'profiles'
--     AND column_name = 'blur_phone_on_cv';
--   -- expect: blur_phone_on_cv | boolean | true | NO
--
-- Rollback (only if ever needed; drops the stored preferences):
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS blur_phone_on_cv;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS blur_phone_on_cv boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.profiles.blur_phone_on_cv IS
  'Persisted "Blur phone number on CV" preference; default ON. Every CV upload/replace honours it (Step 1.3).';
