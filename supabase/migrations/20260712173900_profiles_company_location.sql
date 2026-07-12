-- Separate employer (hiring) location from job seeker location.
-- profiles.location = where the candidate is based
-- profiles.company_location = where the company operates (hiring mode)

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS company_location text;
