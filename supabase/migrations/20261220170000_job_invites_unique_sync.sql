-- Invite to apply (sync): converge job_invites uniqueness and RLS
-- policies with the repo definition in
-- 20261220140000_job_invites.sql.
--
-- The live table drifted from the repo definition again: it carried
-- UNIQUE (job_id, candidate_id) under the name
-- job_invites_job_candidate_unique instead of the repo's
-- UNIQUE (employer_id, candidate_id, job_id). The app upserts
-- invites with onConflict (employer_id, candidate_id, job_id), so
-- the wrong unique target made every invite fail with "Could not
-- send the invite". Because 20261220140000 uses
-- CREATE TABLE IF NOT EXISTS, re-running it cannot converge a
-- divergent table. This migration syncs any existing job_invites
-- table to the repo definition: it drops the divergent unique
-- constraint, dedupes rows, adds the repo unique constraint, and
-- re-asserts the five RLS policies exactly as written in
-- 20261220140000 (the repo version is the source of truth; the
-- live insert policy's extra job-ownership check is replaced by
-- the repo policy). Safe to run more than once.

-- Drop the divergent unique constraint if it is present.
ALTER TABLE public.job_invites
  DROP CONSTRAINT IF EXISTS job_invites_job_candidate_unique;

-- Dedupe before adding the repo unique constraint: keep the
-- newest row per (employer_id, candidate_id, job_id) triple
-- (latest updated_at, then latest created_at, then highest id as
-- a stable tiebreak) and delete older duplicates. Without this,
-- adding the constraint would fail on any duplicated triple.
DELETE FROM public.job_invites ji
USING (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY employer_id, candidate_id, job_id
      ORDER BY updated_at DESC, created_at DESC, id DESC
    ) AS rn
  FROM public.job_invites
) d
WHERE ji.id = d.id AND d.rn > 1;

-- Add the repo unique constraint unless an equivalent unique
-- constraint (exactly these three columns, any order) already
-- exists, so re-running this migration is a no-op.
DO $$
DECLARE
  v_exists BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_constraint c
    WHERE c.conrelid = 'public.job_invites'::regclass
      AND c.contype = 'u'
      AND (
        SELECT array_agg(a.attname ORDER BY a.attname)
        FROM unnest(c.conkey) AS k(attnum)
        JOIN pg_attribute a
          ON a.attrelid = c.conrelid AND a.attnum = k.attnum
      ) = ARRAY['candidate_id', 'employer_id', 'job_id']::name[]
  ) INTO v_exists;

  IF NOT v_exists THEN
    ALTER TABLE public.job_invites
      ADD CONSTRAINT job_invites_employer_candidate_job_unique
      UNIQUE (employer_id, candidate_id, job_id);
  END IF;
END $$;

-- Re-assert the five RLS policies exactly as written in
-- 20261220140000_job_invites.sql.

ALTER TABLE public.job_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Employers can view their invites" ON public.job_invites;
CREATE POLICY "Employers can view their invites"
  ON public.job_invites FOR SELECT
  USING (employer_id = auth.uid());

DROP POLICY IF EXISTS "Employers can send invites" ON public.job_invites;
CREATE POLICY "Employers can send invites"
  ON public.job_invites FOR INSERT
  WITH CHECK (employer_id = auth.uid());

-- Re-inviting after a decline upserts the row, which needs an
-- UPDATE policy for the employer who owns the row.
DROP POLICY IF EXISTS "Employers can resend their invites" ON public.job_invites;
CREATE POLICY "Employers can resend their invites"
  ON public.job_invites FOR UPDATE
  USING (employer_id = auth.uid())
  WITH CHECK (employer_id = auth.uid());

DROP POLICY IF EXISTS "Candidates can view their invites" ON public.job_invites;
CREATE POLICY "Candidates can view their invites"
  ON public.job_invites FOR SELECT
  USING (candidate_id = auth.uid());

DROP POLICY IF EXISTS "Candidates can decline their invites" ON public.job_invites;
CREATE POLICY "Candidates can decline their invites"
  ON public.job_invites FOR UPDATE
  USING (candidate_id = auth.uid())
  WITH CHECK (candidate_id = auth.uid());
