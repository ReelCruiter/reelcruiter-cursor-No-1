import { describe, expect, it, vi } from "vitest";

// profileFields.ts imports the Supabase client, which requires
// env vars; these tests cover the pure access-status logic.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import {
  ACTIVE_APPLICATION_STATUSES,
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
