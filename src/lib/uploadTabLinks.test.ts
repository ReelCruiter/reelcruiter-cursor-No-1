import { describe, expect, it } from "vitest";
import {
  isUploadTabForMode,
  modeForUploadTab,
  onboardingUploadPath,
} from "./uploadTabLinks";

describe("onboarding upload tab", () => {
  it("employers land on the Post a job tab, seekers on Open to Work", () => {
    expect(onboardingUploadPath("employer")).toBe("/upload?tab=hiring");
    expect(onboardingUploadPath("job_seeker")).toBe("/upload?tab=open_to_work");
  });

  it("tab links know which mode they belong to", () => {
    expect(modeForUploadTab("hiring")).toBe("hiring");
    expect(modeForUploadTab("workplace")).toBe("hiring");
    expect(modeForUploadTab("open_to_work")).toBe("job_seeker");
    expect(modeForUploadTab("community")).toBeNull();
    expect(isUploadTabForMode("hiring", true)).toBe(true);
    expect(isUploadTabForMode("hiring", false)).toBe(false);
  });
});
