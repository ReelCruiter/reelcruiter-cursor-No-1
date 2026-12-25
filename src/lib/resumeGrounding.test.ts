import { describe, expect, it } from "vitest";
import { groundedInText, languageGrounded } from "@/lib/resumeGrounding";
describe("grounding", () => {
  const cv = "Waiter - Cafe De Pijp, Amsterdam | 2022 - Present\nTalen: Nederlands, Engels";
  it("accepts supported, rejects invented", () => {
    expect(groundedInText("Cafe De Pijp", cv)).toBe(true);
    expect(groundedInText("Hilton Hotels International", cv)).toBe(false);
    expect(groundedInText("Amsterdam", cv)).toBe(true);
    expect(groundedInText("Berlin", cv)).toBe(false);
  });
  it("language aliases", () => {
    expect(languageGrounded("Dutch", cv)).toBe(true);
    expect(languageGrounded("English", cv)).toBe(true);
    expect(languageGrounded("Polish", cv)).toBe(false);
  });
});
