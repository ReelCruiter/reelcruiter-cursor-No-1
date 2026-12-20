import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } },
}));
import { formatJobTypeLabels, parseJobTypesFromDb } from "./posts";

describe("job type labels", () => {
  it("never repeats a job type label", () => {
    expect(formatJobTypeLabels("full-time,full-time")).toBe("Full time");
    expect(parseJobTypesFromDb("full-time, full-time, part-time")).toEqual([
      "full-time",
      "part-time",
    ]);
  });

  it("formats distinct types once each", () => {
    expect(formatJobTypeLabels("full-time,part-time")).toBe("Full time, Part time");
    expect(formatJobTypeLabels(null)).toBe("");
  });
});
