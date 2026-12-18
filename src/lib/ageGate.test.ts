import { describe, expect, it } from "vitest";
import { ageOnDate, checkDateOfBirth, isAdult, parseDateOfBirth } from "./ageGate";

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
