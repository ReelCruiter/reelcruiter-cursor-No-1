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

describe("Gabriella-format CV regression (2026-12-25, synthetic)", () => {
  // Exact shape of the live failure, fictional details: dot dates,
  // date+company line with title next line, dual SKILLS PERSONALITY
  // and SOFTWARE SKILLS LANGUAGES headings, private-use icon
  // glyphs, rating glyphs, postcode+city header with no country.
  const glyph = "\uE5D7";
  const text = [
    "Anna Maria Kowalska",
    `${glyph} 01.01.1995 ${glyph} +44 7000 000000`,
    "NW1 6XE London",
    "anna.kowalska@example.com",
    "",
    "PROFILE",
    "Motivated and customer-focused hospitality professional with over five years of experience in cafes, bakeries, and retail. Skilled in team leadership, customer service, and daily operations management.",
    "",
    "EDUCATION",
    "06.2018 - 06.2019 Science and Business Center, Radom - Makeup Artist and Stylist",
    "09.2014 - 03.2018 Technical School of Photography, Pionki",
    "",
    "EXPERIENCE",
    "08.2023 - 12.2025 Sunrise Bagel Bakery and Cafe - London",
    "Manager",
    "Managed day-to-day bar and floor operations, including staff training and supervision.",
    "08.2021 - 08.2023 Sunrise Bagel Bakery and Cafe - London",
    "Barista",
    "Prepared and served beverages in a fast-paced environment.",
    "10.2020 - 08.2021 Sunrise Bagel Bakery and Cafe - London",
    "Waitress",
    "Took orders and served food and beverages to guests.",
    "07.2020 - 09.2020 Zabka Polska - Poland",
    "Shop Assistant / Barista",
    "Assisted customers and processed transactions efficiently.",
    "07.2019 - 03.2020 The Hill Cafe - London",
    "Barista / Waitress",
    "Provided customer service and prepared specialty coffees.",
    "10.2018 - 05.2019 Driving School Example ABC",
    "- Poland",
    "Secretary",
    "Organized meetings and managed schedules and records.",
    "",
    "SKILLS PERSONALITY",
    `${glyph} Customer Service & Communication ${glyph} Friendly and welcoming`,
    `${glyph} Team Leadership & Training ${glyph} Polite and respectful`,
    `${glyph} Time Management & Organisation ${glyph} Teamwork`,
    `${glyph} Stock Control & Ordering ${glyph} Communication skills`,
    "",
    "SOFTWARE SKILLS LANGUAGES",
    `Microsoft Office ${glyph} ${glyph} ${glyph} ${glyph} English ${glyph} ${glyph} ${glyph} ${glyph} ${glyph}`,
    `Adobe Photoshop ${glyph} ${glyph} ${glyph} Polish ${glyph} ${glyph} ${glyph} ${glyph} ${glyph} ${glyph}`,
  ].join("\n");

  it("fills bio, location, 6 experiences, skills and 2 languages", () => {
    const parsed = parseResumeText(text);
    expect(parsed.bio).toContain("hospitality professional");
    expect(parsed.city).toBe("London");
    expect(parsed.country).toBe("United Kingdom");
    expect(parsed.experiences).toHaveLength(6);
    expect(parsed.experiences[0]).toMatchObject({
      title: "Manager",
      startDate: "2023-08",
      endDate: "2025-12",
    });
    expect(parsed.experiences[0].company).toContain("Sunrise Bagel");
    expect(parsed.experiences[5]).toMatchObject({
      title: "Secretary",
      startDate: "2018-10",
      endDate: "2019-05",
    });
    expect(parsed.skills).toContain("Customer Service & Communication");
    expect(parsed.skills).toContain("Team Leadership & Training");
    expect(parsed.skills).toContain("Microsoft Office");
    expect(parsed.skills.join(" ")).not.toContain("Friendly");
    expect(parsed.languages).toEqual(["English", "Polish"]);
  });

  it("parses MM-YYYY dash dates too", () => {
    const parsed = parseResumeText([
      "Anna Kowalska",
      "London, United Kingdom",
      "",
      "EXPERIENCE",
      "01-2022 - 03-2024 Sunrise Bakery - London",
      "Manager",
      "Ran the bakery floor and trained the team.",
    ].join("\n"));
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.experiences[0]).toMatchObject({
      title: "Manager",
      startDate: "2022-01",
      endDate: "2024-03",
    });
  });
});

describe("messy real-world CV shapes (2026-12-26 audit)", () => {
  it("emoji headings still split sections", () => {
    const parsed = parseResumeText(
      [
        "Lotte Jansen",
        "Amsterdam, Netherlands",
        "💼 Work Experience",
        "Barista - Cafe Lotte, Amsterdam | 2022 - Present",
        "🛠 Skills:",
        "Espresso, Latte art, Cash handling",
        "🌍 Languages",
        "Dutch, English",
      ].join("\n"),
    );
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.skills).toContain("Espresso");
    expect(parsed.languages).toContain("Dutch");
  });

  it("Europass headings, mother tongue and CEFR grid", () => {
    const parsed = parseResumeText(
      [
        "Magdalena Zielinska",
        "Warszawa, Polska",
        "Work experience",
        "Waitress - Restauracja Stare Miasto, Warszawa | 2020 - Present",
        "Mother tongue(s)",
        "Polish",
        "Other language(s)",
        "English | B2 | B2 | B1",
        "Dutch | A2 | A2 | A1",
        "Digital skills",
        "Microsoft Office, POS systems",
      ].join("\n"),
    );
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.languages).toContain("Polish");
    expect(parsed.languages).toContain("English");
    expect(parsed.skills.join(" ")).toContain("Microsoft Office");
  });

  it("non-standard headings", () => {
    const parsed = parseResumeText(
      [
        "Sam Vos",
        "Utrecht, Netherlands",
        "My journey",
        "Waiter - Cafe Sam, Utrecht | 2021 - Present",
        "What I do best",
        "Guest service, Teamwork",
      ].join("\n"),
    );
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.skills).toContain("Guest service");
  });

  it("skill bars, stars and percent ratings are stripped", () => {
    const parsed = parseResumeText(
      [
        "Eva Klein",
        "Skills",
        "Espresso ●●●●○",
        "Latte art ★★★★☆",
        "Cash handling 90%",
        "Teamwork 4/5",
      ].join("\n"),
    );
    expect(parsed.skills).toContain("Espresso");
    expect(parsed.skills).toContain("Latte art");
    expect(parsed.skills.join(" ")).not.toMatch(/[●★%]|\d\/\d/);
  });

  it("since/from and open-ended employment dates", () => {
    const parsed = parseResumeText(
      [
        "Lotte Jansen",
        "Work Experience",
        "Barista - Cafe Lotte, Amsterdam | since 2022",
        "Waitress - Cafe Eva, Amsterdam | Jan 2020 to date",
      ].join("\n"),
    );
    expect(parsed.experiences).toHaveLength(2);
    expect(parsed.experiences[0].isCurrent).toBe(true);
    expect(parsed.experiences[0].startDate).toBe("2022-01");
  });

  it("city before postcode in the header", () => {
    const parsed = parseResumeText(
      "Lotte Jansen\nAmsterdam 1011 AB\nlotte@example.com",
    );
    expect(parsed.city).toBe("Amsterdam");
    expect(parsed.country).toBe("Netherlands");
  });
});
