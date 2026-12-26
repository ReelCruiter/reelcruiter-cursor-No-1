import { supabase } from "@/integrations/supabase/client";
import { buildAnalyzeResumeBody, resumePathFromUrl } from "@/lib/analyzeResumeContract";
import type { ParsedResume } from "@/lib/resumeParse";
import { inferSkillsFromResume } from "@/lib/resumeSkillInference";
import { groundedInText, languageGrounded, logCvParseMetrics } from "@/lib/resumeGrounding";
import {
  isAcceptableAiBio,
  sanitizeProfileSkills,
  toTitleCaseSkill,
} from "@/lib/resumeSkillFilter";

export type ResumeAiErrorCode =
  | "quota"
  | "unconfigured"
  | "rejected"
  | "network"
  | "auth"
  | "provider"
  | "no_cv"
  | "unknown";

/**
 * Map the edge function's structured error code to a client code. Exported
 * for tests. Unknown/absent codes fall back to message classification so
 * older function versions still classify sensibly.
 */
export function mapServerErrorCode(
  serverCode: unknown,
  serverError?: unknown
): ResumeAiErrorCode {
  switch (serverCode) {
    case "provider_quota":
      return "quota";
    case "not_configured":
      return "unconfigured";
    case "bio_rejected":
    case "text_too_short":
      return "rejected";
    case "user_mismatch":
    case "unauthorized":
      return "auth";
    case "provider_error":
    case "provider_auth":
    case "resume_unreadable":
      return "provider";
    case "no_cv":
      return "no_cv";
    case "resume_path_mismatch":
      return "auth";
    default:
      return classifyAiError(typeof serverError === "string" ? serverError : "");
  }
}

export type BioSource = "ai" | "composed" | "none";

export interface ResumeAiExperience {
  title: string;
  company: string;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  category: string;
}

export interface ResumeAiProfile {
  bio: string;
  skills: string[];
  /** Spoken languages from the AI result (empty on fallback unless parsed). */
  languages: string[];
  /** City/country from the AI result ("" when not stated). */
  city: string;
  country: string;
  /** Work history from the AI result, newest first. */
  experiences: ResumeAiExperience[];
  /** Rows the edge function already inserted during analysis. */
  experiencesInserted?: number;
  source: "ai" | "fallback";
  /** Where the bio came from (Update 10). "composed" is decided by
   * the caller when the CV-summary fallback is actually applied. */
  bioSource: BioSource;
  errorCode?: ResumeAiErrorCode;
}

function normalizeAiSkills(raw: unknown, cvText: string): string[] {
  if (!Array.isArray(raw)) return [];
  const rawSkills = raw
    .filter((item): item is string => typeof item === "string")
    .map((s) => toTitleCaseSkill(s.trim().replace(/\s+/g, " ")));
  return sanitizeProfileSkills(rawSkills, 8, cvText);
}

function classifyAiError(message: string): ResumeAiErrorCode {
  const lower = message.toLowerCase();
  if (
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("rate_limit") ||
    lower.includes("insufficient") ||
    lower.includes("billing") ||
    lower.includes("credits") ||
    lower.includes("exceeded") ||
    lower.includes("429") ||
    lower.includes("402")
  ) {
    return "quota";
  }
  if (lower.includes("not configured") || lower.includes("503")) return "unconfigured";
  if (lower.includes("not acceptable") || lower.includes("too short") || lower.includes("invalid ai")) {
    return "rejected";
  }
  return "unknown";
}

type InvokeOutcome =
  | {
      ok: true;
      bio: string;
      skills: string[];
      languages: string[];
      city: string;
      country: string;
      experiences: ResumeAiExperience[];
      experiencesInserted: number;
      bioSource: BioSource;
    }
  | { ok: false; errorCode: ResumeAiErrorCode };

