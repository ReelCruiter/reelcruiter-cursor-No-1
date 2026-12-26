import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// profileFields.ts imports the Supabase client, which requires
// env vars; these tests cover the pure access-status logic.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "viewer-1" } } }) },
    rpc: async () => ({ data: null, error: { message: "rpc down" } }),
    from: () => {
      throw new Error("direct profiles read must not happen");
    },
  },
}));
import {
  ACTIVE_APPLICATION_STATUSES,
  fetchCandidateCvView,
  hasActiveApplication,
  isActiveApplicationStatus,
} from "./profileFields";

describe("active application statuses (CV access gate)", () => {
  it("new, viewed and shortlisted keep access open", () => {
    for (const status of ["new", "viewed", "shortlisted"]) {
      expect(isActiveApplicationStatus(status)).toBe(true);
    }
  });

  it("withdrawn ends access exactly like rejected", () => {
    expect(isActiveApplicationStatus("withdrawn")).toBe(false);
    expect(isActiveApplicationStatus("rejected")).toBe(false);
    expect(isActiveApplicationStatus("WITHDRAWN")).toBe(false);
    expect([...ACTIVE_APPLICATION_STATUSES]).not.toContain("withdrawn");
  });

  it("missing or unknown statuses never open access", () => {
    expect(isActiveApplicationStatus(null)).toBe(false);
    expect(isActiveApplicationStatus(undefined)).toBe(false);
    expect(isActiveApplicationStatus("")).toBe(false);
    expect(isActiveApplicationStatus("hired")).toBe(false);
  });

  it("hasActiveApplication needs at least one active row", () => {
    expect(hasActiveApplication(["withdrawn", "rejected"])).toBe(false);
    expect(hasActiveApplication(["withdrawn", "shortlisted"])).toBe(true);
    expect(hasActiveApplication([])).toBe(false);
  });
});

describe("CV access fails closed (no direct resume_url fallback)", () => {
  it("RPC error means locked, never a direct profiles read", async () => {
    await expect(fetchCandidateCvView("candidate-1")).resolves.toEqual({
      kind: "locked",
    });
  });

  it("fetchCandidateResumeRef is gone", () => {
    const src = readFileSync("src/lib/profileFields.ts", "utf8");
    expect(src).not.toContain("fetchCandidateResumeRef");
    expect(src).not.toContain('.select("resume_url")');
  });
});
