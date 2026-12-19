import { describe, it, expect, vi } from "vitest";

// applications.ts imports the Supabase client, which requires env vars;
// these tests cover pure status logic only, so stub the client out.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/authCache", () => ({ awaitCurrentUserId: async () => null }));

import {
  deriveJobStatus,
  isJobAcceptingApplications,
  jobListingStatus,
  JOB_STATUS_LABEL,
} from "./applications";

const NOW = new Date("2026-12-19T12:00:00");

describe("deriveJobStatus (Step 3.4 expiry)", () => {
  it("marks jobs past their 30 days as expired, not closed", () => {
    expect(deriveJobStatus({ created_at: "2026-11-01T09:00:00" }, NOW)).toBe("expired");
    expect(deriveJobStatus({ deadline: "2026-12-01" }, NOW)).toBe("expired");
    expect(deriveJobStatus({ expires_at: "2026-12-01T00:00:00.000Z" }, NOW)).toBe("expired");
  });

  it("keeps fresh jobs active", () => {
    expect(deriveJobStatus({ created_at: "2026-12-15T09:00:00" }, NOW)).toBe("active");
    expect(deriveJobStatus({ deadline: "2027-01-15" }, NOW)).toBe("active");
  });

  it("filled jobs stay closed even when also past expiry", () => {
    expect(
      deriveJobStatus({ is_public: false, created_at: "2026-11-01T09:00:00" }, NOW),
    ).toBe("closed");
  });

  it("paused jobs report paused while unexpired, expired after", () => {
    expect(
      deriveJobStatus({ hidden_from_feed: true, created_at: "2026-12-15T09:00:00" }, NOW),
    ).toBe("paused");
    expect(
      deriveJobStatus({ hidden_from_feed: true, created_at: "2026-11-01T09:00:00" }, NOW),
    ).toBe("expired");
  });

  it("expired jobs do not accept applications", () => {
    expect(isJobAcceptingApplications({ created_at: "2026-11-01T09:00:00" })).toBe(false);
    expect(jobListingStatus({ createdAtIso: "2026-11-01T09:00:00" })).toBe("expired");
    expect(JOB_STATUS_LABEL.expired).toBe("Expired");
  });
});
