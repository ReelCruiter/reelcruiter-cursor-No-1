import { jobCategories } from "@/lib/categories";
import { getPdfJs, type PdfTextItem } from "@/lib/pdfJsLoader";
import { preloadCitiesData } from "@/lib/locations";
import { resolveCityCountrySync } from "@/lib/locationResolve";
import { ALL_LANGUAGES, canonicalLanguage } from "@/lib/languages";

export interface ParsedExperience {
  title: string;
  company: string;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  category: string;
}

export interface ParsedResume {
  name?: string;
  bio?: string;
  city?: string;
  country?: string;
  skills: string[];
  experiences: ParsedExperience[];
  /** Spoken languages read from the CV (canonical app names). */
  languages?: string[];
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  // Dutch month names/abbreviations
  januari: 1, februari: 2, maart: 3, mrt: 3, mei: 5, juni: 6, juli: 7,
  augustus: 8, oktober: 10, okt: 10,
  // Polish month names/abbreviations (diacritic-free too)
  styczen: 1, "styczeń": 1, sty: 1, luty: 2, lut: 2, marzec: 3,
  kwiecien: 4, "kwiecień": 4, kwi: 4, maj: 5, czerwiec: 6, cze: 6,
  lipiec: 7, lip: 7, sierpien: 8, "sierpień": 8, sie: 8,
  wrzesien: 9, "wrzesień": 9, wrz: 9, pazdziernik: 10,
  "październik": 10, paz: 10, "paź": 10, listopad: 11, lis: 11,
  grudzien: 12, "grudzień": 12, gru: 12,
};

// Headings in English, Polish and Dutch (Muhammad, 2026-12-25: CVs
// come in many formats and languages; the parser backup must not
// depend on English headings). Diacritic-free variants included
// because some PDFs extract Polish letters without accents.
const SECTION_HEADERS: { key: string; re: RegExp }[] = [
  { key: "summary", re: /^(profile|summary|about(?: me)?|professional summary|personal statement|objective|career objective|profil(?: zawodowy)?|podsumowanie(?: zawodowe)?|o mnie|profiel|profielschets|samenvatting|over mij)\s*$/i },
  { key: "experience", re: /^(experience|work experience|professional background|career summary|career path|my journey|where i worked|employment(?: history| background)?|professional experience|work history|career history|relevant experience|doświadczenie(?: zawodowe)?|doswiadczenie(?: zawodowe)?|historia zatrudnienia|przebieg pracy|ervaring|werkervaring|loopbaan|arbeidsverleden)\s*$/i },
  { key: "skills", re: /^(skills|technical skills|core competencies|key skills|areas of expertise|competencies|what i do best|strengths|digital skills|communication skills|organisational skills|organizational skills|technical competences|job-related skills|umiejętności|umiejetnosci|kompetencje|kwalifikacje|vaardigheden|competenties|kennis en vaardigheden)\s*$/i },
  { key: "education", re: /^(education|qualifications|academic background|academic history|where i studied|education and training|training|wykształcenie|wyksztalcenie|edukacja|opleiding|opleidingen|onderwijs)\s*$/i },
  { key: "contact", re: /^(contact(?: information| details)?|personal details|personal information|kontakt|dane osobowe|dane kontaktowe|contactgegevens|persoonlijke gegevens)\s*$/i },
  { key: "languages", re: /^(languages|language skills|spoken languages|mother tongue\(s\)|other language\(s\)|language competences|języki(?: obce)?|jezyki(?: obce)?|znajomość języków|znajomosc jezykow|talen|talenkennis|sprachen)\s*$/i },
  { key: "software", re: /^(software skills|software|it skills|computer skills|umiejętności komputerowe|computerkennis)\s*$/i },
  { key: "personality", re: /^(personality|personal qualities|traits|osobowość|osobowosc|persoonlijkheid)\s*$/i },
];

// Two-column CVs print two headings on one extracted line
// ("SKILLS PERSONALITY", "SOFTWARE SKILLS LANGUAGES"). Each side
// owns one column of the lines below it.
const DUAL_HEADING_RE =
  /^(skills|software skills|umiejętności|umiejetnosci|vaardigheden)\s+(personality|languages|języki|jezyki|talen|osobowość|osobowosc)$/i;

function dualHeadingKeys(line: string): [string, string] | null {
  const keyOf = (label: string) =>
    SECTION_HEADERS.find((h) => h.re.test(label.trim()))?.key;
  const m = line.trim().match(DUAL_HEADING_RE);
  if (m) {
    const left = keyOf(m[1]);
    const right = keyOf(m[2]);
    return left && right ? [left, right] : null;
  }
  // "Talen & Vaardigheden", "Skills | Languages", "Języki / Umiejętności"
  const parts = line.split(/\s*[&|/]\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length === 2) {
    const left = keyOf(parts[0]);
    const right = keyOf(parts[1]);
    if (left && right && left !== right) return [left, right];
  }
  return null;
}

