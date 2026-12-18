import type { ParsedResume } from "@/lib/resumeParse";

/**
 * Step 1.1 contract fix: the analyze-resume edge function identifies the
 * caller from the Authorization JWT and cross-checks the body's userId.
 * The client must therefore send the signed-in user's id on every call
 * (sign-up upload, profile upload and Regenerate all go through
 * analyzeResumeWithAi). The edge function mirrors resolveAnalyzeUserId —
 * keep the two in sync.
 */
export interface AnalyzeResumeBody {
  userId: string;
  text: string;
  hints: {
    name: string;
    city: string;
    country: string;
  };
}

export function buildAnalyzeResumeBody(
  cvText: string,
  parsed: ParsedResume,
  userId: string
): AnalyzeResumeBody {
  return {
    userId,
    text: cvText,
    hints: {
      name: parsed.name,
      city: parsed.city,
      country: parsed.country,
    },
  };
}

export type AnalyzeUserResolution =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403; code: "unauthorized" | "user_mismatch" };

/**
 * The JWT user is the primary identity. A body userId is only a fallback
 * for calls without a resolvable JWT user; when both are present they must
 * match, otherwise the call is rejected so one account can never analyse
 * (or be billed) as another.
 */
export function resolveAnalyzeUserId(
  jwtUserId: string | null | undefined,
  bodyUserId: unknown
): AnalyzeUserResolution {
  const jwtId = typeof jwtUserId === "string" ? jwtUserId.trim() : "";
  const bodyId = typeof bodyUserId === "string" ? bodyUserId.trim() : "";

  if (jwtId && bodyId && jwtId !== bodyId) {
    return { ok: false, status: 403, code: "user_mismatch" };
  }
  if (jwtId) return { ok: true, userId: jwtId };
  if (bodyId) return { ok: true, userId: bodyId };
  return { ok: false, status: 401, code: "unauthorized" };
}
