import { describe, expect, it } from "vitest";
import { buildProfilePatchFromResume } from "@/lib/applyResumeToProfile";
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

describe("buildProfilePatchFromResume location", () => {
  it("updates city and country from CV even when profile already has location", () => {
    const patch = buildProfilePatchFromResume(baseProfile(), {
      city: "Zaandam",
      country: "Netherlands",
      skills: [],
      experiences: [],
    });

    expect(patch.city).toBe("Zaandam");
    expect(patch.country).toBe("Netherlands");
  });
});

import { bioReviewSuggestion } from "@/lib/applyResumeToProfile";

describe("Step 1.1 bio protection", () => {
  const aiBio = "I'm a hospitality professional with five years of guest service experience.";

  it("never overwrites a hand-edited bio on CV upload", () => {
    const profile = { ...baseProfile(), bio: "My own words about myself.", bioUserEdited: true };
    const patch = buildProfilePatchFromResume(profile, { skills: [], experiences: [] }, {
      aiBio,
      replaceBioOnUpload: true,
    });
    expect(patch.bio).toBeUndefined();
  });

  it("asks for review when a hand-edited bio would change", () => {
    const profile = { ...baseProfile(), bio: "My own words about myself.", bioUserEdited: true };
    expect(bioReviewSuggestion(profile, { skills: [], experiences: [] }, aiBio)).toBe(aiBio);
  });

  it("does not ask when the suggestion matches the current bio", () => {
    const profile = { ...baseProfile(), bio: aiBio, bioUserEdited: true };
    expect(bioReviewSuggestion(profile, { skills: [], experiences: [] }, aiBio)).toBeNull();
  });

  it("updates an untouched AI bio without review and keeps the flag off", () => {
    const profile = { ...baseProfile(), bio: "Old AI bio text here.", bioUserEdited: false };
    const patch = buildProfilePatchFromResume(profile, { skills: [], experiences: [] }, {
      aiBio,
      replaceBioOnUpload: true,
    });
    expect(patch.bio).toBe(aiBio);
    expect(patch.bioUserEdited).toBe(false);
    expect(bioReviewSuggestion(profile, { skills: [], experiences: [] }, aiBio)).toBeNull();
  });

  it("does not fill a hand-edited bio from the CV summary text either", () => {
    const profile = { ...baseProfile(), bio: "Short.", bioUserEdited: true };
    const patch = buildProfilePatchFromResume(profile, {
      skills: [],
      experiences: [],
      bio: "A much longer summary taken from the CV itself, with plenty of detail about experience.",
    });
    expect(patch.bio).toBeUndefined();
  });
});
