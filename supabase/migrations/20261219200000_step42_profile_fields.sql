-- Step 4.2: profile fields for search filters (languages, availability).
--
-- Additive only: two new nullable/defaulted columns on profiles.
-- Existing rows keep working: languages defaults to an empty list,
-- availability stays null until the person picks one. Filters treat
-- "not set" as unspecified, never as a mismatch with everyone.
--
-- Rollback:
--   alter table public.profiles drop column if exists languages;
--   alter table public.profiles drop column if exists availability;

alter table public.profiles
  add column if not exists languages text[] not null default '{}';

alter table public.profiles
  add column if not exists availability text;

alter table public.profiles
  drop constraint if exists profiles_availability_check;

alter table public.profiles
  add constraint profiles_availability_check
  check (availability is null or availability in ('immediate', 'two_weeks', 'one_month', 'flexible'));

-- Verification (run after applying):
--   select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'profiles'
--     and column_name in ('languages', 'availability');
--   -- expect 2 rows
