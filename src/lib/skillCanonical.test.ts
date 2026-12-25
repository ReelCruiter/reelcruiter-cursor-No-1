import { describe, expect, it } from "vitest";
import { canonicalSkillKey } from "@/lib/skillCanonical";

describe("canonicalSkillKey", () => {
  it("matches exact duplicates regardless of case, spacing and punctuation", () => {
    expect(canonicalSkillKey("Customer Service")).toBe(
      canonicalSkillKey("customer  service")
    );
    expect(canonicalSkillKey("Problem-Solving")).toBe(
      canonicalSkillKey("Problem Solving")
    );
    expect(canonicalSkillKey("Café Service")).toBe(
      canonicalSkillKey("Cafe Service")
    );
  });

  it("matches the live near-duplicates that grew one profile 8 -> 10 -> 13", () => {
    expect(canonicalSkillKey("Retail Operations")).toBe(
      canonicalSkillKey("Retail Operations Management")
    );
    expect(canonicalSkillKey("Front Desk Operations")).toBe(
      canonicalSkillKey("Front Desk Management")
    );
    expect(canonicalSkillKey("Team Management")).toBe(
      canonicalSkillKey("Team Leadership")
    );
  });

  it("maps synonym tokens to one key", () => {
    expect(canonicalSkillKey("Reception")).toBe(
      canonicalSkillKey("Front Desk")
    );
    expect(canonicalSkillKey("Operations Management")).toBe(
      canonicalSkillKey("Operation Management")
    );
    expect(canonicalSkillKey("Leadership")).toBe(
      canonicalSkillKey("Management")
    );
    expect(canonicalSkillKey("Customer Care")).toBe(
      canonicalSkillKey("Customer Service")
    );
    expect(canonicalSkillKey("Customer Services")).toBe(
      canonicalSkillKey("Customer Service")
    );
  });

  it("keeps genuinely different skills apart", () => {
    expect(canonicalSkillKey("Teamwork")).not.toBe(
      canonicalSkillKey("Team Management")
    );
    expect(canonicalSkillKey("Sales")).not.toBe(
      canonicalSkillKey("Customer Service")
    );
    expect(canonicalSkillKey("Time Management")).not.toBe(
      canonicalSkillKey("Project Management")
    );
    expect(canonicalSkillKey("Operations Management")).not.toBe(
      canonicalSkillKey("Retail Operations")
    );
  });

  it("returns an empty key when there is nothing to compare", () => {
    expect(canonicalSkillKey("")).toBe("");
    expect(canonicalSkillKey("  ---  ")).toBe("");
  });
});
