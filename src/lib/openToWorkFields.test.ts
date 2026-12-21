import { describe, expect, it } from "vitest";
import { OPEN_TO_WORK_INITIAL, SALARY_CURRENCIES } from "./openToWorkFields";
import { CURRENCY_CODES } from "./currencies";

describe("Open to Work salary currency default", () => {
  it("defaults to euro for new posts", () => {
    expect(OPEN_TO_WORK_INITIAL.salaryCurrency).toBe("EUR");
  });

  it("offers the full shared currency list, euro first", () => {
    expect(SALARY_CURRENCIES).toEqual(CURRENCY_CODES);
    expect(SALARY_CURRENCIES[0]).toBe("EUR");
    expect(SALARY_CURRENCIES).toContain("USD");
    expect(SALARY_CURRENCIES).toContain("PKR");
    expect(SALARY_CURRENCIES).toContain("MXN");
  });
});
