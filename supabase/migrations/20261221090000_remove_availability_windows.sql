-- Remove the relative availability windows ("two_weeks", "one_month").
-- Muhammad, 2026-12-21: the windows go stale and never update, while
-- an exact start date (availability = 'from_date' + availability_date)
-- always tells employers when someone can really start. No real users
-- had picked the windows, so stored values are cleared rather than
-- preserved. The employer-side window filters keep working from the
-- chosen date in the client (src/lib/searchFilters.ts).
--
-- Rollback: re-add 'two_weeks' and 'one_month' to the check below.
-- Cleared values cannot be restored (none existed for real users).

update public.profiles
  set availability = null
  where availability in ('two_weeks', 'one_month');

alter table public.profiles
  drop constraint if exists profiles_availability_check;

alter table public.profiles
  add constraint profiles_availability_check
  check (
    availability is null
    or availability in ('immediate', 'from_date', 'flexible')
  );
