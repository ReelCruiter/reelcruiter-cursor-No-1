import type { ParsedResume } from "@/lib/resumeParse";
import { isGarbledBio } from "@/lib/resumeParse";
import type { ProfileData } from "@/lib/profileStore";
import type { Experience } from "@/lib/models";
import { canonicalLanguage, normaliseLanguageInput } from "@/lib/languages";
import { canonicalSkillKey } from "@/lib/skillCanonical";
import { isPlausibleCityName } from "@/lib/locationResolve";

/**
 * Most skills a profile holds from CV uploads. Once the profile
 * reaches this many, further uploads add none: the skills area is
 * done, and Muhammad's fill-only-empty-areas rule (2026-12-21)
 * means uploads must not keep growing it. Existing skills are
 * never removed by an upload, even above the cap.
 */
export const MAX_PROFILE_SKILLS = 12;

export interface ApplyResumeResult {
  bio: boolean;
  name: boolean;
  location: boolean;
  skills: number;
  experiences: number;
  /** Languages filled from the CV (0 when none or already set). */
  languages?: number;
  aiSource?: "ai" | "fallback";
  /** Where the applied/suggested bio came from (Update 10): drives
   * the honest, non-error toast wording. */
  bioSource?: "ai" | "composed" | "none";
  aiError?: "quota" | "unconfigured" | "rejected" | "network" | "auth" | "provider" | "no_cv" | "unknown";
  /** Step 1.1 404 fix: the browser could not extract usable text (e.g. an
   * image-only PDF), so analysis must run against the stored CV after the
   * upload + profile save complete. uploadResumeFile sequences that. */
  needsStoredCvAnalysis?: boolean;
}

/**
 * Muhammad's rule (2026-12-25): the About is always written fresh,
 * never the CV summary pasted in. The AI writes it; when the AI is
 * unavailable we compose a short first-person About from parsed
 * facts only (roles, employers, skills, location). The CV summary
 * text itself is never used as the About. With too few facts we
 * leave the About empty and the toast says so honestly.
 */
