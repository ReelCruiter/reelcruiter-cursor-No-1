import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import JobSeekerResumeSection from "@/components/JobSeekerResumeSection";
import { useProfileStore } from "@/lib/profileStore";

/**
 * Candidate CV section (2026-12-21): the CV flow lives on the
 * profile and in Edit Profile only; the Upload page shows no CV
 * card. Other signed-in people read the public view with phone
 * and email hidden; only an employer the candidate applies to
 * sees them.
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
  default: ({ url, previewLabel }: { url: string; previewLabel?: string }) => (
    <button type="button" data-testid="pdf-actions" data-url={url}>
      {previewLabel}
    </button>
  ),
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

describe("JobSeekerResumeSection profile variant", () => {
  it("shows the Your CV card with Upload CV when no CV exists", () => {
    render(<JobSeekerResumeSection variant="profile" />);
    expect(screen.getByText("Your CV")).toBeInTheDocument();
    expect(
      screen.getByText("Others see your CV without phone and email."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Upload CV/ })).toBeInTheDocument();
    // The blur toggle and repeated hidden-details card are gone.
    expect(screen.queryByText("Blur phone number on CV")).not.toBeInTheDocument();
    expect(screen.queryByText("Your contact details stay hidden")).not.toBeInTheDocument();
    expect(screen.queryByText("Employer preview")).not.toBeInTheDocument();
  });

  it("offers Replace CV when a CV is already stored", () => {
    setResume("https://example.com/cv.pdf");
    render(<JobSeekerResumeSection variant="profile" />);
    expect(screen.getByRole("button", { name: /Replace CV/ })).toBeInTheDocument();
    expect(screen.getByText("Live on your profile")).toBeInTheDocument();
  });

  it("defaults to the candidate's full CV and toggles to the public view", () => {
    setResume("https://example.com/cv.pdf");
    render(<JobSeekerResumeSection variant="profile" />);

    expect(screen.getByRole("heading", { name: "Your CV" })).toBeInTheDocument();
    expect(
      screen.getByText("Others see your CV without phone and email."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Resume (PDF)")).not.toBeInTheDocument();
    expect(screen.queryByText("Your contact details stay hidden")).not.toBeInTheDocument();

    const fullToggle = screen.getByRole("button", { name: "My full CV" });
    const publicToggle = screen.getByRole("button", { name: "Public view" });
    expect(fullToggle).toHaveAttribute("aria-pressed", "true");
    expect(publicToggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("pdf-actions")).toHaveAttribute(
      "data-url",
      "https://example.com/cv.pdf",
    );
    expect(screen.getByRole("button", { name: "Preview my full CV" })).toBeInTheDocument();
    expect(
      screen.getByText("This is your full CV with contact details. Only an employer you apply to sees it like this."),
    ).toBeInTheDocument();

    // Narrow-width safety: sibling buttons shrink and wrap too.
    for (const name of ["Replace CV", "Remove CV"]) {
      const sibling = screen.getByRole("button", { name });
      expect(sibling.className).toContain("min-w-0");
      expect(sibling.className).toContain("whitespace-normal");
      expect(sibling.className).toContain("min-h-11");
    }

    fireEvent.click(publicToggle);
    expect(publicToggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("pdf-actions")).toHaveAttribute(
      "data-url",
      "user-1/resume-blurred-1.pdf",
    );
    expect(screen.getByRole("button", { name: "Preview public view" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Others see your CV without phone and email. Only an employer you apply to sees your full CV with contact details.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(fullToggle);
    expect(screen.getByTestId("pdf-actions")).toHaveAttribute(
      "data-url",
      "https://example.com/cv.pdf",
    );
    expect(screen.getByRole("button", { name: "Preview my full CV" })).toBeInTheDocument();
    expect(
      screen.getByText("This is your full CV with contact details. Only an employer you apply to sees it like this."),
    ).toBeInTheDocument();
  });

  it("uses the Your CV heading in the edit variant too", () => {
    setResume("https://example.com/cv.pdf");
    render(<JobSeekerResumeSection variant="edit" />);
    expect(screen.getByText("Your CV")).toBeInTheDocument();
    expect(screen.queryByText("Resume (PDF)")).not.toBeInTheDocument();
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

    fireEvent.click(screen.getByRole("button", { name: "Public view" }));
    expect(
      (await screen.findAllByText(/Replace the PDF to enable the preview/)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByTestId("pdf-actions")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preview unavailable" })).toBeDisabled();
  });
});
