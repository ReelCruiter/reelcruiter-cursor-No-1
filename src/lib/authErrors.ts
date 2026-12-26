import type { AuthError } from "@supabase/supabase-js";

/**
 * One plain-words translator for every auth path (sign in, sign
 * up, forgot/reset password, change password in Settings, OAuth).
 * Raw Supabase messages never reach the user.
 */
export function formatAuthError(
  error: AuthError | Error | { message?: string; code?: string },
  provider?: string,
): string {
  const code = ("code" in error ? error.code : undefined)?.toLowerCase() ?? "";
  const message = (error.message ?? String(error)).toLowerCase();
  const has = (...parts: string[]) =>
    parts.some((p) => message.includes(p) || code.includes(p));

  if (has("provider is not enabled", "provider_disabled")) {
    const name = provider ?? "This";
    return `${name} sign-in is not ready yet. Use your email and password.`;
  }
  if (has("invalid login credentials", "invalid_credentials"))
    return "Could not sign you in. Check your email and password, then try again.";
  if (has("email not confirmed", "email_not_confirmed"))
    return "Please confirm your email first. Open the link we sent you, then sign in.";
  if (has("already registered", "already exists", "user_already_exists", "email_exists"))
    return "This email already has an account. Sign in instead.";
  if (has("same_password", "different from the old", "should be different"))
    return "Your new password must be different from your current password.";
  if (has("weak_password", "password should be", "password is too short", "at least 6"))
    return "Your password is too short or not safe. Use at least 6 characters.";
  if (has("rate limit", "too many", "over_request_rate_limit", "over_email_send_rate_limit"))
    return "Too many tries. Wait a few minutes, then try again.";
  if (has("session missing", "session_not_found", "refresh_token", "jwt expired", "token has expired", "otp_expired", "link is invalid", "link has expired"))
    return "This link does not work anymore. Ask for a new link, then try again.";
  if (has("failed to fetch", "network", "load failed"))
    return "No connection. Check your internet, then try again.";
  if (has("invalid email", "unable to validate email", "email address is invalid", "validation_failed"))
    return "Check your email address, then try again.";
  if (message.includes("password"))
    return "Check your password, then try again.";
  if (message.includes("email"))
    return "Check your email address, then try again.";
  return "Something went wrong. Please try again.";
}

export const oauthEnabled = import.meta.env.VITE_ENABLE_OAUTH === "true";
