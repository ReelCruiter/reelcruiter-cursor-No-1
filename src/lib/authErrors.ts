import type { AuthError } from "@supabase/supabase-js";

export function formatAuthError(error: AuthError | Error, provider?: string): string {
  const message = (error.message ?? String(error)).toLowerCase();
  if (message.includes("provider is not enabled")) {
    const name = provider ?? "This";
    return `${name} sign-in is not ready yet. Use your email and password.`;
  }
  if (message.includes("invalid login credentials")) return "Could not sign you in. Check your email and password, then try again.";
  if (message.includes("already registered") || message.includes("already exists")) return "This email already has an account. Sign in instead.";
  if (message.includes("password")) return "Your password is too short or not safe. Use at least 6 characters.";
  if (message.includes("rate limit") || message.includes("too many")) return "Too many tries. Wait a few minutes, then try again.";
  if (message.includes("email")) return "Check your email address, then try again.";
  return "Something went wrong. Please try again.";
}

export const oauthEnabled = import.meta.env.VITE_ENABLE_OAUTH === "true";
