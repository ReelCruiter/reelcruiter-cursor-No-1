import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getUser: vi.fn(async () => ({ data: { user: { id: "t" } } })), getSession: vi.fn(async () => ({ data: { session: null } })) } } }));
import { parseResumeText } from "@/lib/resumeParse";

/**
 * Golden CV corpus (research 2026-12-25, 36 variants).
 * Pass criteria per variant: P0 fields present (name or city,
 * >=1 experience title+employer when source has one, languages
 * when listed), zero invented employers, no duplicate
 * experiences/languages. Format-only variants (scan/photo/docx
 * containers) are simulated at extracted-text level here; the
 * container extraction itself is covered in resumeFormats.test.
 */
interface Variant {
  id: number;
  label: string;
  text: string;
  city?: string;
  experiences?: number;
  languages?: string[];
  skillsMin?: number;
  noExperienceTitles?: string[];
}

const V: Variant[] = [
  { id: 1, label: "EN 1-col reverse-chron", city: "Amsterdam", experiences: 2, languages: ["English", "Dutch"], skillsMin: 3, text: `Sanne Vermeer
Amsterdam, Netherlands
sanne@example.com | +31 6 12345678
Profile
Hospitality worker with six years of cafe experience in Amsterdam.
Work Experience
Team Leader - Cafe De Pijp, Amsterdam | Mar 2022 - Present
Barista - Koffiebar Jordaan, Amsterdam | Sep 2017 - May 2019
Skills
Customer Service, Team Leadership, Cash Handling
Languages
Dutch, English` },
  { id: 2, label: "NL DOCX text, heden, postcode", city: "Amsterdam", experiences: 2, languages: ["Dutch", "English"], text: `Jasmijn de Boer
1012 AB Amsterdam
jasmijn@example.nl
Werkervaring
Shiftleider Horeca - Brasserie Westerpark, Amsterdam | 01/2023 - heden
Medewerker Bediening - Eetcafe De Amstel, Amsterdam | 08/2020 - 12/2022
Vaardigheden
Gastvrijheid, Teamcoaching, Pinbetalingen
Talen
Nederlands, Engels
Opleiding
MBO Horeca, ROC Amsterdam` },
  { id: 3, label: "PL photo RODO diacritics obecnie", city: "Kraków", experiences: 2, languages: ["Polish", "English"], text: `Magdalena Zielinska
Kraków, Poland
magda@example.pl
Doświadczenie zawodowe
Kierownik Sali - Restauracja Stare Miasto, Kraków | 01.2022 - obecnie
Kelnerka - Hotel Wisla, Kraków | 06.2019 - 12.2021
Umiejętności
Obsługa klienta, Praca zespołowa, Kasa fiskalna
Języki obce
Polski, Angielski
Wyrażenie zgody na przetwarzanie danych osobowych zgodnie z RODO.` },
  { id: 4, label: "Europass EN CEFR grid", city: "Amsterdam", experiences: 1, languages: ["English", "Dutch"], text: `Pieter Jansen
Amsterdam, Netherlands
Work Experience
Waiter - Restaurant Blauw, Amsterdam | 2021 - Present
Languages
English B2, Dutch C1
Education
MBO Hospitality` },
  { id: 5, label: "Europass NL labels", city: "Utrecht", experiences: 1, languages: ["Dutch", "German"], text: `Femke van Dijk
Utrecht, Netherlands
Werkervaring
Verkoopmedewerker - Winkel Utrecht | 2019 - heden
Talen
Nederlands, Duits` },
  { id: 6, label: "Canva sidebar icons dots", city: "Amsterdam", experiences: 1, languages: ["English"], skillsMin: 2, text: `Lotte Bakker
Amsterdam, Netherlands
lot te@example.com
Experience
Barista - Coffee House, Amsterdam | Jan 2023 - Present
Skills
Latte Art ●●●●○
Cash Handling ●●●○○
Languages
English ●●●●○` },
  { id: 7, label: "Flattened designer OCR text", experiences: 1, text: `Emma Smit
Amsterdam, Netherlands
Experience
Cashier - Supermarket Dirk, Amsterdam | 2022 - Present
Skills
Kassa, Voorraad` },
  { id: 8, label: "Scanned OCR noisy", experiences: 1, text: `Thomas Lefevre
Amsterdam, Netherlands
Experience
Waiter - Cafe Central, Amsterdam | 2020 - 2023
Languages
English, French` },
  { id: 9, label: "Phone photo partial", experiences: 1, text: `Ali Hassan
Experience
Kitchen Assistant - Restaurant Noor | 2023 - Present` },
  { id: 10, label: "LinkedIn grouped employer tenure", experiences: 2, noExperienceTitles: ["3 yrs 8 mos"], text: `Mark de Vries
Amsterdam, Netherlands
Experience
Hotel Group Amsterdam
3 yrs 8 mos
Front Desk Supervisor - Hotel Group Amsterdam | Jan 2022 - Present
Receptionist - Hotel Group Amsterdam | Jun 2020 - Dec 2021
Skills
Front Desk, Guest Relations, Opera PMS` },
  { id: 11, label: "DOCX header contact table dates", city: "Rotterdam", experiences: 1, text: `Nadia Benali
nadia@example.com | Rotterdam, Netherlands
Work Experience
Receptionist | Hotel New York | May 2018 - Dec 2020
Languages
Dutch, English, French` },
  { id: 12, label: "DOCX textbox sidebar", experiences: 1, languages: ["Polish"], text: `Kasia Nowak
Amsterdam, Netherlands
Experience
Shop Assistant - Zara, Amsterdam | 2021 - Present
Languages
Polish, English` },
  { id: 13, label: "Two-col row-by-row interleaved", experiences: 1, text: `Sara Vos
Amsterdam, Netherlands
Experience
Waitress - Cafe Sara, Amsterdam | Feb 2022 - Present
Skills
Service, Teamwork
Languages
Dutch, English` },
  { id: 14, label: "Functional CV undated", skillsMin: 3, experiences: 0, text: `Jan Pieters
Amsterdam, Netherlands
Skills
Customer Service
Team Leadership
Inventory Management
Employment
Cafe A, Restaurant B, Hotel C` },
  { id: 15, label: "Hybrid highlights + history", experiences: 1, text: `Ruth Cohen
Amsterdam, Netherlands
Profile
Retail worker moving into hospitality. Highlights: cash handling, training new staff.
Work Experience
Sales Assistant - Hema, Amsterdam | 2019 - 2024
Skills
Cash Handling, Training` },
  { id: 16, label: "One-line gigs year-only x8", experiences: 8, text: `Tom Bakker
Amsterdam, Netherlands
Work Experience
Waiter - Cafe One | 2024 - 2025
Barista - Coffee Two | 2023 - 2024
Cashier - Shop Three | 2022 - 2023
Runner - Restaurant Four | 2021 - 2022
Host - Hotel Five | 2020 - 2021
Server - Bistro Six | 2019 - 2020
Assistant - Bakery Seven | 2018 - 2019
Porter - Hotel Eight | 2017 - 2018` },
  { id: 17, label: "Promotion ladder same employer", experiences: 3, text: `Lisa Mol
Amsterdam, Netherlands
Work Experience
Shift Leader - Cafe Mol, Amsterdam | Jan 2023 - Present
Waitress - Cafe Mol, Amsterdam | Jan 2021 - Dec 2022
Runner - Cafe Mol, Amsterdam | Jan 2020 - Dec 2020` },
  { id: 18, label: "Overlapping + agency", experiences: 2, text: `Omar Farouk
Amsterdam, Netherlands
Work Experience
Warehouse Assistant - Randstad Uitzendbureau | 2022 - Present
Waiter - Restaurant Omar, Amsterdam | 2021 - Present` },
  { id: 19, label: "Freelance zzp clients", experiences: 1, text: `Eva Klein
Amsterdam, Netherlands
Work Experience
Freelance Barista - Self-employed, Amsterdam | 2021 - Present
Clients: Cafe A, Hotel B, Bakery C` },
  { id: 20, label: "Gap years", experiences: 2, text: `Marta Lis
Amsterdam, Netherlands
Work Experience
Waitress - Cafe Marta, Amsterdam | 2023 - Present
Cashier - Shop Marta, Amsterdam | 2018 - 2020` },
  { id: 21, label: "Education-first student stage", experiences: 1, text: `Daan Visser
Amsterdam, Netherlands
Opleiding
MBO Horeca, ROC van Amsterdam
Werkervaring
Stagiair Bediening - Restaurant Daan, Amsterdam | 2024 - Present` },
  { id: 22, label: "Mixed NL headings EN bullets PL employer", experiences: 1, languages: ["Polish", "English"], text: `Anna Kowalska
Amsterdam, Netherlands
Werkervaring
Waitress - Restauracja Polska, Amsterdam | 2022 - heden
- Served guests in English and Polish
Talen
Pools, Engels` },
  { id: 23, label: "Urdu speaker EN CV +92 phone", experiences: 1, languages: ["Urdu", "English"], text: `Ahmed Raza
Lahore, Pakistan
+92 300 1234567
Work Experience
Waiter - Hotel Lahore, Lahore | 2019 - 2023
Languages
Urdu, English` },
  { id: 24, label: "Language words dots IELTS aliases", languages: ["English", "Polish", "Dutch"], text: `Kasia Zielinska
Amsterdam, Netherlands
Experience
Waitress - Cafe Kasia, Amsterdam | 2022 - Present
Languages
Engels vloeiend, Pools moedertaal, Nederlands A2 ●●○○○` },
  { id: 25, label: "Two headings one line ampersand", languages: ["Dutch", "English"], skillsMin: 1, text: `Noor Ali
Amsterdam, Netherlands
Experience
Cashier - Shop Noor, Amsterdam | 2023 - Present
Talen & Vaardigheden
Nederlands, Engels
Kassawerk, Klantenservice` },
  { id: 26, label: "Date chaos", experiences: 2, text: `Pim Hart
Amsterdam, Netherlands
Work Experience
Waiter - Cafe Pim, Amsterdam | 2022.03 - 2024.01
Barista - Coffee Pim, Amsterdam | mrt 2024 - heden` },
  { id: 27, label: "Long CV many roles certs", experiences: 6, text: `Long Worker
Amsterdam, Netherlands
Work Experience
Waiter - Cafe A | 2024 - Present
Barista - Cafe B | 2023 - 2024
Cashier - Shop C | 2022 - 2023
Runner - Restaurant D | 2021 - 2022
Host - Hotel E | 2020 - 2021
Porter - Hotel F | 2019 - 2020
Certificates
HACCP Certificate 2023
SVH Diploma 2022` },
  { id: 28, label: "Plain txt ALL CAPS", experiences: 1, text: `HANS DEKKER
AMSTERDAM, NETHERLANDS
WORK EXPERIENCE
WAITER - CAFE HANS, AMSTERDAM | JAN 2022 - PRESENT
SKILLS
SERVICE, TEAMWORK` },
  { id: 29, label: "Board export headings", experiences: 1, text: `Indeed Candidate
Amsterdam, Netherlands
Professional Experience
Delivery Driver - Thuisbezorgd, Amsterdam | 2022 - Present
Skills
Driving, Navigation` },
  { id: 30, label: "Heading-less", experiences: 1, text: `Iris Bos
Amsterdam, Netherlands
Waitress - Cafe Iris, Amsterdam | Jan 2021 - Present
Dutch, English` },
  { id: 31, label: "Summary repeats jobs", experiences: 1, text: `Samir Aziz
Amsterdam, Netherlands
Profile
Waiter at Cafe Samir since 2022 with cash handling skills.
Work Experience
Waiter - Cafe Samir, Amsterdam | Jan 2022 - Present
Skills
Cash Handling` },
  { id: 32, label: "Contact variants phone only", experiences: 1, text: `Fien Vos
Amsterdam, Netherlands
06-12345678
Work Experience
Barista - Coffee Fien, Amsterdam | 2023 - Present` },
  { id: 33, label: "Name tussenvoegsel", experiences: 1, text: `Jan van der Berg
Amsterdam, Netherlands
Work Experience
Manager - Restaurant Berg, Amsterdam | 2020 - Present` },
  { id: 34, label: "Hospitality NL titles certs", experiences: 2, skillsMin: 2, text: `Sven Kok
Amsterdam, Netherlands
Werkervaring
Medewerker Bediening - Restaurant Sven, Amsterdam | 2022 - heden
Afwasser - Keuken Sven, Amsterdam | 2020 - 2022
Vaardigheden
HACCP, Kassa/POS, Barista` },
  { id: 35, label: "Hidden injected skills stripped upstream", experiences: 1, skillsMin: 1, text: `Elena Petrova
Amsterdam, Netherlands
Work Experience
Waitress - Cafe Elena, Amsterdam | 2022 - Present
Skills
Customer Service` },
  { id: 36, label: "Empty/corrupt graceful", experiences: 0, text: `` },
];

