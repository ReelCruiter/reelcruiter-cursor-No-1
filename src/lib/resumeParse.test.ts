import { beforeAll, describe, expect, it } from "vitest";
import { parseResumeText, rawItemsToText } from "@/lib/resumeParse";
import { preloadCitiesData } from "@/lib/locations";
import { resolveCityCountry } from "@/lib/locationResolve";

beforeAll(async () => {
  await preloadCitiesData();
});

describe("rawItemsToText fallback extraction", () => {
  it("joins raw PDF items with end-of-line markers into readable text", () => {
    const items = [
      { str: "Sanne", hasEOL: false },
      { str: "de Vries", hasEOL: true },
      { str: "Store Supervisor, Jumbo", hasEOL: true },
      { str: "Rotterdam,", hasEOL: false },
      { str: "Netherlands", hasEOL: true },
    ] as never[];
    const text = rawItemsToText(items);
    expect(text).toContain("Sanne de Vries");
    expect(text).toContain("Store Supervisor, Jumbo");
    expect(text).toContain("Rotterdam, Netherlands");
    expect(text.length).toBeGreaterThan(40);
  });

  it("returns empty text for no items", () => {
    expect(rawItemsToText([])).toBe("");
  });
});

describe("parseResumeText header", () => {
  it("parses name and Dutch city pair on separate lines", () => {
    const text = [
      "Muhammad Abbas",
      "Zaandam, Amsterdam",
      "",
      "Experience",
      "Hotel Receptionist",
      "Grand Hotel | 2020 - Present",
    ].join("\n");

    const parsed = parseResumeText(text);
    expect(parsed.name).toBe("Muhammad Abbas");
    expect(parsed.city).toBe("Zaandam");
    expect(parsed.country).toBe("Netherlands");
  });

  it("parses merged name and location on one line", () => {
    const text = "Muhammad Abbas Zaandam, Amsterdam\n\nExperience\nConcierge\nHotel | 2019 - 2022";
    const parsed = parseResumeText(text);
    expect(parsed.name).toBe("Muhammad Abbas");
    expect(parsed.city).toBe("Zaandam");
    expect(parsed.country).toBe("Netherlands");
  });

  it("finds the location on the contact line (Step 3.4)", () => {
    const text = [
      "Sara Jansen",
      "sara.jansen@example.com | +31 6 1234 5678 | Amsterdam, Netherlands",
      "",
      "Experience",
      "Barista",
      "Café Central | 2022 - Present",
    ].join("\n");

    const parsed = parseResumeText(text);
    expect(parsed.name).toBe("Sara Jansen");
    expect(parsed.city).toBe("Amsterdam");
    expect(parsed.country).toBe("Netherlands");
  });

  it("does not treat the name as part of the location", () => {
    const text = ["Muhammad Abbas", "Zaandam, Amsterdam", "summary@email.com"].join("\n");
    const parsed = parseResumeText(text);
    expect(parsed.city).not.toContain("Muhammad");
    expect(parsed.country).not.toBe("Zaandam");
  });
});

describe("resolveCityCountry", () => {
  it("maps Zaandam, Amsterdam to Netherlands", async () => {
    await expect(resolveCityCountry("Zaandam", "Amsterdam")).resolves.toEqual({
      city: "Zaandam",
      country: "Netherlands",
    });
  });
});
