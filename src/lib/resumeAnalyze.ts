import { supabase } from "@/integrations/supabase/client";
import { buildAnalyzeResumeBody, resumePathFromUrl } from "@/lib/analyzeResumeContract";
import type { ParsedResume } from "@/lib/resumeParse";
import { inferSkillsFromResume } from "@/lib/resumeSkillInference";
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

export interface ResumeAiProfile {
  bio: string;
  skills: string[];
  source: "ai" | "fallback";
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
  | { ok: true; bio: string; skills: string[] }
  | { ok: false; errorCode: ResumeAiErrorCode };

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
    // call path (sign-up upload, profile upload, Regenerate — all funnel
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

    // Include the stored CV's storage path when one exists (Regenerate /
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
      skills?: unknown;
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
    if (!isAcceptableAiBio(bio, cvText)) return { ok: false, errorCode: "rejected" };

    return { ok: true, bio: bio.slice(0, 1200), skills: normalizeAiSkills(payload.skills, cvText) };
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
    // their About (with a one-tap AI retry in Edit Profile). Skill
    // inference from the CV text is unchanged.
    const skills = sanitizeProfileSkills(inferSkillsFromResume(cvText, parsed), 8, cvText);

    return {
      bio: "",
      skills,
      source: "fallback",
      errorCode,
    };
  };

  // Two attempts: transient failures (network, provider hiccup, rejected
  // bio) get one retry after a short pause. Quota / not-configured failures
  // are not retried — a retry cannot fix billing or missing setup.
  let outcome = await invokeAnalyzeResume(cvText, parsed, options?.resumePath);
  if (!outcome.ok && RETRYABLE.has(outcome.errorCode)) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    outcome = await invokeAnalyzeResume(cvText, parsed, options?.resumePath);
  }

  if (!outcome.ok) return fallback(outcome.errorCode);

  // A good bio is kept even when the AI returned few skills; top the skills
  // up from CV inference instead of discarding the bio.
  let skills = outcome.skills;
  if (skills.length < 3) {
    const inferred = sanitizeProfileSkills(inferSkillsFromResume(cvText, parsed), 8, cvText);
    skills = sanitizeProfileSkills([...skills, ...inferred], 8, cvText);
  }

  return { bio: outcome.bio, skills, source: "ai" };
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

export function resumeAiErrorMessage(
  code?: ResumeAiErrorCode,
  bioFilled = true
): string | null {
  if (!code) return null;

  if (!bioFilled) {
    switch (code) {
      case "quota":
        return "AI summary was unavailable (API credits). Add your About in Edit Profile, or tap Regenerate with AI to try again.";
      case "unconfigured":
        return "AI is not configured. Add your About manually in Edit Profile.";
      case "rejected":
        return "AI could not produce a clean summary from this CV. Tap Regenerate with AI in Edit Profile to try again, or write your About there.";
      case "network":
        return "Could not reach the AI service. Tap Regenerate with AI in Edit Profile to try again, or add your About manually.";
      case "auth":
        return "Please sign in again, then tap Regenerate with AI in Edit Profile — or add your About manually.";
      case "provider":
        return "The AI service returned an error. Tap Regenerate with AI in Edit Profile to try again, or add your About manually.";
      case "no_cv":
        return "We could not find your saved CV. Upload your CV again, then tap Regenerate with AI — or add your About manually.";
      case "unknown":
        return "AI summary was unavailable. Tap Regenerate with AI in Edit Profile to try again, or add your About manually.";
      default:
        return null;
    }
  }

  // bioFilled here means the summary written in the user's own CV was used
  // as a last resort after the AI failed.
  switch (code) {
    case "quota":
      return "AI summary was unavailable (API credits). We used the summary from your CV — tap Edit Profile to make it your own.";
    case "unconfigured":
      return "AI is not configured. We used the summary from your CV — tap Edit Profile to make it your own.";
    case "rejected":
      return "AI could not produce a clean summary. We used the summary from your CV — tap Edit Profile to make it your own.";
    case "network":
      return "Could not reach the AI service. We used the summary from your CV — tap Edit Profile to make it your own.";
    case "auth":
      return "Please sign in again to use the AI summary. We used the summary from your CV — tap Edit Profile to make it your own.";
    case "provider":
      return "The AI service returned an error. We used the summary from your CV — tap Edit Profile to make it your own.";
    case "no_cv":
      return "We could not find your saved CV. We used the summary from your CV — tap Edit Profile to make it your own.";
    case "unknown":
      return "AI summary was unavailable. We used the summary from your CV — tap Edit Profile to make it your own.";
    default:
      return null;
  }
}