// Month plus year must match as one token ("Aug 2019"), otherwise the
// range regex matches the bare year and every start month becomes
// January. Bare month and bare year stay as fallbacks.
const MONTH_TOKEN =
  "(?:Jan(?:uary|uari)?|Feb(?:ruary|ruari)?|Ma(?:r(?:ch)?|art|rzec)|Mrt|Apr(?:il)?|Kwi(?:ecien|ecie\u0144)?|May|Mei|Maj|Jun(?:e|i)?|Cze(?:rwiec)?|Jul(?:y|i)?|Lip(?:iec)?|Aug(?:ust|ustus)?|Sie(?:rpien|rpie\u0144)?|Sep(?:t(?:ember)?)?|Wrz(?:esien|esie\u0144)?|Oct(?:ober)?|Okt(?:ober)?|Pa(?:z|zdziernik|\u017Adziernik|\u017A)|Nov(?:ember)?|Lis(?:topad)?|Dec(?:ember)?|Gru(?:dzien|dzie\u0144)?|Sty(?:czen|cze\u0144)?|Lut(?:y)?)";
const DATE_TOKEN =
  `(?:${MONTH_TOKEN}\\.?\\s+\\d{4}|\\d{4}[.]\\d{1,2}|\\d{1,2}[.\\/-]\\d{4}|\\d{4})`;

const DATE_RANGE_RE = new RegExp(
  `(${DATE_TOKEN})\\s*(?:[-–—~]|\\bto\\b|\\btot\\b|\\bdo\\b)\\s*(Present|Current|Now|Heden|Tot heden|Nu|Obecnie|Aktualnie|${DATE_TOKEN})`,
  "i"
);

const JOB_TITLE_HINT =
  /\b(manager|receptionist|assistant|director|coordinator|specialist|supervisor|agent|clerk|host|server|chef|concierge|housekeeper|waiter|bartender|administrator|officer|associate|engineer|developer|analyst|consultant|lead|head|intern|trainee|executive|representative|technician|operator|driver|nurse|teacher|accountant|designer|marketer|sales|cashier|secretary|waitress|waiter|porter|steward|sommelier|front desk|guest relations|hospitality)\b/i;

const CATEGORY_KEYWORDS: Record<string, RegExp> = {
  Hospitality: /\bhospitality|hotel|resort|motel|inn\b|front desk|reception|concierge|housekeeping|banquet|guest service|food and beverage|f\s*&\s*b\b|restaurant|barista|sommelier|hostess|bellhop|valet|lodging/i,
  "Customer Service": /\bcustomer service|call center|help desk|client support|guest relations/i,
  Retail: /\bretail|store associate|shop assistant|merchandis/i,
  Healthcare: /\bhealthcare|hospital|clinic|nurse|medical|care assistant/i,
  "IT / Technology": /\bit\b|technology|tech support|information technology/i,
  "Software Engineering": /\bsoftware|developer|programmer|full[\s-]?stack|backend|frontend/i,
  Construction: /\bconstruction|carpenter|electrician|plumber|site supervisor/i,
  "Finance & Accounting": /\bfinance|accounting|bookkeep|audit|payroll/i,
  "Logistics & Supply Chain": /\blogistics|warehouse|supply chain|inventory|dispatch/i,
  "Transportation & Driving": /\bdriver|delivery|courier|transport|truck/i,
  "Cleaning & Facilities": /\bcleaning|janitor|facilities|maintenance/i,
  "Beauty & Wellness": /\bbeauty|salon|spa|wellness|massage|cosmetolog/i,
  "Education & Training": /\beducation|teacher|tutor|instructor|training/i,
  Sales: /\bsales|business development|account executive/i,
  Marketing: /\bmarketing|social media|brand|content/i,
};

