import { supabase } from "@/integrations/supabase/client";
import { buildAnalyzeResumeBody } from "@/lib/analyzeResumeContract";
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
  | "unknown";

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
]);

async function invokeAnalyzeResume(
  cvText: string,
  parsed: ParsedResume
): Promise<InvokeOutcome> {
  try {
    // Step 1.1 contract fix: the edge function identifies the caller from
    // the Authorization JWT and cross-checks the body's userId, so every
    // call path (sign-up upload, profile upload, Regenerate — all funnel
    // through here) must send the signed-in user's id.
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData?.user?.id ?? "";
    if (!userId) return { ok: false, errorCode: "auth" };

    const { data, error } = await supabase.functions.invoke("analyze-resume", {
      body: buildAnalyzeResumeBody(cvText, parsed, userId),
    });

    if (error) {
      // FunctionsHttpError hides the JSON body in error.context; read it so
      // quota / not-configured / rejected are classified correctly instead of
      // collapsing into a generic "unavailable".
      let code: ResumeAiErrorCode = classifyAiError(error.message || "");
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        const body = await ctx.json().catch(() => null);
        if (body?.code === "provider_quota") code = "quota";
        else if (body?.code === "not_configured") code = "unconfigured";
        else if (body?.code === "bio_rejected") code = "rejected";
        else if (body?.code === "user_mismatch" || body?.code === "unauthorized") code = "auth";
        else if (body?.error) code = classifyAiError(String(body.error));
      }
      return { ok: false, errorCode: code };
    }

    const payload = data as { bio?: string; skills?: unknown; error?: string; code?: string } | null;
    if (!payload) return { ok: false, errorCode: "unknown" };

    if (payload.error) {
      const code =
        payload.code === "provider_quota"
          ? "quota"
          : payload.code === "not_configured"
            ? "unconfigured"
            : payload.code === "bio_rejected"
              ? "rejected"
              : payload.code === "user_mismatch" || payload.code === "unauthorized"
                ? "auth"
                : classifyAiError(payload.error);
      return { ok: false, errorCode: code };
    }

    const bio = typeof payload.bio === "string" ? payload.bio.trim().replace(/\s+/g, " ") : "";
    if (!isAcceptableAiBio(bio, cvText)) return { ok: false, errorCode: "rejected" };

    return { ok: true, bio: bio.slice(0, 1200), skills: normalizeAiSkills(payload.skills, cvText) };
  } catch {
    return { ok: false, errorCode: "network" };
  }
}

export async function analyzeResumeWithAi(
  text: string,
  parsed: ParsedResume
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
  let outcome = await invokeAnalyzeResume(cvText, parsed);
  if (!outcome.ok && RETRYABLE.has(outcome.errorCode)) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    outcome = await invokeAnalyzeResume(cvText, parsed);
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
    case "unknown":
      return "AI summary was unavailable. We used the summary from your CV — tap Edit Profile to make it your own.";
    default:
      return null;
  }
}
