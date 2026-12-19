-- Step 4.3: silent employer usage counters (paywall-ready plumbing).
--
-- Additive only: one new table plus one increment function. Nothing
-- existing is changed. The app counts jobs posted, outreach
-- conversations started, and candidate contact unlocks per employer
-- per month so future plan limits have real numbers to work from.
-- No UI reads this table, and users never see it.
--
-- Access: row level security is on. An employer can read only their
-- own rows. Writes happen only through the increment function, which
-- always counts for the signed-in caller (auth.uid()), so nobody can
-- inflate or edit another employer's counters. There is no public
-- or anonymous access.
--
-- Rollback:
--   drop function if exists public.increment_employer_usage(text);
--   drop table if exists public.employer_usage;

create table if not exists public.employer_usage (
  employer_id uuid not null,
  month date not null,
  jobs_posted integer not null default 0,
  outreach_sent integer not null default 0,
  contact_unlocks integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (employer_id, month)
);

alter table public.employer_usage enable row level security;

drop policy if exists "Employers read own usage" on public.employer_usage;
create policy "Employers read own usage"
on public.employer_usage
for select
to authenticated
using (employer_id = auth.uid());

-- No insert/update/delete policies: direct writes are refused.
-- The function below is the only write path.

create or replace function public.increment_employer_usage(p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_employer uuid := auth.uid();
  v_month date := date_trunc('month', now())::date;
begin
  if v_employer is null then
    return;
  end if;
  if p_kind not in ('jobs_posted', 'outreach_sent', 'contact_unlocks') then
    return;
  end if;

  insert into public.employer_usage (employer_id, month)
  values (v_employer, v_month)
  on conflict (employer_id, month) do nothing;

  if p_kind = 'jobs_posted' then
    update public.employer_usage
    set jobs_posted = jobs_posted + 1, updated_at = now()
    where employer_id = v_employer and month = v_month;
  elsif p_kind = 'outreach_sent' then
    update public.employer_usage
    set outreach_sent = outreach_sent + 1, updated_at = now()
    where employer_id = v_employer and month = v_month;
  else
    update public.employer_usage
    set contact_unlocks = contact_unlocks + 1, updated_at = now()
    where employer_id = v_employer and month = v_month;
  end if;
end;
$$;

revoke all on function public.increment_employer_usage(text) from public;
revoke all on function public.increment_employer_usage(text) from anon;
grant execute on function public.increment_employer_usage(text) to authenticated;

-- Verification (run after applying):
--   select table_name from information_schema.tables
--   where table_schema = 'public' and table_name = 'employer_usage';
--   -- expect 1 row
--   select proname from pg_proc where proname = 'increment_employer_usage';
--   -- expect 1 row
--   select relrowsecurity from pg_class where relname = 'employer_usage';
--   -- expect true
