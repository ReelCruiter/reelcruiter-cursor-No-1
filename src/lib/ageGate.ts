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

/**
 * User-facing age-gate copy (Muhammad, 2026-12-19). A bare "18+ only"
 * can read like adult content, so every place the rule is stated gives
 * the reason: Reelcruiter connects people directly with employers, so
 * accounts are for adults. Legal meaning is unchanged: strictly 18+,
 * and the date of birth is never stored.
 */
export const AGE_GATE_COPY = {
  dobLabel: "Your date of birth",
  signupHelper:
    "You must be 18 or older to create an account. Reelcruiter connects people directly with employers, so accounts are for adults. We only use this to check your age and do not store your date of birth.",
  confirmHelper:
    "You must be 18 or older to use Reelcruiter. Reelcruiter connects people directly with employers, so accounts are for adults. Enter your date of birth to confirm. We only use it to check your age and do not store it.",
  missingDob: "Please enter your date of birth so we can check you are 18 or older.",
  underageSignup:
    "We're sorry. Because you're under 18, we can't create this account yet. Reelcruiter connects people directly with employers, so accounts are for adults. We hope to welcome you when you turn 18.",
  underageBlocked:
    "We're sorry. Because you're under 18, you can't use Reelcruiter yet. Reelcruiter connects people directly with employers, so accounts are for adults. We hope to welcome you when you turn 18. You can delete this account now, or sign out and come back when you're 18.",
  wrongDate: "I entered the wrong date",
  wrongDateHint: "Made a typing mistake? You can enter your date of birth again.",
  retriesExhausted:
    "If you made a mistake, contact support@reelcruiter.com and we will help.",
} as const;

/** How many DOB submissions the confirmation dialog allows per session. */
export const MAX_DOB_ATTEMPTS = 3;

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
