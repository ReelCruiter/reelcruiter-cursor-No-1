import type { ParsedResume } from "@/lib/resumeParse";
import { isGarbledBio } from "@/lib/resumeParse";
import type { ProfileData } from "@/lib/profileStore";
import type { Experience } from "@/lib/models";
import { canonicalLanguage, normaliseLanguageInput } from "@/lib/languages";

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
  bioSource?: "ai" | "cv_summary" | "none";
  aiError?: "quota" | "unconfigured" | "rejected" | "network" | "auth" | "provider" | "no_cv" | "unknown";
  /** Step 1.1 404 fix: the browser could not extract usable text (e.g. an
   * image-only PDF), so analysis must run against the stored CV after the
   * upload + profile save complete. uploadResumeFile sequences that. */
  needsStoredCvAnalysis?: boolean;
}

/**
 * Last-resort fallback when AI generation truly fails: the summary written
 * in the user's own CV, lightly trimmed to its first sentences. Used only
 * when no fresh AI bio exists, and the UI tells the user honestly.
 */
export function trimCvSummary(summary: string): string {
  const clean = summary.trim().replace(/\s+/g, " ");
  if (!clean) return "";
  // The About field holds at most 100 words: keep whole sentences
  // only, never cut mid-sentence, and always end with a full stop.
  const MAX_WORDS = 100;
  const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;
  const withFullStop = (t: string) => {
    const trimmed = t.trim().replace(/[,;:]+$/, "");
    return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  };

  if (wordCount(clean) <= MAX_WORDS) return withFullStop(clean);

  const sentences = clean.match(/[^.!?]+[.!?]+["')\]]*\s*/g) ?? [];
  let out = "";
  let count = 0;
  for (const sentence of sentences) {
    const w = wordCount(sentence);
    if (count + w > MAX_WORDS) break;
    out += sentence;
    count += w;
  }
  if (out.trim()) return withFullStop(out);

  // One sentence longer than the whole budget: cut at a word
  // boundary (still never mid-word) and close with a full stop.
  return withFullStop(clean.split(/\s+/).slice(0, MAX_WORDS).join(" "));
}

/**
 * Update 10 (Muhammad's decision): re-uploading a CV when one is
 * already stored ONLY replaces the file — no AI analysis, no bio /
 * skills / experiences changes. The full extraction flow runs only
 * on the first upload (no stored CV yet).
 */
export function isCvReupload(resumeUrl: string | null | undefined): boolean {
  return Boolean(resumeUrl?.trim());
}

function shouldFillBio(current: string, parsed: string): boolean {
  const cur = current.trim();
  if (!cur) return true;
  if (isGarbledBio(cur)) return true;
  return cur.length < 50 && parsed.length > cur.length + 20;
}

function experienceKey(title: string, company: string): string {
  return `${title.toLowerCase().trim()}|${company.toLowerCase().trim()}`;
}

export function buildProfilePatchFromResume(
  profile: ProfileData,
  parsed: ParsedResume,
  options?: {
    aiBio?: string;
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
  // Update 10 (Muhammad's decision): the bio is written automatically
  // only when it is empty (first upload). On re-upload, an existing
  // bio — AI-written or hand-edited — is left completely untouched;
  // the upload updates the CV file, skills and experiences only.
  // Users who want a new bio edit it themselves in Edit Profile.
  // A garbled placeholder does not count as an existing bio.
  const bioPresent = profile.bio.trim().length > 0 && !isGarbledBio(profile.bio);
  if (!bioPresent) {
    if (options?.aiBio?.trim()) {
      patch.bio = options.aiBio.slice(0, 1200);
      patch.bioUserEdited = false;
    } else if (parsed.bio && shouldFillBio(profile.bio, parsed.bio)) {
      patch.bio = trimCvSummary(parsed.bio);
      patch.bioUserEdited = false;
    }
  }
  // Step 3.4: CV location fills the profile location only when empty,
  // and city/country fill independently (a CV may name just one).
  // The client parse wins; the AI's city/country fill whatever the
  // parse missed (2026-12-21: contact-line locations the parser
  // skipped left the profile blank).
  const city = parsed.city || options?.aiCity || "";
  const country = parsed.country || options?.aiCountry || "";
  if (city && !profile.city.trim()) {
    patch.city = city;
  }
  if (country && !profile.country.trim()) {
    patch.country = country;
  }

  // Languages fill only when the profile has none yet. AI languages
  // win; the parsed CV languages are the fallback. Names map to the
  // app's canonical spellings, capped at 8 like the picker.
  if ((profile.languages ?? []).length === 0) {
    const source =
      options?.aiLanguages && options.aiLanguages.length > 0
        ? options.aiLanguages
        : (parsed.languages ?? []);
    const languages = mapResumeLanguages(source);
    if (languages.length > 0) {
      patch.languages = languages;
    }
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
  const existing = new Set(profile.skills.map((s) => s.name.toLowerCase().trim()));
  const seen = new Set<string>();
  const out: string[] = [];

  for (const skill of skills) {
    const trimmed = skill.trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length < 2 || trimmed.length > 40) continue;
    if (existing.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 8) break;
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
  const existing = new Set(experiences.map((e) => experienceKey(e.title, e.company)));
  return parsed.experiences.filter((exp) => !existing.has(experienceKey(exp.title, exp.company)));
}
