import { describe, expect, it } from "vitest";
import {
  accountDisplayName,
  firstMeaningfulWord,
  formatLocationLabel,
  initialsForName,
  joinLocation,
  titleCaseName,
} from "./avatarDisplay";

describe("initialsForName", () => {
  it("uses the first two meaningful words", () => {
    expect(initialsForName("Emma Johnson")).toBe("EJ");
    expect(initialsForName("Muhammad Abbas")).toBe("MA");
  });

  it("skips test-data tokens instead of showing TD", () => {
    expect(initialsForName("TEST QA Emma - Please Delete")).toBe("EM");
    expect(initialsForName("TEST QA Bistro")).toBe("BI");
    expect(initialsForName("TEST QA Phase5 - Please Delete")).toBe("PH");
  });

  it("handles single words and empty names", () => {
    expect(initialsForName("Emma")).toBe("EM");
    expect(initialsForName("")).toBe("?");
    expect(initialsForName(null)).toBe("?");
    expect(initialsForName(undefined)).toBe("?");
  });

  it("uses company name words for companies", () => {
    expect(initialsForName("Cafe Central")).toBe("CC");
    expect(initialsForName("The Daily Grind")).toBe("DG");
  });
});

describe("firstMeaningfulWord", () => {
  it("returns the first real name word", () => {
    expect(firstMeaningfulWord("Emma Johnson")).toBe("Emma");
    expect(firstMeaningfulWord("TEST QA Emma - Please Delete")).toBe("Emma");
    expect(firstMeaningfulWord("test qa sara")).toBe("sara");
  });

  it("returns null when only placeholders remain", () => {
    expect(firstMeaningfulWord("TEST QA - Please Delete")).toBeNull();
    expect(firstMeaningfulWord("")).toBeNull();
    expect(firstMeaningfulWord(null)).toBeNull();
    expect(firstMeaningfulWord(undefined)).toBeNull();
  });
});

describe("titleCaseName", () => {
  it("title-cases lowercase names", () => {
    expect(titleCaseName("abbas ali")).toBe("Abbas Ali");
    expect(titleCaseName("emma")).toBe("Emma");
  });

  it("leaves names with existing capitals alone", () => {
    expect(titleCaseName("McDonald")).toBe("McDonald");
    expect(titleCaseName("Emma Johnson")).toBe("Emma Johnson");
  });

  it("handles empty input", () => {
    expect(titleCaseName("")).toBe("");
    expect(titleCaseName(null)).toBe("");
  });
});

describe("accountDisplayName", () => {
  it("prefers the company name for employers", () => {
    expect(
      accountDisplayName({ name: "Emma Boss", companyName: "Cafe Central", isHiring: true }),
    ).toBe("Cafe Central");
  });

  it("falls back to the personal name, then the auth fallback", () => {
    expect(accountDisplayName({ name: "Emma Boss", companyName: "", isHiring: true })).toBe("Emma Boss");
    expect(
      accountDisplayName({ name: "", companyName: "", isHiring: true, fallback: "emma" }),
    ).toBe("emma");
  });

  it("uses the personal name for job seekers", () => {
    expect(accountDisplayName({ name: "Emma Johnson", companyName: "Ignored", isHiring: false })).toBe("Emma Johnson");
  });
});

describe("location labels", () => {
  it("puts a space after the comma", () => {
    expect(formatLocationLabel("Amsterdam,Netherlands")).toBe("Amsterdam, Netherlands");
    expect(formatLocationLabel("Amsterdam,  Netherlands ")).toBe("Amsterdam, Netherlands");
    expect(formatLocationLabel("Amsterdam")).toBe("Amsterdam");
    expect(formatLocationLabel(null)).toBe("");
  });

  it("joins city and country cleanly", () => {
    expect(joinLocation("Amsterdam", "Netherlands")).toBe("Amsterdam, Netherlands");
    expect(joinLocation("Amsterdam", "")).toBe("Amsterdam");
    expect(joinLocation("", "Netherlands")).toBe("Netherlands");
    expect(joinLocation(null, null)).toBe("");
  });
});
