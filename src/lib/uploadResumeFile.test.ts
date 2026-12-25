import { describe, expect, it } from "vitest";
import { actualNewExperienceCount } from "@/lib/applyResumeToProfile";

describe("actualNewExperienceCount (toast honesty)", () => {
  it("counts every experience gained, whoever saved it", () => {
    // Signup: edge saved 1 during analysis, client inserted 2.
    // Toast must say 3, not the client-only 2.
    expect(actualNewExperienceCount(0, 3)).toBe(3);
    expect(actualNewExperienceCount(3, 3)).toBe(0);
    expect(actualNewExperienceCount(5, 3)).toBe(0);
  });
});