function normalizeAiExperiences(raw: unknown): ResumeAiExperience[] {
  if (!Array.isArray(raw)) return [];
  const out: ResumeAiExperience[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    const startDate =
      typeof rec.startDate === "string"
        ? rec.startDate.trim()
        : typeof rec.start_date === "string"
          ? rec.start_date.trim()
          : "";
    if (title.length < 2 || !startDate) continue;
    const company =
      typeof rec.company === "string" && rec.company.trim()
        ? rec.company.trim()
        : "Unknown employer";
    const isCurrent = rec.isCurrent === true || rec.is_current === true;
    const endRaw =
      typeof rec.endDate === "string"
        ? rec.endDate
        : typeof rec.end_date === "string"
          ? rec.end_date
          : null;
    out.push({
      title: title.slice(0, 120),
      company: company.slice(0, 120),
      startDate,
      endDate: isCurrent ? null : endRaw,
      isCurrent,
      category: typeof rec.category === "string" && rec.category.trim() ? rec.category.trim() : "Other",
    });
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeAiLanguages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.replace(/\s+/g, " ").trim().slice(0, 40);
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out;
}

function normalizeAiPlace(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const text = raw.trim().replace(/\s+/g, " ").slice(0, 60);
  return text.length >= 2 && !/\d|@/.test(text) ? text : "";
}

const RETRYABLE: ReadonlySet<ResumeAiErrorCode> = new Set([
  "network",
  "unknown",
  "rejected",
  "provider",
]);

async function invokeAnalyzeResume(
  cvText: string,
  parsed: ParsedResume,
  resumePathOverride?: string
): Promise<InvokeOutcome> {
  try {
    // Step 1.1 contract fix: the edge function identifies the caller from
    // the Authorization JWT and cross-checks the body's userId, so every
    // CV-upload call path (sign-up upload and profile upload — both funnel
    // through here) must send the signed-in user's id.
    // getUser() is a network call and can fail transiently right after
    // sign-up; fall back to the locally stored session user instead of
    // short-circuiting the whole analysis as an auth failure.
    let userId = "";
    try {
      const { data: userData } = await supabase.auth.getUser();
      userId = userData?.user?.id ?? "";
    } catch {
      /* fall through to the session lookup below */
    }
    if (!userId) {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData?.session?.user?.id ?? "";
    }
    if (!userId) return { ok: false, errorCode: "auth" };

    // Include the stored CV's storage path when one exists (profile
    // re-upload). The function verifies it belongs to this user and can
    // fall back to downloading it from the "resumes" bucket. During the
    // first sign-up upload no stored path exists yet — analysis runs
    // before the file is saved — so the extracted text is the payload.
    let resumePath = resumePathOverride ?? "";
    if (!resumePath) {
      try {
        const { useProfileStore } = await import("@/lib/profileStore");
        resumePath = resumePathFromUrl(useProfileStore.getState().profile.resumeUrl);
      } catch {
        /* path is an optional fallback; text remains the primary payload */
      }
    }

    const { data, error } = await supabase.functions.invoke("analyze-resume", {
      body: buildAnalyzeResumeBody(cvText, parsed, userId, resumePath || undefined),
    });

    if (error) {
      // FunctionsHttpError hides the JSON body in error.context; read it so
      // quota / not-configured / rejected / provider failures are classified
      // correctly instead of collapsing into a generic "unavailable".
      let code: ResumeAiErrorCode = classifyAiError(error.message || "");
      let serverCode: unknown;
      let serverError: unknown;
      let providerStatus: unknown;
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        const body = await ctx.json().catch(() => null);
        serverCode = body?.code;
        serverError = body?.error;
        providerStatus = body?.providerStatus;
        code = mapServerErrorCode(serverCode, serverError);
      }
      // Surface the real failure for debugging; the toast stays friendly.
      console.warn("[analyze-resume] invoke failed", {
        code,
        serverCode,
        providerStatus,
        serverError: typeof serverError === "string" ? serverError.slice(0, 300) : serverError,
        status: ctx?.status,
      });
      return { ok: false, errorCode: code };
    }

    const payload = data as {
      bio?: string;
      bioSource?: unknown;
      skills?: unknown;
      languages?: unknown;
      city?: unknown;
      country?: unknown;
      experiences?: unknown;
      experiencesInserted?: unknown;
      error?: string;
      code?: string;
      providerStatus?: number;
    } | null;
    if (!payload) return { ok: false, errorCode: "unknown" };

    if (payload.error) {
      const code = mapServerErrorCode(payload.code, payload.error);
      console.warn("[analyze-resume] function returned an error", {
        code,
        serverCode: payload.code,
        providerStatus: payload.providerStatus,
        serverError: payload.error.slice(0, 300),
      });
      return { ok: false, errorCode: code };
    }

    const bio = typeof payload.bio === "string" ? payload.bio.trim().replace(/\s+/g, " ") : "";
    const bioSource: BioSource =
      payload.bioSource === "ai" || payload.bioSource === "composed"
        ? payload.bioSource
        : "ai";
    // The edge function already validates AI bios (word count, complete
    // sentences, copied-text guard, contact stripping) and saves them.
    // Re-validating here with slightly different rules rejected good bios
    // the server had accepted, and the fallback then overwrote the saved
    // AI bio with the CV summary (live retest 2026-12-18). Trust a
    // server-marked AI bio after basic sanity checks; keep the full
    // client validation only for legacy payloads without bioSource.
    const serverValidated =
      payload.bioSource === "ai" &&
      bio.length >= 40 &&
      !/@|mailto:|tel:|\+\d{6,}/i.test(bio);
    const bioAccepted = serverValidated || isAcceptableAiBio(bio, cvText);
    const skills = normalizeAiSkills(payload.skills, cvText);
    const experiences = normalizeAiExperiences(payload.experiences).filter(
      (e) =>
        !cvText.trim() ||
        groundedInText(e.company, cvText) ||
        groundedInText(e.title, cvText)
    );
    // Partial acceptance (2026-12-21): a usable result is never
    // thrown away. When the bio is unusable but the server still
    // returned real skills or work history, keep those and let the
    // caller fall back for the bio only.
    if (!bioAccepted && experiences.length === 0 && skills.length < 3) {
      return { ok: false, errorCode: "rejected" };
    }
    return {
      ok: true,
      bio: bioAccepted ? bio.slice(0, 1200) : "",
      skills,
      languages: normalizeAiLanguages(payload.languages).filter(
        (l) => !cvText.trim() || languageGrounded(l, cvText)
      ),
      city: groundedInText(normalizeAiPlace(payload.city), cvText) || !cvText.trim() ? normalizeAiPlace(payload.city) : "",
      country: normalizeAiPlace(payload.country),
      experiences,
      experiencesInserted:
        typeof payload.experiencesInserted === "number" &&
        Number.isFinite(payload.experiencesInserted)
          ? Math.max(0, Math.floor(payload.experiencesInserted))
          : 0,
      bioSource: bioAccepted ? bioSource : "none",
    };
  } catch (err) {
    console.warn("[analyze-resume] network failure", err);
    return { ok: false, errorCode: "network" };
  }
}

