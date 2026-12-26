import { describe, expect, it } from "vitest";
import {
  ALL_LANGUAGES,
  COMMON_LANGUAGES,
  MAX_LANGUAGES,
  addLanguage,
  canonicalLanguage,
  isLanguageSelected,
  mergeLanguageFilterOptions,
  normaliseLanguageInput,
  removeLanguage,
  suggestLanguages,
} from "./languages";

describe("language list", () => {
  it("bundles a comprehensive list with the common languages included", () => {
    expect(ALL_LANGUAGES.length).toBeGreaterThanOrEqual(150);
    for (const lang of COMMON_LANGUAGES) {
      expect(ALL_LANGUAGES).toContain(lang);
    }
    expect(new Set(ALL_LANGUAGES.map((l) => l.toLowerCase())).size).toBe(ALL_LANGUAGES.length);
  });
});

describe("suggestLanguages", () => {
  it("matches case-insensitively with prefix matches first", () => {
    const result = suggestLanguages("URD", []);
    expect(result[0]).toBe("Urdu");
  });

  it("puts prefix matches before substring matches", () => {
    const result = suggestLanguages("ar", []);
    // Arabic, Armenian and Aragonese start with "ar"; Marathi only
    // contains it, so it must come after every prefix match.
    expect(result.slice(0, 3)).toEqual(["Arabic", "Armenian", "Aragonese"]);
    expect(result.indexOf("Marathi")).toBeGreaterThan(result.indexOf("Aragonese"));
  });

  it("excludes already selected languages in any casing", () => {
    expect(suggestLanguages("urdu", ["URDU"])).not.toContain("Urdu");
    expect(suggestLanguages("urdu", ["Urdu"])).toEqual([]);
  });

  it("returns nothing for a blank query and respects the limit", () => {
    expect(suggestLanguages("  ", [])).toEqual([]);
    expect(suggestLanguages("a", [], 3)).toHaveLength(3);
  });
});

describe("normaliseLanguageInput", () => {
  it("trims, collapses spaces and title-cases", () => {
    expect(normaliseLanguageInput("  cantonese   chinese ")).toBe("Cantonese Chinese");
    expect(normaliseLanguageInput("HAITIAN-CREOLE")).toBe("Haitian-Creole");
    expect(normaliseLanguageInput("   ")).toBe("");
  });

  it("caps at 40 characters", () => {
    expect(normaliseLanguageInput("a".repeat(60))).toHaveLength(40);
  });
});

describe("addLanguage", () => {
  it("adds a known language with canonical spelling", () => {
    const result = addLanguage([], "urdu");
    expect(result).toEqual({ ok: true, languages: ["Urdu"], added: "Urdu" });
  });

  it("adds a custom typed language as a chip value", () => {
    const result = addLanguage(["English"], "  klingon ");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.languages).toEqual(["English", "Klingon"]);
  });

  it("refuses duplicates case-insensitively", () => {
    const result = addLanguage(["Urdu"], "URDU");
    expect(result).toEqual({ ok: false, languages: ["Urdu"], reason: "duplicate" });
  });

  it("refuses blank input", () => {
    expect(addLanguage([], "  ")).toEqual({ ok: false, languages: [], reason: "empty" });
  });

  it("caps the selection at MAX_LANGUAGES", () => {
    const full = ALL_LANGUAGES.slice(0, MAX_LANGUAGES);
    const result = addLanguage(full, "Klingon");
    expect(result.ok).toBe(false);
    if (result.ok === false) expect(result.reason).toBe("cap");
    expect(result.languages).toHaveLength(MAX_LANGUAGES);
  });

  it("still allows the eighth language", () => {
    const seven = ALL_LANGUAGES.slice(0, MAX_LANGUAGES - 1);
    expect(addLanguage(seven, "Klingon").ok).toBe(true);
  });
});

describe("removeLanguage and isLanguageSelected", () => {
  it("removes case-insensitively", () => {
    expect(removeLanguage(["Urdu", "English"], "urdu")).toEqual(["English"]);
    expect(isLanguageSelected(["Urdu"], "URDU")).toBe(true);
    expect(isLanguageSelected(["Urdu"], "Hindi")).toBe(false);
  });
});

describe("canonicalLanguage", () => {
  it("returns canonical spelling or null", () => {
    expect(canonicalLanguage("urdu")).toBe("Urdu");
    expect(canonicalLanguage("Klingon")).toBeNull();
  });
});

describe("mergeLanguageFilterOptions", () => {
  it("keeps common languages first and adds present custom languages", () => {
    const options = mergeLanguageFilterOptions([["Urdu", "english"], ["Klingon"], null, undefined]);
    expect(options.slice(0, COMMON_LANGUAGES.length)).toEqual([...COMMON_LANGUAGES]);
    expect(options).toContain("Urdu");
    expect(options).toContain("Klingon");
    expect(options.filter((o) => o.toLowerCase() === "english")).toHaveLength(1);
  });

  it("sorts extras alphabetically and dedupes case-insensitively", () => {
    const options = mergeLanguageFilterOptions([["zulu", "Urdu"], ["URDU"]]);
    const extras = options.slice(COMMON_LANGUAGES.length);
    expect(extras).toEqual(["Urdu", "Zulu"]);
  });

  it("returns just the common languages when nothing is present", () => {
    expect(mergeLanguageFilterOptions([[], null])).toEqual([...COMMON_LANGUAGES]);
  });
});
