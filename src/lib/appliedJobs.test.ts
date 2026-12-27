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

  it("active applications show their real status and offer withdraw", () => {
    expect(candidateApplyState("new")).toEqual({
      kind: "active",
      buttonLabel: "Applied · Withdraw",
      action: "withdraw",
    });
    expect(candidateApplyState("viewed").buttonLabel).toBe("Viewed · Withdraw");
    // Alert says shortlisted, so the button must say Shortlisted too.
    expect(candidateApplyState("shortlisted")).toEqual({
      kind: "active",
      buttonLabel: "Shortlisted · Withdraw",
      action: "withdraw",
    });
  });

  it("a rejected application shows Not selected with Apply again, never Applied", () => {
    const state = candidateApplyState("rejected");
    expect(state.kind).toBe("rejected");
    expect(state.buttonLabel).toBe("Not selected · Apply again");
    expect(state.buttonLabel).not.toBe("Applied · Withdraw");
    expect(state.action).toBe("reapply");
  });

  it("a withdrawn application shows Withdrawn with Apply again, never Applied", () => {
    const state = candidateApplyState("withdrawn");
    expect(state.kind).toBe("withdrawn");
    expect(state.buttonLabel).toBe("You withdrew · Apply again");
    expect(state.buttonLabel).not.toBe("Applied · Withdraw");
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
      buttonLabel: "Applied · Withdraw",
      action: "withdraw",
    });
  });

  it("withdraw flow: active → withdrawn → new, the row is never dropped", () => {
    let statuses = withApplicationStatus({}, "job-1", "shortlisted");
    expect(candidateApplyState(statuses["job-1"]).action).toBe("withdraw");
    statuses = withApplicationStatus(statuses, "job-1", "withdrawn");
    expect(candidateApplyState(statuses["job-1"])).toEqual({
      kind: "withdrawn",
      buttonLabel: "You withdrew · Apply again",
      action: "reapply",
    });
    statuses = withApplicationStatus(statuses, "job-1", "new");
    expect(candidateApplyState(statuses["job-1"]).kind).toBe("active");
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