export async function analyzeResumeWithAi(
  text: string,
  parsed: ParsedResume,
  options?: { resumePath?: string }
): Promise<ResumeAiProfile> {
  const cvText = text.slice(0, 14000);

  const fallback = (errorCode: ResumeAiErrorCode): ResumeAiProfile => {
    // Step 1.1: when the AI summary truly fails we never invent template bio
    // text. The caller may use the user's own CV summary as a last resort;
    // otherwise the bio stays empty and the UI prompts the user to write
    // their About in Edit Profile. Skill inference from the CV text is
    // unchanged.
    const skills = sanitizeProfileSkills(inferSkillsFromResume(cvText, parsed), 8, cvText);

    return {
      bio: "",
      skills,
      languages: parsed.languages ?? [],
      city: "",
      country: "",
      experiences: [],
      experiencesInserted: 0,
      source: "fallback",
      bioSource: "none",
      errorCode,
    };
  };

  // Two attempts: transient failures (network, provider hiccup, rejected
  // bio) get one retry after a short pause. Quota / not-configured failures
  // are not retried — a retry cannot fix billing or missing setup.
  let outcome = await invokeAnalyzeResume(cvText, parsed, options?.resumePath);
  if (outcome.ok === false && RETRYABLE.has(outcome.errorCode)) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    outcome = await invokeAnalyzeResume(cvText, parsed, options?.resumePath);
  }

  if (outcome.ok === false) {
    logCvParseMetrics({ textLength: cvText.length, bio: false, skills: parsed.skills.length, experiences: parsed.experiences.length, languages: parsed.languages?.length ?? 0, location: Boolean(parsed.city), source: "fallback", errorCode: outcome.errorCode });
    return fallback(outcome.errorCode);
  }

  // A good bio is kept even when the AI returned few skills; top the skills
  // up from CV inference instead of discarding the bio.
  let skills = outcome.skills;
  if (skills.length < 3) {
    const inferred = sanitizeProfileSkills(inferSkillsFromResume(cvText, parsed), 8, cvText);
    skills = sanitizeProfileSkills([...skills, ...inferred], 8, cvText);
  }

  logCvParseMetrics({ textLength: cvText.length, bio: Boolean(outcome.bio), skills: skills.length, experiences: outcome.experiences.length, languages: outcome.languages.length, location: Boolean(outcome.city), source: "ai" });
  return {
    bio: outcome.bio,
    skills,
    languages: outcome.languages.length > 0 ? outcome.languages : (parsed.languages ?? []),
    city: outcome.city,
    country: outcome.country,
    experiences: outcome.experiences,
    experiencesInserted: outcome.experiencesInserted,
    source: "ai",
    bioSource: outcome.bioSource,
  };
}

