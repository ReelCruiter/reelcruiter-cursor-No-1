-- Availability date: job seekers can pick an exact start date
-- instead of a frozen "Within 2 weeks" / "Within a month" label.
-- Additive only: existing availability values stay valid, and the
-- client tolerates the column being absent until this runs.

alter table public.profiles
  add column if not exists availability_date date;

alter table public.profiles
  drop constraint if exists profiles_availability_check;

alter table public.profiles
  add constraint profiles_availability_check
  check (
    availability is null
    or availability in ('immediate', 'two_weeks', 'one_month', 'from_date', 'flexible')
  );

-- A stored date only makes sense with the from_date option.
alter table public.profiles
  drop constraint if exists profiles_availability_date_check;

alter table public.profiles
  add constraint profiles_availability_date_check
  check (availability_date is null or availability = 'from_date');

-- Rollback:
--   alter table public.profiles drop constraint if exists profiles_availability_date_check;
--   alter table public.profiles drop constraint if exists profiles_availability_check;
--   alter table public.profiles add constraint profiles_availability_check
--     check (availability is null or availability in ('immediate', 'two_weeks', 'one_month', 'flexible'));
--   alter table public.profiles drop column if exists availability_date;
