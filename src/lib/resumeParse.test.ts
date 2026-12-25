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

describe("parseResumeText one-line CV format (2026-12-25 live failure)", () => {
  // Fresh test CV, differently worded: title, company, city and dates
  // share one line; the summary names a job title; skills are long
  // comma lines; the location has three comma parts. The client
  // parser must fill these even when the AI call fails, otherwise a
  // provider hiccup leaves bio, location, skills and experience empty.
  const text = [
    "Lena Fischer",
    "Utrecht, Amsterdam, Netherlands",
    "Phone: +31 6 1234 5678 | Email: lena.fischer@example.com",
    "",
    "Professional Summary",
    "Warm and organised Restaurant Manager with six years of experience in busy city venues.",
    "Known for calm service recovery, clear rotas and training new starters with patience.",
    "",
    "Work Experience",
    "Restaurant Manager – Brasserie Noord, Utrecht | Mar 2022 – Present",
    "• Lead a team of fourteen across lunch and dinner service",
    "Shift Supervisor – Café Lumen, Amsterdam | Jun 2019 – Feb 2022",
    "• Opened and closed the café and reconciled the till",
    "",
    "Skills",
    "Team Leadership and Coaching, Guest Service and Complaint Handling, Rota Planning, Stock Control and Ordering, Cash Handling, Food Safety Checks",
    "",
    "Languages",
    "German (Fluent), English (Fluent), Dutch (Intermediate)",
  ].join("\n");

  it("fills bio, location, skills and experiences without the AI", () => {
    const parsed = parseResumeText(text);
    expect(parsed.name).toBe("Lena Fischer");
    expect(parsed.city).toBe("Utrecht");
    expect(parsed.country).toBe("Netherlands");
    expect(parsed.bio).toContain("Restaurant Manager with six years");
    expect(parsed.skills.length).toBeGreaterThanOrEqual(5);
    expect(parsed.experiences).toHaveLength(2);
    expect(parsed.experiences[0]).toMatchObject({
      title: "Restaurant Manager",
      startDate: "2022-03",
      isCurrent: true,
    });
    expect(parsed.experiences[0].company).toContain("Brasserie Noord");
    expect(parsed.experiences[1]).toMatchObject({
      title: "Shift Supervisor",
      startDate: "2019-06",
      endDate: "2022-02",
    });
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

describe("parseResumeText Polish and Dutch headings (any-format CVs)", () => {
  it("fills skills and languages from Polish headings and language names", () => {
    const parsed = parseResumeText([
      "Katarzyna Nowak",
      "Gdańsk, Poland",
      "",
      "Doświadczenie zawodowe",
      "Shift Leader – Hotel Bursztyn, Gdańsk | Mar 2022 – Present",
      "Barista – Kawiarnia Fala, Gdańsk | Jun 2019 – Feb 2022",
      "",
      "Umiejętności",
      "Obsługa klienta, Praca zespołowa, Zarządzanie zapasami, Szkolenie pracowników",
      "",
      "Języki",
      "Polski (ojczysty), Angielski (biegły), Niemiecki (komunikatywny)",
    ].join("\n"));
    expect(parsed.skills.length).toBeGreaterThanOrEqual(3);
    expect(parsed.languages).toEqual(["Polish", "English", "German"]);
    expect(parsed.experiences.length).toBeGreaterThanOrEqual(1);
  });

  it("fills skills and languages from Dutch headings and language names", () => {
    const parsed = parseResumeText([
      "Sanne Jansen",
      "Utrecht, Netherlands",
      "",
      "Werkervaring",
      "Shift Leader – Bakkerij Zon, Utrecht | Mar 2022 – Present",
      "",
      "Vaardigheden",
      "Klantenservice, Teamleiding, Voorraadbeheer, Kassawerk",
      "",
      "Talen",
      "Nederlands (moedertaal), Engels (vloeiend), Duits (basis)",
    ].join("\n"));
    expect(parsed.skills.length).toBeGreaterThanOrEqual(3);
    expect(parsed.languages).toEqual(["Dutch", "English", "German"]);
  });
});

describe("Dutch signup location regression (2026-12-25)", () => {
  it("prefers header Amsterdam, Nederland over employer line", () => {
    const parsed = parseResumeText([
      "Sanne Vermeer",
      "Amsterdam, Nederland",
      "sanne.vermeer.test@example.com | +31 6 1234 5678",
      "",
      "Werkervaring",
      "Teamleider Bediening - Cafe De Pijp, Amsterdam",
      "Maart 2022 - Heden",
      "",
      "Talen",
      "Nederlands - Moedertaal",
      "Engels - Vloeiend",
      "Pools - Basis",
    ].join("\n"));
    expect(parsed.city).toBe("Amsterdam");
    expect(parsed.country).toBe("Netherlands");
    expect(parsed.languages).toEqual(["Dutch", "English", "Polish"]);
  });

  it("never reads an employer line as home city", () => {
    const parsed = parseResumeText([
      "Sanne Vermeer",
      "sanne@example.com",
      "",
      "Werkervaring",
      "Teamleider Bediening - Cafe De Pijp, Amsterdam",
      "Maart 2022 - Heden",
    ].join("\n"));
    expect(parsed.city).not.toBe("- Cafe De Pijp");
    expect(parsed.city).toBeUndefined();
  });
});
