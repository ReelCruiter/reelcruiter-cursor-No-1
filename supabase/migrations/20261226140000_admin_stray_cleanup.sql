-- Stray admin cleanup (Muhammad approved 2026-12-26).
-- A wrong hand-entered admin migration created objects the real
-- dashboard never uses: a plural admin_audit_logs table and extra
-- admin_users columns. The real objects are admin_audit_log
-- (singular) and admin_users(user_id, created_at, role,
-- permissions, access_expires_at). Remove only the stray pieces.
-- Nothing forced: if anything unexpected depends on these,
-- the whole transaction rolls back instead of dropping it.
BEGIN;

DROP TABLE IF EXISTS public.admin_audit_logs;

ALTER TABLE public.admin_users
  DROP COLUMN IF EXISTS id,
  DROP COLUMN IF EXISTS email,
  DROP COLUMN IF EXISTS is_active,
  DROP COLUMN IF EXISTS last_seen_at,
  DROP COLUMN IF EXISTS updated_at;

COMMIT;
