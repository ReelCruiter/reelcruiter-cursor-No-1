import { describe, expect, it } from "vitest";
import {
  applyConfirmation,
  reapplyConfirmation,
  rejectConfirmation,
  requiresConfirmation,
  withdrawConfirmation,
} from "./confirmActions";

describe("requiresConfirmation (Step 3.3 gating)", () => {
  it("apply, withdraw and reject ask first", () => {
    expect(requiresConfirmation("apply")).toBe(true);
    expect(requiresConfirmation("withdraw")).toBe(true);
    expect(requiresConfirmation("reject")).toBe(true);
  });
  it("applying again after a rejection asks first too (Step 3.3b)", () => {
    expect(requiresConfirmation("reapply")).toBe(true);
  });
  it("shortlist and reviewed stay one-tap (positive/reversible)", () => {
    expect(requiresConfirmation("shortlist")).toBe(false);
    expect(requiresConfirmation("reviewed")).toBe(false);
  });
});

describe("applyConfirmation copy", () => {
  it("names the job and company", () => {
    const copy = applyConfirmation({
      jobTitle: "Barista",
      companyName: "Cafe Central",
    });
    expect(copy.title).toBe("Apply to Barista at Cafe Central?");
    expect(copy.confirmLabel).toBe("Apply");
    expect(copy.cancelLabel).toBe("Cancel");
    expect(copy.destructive).toBe(false);
    expect(copy.description).toContain("CV");
  });
  it("falls back gracefully without a company or job", () => {
    expect(applyConfirmation({ jobTitle: "Barista" }).title).toBe(
      "Apply to Barista?",
    );
    expect(applyConfirmation({}).title).toBe("Apply to this job?");
    expect(
      applyConfirmation({ jobTitle: "  ", companyName: "" }).title,
    ).toBe("Apply to this job?");
  });
});

describe("reapplyConfirmation copy (Step 3.3b)", () => {
  it("names the job and company and explains the fresh application", () => {
    const copy = reapplyConfirmation({
      jobTitle: "Kitchen Assistant",
      companyName: "TEST QA Bistro",
    });
    expect(copy.title).toBe("Apply again to Kitchen Assistant at TEST QA Bistro?");
    expect(copy.description).toContain("not selected");
    expect(copy.description).toContain("fresh application");
    expect(copy.confirmLabel).toBe("Apply again");
    expect(copy.cancelLabel).toBe("Cancel");
    expect(copy.destructive).toBe(false);
  });
  it("falls back gracefully without a company or job", () => {
    expect(reapplyConfirmation({ jobTitle: "Barista" }).title).toBe(
      "Apply again to Barista?",
    );
    expect(reapplyConfirmation({}).title).toBe("Apply again to this job?");
  });
  it("after a withdrawal, says the candidate withdrew, not that they were not selected", () => {
    const copy = reapplyConfirmation({
      jobTitle: "Barista",
      previousStatus: "withdrawn",
    });
    expect(copy.description).toContain("You withdrew your previous application.");
    expect(copy.description).not.toContain("not selected");
    expect(copy.description).toContain("fresh application");
    expect(copy.description).not.toMatch(/[—–]/);
  });
});

describe("withdrawConfirmation copy", () => {
  it("warns only phone and email hide again", () => {
    const copy = withdrawConfirmation();
    expect(copy.title).toBe("Withdraw your application?");
    expect(copy.description).toContain("no longer see your phone and email");
    expect(copy.description).toContain("cannot choose you for this job");
    expect(copy.confirmLabel).toBe("Withdraw");
    expect(copy.cancelLabel).toBe("Keep application");
    expect(copy.destructive).toBe(true);
  });
});

describe("rejectConfirmation copy", () => {
  it("names the candidate and says they will see it", () => {
    const copy = rejectConfirmation({ candidateName: "Emma de Vries" });
    expect(copy.title).toBe("Do not select Emma de Vries?");
    expect(copy.description).toContain("did not select them");
    expect(copy.confirmLabel).toBe("Not selected");
    expect(copy.cancelLabel).toBe("Cancel");
    expect(copy.destructive).toBe(true);
  });
  it("falls back without a name", () => {
    expect(rejectConfirmation({}).title).toBe("Do not select this applicant?");
    expect(rejectConfirmation({ candidateName: " " }).title).toBe(
      "Do not select this applicant?",
    );
  });
});
