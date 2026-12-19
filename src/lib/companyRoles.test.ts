import { describe, it, expect } from "vitest";
import { rolesWeHireFor } from "./companyRoles";

describe("rolesWeHireFor", () => {
  it("derives categories then titles from active jobs only", () => {
    const roles = rolesWeHireFor([
      { category: "Hospitality", jobTitle: "Barista", isActive: true },
      { category: "Hospitality", jobTitle: "Waiter", isActive: true },
      { category: "Retail", jobTitle: "Shop Assistant", isActive: false },
    ]);
    expect(roles).toEqual(["Hospitality", "Barista", "Waiter"]);
  });

  it("dedupes case-insensitively and trims", () => {
    const roles = rolesWeHireFor([
      { category: " hospitality ", jobTitle: "Hospitality", isActive: true },
    ]);
    expect(roles).toEqual(["hospitality"]);
  });

  it("caps the list and handles no active jobs", () => {
    expect(rolesWeHireFor([])).toEqual([]);
    const many = Array.from({ length: 12 }, (_, i) => ({
      category: `Cat ${i}`,
      jobTitle: `Job ${i}`,
      isActive: true,
    }));
    expect(rolesWeHireFor(many)).toHaveLength(8);
  });
});