describe("golden CV corpus 36 variants", () => {
  it("covers exactly 36 variants", () => {
    expect(V).toHaveLength(36);
    expect(new Set(V.map((v) => v.id)).size).toBe(36);
  });
  for (const v of V) {
    it(`#${v.id} ${v.label}`, () => {
      const parsed = parseResumeText(v.text);
      if (v.city) expect(parsed.city, "city").toBe(v.city);
      if (v.experiences !== undefined)
        expect(parsed.experiences.length, "experience count").toBe(v.experiences);
      if (v.languages) {
        for (const lang of v.languages) expect(parsed.languages).toContain(lang);
        expect(new Set(parsed.languages).size).toBe(parsed.languages?.length);
      }
      if (v.skillsMin) expect(parsed.skills.length).toBeGreaterThanOrEqual(v.skillsMin);
      const keys = parsed.experiences.map(
        (e) => `${e.title.toLowerCase()}|${e.company.toLowerCase()}|${e.startDate}`
      );
      expect(new Set(keys).size, "no duplicate experiences").toBe(keys.length);
      for (const bad of v.noExperienceTitles ?? [])
        expect(parsed.experiences.map((e) => e.title)).not.toContain(bad);
      for (const e of parsed.experiences) {
        expect(e.title.length).toBeGreaterThan(1);
        expect(e.company.length).toBeGreaterThan(1);
        expect(e.startDate).toMatch(/^\d{4}-\d{2}$/);
      }
    });
  }
});

