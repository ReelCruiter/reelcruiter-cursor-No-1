/**
 * Email confirmation helpers. Confirm email is ON in Supabase Auth,
 * so a new account cannot sign in until the link in the email is
 * tapped. These helpers keep the address, the resend cooldown and
 * the unconfirmed check in one place for SignUp, VerifyEmail and
 * SignIn.
 */

export const VERIFY_EMAIL_STORAGE_KEY = "verify_email_address";
export const RESEND_COOLDOWN_SECONDS = 60;

export function rememberVerifyEmail(email: string): void {
  try {
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, email.trim());
  } catch { /* best effort: router state still carries it */ }
}

export function recalledVerifyEmail(): string {
  try {
    return sessionStorage.getItem(VERIFY_EMAIL_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function isEmailNotConfirmed(
  error: { message?: string; code?: string } | Error | null | undefined,
): boolean {
  if (!error) return false;
  const code = ("code" in error ? error.code : undefined)?.toLowerCase() ?? "";
  const message = (error.message ?? "").toLowerCase();
  return (
    code.includes("email_not_confirmed") ||
    message.includes("email not confirmed")
  );
}

/** Whole seconds left before another resend is allowed. */
export function resendCooldownLeft(
  lastSentAtMs: number | null,
  nowMs: number,
): number {
  if (!lastSentAtMs) return 0;
  const elapsed = Math.floor((nowMs - lastSentAtMs) / 1000);
  return Math.max(0, RESEND_COOLDOWN_SECONDS - elapsed);
}
