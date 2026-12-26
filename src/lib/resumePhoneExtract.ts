/**
 * Robust unlocked-contact extraction (2026-12-26).
 *
 * Muhammad's question after the +31 6 miss: "There might be
 * hundreds of more formats that it can miss. What about them?"
 * Regex grouping patches will always miss the next format, so
 * candidates are proposed permissively and decided by Google's
 * libphonenumber numbering-plan rules (libphonenumber-js/max),
 * scored by context (label, header, near email, mobile first)
 * and dropped in known non-phone contexts (dates/DOB, postcodes,
 * KvK/BTW/BSN/PESEL/NIP, IBAN, salary, order/invoice IDs).
 *
 * The library (~145 KB metadata) is dynamic-imported here, and
 * this module is only reached from the unlocked applicant
 * profile, so normal visitors never download it.
 *
 * Corpus: src/lib/phoneCorpus.json (124 cases). New real-world
 * misses get added as corpus cases first, then fixed by
 * tier/context rules, never by adding a grouping regex.
 */

export interface ExtractedPhone {
  /** International display, e.g. "+31 6 1234 5678". */
  display: string;
  /** E.164, e.g. "+31612345678". */
  e164: string;
  extension: string | null;
  /** tel: href, with ;ext= when an extension exists. */
  href: string;
  country: string | null;
  isMobile: boolean;
  /** True when the CV labels it WhatsApp or links wa.me. */
  whatsapp: boolean;
}

export interface ExtractedContact {
  email: string | null;
  phones: ExtractedPhone[];
  linkedin: string | null;
  /** wa.me link when the CV mentions WhatsApp for a number. */
  whatsappUrl: string | null;
}

type CountryCode = string;

/** Pilot-first region order for hint derivation fallbacks. */
const REGION_ORDER: CountryCode[] = [
  "NL", "PL", "GB", "PK", "DE", "BE", "FR", "ES", "IT", "IE",
  "UA", "RO", "BG", "TR", "IN", "US",
];

const COUNTRY_NAME_TO_CODE: Record<string, CountryCode> = {
  netherlands: "NL", nederland: "NL", holland: "NL",
  poland: "PL", polska: "PL",
  "united kingdom": "GB", england: "GB", scotland: "GB", wales: "GB",
  pakistan: "PK", germany: "DE", deutschland: "DE",
  belgium: "BE", "belgië": "BE", belgie: "BE",
  france: "FR", spain: "ES", "españa": "ES", espana: "ES",
  italy: "IT", italia: "IT", ireland: "IE",
  ukraine: "UA", romania: "RO", bulgaria: "BG",
  turkey: "TR", "türkiye": "TR", india: "IN",
  "united states": "US", usa: "US",
};

const CITY_TO_CODE: Record<string, CountryCode> = {
  amsterdam: "NL", zaandam: "NL", rotterdam: "NL", utrecht: "NL",
  "den haag": "NL", "the hague": "NL", eindhoven: "NL", groningen: "NL",
  warszawa: "PL", warsaw: "PL", "kraków": "PL", krakow: "PL",
  "gdańsk": "PL", gdansk: "PL", "poznań": "PL", poznan: "PL",
  "wrocław": "PL", wroclaw: "PL",
  london: "GB", manchester: "GB", birmingham: "GB",
  lahore: "PK", karachi: "PK", islamabad: "PK", faisalabad: "PK",
  berlin: "DE", "münchen": "DE", munich: "DE", hamburg: "DE",
  brussels: "BE", brussel: "BE", antwerp: "BE", antwerpen: "BE",
  paris: "FR", madrid: "ES", barcelona: "ES", rome: "IT", roma: "IT",
  milan: "IT", milano: "IT", dublin: "IE", kyiv: "UA", kiev: "UA",
  bucharest: "RO", bucuresti: "RO", sofia: "BG", istanbul: "TR",
  delhi: "IN", mumbai: "IN",
};

/** Label words that also hint the number's country. */
const LABEL_REGION_HINTS: [RegExp, CountryCode][] = [
  [/\b(mobiel|telefoon|gsm)\b/i, "NL"],
  [/\b(telefon komórkowy|komórkowy|kom\.|numer telefonu)\b/i, "PL"],
  [/\bteléfono\b/i, "ES"],
  [/\bhandy\b/i, "DE"],
];

const PHONE_LABEL_RE =
  /(phone|tel(?:ephone|efon|éfono)?|mobile|mobiel|cell|whatsapp|gsm|handy|telefon|numer telefonu|komórkowy|kom\.|mob\.|☎|📱|📞|✆)/i;

