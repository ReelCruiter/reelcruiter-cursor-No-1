import { describe, expect, it, vi } from "vitest";

// employerUsage imports the Supabase client, which needs env vars at
// module load. These tests exercise the pure helpers only, plus the
// guarantee that recording never throws.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: null, error: null }),
  },
}));

import {
  EMPLOYER_USAGE_KINDS,
  recordEmployerUsage,
  usageMonthKey,
} from "@/lib/employerUsage";

describe("employerUsage (Step 4.3)", () => {
  it("buckets usage by UTC month", () => {
    expect(usageMonthKey(new Date("2026-12-19T17:00:00Z"))).toBe("2026-12");
    expect(usageMonthKey(new Date("2027-01-01T00:30:00Z"))).toBe("2027-01");
    expect(usageMonthKey(new Date("2026-02-28T23:59:00Z"))).toBe("2026-02");
  });

  it("tracks exactly the three planned counters", () => {
    expect([...EMPLOYER_USAGE_KINDS].sort()).toEqual(
      ["contact_unlocks", "jobs_posted", "outreach_sent"].sort()
    );
  });

  it("recording never throws, whatever happens", () => {
    for (const kind of EMPLOYER_USAGE_KINDS) {
      expect(() => recordEmployerUsage(kind)).not.toThrow();
    }
  });
});
