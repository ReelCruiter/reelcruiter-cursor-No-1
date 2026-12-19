-- Step 3.4: structured job pay + job expiry.
--
-- Additive only: five new nullable columns on public.posts plus a
-- backfill of expires_at for existing hiring posts. No existing
-- column is changed or dropped; the legacy free-text `salary` column
-- stays and keeps displaying for older posts.
--
-- Expiry rule (mirrored in src/lib/jobExpiry.ts): a job expires at
-- its application deadline when one is set, otherwise 30 days after
-- posting. The backfill applies the same rule to existing rows.
--
-- Rollback:
--   alter table public.posts
--     drop column if exists expires_at,
--     drop column if exists pay_amount,
--     drop column if exists pay_amount_max,
--     drop column if exists pay_currency,
--     drop column if exists pay_period;

alter table public.posts
  add column if not exists expires_at timestamptz,
  add column if not exists pay_amount numeric,
  add column if not exists pay_amount_max numeric,
  add column if not exists pay_currency text,
  add column if not exists pay_period text;

-- Backfill expiry for hiring posts: deadline (end of day, UTC) when
-- set, otherwise created_at + 30 days.
update public.posts
set expires_at = case
  when deadline is not null then (deadline::date + interval '1 day' - interval '1 second')::timestamptz
  else created_at + interval '30 days'
end
where tag = 'hiring'
  and expires_at is null;

-- Verification (run after applying):
--   select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'posts'
--     and column_name in ('expires_at','pay_amount','pay_amount_max','pay_currency','pay_period');
--   -- expect 5 rows
--   select count(*) from public.posts where tag = 'hiring' and expires_at is null;
--   -- expect 0
