import { describe, it, expect } from "vitest";
import { jobCategories, industries, filterCategories } from "./categories";

describe("shared industry/category list", () => {
  it("uses one list for industries and job categories", () => {
    expect(industries).toBe(jobCategories);
    expect(jobCategories).toContain("Hospitality");
    expect(jobCategories).toContain("Retail");
  });
});

describe("filterCategories", () => {
  it("returns the full list for an empty query", () => {
    expect(filterCategories("")).toEqual(jobCategories);
    expect(filterCategories("   ")).toEqual(jobCategories);
  });

  it("matches case-insensitively with prefix matches first", () => {
    const res = filterCategories("health");
    expect(res[0]).toBe("Healthcare");
    expect(filterCategories("HOSP")).toEqual(["Hospitality"]);
    expect(filterCategories("tech")).toContain("IT / Technology");
  });

  it("returns nothing for a query with no matches", () => {
    expect(filterCategories("zzzz")).toEqual([]);
  });

  it("keeps a legacy current value selectable", () => {
    const res = filterCategories("", "Technology");
    expect(res[0]).toBe("Technology");
    expect(res).toContain("Hospitality");
  });
});
