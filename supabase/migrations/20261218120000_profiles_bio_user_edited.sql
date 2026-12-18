-- Step 1.1 (CV bio fixes): remember whether a profile bio was written or
-- edited by the user by hand, so a later CV upload asks before replacing it
-- instead of silently overwriting the user's own words.
--
-- Additive only: one new boolean column with a safe default. No existing
-- data is changed or removed.
--
-- The backfill marks every profile that already has a bio as user-edited.
-- We cannot tell which existing bios were hand-written and which came from
-- a CV, so we protect them all: those users will be asked once (Accept /
-- Edit / Discard) the next time a CV upload suggests a new bio. Accepting
-- the suggestion clears the flag again.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS bio_user_edited boolean NOT NULL DEFAULT false;

UPDATE public.profiles
SET bio_user_edited = true
WHERE bio IS NOT NULL AND btrim(bio) <> '';

COMMENT ON COLUMN public.profiles.bio_user_edited IS
  'True when the bio was written/edited by the user; CV uploads must ask before replacing it (Step 1.1).';
