import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cvHelperCopy,
  cvIntroCopy,
  cvPreviewButtonLabel,
  cvSignupEncouragementCopy,
  fullCvPreviewCopy,
  publicCvPreviewCopy,
} from "@/lib/resumeCopy";

describe("Step 3.4b CV helper copy", () => {
  it("first upload promises the auto-fill that really happens", () => {
    expect(cvHelperCopy(false)).toBe(
      "Upload your CV and we will do half the work for you. We write your About and fill in your experience, skills and location. Then you only need to add your video. You can edit everything after."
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

describe("Sign-up CV encouragement copy", () => {
  it("explains the CV does half the work and only the video is left", () => {
    const copy = cvSignupEncouragementCopy();
    expect(copy).toContain("we will do half the work for you");
    expect(copy).toContain("We write your About");
    expect(copy).toContain("fill in your experience, skills and location");
    expect(copy).toContain("Then you only need to add your video.");
  });

  it("keeps the skip path explicit", () => {
    expect(cvSignupEncouragementCopy()).toContain(
      "You can skip this and fill it in yourself."
    );
  });

  it("uses no em-dashes", () => {
    expect(cvSignupEncouragementCopy()).not.toContain("—");
    expect(cvHelperCopy(false)).not.toContain("—");
  });

  it("renders at the onboarding CV step", () => {
    const onboarding = readFileSync("src/pages/Onboarding.tsx", "utf8");
    expect(onboarding).toContain("cvSignupEncouragementCopy()");
    expect(onboarding).toContain("Skip for now");
    expect(onboarding).not.toContain("fill in your name, location, and about section");
  });
});

describe("CV visibility copy follows the paywall switch", () => {
  it("pilot wording uses the approved simple public-view copy", () => {
    expect(cvIntroCopy(false)).toBe(
      "Others see your CV without phone and email."
    );
    expect(publicCvPreviewCopy(false)).toBe(
      "Others see your CV without phone and email. Only an employer you apply to sees your full CV with contact details."
    );
    expect(fullCvPreviewCopy(false)).toBe(
      "This is your full CV with contact details. Only an employer you apply to sees it like this."
    );
    expect(cvPreviewButtonLabel("public")).toBe("Preview public view");
    expect(cvPreviewButtonLabel("full")).toBe("Preview my full CV");
  });

  it("paid wording keeps contact details hidden until unlock, never promising apply-unlock", () => {
    for (const copy of [
      cvIntroCopy(true),
      publicCvPreviewCopy(true),
      fullCvPreviewCopy(true),
    ]) {
      expect(copy).not.toMatch(/when you apply|after you apply|employer you apply/i);
      expect(copy).not.toContain("—");
    }
    expect(cvIntroCopy(true)).toBe("Others see your CV without phone and email.");
    expect(publicCvPreviewCopy(true)).toContain("only after unlocking them");
    expect(fullCvPreviewCopy(true)).toContain("only after unlocking them");
  });

  it("pilot wording uses no em-dashes", () => {
    for (const copy of [
      cvIntroCopy(false),
      publicCvPreviewCopy(false),
      fullCvPreviewCopy(false),
      cvPreviewButtonLabel("public"),
      cvPreviewButtonLabel("full"),
    ]) {
      expect(copy).not.toContain("—");
    }
  });

  it("the old employer-preview wording is gone from the CV surfaces", () => {
    const section = readFileSync("src/components/JobSeekerResumeSection.tsx", "utf8");
    const block = readFileSync("src/components/ResumeUploadBlock.tsx", "utf8");
    for (const src of [section, block]) {
      expect(src).not.toContain("Employer preview");
      expect(src).not.toContain("Your contact details stay hidden");
      expect(src).not.toContain("cvContactHiddenCopy");
    }
    expect(section).toContain("Public view");
    expect(section).toContain("cvPreviewButtonLabel(viewMode)");
  });
});