/**
 * Step 1.1 404 fix: analyse the CV that is already stored (used when the
 * browser could not extract usable text — e.g. an image-only PDF — so the
 * upload is saved first and analysis runs against the stored file). Sends
 * empty text plus the explicit storage path; the edge function downloads
 * the PDF from the "resumes" bucket and extracts text server-side.
 */
export async function analyzeStoredResumeWithAi(
  resumePath: string
): Promise<ResumeAiProfile> {
  return analyzeResumeWithAi("", { skills: [], experiences: [] }, { resumePath });
}

/**
 * Update 10 (Muhammad): describe the CV-upload bio outcome honestly,
 * without error framing when a bio WAS filled in. A filled bio —
 * AI-written or composed from CV facts — is a success, not an
 * "unavailable" error. Error language is reserved for actual
 * failures (auth, missing CV). Returns the full toast text.
 */
export function resumeBioMessage(args: {
  bioSource: BioSource;
  bioFilled: boolean;
  hadBioBefore?: boolean;
  errorCode?: ResumeAiErrorCode;
  parts: string[];
  /** AI failed and the parser filled little or nothing. */
  detailsCouldNotFill?: boolean;
}): { tone: "success" | "warning"; message: string } {
  const { bioFilled, hadBioBefore, errorCode, parts } = args;
  const bioSource: BioSource =
    bioFilled && args.bioSource === "none" ? "composed" : args.bioSource;
  const saved = parts.length ? `CV saved (${parts.join(", ")}). ` : "CV saved. ";

  if (bioFilled && bioSource === "ai") {
    return {
      tone: "success",
      message: `${saved}We wrote your About from your CV. Tap Edit Profile to make it your own.`,
    };
  }
  if (bioFilled && bioSource === "composed") {
    return {
      tone: "success",
      message: `${saved}We wrote your About from your CV. Tap Edit Profile to make it your own.`,
    };
  }

  // No bio was produced. Auth / missing-CV are real failures and
  // keep their specific guidance; everything else is a neutral
  // pointer to Edit Profile, not an error.
  if (errorCode === "auth") {
    return {
      tone: "warning",
      message: `${saved}Please sign in again to use the AI summary. Add your About in Edit Profile.`,
    };
  }
  if (errorCode === "no_cv") {
    return {
      tone: "warning",
      message: `${saved}We could not find your saved CV. Upload your CV again, or add your About in Edit Profile.`,
    };
  }
  if (hadBioBefore && args.detailsCouldNotFill) {
    // Re-upload, profile already complete, AI failed this time:
    // nothing needed filling, counts stable is success, not failure
    // (Gabriella re-upload double-check 2026-12-25).
    return { tone: "success", message: `${saved}Your About was kept.` };
  }
  if (args.detailsCouldNotFill) {
    return {
      tone: "warning",
      message:
        "CV saved, but we could not fill your details automatically. Try Replace CV in your profile, or add them in Edit Profile.",
    };
  }
  if (hadBioBefore) {
    // Re-upload with an existing About: it is kept untouched
    // (Muhammad's decision) — say so plainly.
    return {
      tone: "success",
      message: `${saved}Your About was kept.`,
    };
  }
  return {
    tone: "success",
    message: `${saved}Add your About in Edit Profile.`,
  };
}
