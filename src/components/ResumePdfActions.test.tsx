import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ResumePdfActions from "@/components/ResumePdfActions";

/**
 * Narrow-width safety (2026-12-21): the prominent preview button
 * clipped its icon and label at card edges because the shared
 * Button forces whitespace-nowrap and the grid cell could not
 * shrink. The prominent buttons must be able to shrink and wrap.
 */

vi.mock("@/components/ResumePdfViewer", () => ({
  default: () => <div data-testid="pdf-viewer" />,
}));

vi.mock("@/lib/resumeContact", () => ({
  loadResumeText: vi.fn(async () => "Lotte Jansen\nFloor Supervisor"),
}));

vi.mock("@/lib/resumePreview", () => ({
  downloadResumePdf: vi.fn(async () => undefined),
  loadResumeImagePreviewSrc: vi.fn(async (u: string) => u),
}));

describe("ResumePdfActions prominent layout", () => {
  it("preview button can shrink and wrap instead of clipping", () => {
    render(
      <ResumePdfActions
        url="https://example.com/cv.pdf"
        layout="prominent"
        previewOnly
        previewLabel="Preview my full CV"
      />,
    );
    const button = screen.getByRole("button", { name: "Preview my full CV" });
    expect(button.className).toContain("min-w-0");
    expect(button.className).toContain("whitespace-normal");
    expect(button.className).toContain("min-h-11");
    expect(button.className).not.toContain("whitespace-nowrap");
    const label = screen.getByText("Preview my full CV");
    expect(label.className).toContain("min-w-0");
  });

  it("download button can shrink and wrap too", () => {
    render(<ResumePdfActions url="https://example.com/cv.pdf" layout="prominent" />);
    const button = screen.getByRole("button", { name: "Download" });
    expect(button.className).toContain("min-w-0");
    expect(button.className).toContain("whitespace-normal");
    expect(button.className).toContain("min-h-11");
  });
});

describe("ResumePdfActions text preview (audit 2026-12-25)", () => {
  it("DOCX preview renders extracted text instead of pdf.js", async () => {
    render(
      <ResumePdfActions
        url="user1/resume-123__cv.docx"
        fileName="cv.docx"
        layout="prominent"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Preview CV now/ }));
    expect(await screen.findByText(/Floor Supervisor/)).toBeTruthy();
    expect(screen.queryByTestId("pdf-viewer")).toBeNull();
  });
});