function normalizeForCompare(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

/** True when a bio reuses a 7-word phrase from the CV summary. */
export function bioLooksCopiedFromSummary(bio: string, summary?: string): boolean {
  if (!summary) return false;
  const bioWords = normalizeForCompare(bio).split(" ").filter(Boolean);
  const summaryNorm = ` ${normalizeForCompare(summary)} `;
  for (let i = 0; i + 7 <= bioWords.length; i++) {
    if (summaryNorm.includes(` ${bioWords.slice(i, i + 7).join(" ")} `)) return true;
  }
  return false;
}

export function composeFallbackBio(
  parsed: ParsedResume,
  options?: { aiSkills?: string[]; aiCity?: string; aiCountry?: string; profileCity?: string; profileCountry?: string }
): string {
  const roles = (parsed.experiences ?? [])
    .filter((e) => e.title?.trim())
    .slice(0, 2)
    .map((e) => e.company?.trim() ? `a ${e.title.trim()} at ${e.company.trim()}` : `a ${e.title.trim()}`);
  const skillSource = options?.aiSkills?.length ? options.aiSkills : (parsed.skills ?? []);
  const skills = skillSource.map((x) => x.trim()).filter(Boolean).slice(0, 3).map((x) => x.toLowerCase());
  const city = parsed.city || options?.aiCity || options?.profileCity || "";
  const country = parsed.country || options?.aiCountry || options?.profileCountry || "";
  if (!roles.length && skills.length < 2) return "";
  const sentences: string[] = [];
  if (roles.length === 2) sentences.push(`I have worked as ${roles[0]} and as ${roles[1]}.`);
  else if (roles.length === 1) sentences.push(`I have worked as ${roles[0]}.`);
  if (skills.length >= 2) {
    const list = skills.length === 3 ? `${skills[0]}, ${skills[1]} and ${skills[2]}` : `${skills[0]} and ${skills[1]}`;
    sentences.push(`My strengths include ${list}.`);
  } else if (skills.length === 1) {
    sentences.push(`One of my strengths is ${skills[0]}.`);
  }
  if (city || country) {
    sentences.push(`I am based in ${[city, country].filter(Boolean).join(", ")}, and I bring a practical, people-first approach to every team I join.`);
  } else {
    sentences.push("I bring a practical, people-first approach to every team I join.");
  }
  const bio = sentences.join(" ");
  return bioLooksCopiedFromSummary(bio, parsed.bio) ? "" : bio;
}

/**
 * Muhammad's rule (2026-12-21): it does not matter how many times
 * the CV is uploaded; every upload fills only the areas that are
 * not already done. This helper only tells whether a CV is already
 * stored (for honest "CV replaced" wording); it no longer gates
 * analysis. A stored CV with an empty bio, location, languages,
 * skills or experiences still gets those areas filled on the next
 * upload, which also recovers an interrupted first upload.
 */
export function isCvReupload(resumeUrl: string | null | undefined): boolean {
  return Boolean(resumeUrl?.trim());
}

/**
 * Canonical experience identity (2026-12-25 live bugs: 3 roles
 * became 6 via city/category company suffixes, then Polish
 * re-upload added duplicates when the city followed the company
 * name with no comma: "Restauracja Stare Miasto Kraków" vs
 * "Restauracja Stare Miasto"). Mirrors analyzeResumeContract.ts
 * and the edge function: keep in sync.
 */
function canonicalCompanyKey(company: string): string {
  const core = normalizeExperienceText(
    company.replace(/\([^)]*\)/g, " ").split(/[,/\u2013\u2014-]|\s+-\s+/)[0]
  );
  return core
    .replace(/\b(bv|b v|nv|n v|ltd|limited|inc|gmbh|holding|group|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalExperienceKey(
  title: string,
  company: string,
  startDate?: string | null
): string {
  const year = (String(startDate ?? "").match(/\d{4}/) ?? [""])[0];
  return `${normalizeExperienceText(title.replace(/\([^)]*\)/g, " "))}|${canonicalCompanyKey(company)}|${year}`;
}


const EXPERIENCE_SPECIAL_LETTERS: Record<string, string> = {
  "ł": "l", "ø": "o", "đ": "d", "ð": "d", "þ": "th", "ß": "ss",
  "æ": "ae", "œ": "oe", "ı": "i",
};

/** Lowercase, strip diacritics (incl. Polish ł, which NFD does not
 * decompose), and keep only [a-z0-9 ] so company/title variants in
 * any language compare on their core words. */
function normalizeExperienceText(text: string): string {
  return text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[łøđðþßæœı]/g, (c) => EXPERIENCE_SPECIAL_LETTERS[c] ?? c)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function experienceStartParts(startDate?: string | null): { year: string; month: string } {
  const s = String(startDate ?? "");
  const year = (s.match(/\d{4}/) ?? [""])[0];
  const monthMatch = s.match(/\d{4}-(\d{2})/);
  return { year, month: monthMatch ? monthMatch[1] : "" };
}

/**
 * Company cores overlap when one is the other plus trailing words
 * (2026-12-25 Polish live bug: existing "Restauracja Stare Miasto
 * Kraków" vs re-upload "Restauracja Stare Miasto", and "Sklep
 * Spożywczy Anna Tarnów" vs "Sklep Spożywczy Anna": the city sat
 * after the company name with no comma, so exact keys never
 * collided and re-upload added duplicates). Prefix or token-subset
 * overlap counts; sharing one generic word does not, so genuinely
 * different employers ("Hotel Alpha" vs "Hotel Beta", or the same
 * chain in two cities) stay separate.
 */
function companyCoresOverlap(a: string, b: string): boolean {
  if (!a || !b) return a === b;
  if (a === b) return true;
  // Spacing/diacritic extraction variants: "Żabka" vs "Ż abka"
  // normalise to "zabka" vs "z abka"; compact cores must match.
  const compactA = a.replace(/\s+/g, "");
  const compactB = b.replace(/\s+/g, "");
  if (compactA === compactB) return true;
  if (compactA.length >= 4 && compactB.length >= 4 &&
      (compactA.startsWith(compactB) || compactB.startsWith(compactA))) return true;
  const aTokens = a.split(" ").filter(Boolean);
  const bTokens = b.split(" ").filter(Boolean);
  const [shorter, longer] = aTokens.length <= bTokens.length ? [aTokens, bTokens] : [bTokens, aTokens];
  const isPrefix = shorter.every((t, i) => longer[i] === t);
  if (isPrefix) return true;
  if (shorter.length < 2) return false;
  const longerSet = new Set(longer);
  return shorter.every((t) => longerSet.has(t));
}

export type ExperienceIdentity = {
  title: string;
  company: string;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent?: boolean;
};

/**
 * One job, however the CV/AI/parser worded the company: same
 * canonical title, compatible start year/month (a year-only date
 * matches any month that year; two known different months or
 * years are different stints), and overlapping company cores.
 */
export function experiencesAreDuplicates(
  a: ExperienceIdentity,
  b: ExperienceIdentity
): boolean {
  const titleA = normalizeExperienceText(a.title.replace(/\([^)]*\)/g, " "));
  const titleB = normalizeExperienceText(b.title.replace(/\([^)]*\)/g, " "));
  if (!titleA || !titleB) return false;
  // Title variants of one job ("Team Member" vs "Senior Team
  // Member", Gabriella re-upload 2026-12-25 added a 7th duplicate):
  // token-subset titles count when company and year also match.
  const titleTokensA = titleA.split(" ");
  const titleTokensB = titleB.split(" ");
  const [shortT, longT] = titleTokensA.length <= titleTokensB.length
    ? [titleTokensA, titleTokensB] : [titleTokensB, titleTokensA];
  const startA = experienceStartParts(a.startDate);
  const startB = experienceStartParts(b.startDate);
  if (startA.year && startB.year && startA.year !== startB.year) return false;
  if (startA.month && startB.month && startA.month !== startB.month) return false;
  const companyA = canonicalCompanyKey(a.company);
  const companyB = canonicalCompanyKey(b.company);
  // DOCX live fail 2026-12-25: same 2 jobs arrived once with the
  // named employer and once as "Unknown employer" (parser could not
  // attach the company line), making 4 rows. Unknown/empty employer
  // is a wildcard when title and dates already match below.
  const unknownCompany = (c: string) => !c || c === "unknown employer" || c === "unknown";
  if (!unknownCompany(companyA) && !unknownCompany(companyB) &&
      !companyCoresOverlap(companyA, companyB))
    return false;
  // Heading-only entry: AI/parser emitted the employer heading
  // ("Roni's Cafe") as its own experience beside the real role
  // ("Manager" at Roni's) with the same dates. A title that is
  // just the company core is the same job, not a second one.
  const compact = (s: string) => s.replace(/\s+/g, "");
  const headingOnly = (title: string, company: string) =>
    Boolean(title && company) &&
    (compact(title) === compact(company) ||
      companyCoresOverlap(title, company));
  if ((headingOnly(titleA, companyA) || headingOnly(titleA, companyB) ||
       headingOnly(titleB, companyA) || headingOnly(titleB, companyB)) &&
      titleA !== titleB) {
    const endA2 = experienceStartParts(a.endDate);
    const endB2 = experienceStartParts(b.endDate);
    const sameEnd2 = (a.isCurrent && b.isCurrent) ||
      (!endA2.year || !endB2.year || endA2.year === endB2.year);
    if (sameEnd2) return true;
  }
  const overlap = shortT.filter((t) => longT.includes(t)).length;
  const titleMatch = titleA === titleB ||
    (shortT.length >= 2 && shortT.every((t) => longT.includes(t))) ||
    (overlap >= 1 && overlap / Math.max(shortT.length, 1) >= 0.5 && shortT.length >= 2);
  if (titleMatch) return true;
  // DOCX double-check 2026-12-25: AI translated titles, parser kept
  // original language, same employer + identical start/end produced
  // 4 rows from 2 jobs. Identical company and date span is one job
  // however the title was worded; promotion ladders differ by dates.
  const endA = experienceStartParts(a.endDate);
  const endB = experienceStartParts(b.endDate);
  const sameEnd = (a.isCurrent && b.isCurrent) ||
    (endA.year && endA.year === endB.year &&
      (!endA.month || !endB.month || endA.month === endB.month));
  return Boolean(startA.year && startA.year === startB.year && sameEnd);
}

/** First occurrence wins; later duplicates of a kept entry drop. */
export function dedupeResumeExperiences<
  T extends { title: string; company: string; startDate?: string | null },
>(list: T[]): T[] {
  const out: T[] = [];
  for (const exp of list) {
    const idx = out.findIndex((e) => experiencesAreDuplicates(e, exp));
    if (idx >= 0) {
      const kept = out[idx].company.trim().toLowerCase();
      const keptTitle = normalizeExperienceText(out[idx].title);
      const keptCompany = canonicalCompanyKey(out[idx].company);
      const keptIsHeading = Boolean(keptTitle && keptCompany) &&
        companyCoresOverlap(keptTitle, keptCompany);
      const newTitle = normalizeExperienceText(exp.title);
      const newIsHeading = Boolean(newTitle) &&
        companyCoresOverlap(newTitle, canonicalCompanyKey(exp.company));
      if (((kept === "unknown employer" || kept === "unknown" || !kept) &&
          exp.company.trim() && exp.company.trim().toLowerCase() !== "unknown employer") ||
          (keptIsHeading && !newIsHeading)) {
        out[idx] = exp;
      }
      continue;
    }
    out.push(exp);
  }
  return out;
}

export function buildProfilePatchFromResume(
  profile: ProfileData,
  parsed: ParsedResume,
  options?: {
    aiBio?: string;
    /** Skills from the AI result, used to compose a fallback About. */
    aiSkills?: string[];
    /** Languages from the AI result; the parsed CV languages are the fallback. */
    aiLanguages?: string[];
    /** City/country from the AI result, used when the client parse found none. */
    aiCity?: string;
    aiCountry?: string;
  }
): Partial<ProfileData> {
  const patch: Partial<ProfileData> = {};

  if (parsed.name && !profile.name.trim()) {
    patch.name = parsed.name;
  }
  // Muhammad's rule (2026-12-21): the bio is written automatically
  // only when it is empty or garbled, on any upload. A real
  // existing bio, AI-written or hand-edited, is never overwritten.
  // Users who want a new bio edit it themselves in Edit Profile.
  const bioPresent = profile.bio.trim().length > 0 && !isGarbledBio(profile.bio);
  if (!bioPresent) {
    const aiBio = options?.aiBio?.trim();
    if (aiBio && !bioLooksCopiedFromSummary(aiBio, parsed.bio)) {
      patch.bio = aiBio.slice(0, 1200);
      patch.bioUserEdited = false;
    } else {
      // AI unavailable or its bio copied the CV summary: compose
      // fresh from parsed facts, never paste the summary. Too few
      // facts leaves the About empty for Edit Profile.
      const composed = composeFallbackBio(parsed, {
        aiSkills: options?.aiSkills,
        aiCity: options?.aiCity,
        aiCountry: options?.aiCountry,
        profileCity: profile.city,
        profileCountry: profile.country,
      });
      if (composed) {
        patch.bio = composed;
        patch.bioUserEdited = false;
      }
    }
  }
  // Step 3.4: CV location fills the profile location only when empty,
  // and city/country fill independently (a CV may name just one).
  // The client parse wins; the AI's city/country fill whatever the
  // parse missed (2026-12-21: contact-line locations the parser
  // skipped left the profile blank).
  const parsedCity =
    parsed.city && isPlausibleCityName(parsed.city) ? parsed.city : "";
  const aiCity =
    options?.aiCity && isPlausibleCityName(options.aiCity)
      ? options.aiCity
      : "";
  const city = parsedCity || aiCity;
  const country = parsed.country || options?.aiCountry || "";
  if (city && !profile.city.trim()) {
    patch.city = city;
  }
  if (country && !profile.country.trim()) {
    patch.country = country;
  }

  // Languages (Muhammad's rule, 2026-12-21): a CV upload fills only
  // the areas not already done, on every upload. Languages found in
  // the CV that are not already on the profile are added; existing
  // ones are never removed. AI languages win; the parsed CV
  // languages are the fallback. Names map to the app's canonical
  // spellings, capped at 8 like the picker.
  const existingLanguages = profile.languages ?? [];
  // Merge both sources: a partial AI language list must not block
  // parsed languages filling the gaps (Dutch re-signup filled only
  // About/skills). Canonical dedupe below handles alias repeats.
  const languageSource = [
    ...(options?.aiLanguages ?? []),
    ...(parsed.languages ?? []),
  ];
  const mergedLanguages = mapResumeLanguages([
    ...existingLanguages,
    ...languageSource,
  ]);
  if (
    mergedLanguages.length > existingLanguages.length ||
    mergedLanguages.some((l, i) => l !== existingLanguages[i])
  ) {
    patch.languages = mergedLanguages;
  }

  return patch;
}

/**
 * Map raw CV language names to the app's canonical spellings,
 * deduped and capped at 8. Unknown names keep their cleaned,
 * title-cased form (the picker accepts custom languages too).
 */
export function mapResumeLanguages(raw: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const cleaned = item.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
    if (cleaned.length < 2) continue;
    const mapped = canonicalLanguage(cleaned) ?? normaliseLanguageInput(cleaned);
    if (!mapped) continue;
    const key = mapped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(mapped);
    if (out.length >= 8) break;
  }
  return out;
}

