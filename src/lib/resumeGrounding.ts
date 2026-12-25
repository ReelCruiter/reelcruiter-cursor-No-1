/**
 * Grounding (research 2026-12-25): schema-valid is not true.
 * AI experiences/languages/places must be supported by the CV
 * text itself; unsupported entries are dropped, never shown.
 * Skills stay inferred by design (Muhammad rule) and are
 * sanitised elsewhere.
 */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/gi, "l")
    .toLowerCase();

const tokens = (s: string) =>
  fold(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

export function groundedInText(value: string, cvText: string): boolean {
  if (!value.trim() || !cvText.trim()) return false;
  const hay = fold(cvText);
  if (hay.includes(fold(value.trim()))) return true;
  const parts = tokens(value);
  if (parts.length === 0) return false;
  const hits = parts.filter((t) => hay.includes(t)).length;
  return hits / parts.length >= 0.6;
}

const LANGUAGE_ALIASES: Record<string, string[]> = {
  dutch: ["dutch", "nederlands", "niderlandzki", "holenderski"],
  english: ["english", "engels", "angielski"],
  polish: ["polish", "pools", "polski"],
  german: ["german", "duits", "niemiecki", "deutsch"],
  french: ["french", "frans", "francuski"],
  spanish: ["spanish", "spaans", "hiszpanski"],
};

export function languageGrounded(language: string, cvText: string): boolean {
  const aliases = LANGUAGE_ALIASES[language.toLowerCase()] ?? [language.toLowerCase()];
  const hay = fold(cvText);
  return aliases.some((a) => new RegExp(`\\b${a}\\b`).test(hay));
}

export interface CvParseMetrics {
  textLength: number;
  bio: boolean;
  skills: number;
  experiences: number;
  languages: number;
  location: boolean;
  source: string;
  errorCode?: string;
}

/** Observability: structured, no CV content, safe to log. */
export function logCvParseMetrics(m: CvParseMetrics): void {
  console.info("[cv-parse-metrics]", m);
}
