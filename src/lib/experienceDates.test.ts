import { describe, it, expect } from "vitest";
import {
  parseYearMonth,
  normalizeYearMonth,
  formatMonthYear,
  formatExperienceRange,
} from "./experienceDates";

describe("parseYearMonth", () => {
  it("parses the picker's YYYY-MM format", () => {
    expect(parseYearMonth("2023-03")).toEqual({ year: "2023", month: "03" });
  });

  it("parses full dates so saved values show in the editor", () => {
    expect(parseYearMonth("2023-03-15")).toEqual({ year: "2023", month: "03" });
    expect(parseYearMonth("2021-06-01T00:00:00.000Z")).toEqual({ year: "2021", month: "06" });
  });

  it("parses other stored shapes", () => {
    expect(parseYearMonth("2023/3")).toEqual({ year: "2023", month: "03" });
    expect(parseYearMonth("03/2023")).toEqual({ year: "2023", month: "03" });
    expect(parseYearMonth("Mar 2023")).toEqual({ year: "2023", month: "03" });
    expect(parseYearMonth("March 2023")).toEqual({ year: "2023", month: "03" });
    expect(parseYearMonth("2023")).toEqual({ year: "2023", month: "01" });
  });

  it("returns empty for unreadable values", () => {
    expect(parseYearMonth("")).toEqual({ year: "", month: "" });
    expect(parseYearMonth("not a date")).toEqual({ year: "", month: "" });
    expect(parseYearMonth("2023-13")).toEqual({ year: "", month: "" });
    expect(parseYearMonth(null)).toEqual({ year: "", month: "" });
  });
});

describe("formatting", () => {
  it("normalises to YYYY-MM", () => {
    expect(normalizeYearMonth("2023-03-15")).toBe("2023-03");
    expect(normalizeYearMonth("junk")).toBe("");
  });

  it("formats month and year for display", () => {
    expect(formatMonthYear("2023-03")).toBe("Mar 2023");
    expect(formatMonthYear("2023-03-15")).toBe("Mar 2023");
  });

  it("year-only dates never show undefined or an invented month", () => {
    expect(formatMonthYear("2022")).toBe("2022");
    expect(formatMonthYear("undefined")).toBe("");
    expect(formatMonthYear(null)).toBe("");
    expect(
      formatExperienceRange({ startDate: "2022", endDate: "2026", isCurrent: false }),
    ).toBe("2022 to 2026");
  });

  it("formats ranges with Present for current roles", () => {
    expect(
      formatExperienceRange({ startDate: "2023-03", endDate: null, isCurrent: true }),
    ).toBe("Mar 2023 to Present");
    expect(
      formatExperienceRange({ startDate: "2021-06-01", endDate: "2023-02-28", isCurrent: false }),
    ).toBe("Jun 2021 to Feb 2023");
  });
});