export function newSkillsToAdd(profile: ProfileData, skills: string[]): string[] {
  // Fill-only-empty (Muhammad, 2026-12-21; live retest 2026-12-25):
  // skills are one profile area. Once the profile has any skills,
  // that area is already done, so a CV re-upload adds none, even
  // when the AI infers new wordings. The caller reports
  // result.skills from this list, so the toast stays honest.
  if (profile.skills.length > 0) return [];

  const room = MAX_PROFILE_SKILLS - profile.skills.length;
  if (room <= 0) return [];

  // Canonical keys, not exact text: the AI rewords the same skill
  // between analyses ("Retail Operations" one upload, "Retail
  // Operations Management" the next), and exact matching let the
  // list grow 8 -> 10 -> 13 over three uploads of one CV.
  const existing = new Set(
    profile.skills.map((s) => canonicalSkillKey(s.name)).filter(Boolean)
  );
  const seen = new Set<string>();
  const out: string[] = [];

  for (const skill of skills) {
    const trimmed = skill.trim();
    const key = canonicalSkillKey(trimmed);
    if (trimmed.length < 2 || trimmed.length > 40 || !key) continue;
    if (existing.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= Math.min(8, room)) break;
  }

  return out;
}

export function newSkillsFromResume(profile: ProfileData, parsed: ParsedResume): string[] {
  return newSkillsToAdd(profile, parsed.skills);
}

export function newExperiencesFromResume(
  experiences: Experience[],
  parsed: ParsedResume
): ParsedResume["experiences"] {
  const known: ExperienceIdentity[] = experiences.map((e) => ({
    title: e.title,
    company: e.company,
    startDate: e.startDate,
    endDate: e.endDate,
    isCurrent: e.isCurrent,
  }));
  const out: ParsedResume["experiences"] = [];
  for (const rawExp of parsed.experiences) {
    // Blank-title guard: a heading-only entry keeps a readable
    // title (company, else "Experience") instead of landing as
    // an empty card heading.
    const exp = rawExp.title?.trim()
      ? rawExp
      : { ...rawExp, title: rawExp.company?.trim() || "Experience" };
    if (known.some((e) => experiencesAreDuplicates(e, exp))) continue;
    known.push(exp);
    out.push(exp);
  }
  return out;
}

/** Actual experiences gained by one upload, whatever saved them
 * (edge during analysis, or the client after). Toast counts use
 * this, never a partial insert count (signup said 2, gained 3). */
export function actualNewExperienceCount(before: number, after: number): number {
  return Math.max(0, after - before);
}
