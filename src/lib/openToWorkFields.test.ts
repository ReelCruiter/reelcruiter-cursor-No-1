import { describe, expect, it } from "vitest";
import { OPEN_TO_WORK_INITIAL, SALARY_CURRENCIES } from "./openToWorkFields";

describe("Open to Work salary currency default", () => {
  it("defaults to euro for new posts", () => {
    expect(OPEN_TO_WORK_INITIAL.salaryCurrency).toBe("€");
  });

  it("lists euro first but keeps other currencies selectable", () => {
    expect(SALARY_CURRENCIES[0]).toBe("€");
    expect(SALARY_CURRENCIES).toContain("$");
    expect(SALARY_CURRENCIES).toContain("£");
  });
});