const REJECT_LABEL_RE =
  /\b(kvk|btw|vat|bsn|pesel|nip|iban|order|invoice|factuur|bestelling|student id|passport|paspoort|id number|account|rekening|salary|salaris|tracking|reference|ref\.?|customer number|klantnummer)\b/i;

/** Normalize unicode digits/spaces/dashes 1:1 where possible. */
export function normalizeContactText(text: string): string {
  return text
    .replace(/[\uFF10-\uFF19]/g, (c) => String(c.charCodeAt(0) - 0xff10))
    .replace(/＋/g, "+")
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ")
    .replace(/[\u2010-\u2015]/g, "-")
    // "(+48) 512..." -> "+48 512..."
    .replace(/\(\+(\d{1,4})\)/g, "+$1")
    // International "00" prefix -> "+". Postcodes like "00-001"
    // are safe: there the 00 is followed by a dash, not digits
    // forming a country code run.
    .replace(/(^|[^\d+])00(?=\d{2,3}[\s()./-]*\d)/g, "$1+");
}

function regionHintsFromText(text: string, explicit?: string | null): CountryCode[] {
  const hints: CountryCode[] = [];
  const add = (code?: CountryCode | null) => {
    if (code && !hints.includes(code)) hints.push(code);
  };
  if (explicit) {
    const e = explicit.trim();
    if (/^[A-Za-z]{2}$/.test(e)) add(e.toUpperCase());
    add(COUNTRY_NAME_TO_CODE[e.toLowerCase()]);
    add(CITY_TO_CODE[e.toLowerCase()]);
    // "Amsterdam, Netherlands" style profile location.
    for (const part of e.split(",")) {
      add(COUNTRY_NAME_TO_CODE[part.trim().toLowerCase()]);
      add(CITY_TO_CODE[part.trim().toLowerCase()]);
    }
  }
  const head = text.slice(0, 1500).toLowerCase();
  for (const [name, code] of Object.entries(COUNTRY_NAME_TO_CODE)) {
    if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(head)) add(code);
  }
  for (const [city, code] of Object.entries(CITY_TO_CODE)) {
    if (new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(head)) add(code);
  }
  for (const [re, code] of LABEL_REGION_HINTS) {
    if (re.test(text)) add(code);
  }
  return hints;
}

interface Candidate {
  e164: string;
  display: string;
  country: string | null;
  isMobile: boolean;
  valid: boolean;
  possible: boolean;
  extension: string | null;
  start: number;
  end: number;
  raw: string;
  international: boolean;
  labelled: boolean;
  whatsapp: boolean;
  header: boolean;
  nearEmail: boolean;
  score: number;
}

// Real date shapes only: a phone like +31-6-1234-5678 must not
// be swallowed as a "date" (31-6-1234 is not a plausible date).
const DATE_SPAN_RE =
  /\b(?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}|(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:\/\d{2})?|(?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}\s*[-–—]\s*(?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}|(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2})\b/g;

function overlapsRejectedSpan(text: string, start: number, end: number): boolean {
  for (const m of text.matchAll(DATE_SPAN_RE)) {
    const s = m.index ?? 0;
    if (start < s + m[0].length && end > s) return true;
  }
  return false;
}

function lineContext(text: string, start: number, end: number) {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const lineEndIdx = text.indexOf("\n", end);
  const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
  const before = text.slice(lineStart, start);
  const line = text.slice(lineStart, lineEnd);
  const lineIndex = text.slice(0, lineStart).split("\n").length - 1;
  return { before, line, lineIndex };
}

