import { describe, expect, it } from "vitest";
import {
  candidateApplyState,
  selectHasApplied,
  withApplicationStatus,
  withApplied,
} from "./appliedJobs";

describe("candidateApplyState (Step 3.3b)", () => {
  it("no application shows Apply Now and asks to apply", () => {
    expect(candidateApplyState(null)).toEqual({
      kind: "none",
      buttonLabel: "Apply Now",
      action: "apply",
    });
    expect(candidateApplyState(undefined).kind).toBe("none");
  });

  it("active applications show Applied and offer withdraw", () => {
    for (const status of ["new", "viewed", "shortlisted"] as const) {
      expect(candidateApplyState(status)).toEqual({
        kind: "active",
        buttonLabel: "Applied",
        action: "withdraw",
      });
    }
  });

  it("a rejected application shows Not selected with Apply again, never Applied", () => {
    const state = candidateApplyState("rejected");
    expect(state.kind).toBe("rejected");
    expect(state.buttonLabel).toBe("Not selected · Apply again");
    expect(state.buttonLabel).not.toBe("Applied");
    expect(state.action).toBe("reapply");
  });
});

describe("withApplicationStatus", () => {
  it("sets and removes statuses without mutating the original", () => {
    const before = { "job-1": "rejected" as const };
    const after = withApplicationStatus(before, "job-1", "new");
    expect(after).toEqual({ "job-1": "new" });
    expect(before).toEqual({ "job-1": "rejected" });
    expect(withApplicationStatus(after, "job-1", null)).toEqual({});
  });

  it("re-apply flow: rejected → new keeps the job in the applied set", () => {
    let statuses = withApplicationStatus({}, "job-1", "rejected");
    expect(candidateApplyState(statuses["job-1"]).action).toBe("reapply");
    statuses = withApplicationStatus(statuses, "job-1", "new");
    expect(candidateApplyState(statuses["job-1"])).toEqual({
      kind: "active",
      buttonLabel: "Applied",
      action: "withdraw",
    });
  });
});

describe("withApplied / selectHasApplied (Step 3.1, unchanged)", () => {
  it("adds and removes without mutating the original set", () => {
    const before = new Set<string>(["job-1"]);
    const after = withApplied(before, "job-2", true);
    expect(selectHasApplied({ appliedIds: after }, "job-2")).toBe(true);
    expect(selectHasApplied({ appliedIds: before }, "job-2")).toBe(false);
    expect(selectHasApplied({ appliedIds: withApplied(after, "job-1", false) }, "job-1")).toBe(false);
  });
});
