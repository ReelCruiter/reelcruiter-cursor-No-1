import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  blurToggleMessage,
  effectiveHidePhone,
  resolveBlurPhoneSetting,
  shouldReprocessStoredCv,
} from "@/lib/resumeBlurSetting";

describe("Step 1.3 blur-phone preference", () => {
  it("defaults ON; only an explicit stored false turns it off", () => {
    expect(resolveBlurPhoneSetting(true)).toBe(true);
    expect(resolveBlurPhoneSetting(false)).toBe(false);
    // New profile / migration not applied yet: privacy-safe default.
    expect(resolveBlurPhoneSetting(null)).toBe(true);
    expect(resolveBlurPhoneSetting(undefined)).toBe(true);
  });

  it("upload paths use the stored setting unless explicitly overridden", () => {
    expect(effectiveHidePhone(undefined, true)).toBe(true);
    expect(effectiveHidePhone(undefined, false)).toBe(false);
    expect(effectiveHidePhone(true, false)).toBe(true);
    expect(effectiveHidePhone(false, true)).toBe(false);
  });

  it("switching ON with a stored CV triggers re-processing", () => {
    expect(shouldReprocessStoredCv(true, true)).toBe(true);
    expect(shouldReprocessStoredCv(true, false)).toBe(false);
    expect(shouldReprocessStoredCv(false, true)).toBe(false);
  });

  it("toggle messages are honest about the existing CV", () => {
    expect(blurToggleMessage(true, true)).toBe("Phone blur on. Updating your saved CV…");
    expect(blurToggleMessage(true, false)).toContain("next CV upload");
    expect(blurToggleMessage(false, true)).toContain("Re-upload your CV");
    expect(blurToggleMessage(false, false)).toContain("next CV upload");
  });

  it("the setting is persisted on the profile, not component state", () => {
    const store = readFileSync("src/lib/profileStore.ts", "utf8");
    expect(store).toContain("blurPhoneOnCv");
    expect(store).toContain("blur_phone_on_cv: profile.blurPhoneOnCv");
    expect(store).toContain("resolveBlurPhoneSetting");

    const fields = readFileSync("src/lib/profileFields.ts", "utf8");
    expect(fields).toContain("blur_phone_on_cv");
    // The preference is the candidate's own setting; it must never ride
    // along in the public profile payload.
    const publicSelect = fields.slice(
      fields.indexOf("PUBLIC_PROFILE_SELECT"),
      fields.indexOf("OWN_PROFILE_SELECT")
    );
    expect(publicSelect).not.toContain("blur_phone_on_cv");
  });

  it("no upload path hardcodes hidePhone anymore", () => {
    const card = readFileSync("src/components/ResumePdfCard.tsx", "utf8");
    expect(card).not.toContain("hidePhone: false");

    const upload = readFileSync("src/lib/uploadResumeFile.ts", "utf8");
    expect(upload).toContain("effectiveHidePhone");
    expect(upload).toContain("blurPhoneOnCv");

    for (const file of [
      "src/components/ResumeUploadBlock.tsx",
      "src/components/JobSeekerResumeSection.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      // The old bug: toggle was local state and reset on reload.
      expect(src).not.toContain("hidePhoneOnResume");
      expect(src).toContain("blurPhoneOnCv");
    }
  });
});
