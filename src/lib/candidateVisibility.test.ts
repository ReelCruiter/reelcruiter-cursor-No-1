import { describe, expect, it, vi } from "vitest";

// profileFields/resumePreview import the Supabase client, which requires
// env vars at module load. These tests exercise pure logic only.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }) },
    rpc: async () => ({ data: null, error: null }),
    from: () => ({}),
    storage: { from: () => ({}) },
  },
}));
import {
  PUBLIC_PROFILE_SELECT,
  OWN_PROFILE_SELECT,
  hasActiveApplication,
} from "@/lib/profileFields";
import {
  getSignedResumeUrlIfAllowed,
  resumeStoragePath,
  RESUME_SIGNED_TTL_SECONDS,
} from "@/lib/resumePreview";

describe("Step 1.2 public profile select", () => {
  it("never carries the CV reference or contact fields", () => {
    const fields = PUBLIC_PROFILE_SELECT.split(",").map((f) => f.trim());
    expect(fields).not.toContain("resume_url");
    for (const banned of ["phone", "email", "date_of_birth", "dob", "birthdate"]) {
      expect(fields.some((f) => f.includes(banned))).toBe(false);
    }
  });

  it("still carries the public profile fields employers may see", () => {
    const fields = PUBLIC_PROFILE_SELECT.split(",").map((f) => f.trim());
    for (const ok of ["full_name", "bio", "location", "intro_video_url"]) {
      expect(fields).toContain(ok);
    }
    // WhatsApp is signed-in only via get_company_whatsapp RPC: it is
    // not on public_profiles and must not be in the public select.
    expect(fields).not.toContain("company_whatsapp");
  });

  it("own-profile select still includes resume_url and company_whatsapp", () => {
    const fields = OWN_PROFILE_SELECT.split(",").map((f) => f.trim());
    expect(fields).toContain("resume_url");
    expect(fields).toContain("company_whatsapp");
  });
});

describe("Step 1.2 active-application access rule", () => {
  it("grants access while an application is active", () => {
    expect(hasActiveApplication(["new"])).toBe(true);
    expect(hasActiveApplication(["viewed"])).toBe(true);
    expect(hasActiveApplication(["shortlisted"])).toBe(true);
    expect(hasActiveApplication(["rejected", "new"])).toBe(true);
  });

  it("denies access with no application or only rejected ones", () => {
    expect(hasActiveApplication([])).toBe(false);
    expect(hasActiveApplication(["rejected"])).toBe(false);
    expect(hasActiveApplication([null, undefined])).toBe(false);
  });
});

describe("Step 1.2 signed CV URLs", () => {
  it("refuses to sign when access is locked, without calling storage", async () => {
    const signer = vi.fn(async () => "https://example.test/signed");
    const url = await getSignedResumeUrlIfAllowed("user-1/resume-1.pdf", false, signer);
    expect(url).toBeNull();
    expect(signer).not.toHaveBeenCalled();
  });

  it("signs with a 5-minute TTL when access is allowed", async () => {
    const signer = vi.fn(async () => "https://example.test/signed");
    const url = await getSignedResumeUrlIfAllowed("user-1/resume-1.pdf", true, signer);
    expect(url).toBe("https://example.test/signed");
    expect(signer).toHaveBeenCalledWith("user-1/resume-1.pdf", RESUME_SIGNED_TTL_SECONDS);
    expect(RESUME_SIGNED_TTL_SECONDS).toBe(300);
  });

  it("resolves legacy public URLs and bare paths to the storage path", () => {
    expect(resumeStoragePath("user-1/resume-1.pdf")).toBe("user-1/resume-1.pdf");
    expect(
      resumeStoragePath(
        "https://x.supabase.co/storage/v1/object/public/resumes/user-1/resume-1.pdf"
      )
    ).toBe("user-1/resume-1.pdf");
    expect(
      resumeStoragePath(
        "https://x.supabase.co/storage/v1/object/sign/resumes/user-1/resume-1.pdf?token=abc"
      )
    ).toBe("user-1/resume-1.pdf");
  });

  it("refuses non-resume references", () => {
    expect(resumeStoragePath("data:application/pdf;base64,AAAA")).toBeNull();
    expect(
      resumeStoragePath("https://x.supabase.co/storage/v1/object/public/post-videos/u/v.mp4")
    ).toBeNull();
    expect(resumeStoragePath("")).toBeNull();
  });
});
