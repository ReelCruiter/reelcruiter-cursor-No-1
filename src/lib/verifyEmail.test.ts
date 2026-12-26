import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  isEmailNotConfirmed,
  resendCooldownLeft,
  RESEND_COOLDOWN_SECONDS,
} from "./verifyEmail";

describe("email confirmation helpers", () => {
  it("detects the unconfirmed sign-in error by code and message", () => {
    expect(isEmailNotConfirmed({ code: "email_not_confirmed" })).toBe(true);
    expect(isEmailNotConfirmed(new Error("Email not confirmed"))).toBe(true);
    expect(isEmailNotConfirmed(new Error("Invalid login credentials"))).toBe(false);
    expect(isEmailNotConfirmed(null)).toBe(false);
  });

  it("cooldown counts down from 60 seconds and never below zero", () => {
    const sent = 1_000_000;
    expect(resendCooldownLeft(null, sent)).toBe(0);
    expect(resendCooldownLeft(sent, sent)).toBe(RESEND_COOLDOWN_SECONDS);
    expect(resendCooldownLeft(sent, sent + 30_000)).toBe(30);
    expect(resendCooldownLeft(sent, sent + 61_000)).toBe(0);
  });

  it("verify page shows the address and a resend button", () => {
    const page = readFileSync("src/pages/VerifyEmail.tsx", "utf8");
    expect(page).toContain("Check your email");
    expect(page).toContain("We sent a link to");
    expect(page).toContain("ResendConfirmationButton");
    expect(page).toContain("recalledVerifyEmail");
  });

  it("signup passes the address and sign-in offers resend when unconfirmed", () => {
    const signup = readFileSync("src/pages/SignUp.tsx", "utf8");
    expect(signup).toContain('navigate("/verify-email", { state: { email } })');
    const signin = readFileSync("src/pages/SignIn.tsx", "utf8");
    expect(signin).toContain("isEmailNotConfirmed(error)");
    expect(signin).toContain("ResendConfirmationButton");
    const button = readFileSync(
      "src/components/ResendConfirmationButton.tsx",
      "utf8",
    );
    expect(button).toContain('supabase.auth.resend({');
    expect(button).toContain('type: "signup"');
    expect(button).toContain("Send again in");
  });
});