function normalizeText(text: string): string {
  return text
    .replace(/[\uE000-\uF8FF]+/g, "\u0001")
    .replace(/\r\n/g, "\n")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Repairs PDF lines where each character was extracted as a separate token. */
function normalizeJoinedFragment(fragment: string): string {
  if (fragment.length <= 3) return fragment;
  return fragment.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

export function repairFragmentedLine(line: string): string {
  const parts = line.split(/\s+/).filter(Boolean);
  if (parts.length < 6) return line;

  const singleCharCount = parts.filter((p) => p.length === 1 && /[A-Za-z0-9.@]/.test(p)).length;
  if (singleCharCount / parts.length < 0.55) return line;

  const out: string[] = [];
  let buffer = "";
  for (const part of parts) {
    if (part.length === 1 && /[A-Za-z0-9.@]/.test(part)) {
      buffer += part;
      continue;
    }
    if (buffer) {
      out.push(normalizeJoinedFragment(buffer));
      buffer = "";
    }
    out.push(part);
  }
  if (buffer) out.push(normalizeJoinedFragment(buffer));
  return out.join(" ");
}

function repairFragmentedText(text: string): string {
  return text.split("\n").map(repairFragmentedLine).join("\n");
}

export function isGarbledBio(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  const words = trimmed.split(/\s+/);
  const singleChars = words.filter((w) => w.length === 1).length;
  if (words.length > 8 && singleChars / words.length > 0.35) return true;
  if (/@|mailto:|tel:|mobile\s*:|\+\d{6,}/i.test(trimmed)) return true;
  // A section header leaking into the bio means garbled extraction,
  // but the plain word "skills" inside a summary sentence is normal
  // prose and must not reject the whole bio (2026-12-25 live
  // failure). Only a header at the start or on its own line counts.
  if (
    /(^|\n)\s*(PROFESSIONAL SUMMARY|WORK HISTORY|SKILLS|CONTACT INFORMATION)\s*(\n|:|$)/i.test(
      trimmed
    ) &&
    trimmed.length > 100
  ) {
    return true;
  }
  return false;
}

function pageItemsToLines(items: PdfTextItem[]): string[] {
  const rows = items
    .filter((it) => !!it.str.trim())
    .map((it) => ({ y: it.transform[5], x: it.transform[4], w: it.width ?? 0, str: it.str.trim() }));

  rows.sort((a, b) => b.y - a.y || a.x - b.x);

  const lines: string[] = [];
  let currentY = Number.POSITIVE_INFINITY;
  let currentLine = "";
  let prevEndX = 0;
  const yTolerance = 4;

  for (const row of rows) {
    if (currentY - row.y > yTolerance) {
      if (currentLine.trim()) lines.push(repairFragmentedLine(currentLine.trim()));
      currentLine = row.str;
      currentY = row.y;
    } else {
      // A wide horizontal gap is a column break in two-column
      // CVs; mark it so the parser can split left/right columns.
      const gap = row.x - prevEndX;
      const sep = currentLine && gap > 45 ? " | " : " ";
      currentLine = currentLine ? `${currentLine}${sep}${row.str}` : row.str;
    }
    prevEndX = row.x + row.w;
  }
  if (currentLine.trim()) lines.push(repairFragmentedLine(currentLine.trim()));
  return lines;
}

/**
 * Last-resort text from raw PDF items: join every item string in
 * reading order, using the item end-of-line markers. Used when the
 * line-grouped extraction yields too little text (unusual layouts
 * can defeat the grouping), so a normal text PDF still sends real
 * text to the analysis instead of nothing.
 */
export function rawItemsToText(items: PdfTextItem[]): string {
  let out = "";
  for (const item of items) {
    const str = item.str ?? "";
    if (!str) continue;
    out += out && !out.endsWith("\n") && !out.endsWith(" ") ? ` ${str}` : str;
    if ((item as { hasEOL?: boolean }).hasEOL) out += "\n";
  }
  return normalizeText(out);
}

export async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const pageTexts: string[] = [];
  const rawPageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const items = content.items as PdfTextItem[];
    const lines = pageItemsToLines(items);
    pageTexts.push(lines.join("\n"));
    rawPageTexts.push(rawItemsToText(items));
  }

  const grouped = repairFragmentedText(normalizeText(pageTexts.join("\n\n")));
  if (grouped.length >= 40) return grouped;

  // The grouped lines came out near-empty. Fall back to the raw
  // item join so any text the PDF carries still reaches the
  // analysis; only a truly textless PDF returns near-empty here.
  const raw = repairFragmentedText(normalizeText(rawPageTexts.join("\n\n")));
  return raw.length > grouped.length ? raw : grouped;
}

