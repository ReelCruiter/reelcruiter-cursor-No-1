import type { ParsedResume } from "@/lib/resumeParse";
import { isGarbledBio } from "@/lib/resumeParse";
import type { ProfileData } from "@/lib/profileStore";
import type { Experience } from "@/lib/models";

export interface ApplyResumeResult {
  bio: boolean;
  name: boolean;
  location: boolean;
  skills: number;
  experiences: number;
  aiSource?: "ai" | "fallback";
  aiError?: "quota" | "unconfigured" | "rejected" | "network" | "auth" | "provider" | "no_cv" | "unknown";
  /** Step 1.1: a new bio suggestion exists but the current bio was edited by
   * the user, so it was NOT applied. The UI asks Accept / Edit / Discard. */
  bioNeedsReview?: boolean;
  suggestedBio?: string;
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
  if (clean.length <= 600) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = "";
  for (const s of sentences) {
    if (out && (out + s).length > 600) break;
    out += s;
  }
  return (out || clean.slice(0, 600)).trim();
}

function shouldFillBio(current: string, parsed: string): boolean {
  const cur = current.trim();
  if (!cur) return true;
  if (isGarbledBio(cur)) return true;
  return cur.length < 50 && parsed.length > cur.length + 20;
}

export function shouldApplyAiBio(current: string, aiBio: string): boolean {
  const next = aiBio.trim();
  if (!next) return false;
  const cur = current.trim();
  if (!cur) return true;
  if (isGarbledBio(cur)) return true;
  if (cur.length < 80) return true;
  return false;
}

function experienceKey(title: string, company: string): string {
  return `${title.toLowerCase().trim()}|${company.toLowerCase().trim()}`;
}

/**
 * Step 1.1: a bio the user edited by hand is never overwritten by a CV
 * upload without asking. Returns the suggested replacement bio when the user
 * should be asked (Accept / Edit / Discard), or null when no review is
 * needed (bio untouched, empty, or the suggestion matches the current bio).
 */
export function bioReviewSuggestion(
  profile: ProfileData,
  parsed: ParsedResume,
  aiBio?: string
): string | null {
  const current = profile.bio.trim();
  if (!profile.bioUserEdited || !current) return null;

  const candidate = aiBio?.trim()
    ? aiBio.slice(0, 1200)
    : parsed.bio && shouldFillBio(profile.bio, parsed.bio)
      ? parsed.bio
      : "";
  if (!candidate.trim()) return null;
  if (candidate.trim() === current) return null;
  return candidate;
}

export function buildProfilePatchFromResume(
  profile: ProfileData,
  parsed: ParsedResume,
  options?: { aiBio?: string; replaceBioOnUpload?: boolean }
): Partial<ProfileData> {
  const patch: Partial<ProfileData> = {};

  if (parsed.name && !profile.name.trim()) {
    patch.name = parsed.name;
  }
  // Step 1.1: never overwrite a hand-edited bio here; the caller surfaces
  // bioReviewSuggestion() to the user instead.
  const protectBio = profile.bioUserEdited && profile.bio.trim().length > 0;
  if (!protectBio) {
    if (options?.aiBio) {
      const shouldReplace =
        options.replaceBioOnUpload || shouldApplyAiBio(profile.bio, options.aiBio);
      if (shouldReplace) {
        patch.bio = options.aiBio.slice(0, 1200);
        patch.bioUserEdited = false;
      }
    } else if (parsed.bio && shouldFillBio(profile.bio, parsed.bio)) {
      patch.bio = trimCvSummary(parsed.bio);
      patch.bioUserEdited = false;
    }
  }
  if (parsed.city && parsed.country) {
    patch.city = parsed.city;
    patch.country = parsed.country;
  }

  return patch;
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
