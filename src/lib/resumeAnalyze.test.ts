import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));
import {
  isGarbledBio,
  parseResumeText,
  repairFragmentedLine,
} from "@/lib/resumeParse";
import { inferSkillsFromResume } from "@/lib/resumeSkillInference";
import { buildProfilePatchFromResume, shouldApplyAiBio } from "@/lib/applyResumeToProfile";
import type { ProfileData } from "@/lib/profileStore";

const baseProfile = (): ProfileData => ({
  name: "Jane Doe",
  bio: "",
  bioUserEdited: false,
  city: "London",
  country: "United Kingdom",
  companyCity: "",
  companyCountry: "",
  avatarUrl: "",
  companyName: "",
  companyDescription: "",
  companyWebsite: "",
  companyIndustry: "",
  companySize: "",
  companyLogoUrl: "",
  companyLinkedin: "",
  companyTwitter: "",
  companyInstagram: "",
  companyFacebook: "",
  companyTiktok: "",
  companyYoutube: "",
  companyWhatsapp: "",
  introVideoUrl: "",
  resumeUrl: "",
  resumeName: "",
  skills: [],
  education: [],
  certificates: [],
});

describe("repairFragmentedLine", () => {
  it("joins spaced-out PDF characters", () => {
    const line = "M d M o n i r H o s s a i n";
    expect(repairFragmentedLine(line)).toBe("Md Monir Hossain");
  });
});

describe("isGarbledBio", () => {
  it("flags contact-heavy header text", () => {
    expect(
      isGarbledBio(
        "Md Monir Hossain monirrazib13430@gmail.com Mobile: +48787997863 WORK HISTORY SKILLS"
      )
    ).toBe(true);
  });
});

describe("parseResumeText bio", () => {
  it("does not use the CV header as About when no summary section exists", () => {
    const text = [
      "Md Monir Hossain",
      "monirrazib13430@gmail.com",
      "Oliwkowa 22, Lublin, Poland",
      "Mobile: +48787997863",
      "WORK HISTORY",
      "Restaurant Manager",
      "Food Place | 2020 - Present",
    ].join("\n");

    const parsed = parseResumeText(text);
    expect(parsed.bio).toBeUndefined();
  });
});

describe("inferSkillsFromResume", () => {
  it("infers hospitality skills from work history", () => {
    const parsed = parseResumeText(
      [
        "Jane Smith",
        "Experience",
        "Restaurant Manager",
        "Bistro Central | 2018 - Present",
      ].join("\n")
    );

    const skills = inferSkillsFromResume("", parsed);
    expect(skills).toContain("Customer Service");
    expect(skills).toContain("Team Management");
  });
});

describe("buildProfilePatchFromResume AI bio", () => {
  it("applies AI bio to an empty profile", () => {
    const patch = buildProfilePatchFromResume(baseProfile(), {
      skills: [],
      experiences: [],
    }, {
      aiBio:
        "I'm an experienced hospitality professional with a strong background in restaurant operations, team leadership, and guest service.",
    });

    expect(patch.bio).toContain("I'm an experienced");
  });

  it("replaces garbled existing bio", () => {
    const profile = {
      ...baseProfile(),
      bio: "M d M o n i r monirrazib13430@gmail.com WORK HISTORY SKILLS",
    };
    expect(shouldApplyAiBio(profile.bio, "I'm a polished professional with hands-on experience.")).toBe(true);
  });
});

import { resumeAiErrorMessage } from "@/lib/resumeAnalyze";

describe("Step 1.1 AI failure messaging", () => {
  it("never claims a template About was written when the bio was not filled", () => {
    for (const code of ["quota", "unconfigured", "rejected", "network", "unknown"] as const) {
      const msg = resumeAiErrorMessage(code, false);
      expect(msg).toBeTruthy();
      expect(msg).not.toContain("We wrote");
      expect(msg).toMatch(/About|summary/);
    }
  });

  it("says the CV's own summary was used when the bio was filled from the CV", () => {
    expect(resumeAiErrorMessage("quota", true)).toContain("summary from your CV");
  });
});
