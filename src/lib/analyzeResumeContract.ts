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
  /**
   * Storage path of the CV in the "resumes" bucket, when the client
   * already uploaded it (Regenerate / profile re-upload). The edge
   * function verifies the path belongs to the caller and can fall back
   * to downloading it when no usable text was sent. Absent during the
   * first sign-up upload, where analysis runs before the file is stored
   * and the extracted text travels in `text` instead.
   */
  resumePath?: string;
}

export function buildAnalyzeResumeBody(
  cvText: string,
  parsed: ParsedResume,
  userId: string,
  resumePath?: string
): AnalyzeResumeBody {
  const body: AnalyzeResumeBody = {
    userId,
    text: cvText,
    hints: {
      name: parsed.name,
      city: parsed.city,
      country: parsed.country,
    },
  };
  if (resumePath) body.resumePath = resumePath;
  return body;
}

/** The bucket CV PDFs actually live in (see ensureResumeUploaded). */
export const RESUME_BUCKET = "resumes";

/**
 * Parse a Supabase storage URL (public or signed) into bucket + path.
 * The profile stores the CV as profiles.resume_url (a public URL into
 * the "resumes" bucket); this recovers the storage path from it.
 */
export function parseResumeStoragePath(
  url: string
): { bucket: string; path: string } | null {
  try {
    const u = new URL(url);
    for (const marker of ["/storage/v1/object/public/", "/storage/v1/object/sign/"]) {
      const idx = u.pathname.indexOf(marker);
      if (idx === -1) continue;
      const rest = u.pathname.slice(idx + marker.length);
      const slash = rest.indexOf("/");
      if (slash === -1) continue;
      const bucket = rest.slice(0, slash);
      const path = decodeURIComponent(rest.slice(slash + 1));
      if (bucket && path) return { bucket, path };
    }
  } catch {
    /* not a URL (data: URL, empty, …) */
  }
  return null;
}

/** Storage path for a profile's stored CV reference, or "" when unknown. */
export function resumePathFromUrl(resumeUrl: string): string {
  const parsed = parseResumeStoragePath(resumeUrl);
  return parsed && parsed.bucket === RESUME_BUCKET ? parsed.path : "";
}

export type ResumePathResolution =
  | { ok: true; path: string; source: "body" | "profile" | "none" }
  | { ok: false; status: 403; code: "resume_path_mismatch" };

/**
 * Decide which stored CV the edge function may read for this caller.
 * An explicit body resumePath is honoured only when it belongs to the
 * caller: either it is exactly the path recorded on their profile
 * (profiles.resume_url), or it sits under their own auth-user folder.
 * Otherwise the profile's stored path is used. Mirrored in the edge
 * function — keep the two in sync.
 */
export function resolveResumePathForUser(
  authUserId: string,
  profileResumePath: string,
  bodyResumePath: unknown
): ResumePathResolution {
  const profilePath = profileResumePath.trim();
  const bodyPath = typeof bodyResumePath === "string" ? bodyResumePath.trim() : "";

  if (bodyPath) {
    const owned =
      (profilePath && bodyPath === profilePath) ||
      (authUserId && bodyPath.startsWith(`${authUserId}/`));
    if (!owned) return { ok: false, status: 403, code: "resume_path_mismatch" };
    return { ok: true, path: bodyPath, source: "body" };
  }
  if (profilePath) return { ok: true, path: profilePath, source: "profile" };
  return { ok: true, path: "", source: "none" };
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
