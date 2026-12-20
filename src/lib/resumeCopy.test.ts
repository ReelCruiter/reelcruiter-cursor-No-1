import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cvContactHiddenCopy,
  cvHelperCopy,
  cvUploadIntroCopy,
  employerPreviewCopy,
} from "@/lib/resumeCopy";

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

describe("CV visibility copy follows the paywall switch", () => {
  it("pilot wording says applying unlocks the full CV", () => {
    expect(employerPreviewCopy(false)).toBe(
      "This is how an employer sees your CV before you apply. Your phone number and email are hidden. After you apply, they see your full CV."
    );
    expect(cvUploadIntroCopy(false)).toContain("When you apply, they see the full CV.");
    expect(cvContactHiddenCopy(false)).toContain(
      "When you apply to their job, they can see the full CV including your contact details."
    );
  });

  it("paid wording keeps contact details hidden until unlock, never promising apply-unlock", () => {
    for (const copy of [
      employerPreviewCopy(true),
      cvUploadIntroCopy(true),
      cvContactHiddenCopy(true),
    ]) {
      expect(copy).not.toMatch(/when you apply|after you apply/i);
      expect(copy).not.toContain("—");
    }
    expect(employerPreviewCopy(true)).toContain("stay hidden until an employer unlocks them");
    expect(cvContactHiddenCopy(true)).toContain("stay hidden until an employer unlocks them");
  });

  it("pilot wording uses no em-dashes", () => {
    for (const copy of [
      employerPreviewCopy(false),
      cvUploadIntroCopy(false),
      cvContactHiddenCopy(false),
    ]) {
      expect(copy).not.toContain("—");
    }
  });
});
