import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  PROFILE_INTRO_VIDEO_GUIDANCE,
  UPLOAD_VIDEO_GUIDANCE,
  VIDEO_LANGUAGE_GUIDANCE,
} from "./uploadVideoGuidance";

const EXACT =
  "Speak in the language used where the job is. In Amsterdam, use Dutch or English.";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("video language guidance", () => {
  it("uses Muhammad's exact approved wording", () => {
    expect(VIDEO_LANGUAGE_GUIDANCE).toBe(EXACT);
  });

  it("appears exactly once in every Upload guidance kind", () => {
    expect(Object.keys(UPLOAD_VIDEO_GUIDANCE).sort()).toEqual([
      "community_employer",
      "community_job_seeker",
      "hiring",
      "open_to_work",
      "workplace",
    ]);
    for (const guidance of Object.values(UPLOAD_VIDEO_GUIDANCE)) {
      expect(guidance.tips.filter((tip) => tip === EXACT)).toHaveLength(1);
    }
  });

  it("appears exactly once in profile intro guidance", () => {
    expect(PROFILE_INTRO_VIDEO_GUIDANCE.tips.filter((tip) => tip === EXACT)).toHaveLength(1);
  });

  it("is wired into experience, onboarding and the shared recorder", () => {
    for (const path of [
      "../components/ExperienceDialog.tsx",
      "../pages/Onboarding.tsx",
      "../components/VideoRecorderDialog.tsx",
    ]) {
      const text = source(path);
      expect(text).toContain('import VideoLanguageGuidance from "@/components/VideoLanguageGuidance"');
      expect(text).toContain("<VideoLanguageGuidance");
    }
  });

  it("keeps Upload and intro surfaces on the shared guidance data", () => {
    expect(source("../pages/Upload.tsx")).toContain("getUploadVideoGuidance(kind)");
    expect(source("../pages/Profile.tsx")).toContain("PROFILE_INTRO_VIDEO_GUIDANCE.tips.map");
    expect(source("../components/EditProfileSheet.tsx")).toContain(
      "PROFILE_INTRO_VIDEO_GUIDANCE.tips.map",
    );
  });
});
