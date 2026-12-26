import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatAuthError } from "./authErrors";

describe("formatAuthError plain words", () => {
  it("translates the common Supabase messages", () => {
    expect(formatAuthError(new Error("Invalid login credentials"))).toMatch(
      /Check your email and password/,
    );
    expect(formatAuthError(new Error("User already registered"))).toMatch(
      /already has an account/,
    );
    expect(formatAuthError(new Error("Email not confirmed"))).toMatch(
      /confirm your email/i,
    );
    expect(
      formatAuthError(new Error("New password should be different from the old password.")),
    ).toMatch(/different from your current password/);
    expect(
      formatAuthError(new Error("Password should be at least 6 characters.")),
    ).toMatch(/at least 6 characters/);
    expect(formatAuthError(new Error("Auth session missing!"))).toMatch(
      /link does not work/i,
    );
    expect(formatAuthError(new Error("Failed to fetch"))).toMatch(/No connection/);
    expect(
      formatAuthError(new Error("Unable to validate email address: invalid format")),
    ).toMatch(/Check your email address/);
    expect(formatAuthError(new Error("Email rate limit exceeded"))).toMatch(
      /Too many tries/,
    );
    expect(formatAuthError(new Error("provider is not enabled"), "Google")).toMatch(
      /Google sign-in is not ready/,
    );
  });

  it("never echoes an unknown raw message", () => {
    const raw = "pq: duplicate key value violates unique constraint xyz";
    expect(formatAuthError(new Error(raw))).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("every auth path uses it, none toast the raw message", () => {
    for (const page of [
      "src/pages/SignIn.tsx",
      "src/pages/SignUp.tsx",
      "src/pages/ForgotPassword.tsx",
      "src/pages/ResetPassword.tsx",
      "src/pages/Settings.tsx",
    ]) {
      const source = readFileSync(page, "utf8");
      expect(source, page).toContain("formatAuthError(error)");
      expect(source, page).not.toContain("toast.error(error.message)");
    }
  });
});
