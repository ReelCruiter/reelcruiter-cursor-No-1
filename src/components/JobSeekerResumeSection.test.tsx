import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import JobSeekerResumeSection from "@/components/JobSeekerResumeSection";
import { useProfileStore } from "@/lib/profileStore";

/**
 * Upload-page CV card (2026-12-20): seekers look for CV
 * upload under Upload, so the same CV flow lives there with
 * clear wording. Employers see the CV only after applying.
 */

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => undefined } },
      }),
      getSession: async () => ({ data: { session: null } }),
      getUser: async () => ({ data: { user: null } }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    }),
    storage: { from: () => ({}) },
  },
}));

vi.mock("@/lib/uploadResumeFile", () => ({
  uploadResumeFile: vi.fn(async () => ({ ok: true })),
  reprocessStoredCvBlur: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/components/ResumePdfActions", () => ({
  default: () => <div>pdf actions</div>,
}));

function setResume(resumeUrl: string) {
  useProfileStore.setState((s) => ({
    profile: { ...s.profile, resumeUrl, resumeName: resumeUrl ? "cv.pdf" : "" },
  }));
}

beforeEach(() => {
  setResume("");
});

describe("JobSeekerResumeSection upload variant", () => {
  it("shows the Your CV card with Upload your CV when no CV exists", () => {
    render(<JobSeekerResumeSection variant="upload" />);
    expect(screen.getByText("Your CV")).toBeInTheDocument();
    expect(
      screen.getByText("Employers see your CV only after you apply. Add or update it here."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Upload your CV/ })).toBeInTheDocument();
    expect(screen.getByText("Blur phone number on CV")).toBeInTheDocument();
  });

  it("offers Update your CV when a CV is already stored", () => {
    setResume("https://example.com/cv.pdf");
    render(<JobSeekerResumeSection variant="upload" />);
    expect(screen.getByRole("button", { name: /Update your CV/ })).toBeInTheDocument();
    expect(screen.getByText("Live on your profile")).toBeInTheDocument();
  });
});
