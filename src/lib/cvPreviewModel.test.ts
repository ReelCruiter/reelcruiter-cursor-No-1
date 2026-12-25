import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

// profileFields imports the Supabase client, which requires env vars
// at module load. These tests exercise pure logic only.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }) },
    rpc: async () => ({ data: null, error: null }),
    from: () => ({}),
    storage: { from: () => ({}) },
  },
}));
import { applyCvEntitlement, cvViewFromAccessPayload } from "@/lib/profileFields";
import {
  findContactBoxesInLine,
  lineHasContactDetails,
} from "@/lib/resumePhoneRedact";

/**
 * CV preview model (Muhammad, 2026-12-20): signed-in viewers read the
 * CV with the contact line blurred; an employer with an active
 * application sees the full CV automatically; signed-out visitors see
 * no CV. The blur toggle is gone.
 */

describe("cvViewFromAccessPayload", () => {
  it("full access returns the original path", () => {
    expect(
      cvViewFromAccessPayload({ access: "full", path: "u1/resume-1.pdf" })
    ).toEqual({ kind: "full", ref: "u1/resume-1.pdf" });
  });

  it("blurred access returns the preview path", () => {
    expect(
      cvViewFromAccessPayload({ access: "blurred", path: "u1/resume-blurred-1.pdf" })
    ).toEqual({ kind: "blurred", ref: "u1/resume-blurred-1.pdf" });
  });

  it("locked and none never carry a path", () => {
    expect(cvViewFromAccessPayload({ access: "locked", path: null })).toEqual({
      kind: "locked",
    });
    expect(cvViewFromAccessPayload({ access: "none", path: null })).toEqual({
      kind: "none",
    });
  });

  it("full payload carries the blurred fallback path", () => {
    expect(
      cvViewFromAccessPayload({
        access: "full",
        path: "u1/resume-1.pdf",
        blurred_path: "u1/resume-blurred-1.pdf",
      })
    ).toEqual({
      kind: "full",
      ref: "u1/resume-1.pdf",
      blurredRef: "u1/resume-blurred-1.pdf",
    });
  });

  it("fails closed on malformed payloads", () => {
    expect(cvViewFromAccessPayload(null)).toEqual({ kind: "locked" });
    expect(cvViewFromAccessPayload({ access: "full", path: null })).toEqual({
      kind: "locked",
    });
    expect(cvViewFromAccessPayload({ access: "blurred" })).toEqual({
      kind: "locked",
    });
    expect(cvViewFromAccessPayload("full")).toEqual({ kind: "locked" });
  });
});

function line(text: string) {
  return {
    text,
    segments: [
      { str: text, x: 10, y: 20, width: 200, height: 12, charStart: 0, charEnd: text.length },
    ],
  };
}

describe("applyCvEntitlement (paid-era CV gate)", () => {
  const full = {
    kind: "full",
    ref: "u1/resume-1.pdf",
    blurredRef: "u1/resume-blurred-1.pdf",
  } as const;

  it("pilot era: entitled viewers keep the full CV after applying", () => {
    expect(applyCvEntitlement(full, true)).toEqual(full);
  });

  it("paid era: unentitled employers keep the blurred CV after applying", () => {
    expect(applyCvEntitlement(full, false)).toEqual({
      kind: "blurred",
      ref: "u1/resume-blurred-1.pdf",
    });
  });

  it("paid era without a preview copy fails closed to locked", () => {
    expect(applyCvEntitlement({ kind: "full", ref: "u1/resume-1.pdf" }, false)).toEqual({
      kind: "locked",
    });
  });

  it("non-full views pass through untouched", () => {
    expect(applyCvEntitlement({ kind: "blurred", ref: "b.pdf" }, false)).toEqual({
      kind: "blurred",
      ref: "b.pdf",
    });
    expect(applyCvEntitlement({ kind: "signin" }, false)).toEqual({ kind: "signin" });
  });
});

describe("contact line detection", () => {
  it("detects phone numbers and emails", () => {
    expect(lineHasContactDetails(line("Call me: +31 6 1234 5678"))).toBe(true);
    expect(lineHasContactDetails(line("sara@example.com"))).toBe(true);
    expect(lineHasContactDetails(line("Barista at Cafe Central, 2022 to 2025"))).toBe(false);
  });

  it("covers only phone and email, city stays visible", () => {
    const boxes = findContactBoxesInLine(
      line("Amsterdam | sara@example.com | +31 6 1234 5678")
    );
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    for (const box of boxes) expect(box.width).toBeLessThan(200);
  });

  it("leaves ordinary lines untouched", () => {
    expect(findContactBoxesInLine(line("Espresso, cash handling, training staff"))).toEqual([]);
  });
});

describe("preview model wiring", () => {
  it("the blur toggle and repeated hidden-details card are gone from both CV upload surfaces", () => {
    for (const file of [
      "src/components/JobSeekerResumeSection.tsx",
      "src/components/ResumeUploadBlock.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toContain("Blur phone number on CV");
      expect(src).not.toContain("onToggleBlur");
      expect(src).not.toContain("Your contact details stay hidden");
      expect(src).not.toContain("Employer preview");
    }
    const section = readFileSync("src/components/JobSeekerResumeSection.tsx", "utf8");
    expect(section).toContain("Public view");
    expect(section).toContain("cvPreviewButtonLabel(viewMode)");
  });

  it("uploads store the original plus a blurred preview copy", () => {
    const upload = readFileSync("src/lib/uploadResumeFile.ts", "utf8");
    expect(upload).toContain("blurContactDetailsInPdf");
    expect(upload).toContain("resumeBlurredUrl");
    const store = readFileSync("src/lib/profileStore.ts", "utf8");
    expect(store).toContain("resume-blurred-");
    expect(store).toContain("resume_blurred_url");
  });

  it("migration gates originals and opens previews to signed-in users", () => {
    const mig = readFileSync(
      "supabase/migrations/20261220200000_cv_preview_model.sql",
      "utf8"
    );
    expect(mig).toContain("resume_blurred_url");
    expect(mig).toContain("resume-blurred-%");
    expect(mig).toContain("candidate_cv_access");
    expect(mig).toContain("can_view_candidate_contact");
    expect(mig).toContain("TO authenticated");
  });

  it("profile page offers the invite and chat route before application", () => {
    const page = readFileSync("src/pages/UserProfile.tsx", "utf8");
    expect(page).toContain("fetchCandidateCvView");
    expect(page).toContain("Or message them directly here.");
    expect(page).toContain("Sign in to view this CV");
    expect(page).toContain("Preview copy: phone and email are hidden.");
  });
});