/** Headings often carry emoji/icons ("💼 Work Experience:"). */
export function stripHeadingDecor(line: string): string {
  return line
    // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
    .replace(/\u0001/g, " ")
    // eslint-disable-next-line no-misleading-character-class -- Intentional: strips leading emoji, variation selectors and joiners from CV lines.
    .replace(/^[\s\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F\u200D•·\-*#>]+/u, "")
    .replace(/[:：]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSections(text: string): Map<string, string> {
  const lines = text.split("\n");
  const sections = new Map<string, string>();
  let currentKey = "body";
  let dualKeys: [string, string] | null = null;
  const buffers = new Map<string, string[]>();

  const push = (key: string, line: string) => {
    const buf = buffers.get(key) ?? [];
    buf.push(line);
    buffers.set(key, buf);
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const dual = dualHeadingKeys(stripHeadingDecor(line));
    if (dual) {
      dualKeys = dual;
      currentKey = dual[0];
      continue;
    }
    const header = SECTION_HEADERS.find((h) => h.re.test(stripHeadingDecor(line)));
    if (header) {
      dualKeys = null;
      currentKey = header.key;
      continue;
    }
    if (dualKeys) {
      // Split the two columns: icon glyphs (\u0001) or the column
      // gap marker separate left from right. First real segment is
      // the left column, last real segment the right column; any
      // rating glyphs between them drop out as empty segments.
      const segments = line
        // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
        .split(/\u0001|\s\|\s/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (segments.length >= 2) {
        push(dualKeys[0], segments[0]);
        push(dualKeys[1], segments[segments.length - 1]);
        continue;
      }
      if (segments.length === 1) {
        // No column marker survived extraction: a lone known
        // language name belongs to the right (languages) column,
        // not the left skills column (Gabriella signup 2026-12-25:
        // languages stayed empty until re-upload).
        const lone = segments[0].replace(/[●○★☆•·]/g, " ").trim();
        const langKey = dualKeys.find((k) => k === "languages");
        const firstToken = lone.split(/[-:\s,]/)[0];
        if (langKey && (canonicalLanguage(firstToken) || /^(nederlands|engels|pools|duits|polski|angielski)$/i.test(firstToken))) {
          push(langKey, segments[0]);
        } else {
          push(dualKeys.find((k) => k !== "languages") ?? dualKeys[0], segments[0]);
        }
        continue;
      }
      continue;
    }
    push(currentKey, line);
  }

  for (const [key, buf] of buffers) {
    const content = buf.join("\n").trim();
    if (content) sections.set(key, content);
  }
  return sections;
}

function parseMonthYear(token: string): string | null {
  const t = token.trim();
  if (/^\d{4}-\d{2}$/.test(t)) return t;

  const ymd = t.match(/^(\d{4})[.](\d{1,2})$/);
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, "0")}`;

  const slash = t.match(/^(\d{1,2})[./-](\d{4})$/);
  if (slash) return `${slash[2]}-${slash[1].padStart(2, "0")}`;

  const monthYear = t.match(/^([A-Za-zÀ-ÿ]+)\.?\s+(\d{4})$/);
  if (monthYear) {
    const month = MONTH_NAMES[monthYear[1].toLowerCase()];
    if (month) return `${monthYear[2]}-${String(month).padStart(2, "0")}`;
  }

  const yearOnly = t.match(/^(\d{4})$/);
  if (yearOnly) return `${yearOnly[1]}-01`;

  return null;
}

function parseDateRange(text: string): {
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  remainder: string;
} | null {
  const since = text.match(
    new RegExp(`\\b(?:since|from)\\s+(${DATE_TOKEN})`, "i"),
  );
  if (since) {
    const start = parseMonthYear(since[1]);
    if (start) {
      return {
        startDate: start,
        endDate: null,
        isCurrent: true,
        remainder: text.replace(since[0], "").replace(/\s*[|•·,–—-]\s*$/, "").trim(),
      };
    }
  }
  const openEnded = text.match(
    new RegExp(`(${DATE_TOKEN})\\s*(?:[-–—]|\\bto\\b)\\s*(?:date)?\\s*$`, "i"),
  );
  if (openEnded && /[-–—]\s*$|to\s+date\s*$/i.test(text.trim())) {
    const start = parseMonthYear(openEnded[1]);
    if (start) {
      return {
        startDate: start,
        endDate: null,
        isCurrent: true,
        remainder: text.replace(openEnded[0], "").replace(/\s*[|•·,–—-]\s*$/, "").trim(),
      };
    }
  }
  const match = text.match(DATE_RANGE_RE);
  if (!match) return null;

  const startDate = parseMonthYear(match[1]);
  if (!startDate) return null;

  const endToken = match[2];
  const isCurrent = /present|current|now|heden|nu|obecnie|aktualnie/i.test(endToken);
  const endDate = isCurrent ? null : parseMonthYear(endToken);

  const remainder = text.replace(match[0], "").replace(/\s*[|•·,–—-]\s*$/, "").trim();
  return { startDate, endDate, isCurrent, remainder };
}

export function inferCategory(title: string, company: string, context = ""): string {
  const blob = `${title} ${company} ${context}`.toLowerCase();
  for (const category of jobCategories) {
    const re = CATEGORY_KEYWORDS[category];
    if (re?.test(blob)) return category;
  }
  return "Other";
}

function looksLikeJobTitle(line: string): boolean {
  const s = line.trim();
  if (s.length < 3 || s.length > 90) return false;
  if (/@|https?:|www\.|linkedin|phone|email|\(\d{3}\)/i.test(s)) return false;
  if (DATE_RANGE_RE.test(s)) return false;
  if (/^(skills|education|experience|summary|profile|contact)\b/i.test(s)) return false;
  return JOB_TITLE_HINT.test(s);
}

function looksLikeName(line: string): boolean {
  const s = line.trim();
  if (s.length < 3 || s.length > 50) return false;
  if (s.includes(",") || /@|\d{3}|http|linkedin|curriculum vitae|resume|cv\b/i.test(s)) return false;
  const words = s.split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  return words.every((w) => /^[A-ZÀ-ÿ][a-zà-ÿ'`-]{1,}$/.test(w) || /^[A-Z]{2,}$/.test(w));
}

function looksLikeNameWord(word: string): boolean {
  const w = word.trim();
  return w.length >= 2 && w.length <= 24 && /^[A-ZÀ-ÿ][a-zà-ÿ'`-]+$/.test(w);
}

function isContactLine(line: string): boolean {
  return /@|https?:|www\.|linkedin|phone|tel:|mobile|\(\d{3}\)|\+\d{5,}/i.test(line);
}

function isSectionHeaderLine(line: string): boolean {
  return SECTION_HEADERS.some((h) => h.re.test(stripHeadingDecor(line)));
}

function parseLocationLine(line: string): { city?: string; country?: string } {
  const trimmed = line.trim().replace(/\.$/, "");
  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
  // "City, Country" and the common three-part form
  // "City, Region, Country" (2026-12-25 live failure: a real CV
  // headed "Zaandam, Amsterdam, Netherlands" filled no location).
  if (parts.length < 2 || parts.length > 3) return {};
  if (!parts.every((p) => /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s.'()-]{0,38}[A-Za-zÀ-ÿ]$/.test(p))) {
    return {};
  }
  if (parts[0].split(/\s+/).length > 3) return {};

  if (parts.length === 3) {
    const withCountry = resolveCityCountrySync(parts[0], parts[2]);
    if (withCountry.city && withCountry.country) return withCountry;
    return resolveCityCountrySync(parts[0], parts[1]);
  }
  return resolveCityCountrySync(parts[0], parts[1]);
}

function parseMergedNameLocationLine(line: string): {
  name?: string;
  city?: string;
  country?: string;
} | null {
  const match = line.trim().match(/^(.+),\s*(.+)$/);
  if (!match) return null;

  const before = match[1].trim();
  const after = match[2].trim();
  const words = before.split(/\s+/);
  if (words.length < 3) return null;
  if (!looksLikeNameWord(words[0]) || !looksLikeNameWord(words[1])) return null;

  const name = `${words[0]} ${words[1]}`;
  const cityPart = words.slice(2).join(" ");
  if (!cityPart) return null;

  const location = resolveCityCountrySync(cityPart, after);
  if (!location.city || !location.country) return null;

  return { name, ...location };
}

function locationOverlapsName(locationCity: string, name?: string): boolean {
  if (!name) return false;
  const nameWords = new Set(name.toLowerCase().split(/\s+/).filter(Boolean));
  const cityWords = locationCity.toLowerCase().split(/\s+/).filter(Boolean);
  const overlap = cityWords.filter((w) => nameWords.has(w));
  return overlap.length >= 2 || (overlap.length === 1 && cityWords.length > 1);
}

/**
 * Postcode + city header with no comma or country
 * ("NW23TN London", "1011 AB Amsterdam", "00-001 Warszawa").
 * The postcode format names the country; the city is the word
 * after it (or before it).
 */
function parsePostcodeLocation(line: string): { city?: string; country?: string } {
  // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
  const clean = line.replace(/\u0001/g, " ").replace(/\s+/g, " ").trim();
  const cityAfter = (rest: string) => {
    const m = rest.trim().match(/^([A-ZÀ-ÿ][a-zà-ÿ]+(?:\s[A-ZÀ-ÿ][a-zà-ÿ]+)?)\b/);
    return m?.[1];
  };
  let m = clean.match(/\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b\s+(.+)$/i);
  if (m) { const city = cityAfter(m[1]); if (city) return { city, country: "United Kingdom" }; }
  m = clean.match(/\b\d{4}\s?[A-Z]{2}\b\s+(.+)$/);
  if (m) { const city = cityAfter(m[1]); if (city) return { city, country: "Netherlands" }; }
  m = clean.match(/\b\d{2}-\d{3}\b\s+(.+)$/);
  if (m) { const city = cityAfter(m[1]); if (city) return { city, country: "Poland" }; }
  m = clean.match(/^([A-ZÀ-ÿ][a-zà-ÿ]+(?:\s[A-ZÀ-ÿ][a-zà-ÿ]+)?)\s+\d{4}\s?[A-Z]{2}\b/);
  if (m) return { city: m[1], country: "Netherlands" };
  m = clean.match(/^([A-ZÀ-ÿ][a-zà-ÿ]+(?:\s[A-ZÀ-ÿ][a-zà-ÿ]+)?)\s+\d{2}-\d{3}\b/);
  if (m) return { city: m[1], country: "Poland" };
  m = clean.match(/\b\d{5}\b\s+(.+)$/);
  if (m) {
    const city = cityAfter(m[1]);
    if (city) {
      const resolved = resolveCityCountrySync(city, city);
      if (resolved.city && resolved.country) return resolved;
    }
  }
  return {};
}

function parseHeaderFields(lines: string[]): {
  name?: string;
  city?: string;
  country?: string;
} {
  // Header only: stop at the first section heading so employer
  // lines under Werkervaring/Experience can never be read as the
  // candidate's home city (2026-12-25 Dutch signup: location
  // became "- Cafe De Pijp, Netherlands").
  const rawLines = lines.slice(0, 12).map((l) => l.trim()).filter(Boolean);
  const firstSection = rawLines.findIndex((l) => isSectionHeaderLine(l));
  const headerLines = (firstSection === -1 ? rawLines : rawLines.slice(0, firstSection))
    .filter((l) => !isContactLine(l));

  let name: string | undefined;
  let city: string | undefined;
  let country: string | undefined;

  for (let i = 0; i < headerLines.length; i++) {
    const merged = parseMergedNameLocationLine(headerLines[i]);
    if (merged?.name) {
      name = merged.name;
      city = merged.city;
      country = merged.country;
      break;
    }
  }

  if (!name) {
    for (let i = 0; i < headerLines.length; i++) {
      const line = headerLines[i];
      if (line.includes(",")) continue;

      if (looksLikeName(line)) {
        name = line;
        break;
      }

      const next = headerLines[i + 1];
      if (next && !next.includes(",") && looksLikeNameWord(line) && looksLikeNameWord(next)) {
        name = `${line} ${next}`;
        break;
      }
    }
  }

  if (!city || !country) {
    for (const line of rawLines.slice(0, firstSection === -1 ? undefined : firstSection)) {
      const parsed = parsePostcodeLocation(line);
      if (parsed.city && parsed.country && !locationOverlapsName(parsed.city, name)) {
        city = parsed.city;
        country = parsed.country;
        break;
      }
    }
  }

  if (!city || !country) {
    for (const line of headerLines) {
      if (!line.includes(",")) continue;
      const parsed = parseLocationLine(line);
      if (!parsed.city || !parsed.country) continue;
      if (locationOverlapsName(parsed.city, name)) continue;
      city = parsed.city;
      country = parsed.country;
      break;
    }
  }

  // Step 3.4: many CVs put the location on the contact line itself
  // ("sara@example.com | +31 6 0000 0000 | Amsterdam, Netherlands"),
  // which headerLines excludes. Scan contact-line segments too.
  if (!city || !country) {
    const rawHeader = rawLines.slice(0, firstSection === -1 ? undefined : firstSection);
    outer: for (const line of rawHeader) {
      const segments = line.split(/[|•·]/).map((s) => s.trim()).filter(Boolean);
      for (const segment of segments) {
        if (!segment.includes(",")) continue;
        const parsed = parseLocationLine(segment);
        if (!parsed.city || !parsed.country) continue;
        if (locationOverlapsName(parsed.city, name)) continue;
        city = parsed.city;
        country = parsed.country;
        break outer;
      }
    }
  }

  return { name, city, country };
}

function parseSkillsSection(section: string): string[] {
  const skills = new Set<string>();
  const lines = section.split("\n").map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    const cleaned = line
      // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
      .replace(/\u0001/g, " ")
      .replace(/^[-•*·]\s*/, "")
      .replace(/[●○★☆■□▮▯█░▒▓⬤◯]+/g, " ")
      .replace(/\b\d+(?:\.\d+)?\s*\/\s*\d+\b/g, " ")
      .replace(/\b\d{1,3}\s*%/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[-–—:|]+$/, "")
      .trim();
    if (!cleaned) continue;

    // Long comma-separated skill lines are the common CV form; the
    // old 60-character line cap skipped them whole (2026-12-25).
    if (cleaned.includes(",")) {
      for (const part of cleaned.split(/[,;|/]/)) {
        const skill = part.trim();
        if (skill.length >= 2 && skill.length <= 40) skills.add(skill);
      }
    } else if (cleaned.length >= 2 && cleaned.length <= 40) {
      skills.add(cleaned);
    }
  }

  return [...skills].slice(0, 20);
}

function parseSummarySection(section: string): string {
  const lines = section
    .split("\n")
    // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
    .map((l) => l.replace(/\u0001/g, " ").trim())
    .filter((l) => l && !SECTION_HEADERS.some((h) => h.re.test(l)));

  const paragraphs: string[] = [];
  let current = "";

  for (const line of lines) {
    if (DATE_RANGE_RE.test(line)) break;
    // A summary sentence naming a job title ("HR and Operations
    // Manager with 8+ years...") is summary text, not a job line.
    // Only a short title-like line after some summary text ends it
    // (2026-12-25 live failure: the first line broke the parse and
    // the bio stayed empty).
    if (current && line.length <= 60 && looksLikeJobTitle(line)) break;
    if (/^[-•*·]/.test(line)) break;
    current = current ? `${current} ${line}` : line;
    if (current.length > 80 && /[.!?]$/.test(line)) {
      paragraphs.push(current);
      current = "";
    }
  }
  if (current) paragraphs.push(current);

  const bio = paragraphs.join(" ").replace(/\s+/g, " ").trim();
  if (bio.length < 40 || isGarbledBio(bio)) return "";
  return bio.slice(0, 1200);
}

function parseExperienceBlock(titleLine: string, detailLine: string): ParsedExperience | null {
  const rangeOnTitle = parseDateRange(titleLine);
  const rangeOnDetail = parseDateRange(detailLine);

  let title = titleLine.trim();
  let company = "";
  let startDate = "";
  let endDate: string | null = null;
  let isCurrent = false;

  if (rangeOnDetail) {
    title = titleLine.trim();
    const parts = rangeOnDetail.remainder.split(/\s*[|@•·–—-]\s*/).map((p) => p.trim()).filter(Boolean);
    if (!title && parts.length >= 2) {
      // One-line form: "Title – Company, City | Jan 2026 – Present"
      // carries title, company and dates on a single line, so there
      // is no separate title line. Split the remainder instead of
      // dropping the whole entry (2026-12-25 live failure).
      title = parts[0];
      company = parts.slice(1).join(", ").replace(/,\s*$/, "").trim();
    } else {
      company = parts[0] || rangeOnDetail.remainder || "Unknown employer";
    }
    startDate = rangeOnDetail.startDate;
    endDate = rangeOnDetail.endDate;
    isCurrent = rangeOnDetail.isCurrent;
  } else if (rangeOnTitle) {
    const beforeDates = titleLine.slice(0, titleLine.toLowerCase().indexOf(rangeOnTitle.startDate.slice(0, 4))).trim();
    const chunks = (beforeDates || rangeOnTitle.remainder)
      .split(/\s*[|@•·–—-]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    title = chunks[0] || "Role";
    company = chunks[1] || chunks[0] || "Unknown employer";
    if (chunks.length === 1) company = rangeOnTitle.remainder || company;
    startDate = rangeOnTitle.startDate;
    endDate = rangeOnTitle.endDate;
    isCurrent = rangeOnTitle.isCurrent;
  } else {
    const atMatch = detailLine.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
    if (atMatch) {
      title = titleLine.trim() || atMatch[1].trim();
      company = atMatch[2].replace(DATE_RANGE_RE, "").trim();
    } else {
      const split = detailLine.split(/\s*[|•·–—-]\s*/);
      title = titleLine.trim() || split[0]?.trim() || "";
      company = split[1]?.replace(DATE_RANGE_RE, "").trim() || split[0]?.replace(DATE_RANGE_RE, "").trim() || "";
    }

    const fallbackRange = parseDateRange(detailLine) || parseDateRange(titleLine);
    if (!fallbackRange) return null;
    startDate = fallbackRange.startDate;
    endDate = fallbackRange.endDate;
    isCurrent = fallbackRange.isCurrent;
  }

  title = title.replace(DATE_RANGE_RE, "").replace(/\s*[|•·–—-]\s*$/, "").trim();
  company = company.replace(DATE_RANGE_RE, "").trim();

  if (!title || title.length < 2) return null;
  if (!company) company = "Unknown employer";
  if (!startDate) return null;

  return {
    title: title.slice(0, 120),
    company: company.slice(0, 120),
    startDate,
    endDate,
    isCurrent,
    category: inferCategory(title, company),
  };
}

function extractExperiences(text: string): ParsedExperience[] {
  const sections = splitSections(text);
  const source = sections.get("experience") || text;
  // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
  const lines = source.split("\n").map((l) => l.replace(/\u0001/g, " ").trim()).filter(Boolean);
  const found: ParsedExperience[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] || "";
    const hasDate =
      DATE_RANGE_RE.test(line) || DATE_RANGE_RE.test(next) ||
      /\b(since|from)\s+(\d{4}|[A-Za-z]+\s+\d{4})/i.test(line) ||
      /\b(since|from)\s+(\d{4}|[A-Za-z]+\s+\d{4})/i.test(next) ||
      /\d{4}\s+to\s+date\s*$/i.test(line) ||
      /\d{4}\s*[-–—]\s*$/.test(line);

    if (!hasDate) continue;

    let exp: ParsedExperience | null = null;

    if (DATE_RANGE_RE.test(next) && !/^[-•*·]/.test(line) && looksLikeJobTitle(line)) {
      exp = parseExperienceBlock(line, next);
      i += 1;
    } else if (
      DATE_RANGE_RE.test(line) &&
      next &&
      !/^[-•*·]/.test(next) &&
      next.trim().length <= 50 &&
      // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
      looksLikeJobTitle(next.replace(/\u0001/g, "").trim())
    ) {
      // Date + company on one line, job title on the next
      // ("08.2023 - 12.2025  Roni's Bagel Bakery – London" /
      // "Manager"). The company may wrap with a dash-country
      // line before the title.
      // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
      exp = parseExperienceBlock(next.replace(/\u0001/g, "").trim(), line);
      i += 1;
    } else if (
      DATE_RANGE_RE.test(line) &&
      /^[-–—]\s*[A-Z][A-Za-z ]+$/.test(next) &&
      lines[i + 2] &&
      // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
      looksLikeJobTitle(lines[i + 2].replace(/\u0001/g, "").trim())
    ) {
      // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
      exp = parseExperienceBlock(lines[i + 2].replace(/\u0001/g, "").trim(), `${line} ${next}`);
      i += 2;
    } else if (DATE_RANGE_RE.test(line) || parseDateRange(line)) {
      const prev = lines[i - 1] || "";
      // A bullet line from the previous job is never this job's
      // title, even when it contains a title word like "Lead".
      if (!/^[-•*·]/.test(prev) && looksLikeJobTitle(prev)) {
        exp = parseExperienceBlock(prev, line);
      } else {
        exp = parseExperienceBlock("", line);
      }
    }

    if (!exp) continue;
    const key = `${exp.title}|${exp.company}|${exp.startDate}`
      .toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9|]/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(exp);
  }

  return found.slice(0, 12);
}

/**
 * Read spoken languages from the CV: the Languages section first
 * (comma or line separated, proficiency notes stripped), then a
 * scan of the whole text for known language names near proficiency
 * words. Only canonical app language names are returned, capped
 * at 8. Client-side counterpart to the AI languages field, so
 * languages still fill when the AI call fails.
 */
export function parseResumeLanguages(text: string): string[] {
  const sections = splitSections(normalizeText(text));
  const found: string[] = [];
  const seen = new Set<string>();
  const LANGUAGE_ALIASES: Record<string, string> = {
    polski: "Polish", angielski: "English", niemiecki: "German",
    niderlandzki: "Dutch", holenderski: "Dutch", francuski: "French",
    "hiszpański": "Spanish", hiszpanski: "Spanish", "włoski": "Italian",
    wloski: "Italian", "ukraiński": "Ukrainian", ukrainski: "Ukrainian",
    rosyjski: "Russian", nederlands: "Dutch", engels: "English",
    duits: "German", frans: "French", spaans: "Spanish", pools: "Polish",
    italiaans: "Italian", oekrains: "Ukrainian", russisch: "Russian",
  };
  const add = (raw: string) => {
    const labelled = raw.match(
      /^(?:mother tongue|native language|other languages?|languages?)\s*:\s*(.+)$/i,
    );
    const cleaned = (labelled ? labelled[1] : raw)
      .replace(/\b[ABC][12]\b/g, " ")
      // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
      .replace(/\u0001/g, " ")
      .replace(/[●○★☆•·]/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return;
    const firstWord = cleaned.split(/[-:\s]/)[0].toLowerCase();
    const canonical =
      canonicalLanguage(cleaned) ??
      canonicalLanguage(cleaned.split(/[-:]/)[0]) ??
      canonicalLanguage(firstWord) ??
      LANGUAGE_ALIASES[firstWord] ??
      null;
    if (!canonical) return;
    const key = canonical.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    found.push(canonical);
  };

  const section = sections.get("languages");
  if (section) {
    // eslint-disable-next-line no-control-regex -- Intentional: \u0001 is the internal column sentinel (\u0000 in resumeFormats) stripped/split on here.
    for (const part of section.split(/[,;|/\n\u0001]/)) {
      add(part.replace(/^[-•*·]\s*/, ""));
      if (found.length >= 8) return found;
    }
  }

  if (found.length === 0) {
    // Fallback scan: known language names mentioned with a
    // proficiency marker ("Dutch (native)", "English: fluent").
    const proficiency = /(native|fluent|advanced|intermediate|basic|mother tongue|proficient|conversational|bilingual|vloeiend|moedertaal|ojczysty|biegły|biegly|zaawansowany|komunikatywny|podstawowy)/i;
    for (const line of normalizeText(text).split("\n")) {
      if (!proficiency.test(line)) continue;
      for (const lang of ALL_LANGUAGES) {
        if (new RegExp(`\\b${lang.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(line)) {
          add(lang);
        }
      }
      if (found.length >= 8) break;
    }
  }
  return found.slice(0, 8);
}

export function parseResumeText(text: string): ParsedResume {
  const normalized = normalizeText(text);
  const sections = splitSections(normalized);
  const lines = normalized.split("\n").map((l) => l.trim()).filter(Boolean);

  const header = parseHeaderFields(lines);

  const bio = parseSummarySection(sections.get("summary") || "");

  const skills = [
    ...(sections.get("skills") ? parseSkillsSection(sections.get("skills")!) : []),
    ...(sections.get("software") ? parseSkillsSection(sections.get("software")!) : []),
  ].filter((v, i, a) => a.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i).slice(0, 20);

  const experiences = extractExperiences(normalized);

  return {
    name: header.name,
    bio: bio || undefined,
    city: header.city,
    country: header.country,
    skills,
    experiences,
    languages: parseResumeLanguages(normalized),
  };
}

export async function parseResumePdf(file: File): Promise<ParsedResume> {
  await preloadCitiesData();
  const text = await extractTextFromPdf(file);
  if (!text || text.length < 40) {
    throw new Error("Could not read enough text from this PDF");
  }
  return parseResumeText(text);
}
