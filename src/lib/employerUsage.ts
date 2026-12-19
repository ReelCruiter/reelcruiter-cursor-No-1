import { supabase } from "@/integrations/supabase/client";

/**
 * Step 4.3: silent employer usage counters.
 *
 * Counts jobs posted, outreach conversations started, and candidate
 * contact unlocks per employer per month, so future plan limits have
 * real numbers to work from. Nothing in the UI reads these counters.
 *
 * Recording is fire-and-forget and non-fatal by design: a failed
 * count must never block posting a job, messaging, or viewing an
 * applicant. If the Step 4.3 migration has not been applied yet, the
 * RPC is missing and the call quietly does nothing.
 */

export type EmployerUsageKind = "jobs_posted" | "outreach_sent" | "contact_unlocks";

export const EMPLOYER_USAGE_KINDS: readonly EmployerUsageKind[] = [
  "jobs_posted",
  "outreach_sent",
  "contact_unlocks",
];

/** "YYYY-MM" bucket key for a date (UTC), matching the migration. */
export function usageMonthKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/** Record one usage event for the signed-in employer. Never throws. */
export function recordEmployerUsage(kind: EmployerUsageKind): void {
  try {
    void supabase
      .rpc("increment_employer_usage", { p_kind: kind })
      .then(
        () => undefined,
        () => undefined
      );
  } catch {
    /* Counting must never break the action it counts. */
  }
}
