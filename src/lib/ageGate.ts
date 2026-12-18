/**
 * Step 1.4: 18+ age gate.
 *
 * Privacy design: the date of birth a user types is used ONLY to compute
 * whether they are 18 or older, in the browser, at that moment. The DOB
 * itself is never stored anywhere — not in `profiles` (that table is
 * readable by other users), not in auth metadata. The only thing saved is
 * the boolean result (`profiles.age_verified`).
 */

export const MINIMUM_AGE = 18;

/** Parse a YYYY-MM-DD date input value into a Date, or null if invalid. */
export function parseDateOfBirth(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Reject overflow dates like 2000-02-31 that Date would silently roll over.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/** Whole years of age on `today` (defaults to now). Null for invalid/future DOBs. */
export function ageOnDate(dateOfBirth: string, today: Date = new Date()): number | null {
  const dob = parseDateOfBirth(dateOfBirth);
  if (!dob) return null;
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (dob.getTime() > todayUtc) return null;
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = today.getUTCMonth() - dob.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
}

/** True only when the DOB is valid and the person is at least MINIMUM_AGE. */
export function isAdult(dateOfBirth: string, today: Date = new Date()): boolean {
  const age = ageOnDate(dateOfBirth, today);
  return age !== null && age >= MINIMUM_AGE;
}

export type AgeGateResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "invalid" | "underage" };

/** Validate a DOB form value for the sign-up / age-confirmation forms. */
export function checkDateOfBirth(dateOfBirth: string, today: Date = new Date()): AgeGateResult {
  if (!dateOfBirth.trim()) return { ok: false, reason: "missing" };
  const age = ageOnDate(dateOfBirth, today);
  if (age === null) return { ok: false, reason: "invalid" };
  if (age < MINIMUM_AGE) return { ok: false, reason: "underage" };
  return { ok: true };
}
