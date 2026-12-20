-- Invite to apply (1 of 2): add the 'invite' notification type.
--
-- Enum-only migration, applied before 20261220140000_job_invites.sql.
-- A new enum value cannot be used in the same transaction that adds
-- it, so the job_invites triggers that insert 'invite' notifications
-- live in the next migration.
--
-- Existing labels (verified live): follow, message, like, comment,
-- application, application_shortlisted, application_rejected.
-- 'invite' is the eighth label.

ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'invite';