export async function extractPhonesFromText(
  rawText: string,
  explicitRegionHint?: string | null,
): Promise<ExtractedPhone[]> {
  const text = normalizeContactText(rawText);
  const lib = await import("libphonenumber-js/max");
  const hints = regionHintsFromText(text, explicitRegionHint);
  const emailIndex = text.search(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);

  const candidates = new Map<string, Candidate>();

  const consider = (
    found: { number: any; startsAt: number; endsAt: number },
    regionUsed: CountryCode | undefined,
  ) => {
    const num = found.number;
    const start = found.startsAt;
    const end = found.endsAt;
    const raw = text.slice(start, end);
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) return;
    if (/[€$£%]/.test(raw)) return;
    if (overlapsRejectedSpan(text, start, end)) return;

    const { before, line, lineIndex } = lineContext(text, start, end);
    // Reject labelled IDs / money / order numbers on the same line
    // before the candidate ("KvK: 12345678", "Order #5235...").
    if (REJECT_LABEL_RE.test(before.slice(-40))) return;
    if (/[€$£]\s*$/.test(before.slice(-4))) return;
    // Times and coordinates never carry a country/trunk shape the
    // library validates, but guard the raw forms anyway.
    if (/^\d{1,2}:\d{2}/.test(raw.trim())) return;

    const labelled = PHONE_LABEL_RE.test(before.slice(-40));
    const whatsapp = /whatsapp/i.test(before.slice(-40)) || /wa\.me|api\.whatsapp/i.test(before.slice(-40));
    const header = lineIndex < 8;
    const nearEmail = emailIndex >= 0 && Math.abs(emailIndex - start) < 160;
    const international = /^\s*\+/.test(raw) || /wa\.me|api\.whatsapp|tel:/i.test(before.slice(-40));
    const valid = num.isValid();
    const possible = num.isPossible();
    if (!valid && !possible) return;

    // Tier rules: bare national numbers are never guessed. Without
    // a region hint or label/header context, only international
    // forms and trunk-prefixed (0...) pilot-default numbers pass.
    const bareNational = !international && !/^\s*\(?0/.test(raw);
    if (bareNational && !regionUsed && !labelled) return;
    if (bareNational && regionUsed && hints.length === 0 && !labelled && !header) return;
    // Unlabelled body text: strict validity only, and it must sit
    // in the contact zone (header or near the email).
    if (!labelled && !header && !nearEmail && !valid) return;
    if (!labelled && !header && !nearEmail && !international && hints.length === 0) return;
    // Possible-but-not-valid only with a label or header context.
    if (!valid && !labelled && !header) return;

    // Extension the library does not know: Dutch toestel,
    // Polish w./wew., generic ext./x after the number.
    let extension: string | null = num.ext ?? null;
    if (!extension) {
      const after = text.slice(end, end + 24);
      const extMatch = after.match(/^\s*(?:toestel|wew\.?|w\.|ext\.?|extension|x)\s*(\d{1,6})\b/i);
      if (extMatch) extension = extMatch[1];
    }

    const type = typeof num.getType === "function" ? num.getType() : undefined;
    const isMobile = type === "MOBILE" || type === "FIXED_LINE_OR_MOBILE";
    const score =
      (whatsapp ? 50 : 0) +
      (labelled ? 40 : 0) +
      (header ? 20 : 0) +
      (nearEmail ? 10 : 0) +
      (isMobile ? 15 : 0) +
      (valid ? 5 : 0) -
      Math.min(lineIndex, 20);

    const e164 = num.number as string;
    const existing = candidates.get(e164);
    const candidate: Candidate = {
      e164,
      display: num.formatInternational(),
      country: num.country ?? null,
      isMobile,
      valid,
      possible,
      extension,
      start,
      end,
      raw,
      international,
      labelled,
      whatsapp,
      header,
      nearEmail,
      score,
    };
    if (!existing || candidate.score > existing.score) {
      candidates.set(e164, candidate);
    }
  };

  // International forms (+CC / 00CC already normalized).
  for (const found of lib.findPhoneNumbersInText(text)) {
    consider(found, undefined);
  }
  // National forms for each hinted region.
  for (const region of hints) {
    for (const found of lib.findPhoneNumbersInText(text, region as any)) {
      consider(found, region);
    }
  }
  // Pilot default: Dutch trunk numbers (06..., 020...) even when
  // the CV carries no location hint. Bare no-trunk numbers are
  // still rejected by the tier rules above.
  if (!hints.includes("NL")) {
    for (const found of lib.findPhoneNumbersInText(text, "NL" as any)) {
      const raw = text.slice(found.startsAt, found.endsAt);
      // Paired grouping "06 12 34 56 78" is French-style and
      // ambiguous without a hint; never guess its country.
      if (/^\(?0\d(?:[\s.-]\d{2}){4}$/.test(raw.trim())) continue;
      if (/^\s*\(?0/.test(raw)) consider(found, "NL");
    }
  }
  // Permissive candidate pass: findPhoneNumbersInText only
  // returns strictly-valid numbers, so possible-but-not-valid
  // numbers in labelled/header context (new ranges, reserved
  // ranges like GB 07700 900xxx) need proposing by shape and
  // deciding by parse + tier rules in consider().
  const CANDIDATE_RE = /\+?\(?\d[\d\s()./-]{6,}\d/g;
  for (const m of text.matchAll(CANDIDATE_RE)) {
    const raw = m[0];
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) continue;
    const start = m.index ?? 0;
    const regionsToTry: (CountryCode | undefined)[] = raw.trimStart().startsWith("+")
      ? [undefined]
      : hints.length
        ? hints
        : /^\s*\(?0/.test(raw) &&
            !/^\(?0\d(?:[\s.-]\d{2}){4}$/.test(raw.trim())
          ? ["NL"]
          : [];
    for (const region of regionsToTry) {
      try {
        const num = lib.parsePhoneNumber(raw, region as any);
        if (num && (num.isValid() || num.isPossible())) {
          consider(
            { number: num, startsAt: start, endsAt: start + raw.length },
            region,
          );
        }
      } catch {
        // Shape proposed, numbering plan said no.
      }
    }
  }
  // wa.me / api.whatsapp.com / tel: links carry bare digits.
  for (const m of text.matchAll(/(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=|tel:\+?)(\+?\d{7,15})/gi)) {
    const digits = m[1].replace(/\D/g, "");
    try {
      const num = lib.parsePhoneNumber(`+${digits}`);
      if (num && (num.isValid() || num.isPossible())) {
        consider(
          { number: num, startsAt: m.index ?? 0, endsAt: (m.index ?? 0) + m[0].length },
          undefined,
        );
        const c = candidates.get(num.number as string);
        if (c) {
          c.whatsapp = /wa\.me|whatsapp/i.test(m[0]);
          c.labelled = true;
          c.score += 60;
        }
      }
    } catch {
      // Not a parseable link number; ignore.
    }
  }

  const ranked = [...candidates.values()].sort((a, b) => b.score - a.score);
  // Show up to two: the best, plus a second only when it is also
  // labelled/header/international (e.g. NL + PL numbers).
  const chosen = ranked.filter(
    (c, i) => i === 0 || (i === 1 && (c.labelled || c.header || c.international)),
  );

  return chosen.map((c) => ({
    display: c.extension ? `${c.display} ext. ${c.extension}` : c.display,
    e164: c.e164,
    extension: c.extension,
    href: `tel:${c.e164}${c.extension ? `;ext=${c.extension}` : ""}`,
    country: c.country,
    isMobile: c.isMobile,
    whatsapp: c.whatsapp,
  }));
}

const EMAIL_CANDIDATE_RE =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const OBFUSCATED_EMAIL_RE =
  /([A-Za-z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\{at\}|\sat\s)\s*([A-Za-z0-9-]+(?:\s*(?:\[dot\]|\(dot\)|\{dot\}|\sdot\s|\.)\s*[A-Za-z0-9-]+)+)/gi;
const REJECT_EMAIL_LOCAL = /^(no-?reply|do-?not-?reply|postmaster|abuse|mailer-daemon)$/i;

export function extractEmailFromText(rawText: string): string | null {
  const text = normalizeContactText(rawText).replace(/mailto:/gi, " ");
  const found: string[] = [];
  for (const m of text.matchAll(EMAIL_CANDIDATE_RE)) {
    const email = m[0].replace(/[.,;:]+$/, "").toLowerCase();
    if (!REJECT_EMAIL_LOCAL.test(email.split("@")[0])) found.push(email);
  }
  if (found.length) return found[0];
  for (const m of text.matchAll(OBFUSCATED_EMAIL_RE)) {
    const domain = m[2]
      .replace(/\s*(?:\[dot\]|\(dot\)|\{dot\}|\sdot\s)\s*/gi, ".")
      .replace(/\s+/g, "")
      .toLowerCase();
    const email = `${m[1].toLowerCase()}@${domain}`;
    if (/\.[a-z]{2,}$/.test(domain) && !REJECT_EMAIL_LOCAL.test(m[1])) {
      return email;
    }
  }
  return null;
}

export function extractLinkedinFromText(rawText: string): string | null {
  const text = normalizeContactText(rawText);
  const m = text.match(
    /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(in|pub)\/([A-Za-z0-9\-_%]+)/i,
  );
  if (!m) return null;
  const slug = m[2].replace(/[-_]+$/, "");
  if (slug.length < 3) return null;
  return `https://www.linkedin.com/${m[1].toLowerCase()}/${slug}`;
}

export async function extractContactDetails(
  text: string,
  explicitRegionHint?: string | null,
): Promise<ExtractedContact> {
  const phones = await extractPhonesFromText(text, explicitRegionHint);
  const whatsappPhone = phones.find((p) => p.whatsapp);
  return {
    email: extractEmailFromText(text),
    phones,
    linkedin: extractLinkedinFromText(text),
    whatsappUrl: whatsappPhone
      ? `https://wa.me/${whatsappPhone.e164.replace(/\D/g, "")}`
      : null,
  };
}
