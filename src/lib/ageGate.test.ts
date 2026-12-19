import { describe, expect, it } from "vitest";
import { AGE_GATE_COPY, ageOnDate, checkDateOfBirth, isAdult, parseDateOfBirth } from "./ageGate";

const TODAY = new Date(Date.UTC(2026, 11, 18)); // 2026-12-18

describe("ageGate (Step 1.4)", () => {
  it("parses valid dates and rejects overflow dates", () => {
    expect(parseDateOfBirth("2000-02-29")).not.toBeNull();
    expect(parseDateOfBirth("2000-02-31")).toBeNull();
    expect(parseDateOfBirth("18-12-2000")).toBeNull();
    expect(parseDateOfBirth("")).toBeNull();
  });

  it("computes whole years of age", () => {
    expect(ageOnDate("2000-12-18", TODAY)).toBe(26);
    expect(ageOnDate("2000-12-19", TODAY)).toBe(25);
    expect(ageOnDate("2030-01-01", TODAY)).toBeNull();
  });

  it("allows people who are exactly 18 today", () => {
    expect(isAdult("2008-12-18", TODAY)).toBe(true);
  });

  it("blocks people who turn 18 tomorrow", () => {
    expect(isAdult("2008-12-19", TODAY)).toBe(false);
  });

  it("classifies form results", () => {
    expect(checkDateOfBirth("", TODAY)).toEqual({ ok: false, reason: "missing" });
    expect(checkDateOfBirth("not-a-date", TODAY)).toEqual({ ok: false, reason: "invalid" });
    expect(checkDateOfBirth("2015-06-01", TODAY)).toEqual({ ok: false, reason: "underage" });
    expect(checkDateOfBirth("1995-06-01", TODAY)).toEqual({ ok: true });
  });
});

describe("AGE_GATE_COPY (reason-giving 18+ wording)", () => {
  it("uses the agreed label and helper lines", () => {
    expect(AGE_GATE_COPY.dobLabel).toBe("Your date of birth");
    expect(AGE_GATE_COPY.signupHelper).toBe(
      "You must be 18 or older to create an account. Reelcruiter connects people directly with employers, so accounts are for adults. We only use this to check your age and do not store your date of birth."
    );
    expect(AGE_GATE_COPY.confirmHelper).toContain("accounts are for adults");
    expect(AGE_GATE_COPY.confirmHelper).toContain("do not store it");
  });

  it("gives the reason in both under-18 messages", () => {
    expect(AGE_GATE_COPY.underageSignup).toContain("we can't create this account yet");
    expect(AGE_GATE_COPY.underageBlocked).toContain("you can't use Reelcruiter yet");
    for (const message of [AGE_GATE_COPY.underageSignup, AGE_GATE_COPY.underageBlocked]) {
      expect(message).toContain("connects people directly with employers, so accounts are for adults");
      expect(message).toContain("We hope to welcome you when you turn 18");
    }
    // The blocked dialog still names the delete / sign-out paths.
    expect(AGE_GATE_COPY.underageBlocked).toContain("delete this account now");
  });

  it("contains no em-dashes or en-dashes in any copy", () => {
    for (const value of Object.values(AGE_GATE_COPY)) {
      expect(value).not.toContain("—");
      expect(value).not.toContain("–");
    }
  });

  it("never uses the old blunt phrasing", () => {
    for (const value of Object.values(AGE_GATE_COPY)) {
      expect(value).not.toContain("for people aged 18 or older");
      expect(value).not.toContain("18+");
    }
  });
});
