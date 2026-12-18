import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn(async () => ({ error: null })),
        download: vi.fn(async () => ({ data: null, error: { message: "not found" } })),
      })),
    },
  },
}));

import {
  cacheResumeText,
  loadCachedResumeText,
  resolveResumeText,
  resumeTextSidecarPath,
  type ResumeTextDeps,
} from "@/lib/resumeTextCache";

const LONG_TEXT =
  "Jane Smith. Barista at Cafe Central 2021-2024. Prepared espresso drinks, served customers and trained new staff members.";

const deps = (overrides: Partial<ResumeTextDeps>): ResumeTextDeps => ({
  loadCached: () => "",
  downloadSidecar: async () => "",
  extractFromStoredPdf: async () => "",
  ...overrides,
});

describe("Step 1.1 stored CV text lookup", () => {
  it("stores the text sidecar under the user's own storage folder", () => {
    expect(resumeTextSidecarPath("user-123")).toBe("user-123/resume-text.txt");
  });

  it("round-trips the session cache per user", () => {
    cacheResumeText("user-123", LONG_TEXT);
    expect(loadCachedResumeText("user-123")).toBe(LONG_TEXT);
    expect(loadCachedResumeText("someone-else")).toBe("");
  });

  it("prefers the upload-time cached text over re-extracting the stored PDF", async () => {
    const extract = vi.fn(async () => "extracted text that should not be used here at all");
    const result = await resolveResumeText(
      { userId: "user-123", resumeUrl: "https://example.test/resumes/user-123/resume-1.pdf", cachedText: LONG_TEXT },
      deps({ extractFromStoredPdf: extract })
    );
    expect(result).toEqual({ text: LONG_TEXT, source: "cache" });
    expect(extract).not.toHaveBeenCalled();
  });

  it("uses the storage sidecar when the session cache is gone", async () => {
    const result = await resolveResumeText(
      { userId: "user-123", resumeUrl: "https://example.test/resumes/user-123/resume-1.pdf" },
      deps({ downloadSidecar: async () => LONG_TEXT })
    );
    expect(result).toEqual({ text: LONG_TEXT, source: "sidecar" });
  });

  it("falls back to extracting the stored PDF via the profile's stored reference", async () => {
    const extract = vi.fn(async () => LONG_TEXT);
    const result = await resolveResumeText(
      { userId: "user-123", resumeUrl: "https://example.test/resumes/user-123/resume-1.pdf" },
      deps({ extractFromStoredPdf: extract })
    );
    expect(result).toEqual({ text: LONG_TEXT, source: "pdf" });
    expect(extract).toHaveBeenCalledWith("https://example.test/resumes/user-123/resume-1.pdf");
  });

  it("reports none when the stored PDF is the image-only blurred copy and no text was saved", async () => {
    const result = await resolveResumeText(
      { userId: "user-123", resumeUrl: "https://example.test/resumes/user-123/resume-1.pdf" },
      deps({ extractFromStoredPdf: async () => "  " })
    );
    expect(result).toEqual({ text: "", source: "none" });
  });
});
