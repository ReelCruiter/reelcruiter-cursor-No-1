/**
 * Step 3.4: experience date parsing/formatting.
 *
 * Stored experience dates are "YYYY-MM" from the picker, but older and
 * CV-created rows can carry full dates ("YYYY-MM-DD") or other shapes.
 * The editor dropdowns showed Month/Year placeholders for those rows
 * because the old parser accepted only strict "YYYY-MM". Parsing here
 * is tolerant so saved values always show in the editor.
 */

/**
 * Display title for an experience card. CV imports can land a
 * row with a blank title (heading-only entry); never render an
 * empty heading: fall back to the company, then "Experience".
 */
export function experienceDisplayTitle(exp: {
  title?: string | null;
  company?: string | null;
}): string {
  return exp.title?.trim() || exp.company?.trim() || "Experience";
}

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function valid(year: number, month: number): boolean {
  return year >= 1950 && year <= 2100 && month >= 1 && month <= 12;
}

/**
 * Parse a stored experience date into { year, month } ("YYYY", "MM").
 * Accepts YYYY-MM, YYYY-MM-DD, YYYY/MM, YYYY-M, MM/YYYY, and
 * "Jan 2023" / "January 2023". Returns empty strings when unreadable.
 */
export function parseYearMonth(value: string | null | undefined): { year: string; month: string } {
  const text = (value ?? "").trim();
  if (!text) return { year: "", month: "" };

  let m = text.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (valid(year, month)) return { year: m[1], month: pad2(month) };
    return { year: "", month: "" };
  }

  m = text.match(/^(\d{1,2})[-/](\d{4})$/);
  if (m) {
    const month = Number(m[1]);
    const year = Number(m[2]);
    if (valid(year, month)) return { year: m[2], month: pad2(month) };
    return { year: "", month: "" };
  }

  m = text.match(/^([A-Za-z]{3,9})\.?\s+(\d{4})$/);
  if (m) {
    const name = m[1].toLowerCase();
    const idx = MONTH_NAMES.findIndex((full) => full.startsWith(name.slice(0, 3)) && name.length >= 3);
    const year = Number(m[2]);
    if (idx >= 0 && valid(year, idx + 1)) return { year: m[2], month: pad2(idx + 1) };
    return { year: "", month: "" };
  }

  m = text.match(/^(\d{4})$/);
  if (m && valid(Number(m[1]), 1)) return { year: m[1], month: "01" };

  return { year: "", month: "" };
}

export function toYearMonth(year: string, month: string): string {
  if (!year || !month) return "";
  return `${year}-${month}`;
}

/** Normalise any stored date to "YYYY-MM" ("" when unreadable). */
export function normalizeYearMonth(value: string | null | undefined): string {
  const { year, month } = parseYearMonth(value);
  return toYearMonth(year, month);
}

/**
 * "Jan 2023" for display. Year-only values stay year-only ("2022",
 * never "undefined 2022" or an invented January), and unreadable
 * values show nothing instead of raw junk like "undefined".
 */
export function formatMonthYear(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  if (!text || /^(undefined|null|nan)$/i.test(text)) return "";
  if (/^\d{4}$/.test(text) && valid(Number(text), 1)) return text;
  const { year, month } = parseYearMonth(text);
  if (!year || !month) return "";
  return `${MONTH_SHORT[Number(month) - 1]} ${year}`;
}

export interface ExperienceDateFields {
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
}

/** "Jan 2023 to Present" / "Jun 2021 to Feb 2023". */
export function formatExperienceRange(exp: ExperienceDateFields): string {
  const start = formatMonthYear(exp.startDate);
  const end = exp.isCurrent ? "Present" : formatMonthYear(exp.endDate);
  if (start && end) return `${start} to ${end}`;
  return start || end || "";
}
