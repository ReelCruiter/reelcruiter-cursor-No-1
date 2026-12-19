import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cvHelperCopy } from "@/lib/resumeCopy";

describe("Step 3.4b CV helper copy", () => {
  it("first upload promises the auto-fill that really happens", () => {
    expect(cvHelperCopy(false)).toBe(
      "Upload a PDF and we'll fill in your About, skills and location from it. You can edit everything after."
    );
  });

  it("replace state says the profile details stay unchanged", () => {
    expect(cvHelperCopy(true)).toBe(
      "Replace your CV file. Your About, skills and location stay as they are."
    );
  });

  it("neither state uses the old misleading 'auto fill' wording", () => {
    expect(cvHelperCopy(false)).not.toMatch(/auto fill/i);
    expect(cvHelperCopy(true)).not.toMatch(/auto fill/i);
  });

  it("both CV sections render the state-aware helper copy", () => {
    const section = readFileSync("src/components/JobSeekerResumeSection.tsx", "utf8");
    const block = readFileSync("src/components/ResumeUploadBlock.tsx", "utf8");
    expect(section).toContain("cvHelperCopy(hasResume)");
    expect(section).not.toMatch(/auto fill/i);
    expect(block).toContain("cvHelperCopy(hasResume)");
    expect(block).not.toMatch(/auto fill/i);
  });
});
