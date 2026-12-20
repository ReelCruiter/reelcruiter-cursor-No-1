import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import JobSeekerResumeSection from "@/components/JobSeekerResumeSection";
import { useProfileStore } from "@/lib/profileStore";

/**
 * Upload-page CV card (2026-12-20): seekers look for CV
 * upload under Upload, so the same CV flow lives there with
 * clear wording. Employers read a preview with contact details
 * hidden; the full CV opens when the candidate applies.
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
  ensureBlurredCvCopy: vi.fn(async () => "already_exists"),
}));

vi.mock("@/components/ResumePdfActions", () => ({
  default: ({ url }: { url: string }) => <div data-testid="pdf-actions" data-url={url} />,
}));

function setResume(resumeUrl: string) {
  useProfileStore.setState((s) => ({
    profile: {
      ...s.profile,
      resumeUrl,
      resumeBlurredUrl: resumeUrl ? "user-1/resume-blurred-1.pdf" : "",
      resumeName: resumeUrl ? "cv.pdf" : "",
    },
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
      screen.getByText(
        "Signed-in employers can read your CV with your phone and email hidden. When you apply, they see the full CV.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Upload your CV/ })).toBeInTheDocument();
    // The blur toggle is gone: hiding contact details is automatic.
    expect(screen.queryByText("Blur phone number on CV")).not.toBeInTheDocument();
    expect(screen.getByText("Your contact details stay hidden")).toBeInTheDocument();
  });

  it("offers Update your CV when a CV is already stored", () => {
    setResume("https://example.com/cv.pdf");
    render(<JobSeekerResumeSection variant="upload" />);
    expect(screen.getByRole("button", { name: /Update your CV/ })).toBeInTheDocument();
    expect(screen.getByText("Live on your profile")).toBeInTheDocument();
  });

  it("defaults to the candidate's full CV and toggles to the employer preview", () => {
    setResume("https://example.com/cv.pdf");
    render(<JobSeekerResumeSection variant="profile" />);

    const fullToggle = screen.getByRole("button", { name: "My full CV" });
    const employerToggle = screen.getByRole("button", { name: "Employer preview" });
    expect(fullToggle).toHaveAttribute("aria-pressed", "true");
    expect(employerToggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("pdf-actions")).toHaveAttribute(
      "data-url",
      "https://example.com/cv.pdf",
    );

    fireEvent.click(employerToggle);
    expect(employerToggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("pdf-actions")).toHaveAttribute(
      "data-url",
      "user-1/resume-blurred-1.pdf",
    );
    expect(
      screen.getByText(
        "This is how an employer sees your CV before you apply. Your phone number and email are hidden. After you apply, they see your full CV.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(fullToggle);
    expect(screen.getByTestId("pdf-actions")).toHaveAttribute(
      "data-url",
      "https://example.com/cv.pdf",
    );
  });

  it("explains the missing preview copy instead of showing the full CV as the preview", async () => {
    const { ensureBlurredCvCopy } = await import("@/lib/uploadResumeFile");
    vi.mocked(ensureBlurredCvCopy).mockResolvedValue("needs_reupload");
    useProfileStore.setState((s) => ({
      profile: {
        ...s.profile,
        resumeUrl: "https://example.com/cv.pdf",
        resumeBlurredUrl: "",
        resumeName: "cv.pdf",
      },
    }));
    render(<JobSeekerResumeSection variant="profile" />);

    fireEvent.click(screen.getByRole("button", { name: "Employer preview" }));
    expect(
      (await screen.findAllByText(/Replace the PDF to enable the preview/)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByTestId("pdf-actions")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preview unavailable" })).toBeDisabled();
  });
});