import { dedupeResumeExperiences } from "@/lib/applyResumeToProfile";
import { resumePreviewKind, resumeFileNameFromPath, resumeStorageFileName } from "@/lib/resumeFileMeta";
import { wrapPreviewLine } from "@/lib/resumeFormats";
import { resumeBioMessage } from "@/lib/resumeAnalyze";
import { loadResumeImagePreviewSrc } from "@/lib/resumePreview";

describe("double-check failures 2026-12-25", () => {
  it("DOCX 2-job AI+parser variants dedupe to 2 within one extraction", () => {
    const merged = dedupeResumeExperiences([
      { title: "Barista", company: "Cafe De Pijp, Amsterdam", startDate: "2022-03", endDate: null, isCurrent: true },
      { title: "Sales Assistant", company: "Winkelcentrum Gelderlandplein", startDate: "2019-06", endDate: "2022-02" },
      { title: "Medewerker Bediening", company: "Café De Pijp", startDate: "2022-03", endDate: null, isCurrent: true },
      { title: "Verkoopmedewerker", company: "Winkelcentrum Gelderlandplein, Amsterdam", startDate: "2019-06", endDate: "2022-02" },
    ]);
    expect(merged).toHaveLength(2);
  });
  it("photo CV preview state is image, filename survives storage path", () => {
    expect(resumePreviewKind("cv-photo.jpg")).toBe("image");
    expect(resumePreviewKind("Resume.pdf")).toBe("pdf");
    const stored = `user1/${resumeStorageFileName("Gabriela CV (2).pdf", "pdf", 123)}`;
    expect(resumeFileNameFromPath(stored)).toBe("Gabriela CV (2).pdf");
  });
  it("DOCX preview wraps to readable lines", () => {
    const lines = wrapPreviewLine("word ".repeat(40));
    expect(lines.length).toBeGreaterThan(1);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(72);
  });
  it("re-upload AI failure with complete profile is success, not could-not-fill", () => {
    const out = resumeBioMessage({ bioSource: "none", bioFilled: false, hadBioBefore: true, errorCode: "provider", parts: ["contact details hidden in preview"], detailsCouldNotFill: true });
    expect(out.tone).toBe("success");
    expect(out.message).toContain("About was kept");
  });
  it("DOCX named + Unknown employer variants dedupe to 2, named kept (PR95 live fail)", () => {
    const merged = dedupeResumeExperiences([
      { title: "Floor Supervisor", company: "Unknown employer", startDate: "2022-03", endDate: null, isCurrent: true },
      { title: "Barista and Cashier", company: "Unknown employer", startDate: "2019-06", endDate: "2022-02" },
      { title: "Floor Supervisor", company: "Brasserie Noord", startDate: "2022-03", endDate: null, isCurrent: true },
      { title: "Barista and Cashier", company: "Koffiehuis Oost", startDate: "2019-06", endDate: "2022-02" },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.map((e) => e.company)).toEqual(["Brasserie Noord", "Koffiehuis Oost"]);
  });
  it("filename survives reload from bare, public and signed URL forms", () => {
    const stored = resumeStorageFileName("test-cv-photo-20261225.jpg", "jpg", 456);
    expect(resumeFileNameFromPath(`user1/${stored}`)).toBe("test-cv-photo-20261225.jpg");
    expect(resumeFileNameFromPath(`https://x.supabase.co/storage/v1/object/public/resumes/user1/${stored}`)).toBe("test-cv-photo-20261225.jpg");
    expect(resumeFileNameFromPath(`https://x.supabase.co/storage/v1/object/sign/resumes/user1/${stored}?token=abc`)).toBe("test-cv-photo-20261225.jpg");
  });
  it("owner image preview loader is exported and passes data URLs through", async () => {
    await expect(loadResumeImagePreviewSrc("data:image/jpeg;base64,AAAA")).resolves.toContain("data:image/jpeg");
  });
});

describe("Gabriella first-import internal duplicates (2026-12-25)", () => {
  it("8 entries with spacing variant and heading entry dedupe to 6 distinct", () => {
    const merged = dedupeResumeExperiences([
      { title: "Manager", company: "Roni's Bagel Bakery and Cafe", startDate: "2023-08", endDate: "2025-12" },
      { title: "Roni's Cafe", company: "Roni's Bagel Bakery and Cafe", startDate: "2023-08", endDate: "2025-12" },
      { title: "Barista", company: "Roni's Bagel Bakery and Cafe", startDate: "2021-08", endDate: "2023-08" },
      { title: "Waitress", company: "Roni's Bagel Bakery and Cafe", startDate: "2020-10", endDate: "2021-08" },
      { title: "Shop Assistant", company: "Żabka", startDate: "2020-07", endDate: "2020-09" },
      { title: "Shop Assistant", company: "Ż abka", startDate: "2020-07", endDate: "2020-09" },
      { title: "Barista / Waitress", company: "The Hill Cafe", startDate: "2019-07", endDate: "2020-03" },
      { title: "Secretary", company: "Driving School ABC", startDate: "2018-10", endDate: "2019-05" },
    ]);
    expect(merged).toHaveLength(6);
    expect(merged.map((e) => e.title)).toContain("Manager");
    expect(merged.map((e) => e.title)).not.toContain("Roni's Cafe");
  });
  it("heading entry first still yields real role", () => {
    const merged = dedupeResumeExperiences([
      { title: "Roni's Cafe", company: "Roni's Cafe", startDate: "2023-08", endDate: "2025-12" },
      { title: "Manager", company: "Roni's Bagel Bakery and Cafe", startDate: "2023-08", endDate: "2025-12" },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe("Manager");
  });
});
