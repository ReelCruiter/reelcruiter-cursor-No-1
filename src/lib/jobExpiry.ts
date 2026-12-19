/**
 * Step 3.4: job expiry.
 *
 * A job listing expires 30 days after posting unless the employer set
 * an application deadline. The `expires_at` column (Step 3.4 migration)
 * stores the effective expiry; before that migration is applied the
 * same instant is derived from deadline / created_at, so behaviour is
 * identical either way. Extending a job pushes expiry 30 days out.
 */

export const JOB_EXPIRY_DAYS = 30;

export interface JobExpiryFields {
  expiresAt?: string | null;
  deadline?: string | null;
  createdAt?: string | null;
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** End of the given calendar day (local), for date-only deadlines. */
function endOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(23, 59, 59, 999);
  return out;
}

export function addDays(date: Date, days: number): Date {
  const out = new Date(date);
  out.setDate(out.getDate() + days);
  return out;
}

/**
 * The instant a job stops accepting applications:
 * explicit expires_at wins, then the application deadline (end of
 * that day), then 30 days after creation. Null when nothing is known.
 */
export function jobExpiresAt(fields: JobExpiryFields): Date | null {
  const explicit = parseDate(fields.expiresAt);
  if (explicit) return explicit;
  const deadline = parseDate(fields.deadline);
  if (deadline) return endOfDay(deadline);
  const created = parseDate(fields.createdAt);
  if (created) return addDays(created, JOB_EXPIRY_DAYS);
  return null;
}

export function isJobExpired(fields: JobExpiryFields, now: Date = new Date()): boolean {
  const expires = jobExpiresAt(fields);
  return expires !== null && expires.getTime() < now.getTime();
}

/** Whole days until expiry (negative once expired), or null if unknown. */
export function daysUntilExpiry(
  fields: JobExpiryFields,
  now: Date = new Date(),
): number | null {
  const expires = jobExpiresAt(fields);
  if (!expires) return null;
  const diffDays = (expires.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  // Whole days remaining (ceil); once past, whole days overdue (floor,
  // so "expired yesterday" reads -1, never 0).
  return diffDays > 0 ? Math.ceil(diffDays) : Math.floor(diffDays);
}

/** Expiry instant for a job created/extended now (+30 days, end of day). */
export function freshExpiryIso(now: Date = new Date()): string {
  return endOfDay(addDays(now, JOB_EXPIRY_DAYS)).toISOString();
}

/** Expiry instant for a new job: its deadline if set, else +30 days. */
export function expiryForNewJob(
  deadline?: string | null,
  now: Date = new Date(),
): string {
  const d = parseDate(deadline);
  if (d) return endOfDay(d).toISOString();
  return freshExpiryIso(now);
}

/** YYYY-MM-DD (local) — the deadline column's format. */
export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
