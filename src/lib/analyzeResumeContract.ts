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

/**
 * Step 1.1 404 fix: during sign-up onboarding the client sends the CV text
 * it extracted in the browser BEFORE the file/profile record is fully
 * stored (profiles.resume_url is still empty at that moment). When that
 * text is sufficient, the edge function must analyse it directly and must
 * NOT require a stored CV — gating on the profile lookup 404'd every
 * first upload. Mirrored in the edge function — keep in sync.
 */
export const MIN_SUFFICIENT_CV_TEXT = 200;
export const MIN_USABLE_CV_TEXT = 40;

export function hasSufficientCvText(text: string): boolean {
  return text.trim().length >= MIN_SUFFICIENT_CV_TEXT;
}

export type CvTextSource = "text_provided" | "stored_cv" | "none";

/**
 * Decide which CV text the analysis uses. Sufficient client-provided text
 * always wins (the onboarding path). Otherwise the stored CV's extracted
 * text is used; short-but-usable provided text is the last resort before
 * giving up, so a brief CV never 404s when *some* text exists.
 */
export function resolveCvTextSource(input: {
  providedText: string;
  storedText: string;
}): { source: CvTextSource; text: string } {
  const provided = input.providedText.trim();
  const stored = input.storedText.trim();

  if (provided.length >= MIN_SUFFICIENT_CV_TEXT) {
    return { source: "text_provided", text: provided };
  }
  if (stored.length >= MIN_USABLE_CV_TEXT) {
    return { source: "stored_cv", text: stored };
  }
  if (provided.length >= MIN_USABLE_CV_TEXT) {
    return { source: "text_provided", text: provided };
  }
  return { source: "none", text: "" };
}

export interface ProfileLookupResult {
  data: { resume_url?: string | null } | null;
  error: { code?: string; message?: string } | null;
}

export type ProfileLookupOutcome =
  | "found_by_user_id"
  | "found_by_id"
  | "not_found"
  | "query_error";

/**
 * Merge the two profile lookups the edge function performs in the
 * stored-CV fallback. profiles.user_id is the auth-user foreign key (the
 * schema's unique column); profiles.id is a random primary key, tried
 * only as a defensive fallback. Query errors are preserved (with their
 * code) instead of collapsing into "not found", so logs stay conclusive.
 */
export function mergeProfileLookupResults(
  byUserId: ProfileLookupResult,
  byId: ProfileLookupResult | null
): {
  found: boolean;
  lookup: ProfileLookupOutcome;
  resumeUrl: string;
  errorCode: string | null;
} {
  if (byUserId.data) {
    return {
      found: true,
      lookup: "found_by_user_id",
      resumeUrl: byUserId.data.resume_url ?? "",
      errorCode: null,
    };
  }
  if (byId?.data) {
    return {
      found: true,
      lookup: "found_by_id",
      resumeUrl: byId.data.resume_url ?? "",
      errorCode: null,
    };
  }
  const error = byUserId.error ?? byId?.error ?? null;
  if (error) {
    return {
      found: false,
      lookup: "query_error",
      resumeUrl: "",
      errorCode: error.code ?? "unknown",
    };
  }
  return { found: false, lookup: "not_found", resumeUrl: "", errorCode: null };
}

/**
 * Step 1.1 Groq model fix: Groq rejected the hardcoded
 * "llama-3.3-70b-versatile" with HTTP 404 model_not_found ("The model
 * `llama-3.3-70b-versatile` does not exist or you do not have access to
 * it"), and the old fallback only triggered on HTTP 400, so every AI
 * call failed. The edge function now tries a chain of models: the
 * widely-available "llama-3.1-8b-instant" first, then
 * "llama-3.3-70b-versatile". A model-unavailable response (404
 * model_not_found, or a 400 invalid-model error) moves to the next
 * model; transient failures (5xx, network, timeout) retry the same
 * model once; quota/auth failures stop immediately. An env override
 * (GROQ_MODEL / OPENAI_MODEL / AI_MODEL) is placed first in the chain.
 * Mirrored in the edge function — keep in sync.
 */
export const GROQ_MODEL_CHAIN = ["llama-3.1-8b-instant", "llama-3.3-70b-versatile"];
export const OPENAI_MODEL_CHAIN = ["gpt-4o-mini"];

export function buildModelChain(
  providerLabel: string,
  envModel?: string | null
): string[] {
  const defaults = providerLabel === "Groq" ? GROQ_MODEL_CHAIN : OPENAI_MODEL_CHAIN;
  const override = typeof envModel === "string" ? envModel.trim() : "";
  const chain = override ? [override, ...defaults] : [...defaults];
  return [...new Set(chain)];
}

/**
 * True when the provider rejected the requested model itself (unknown,
 * decommissioned, or not accessible to this API key), as opposed to a
 * quota, auth, or transient failure. Groq reports this as HTTP 404 with
 * code "model_not_found"; OpenAI-style APIs use HTTP 400. A bare 404
 * without a model reference (e.g. a wrong URL) does not count.
 */
export function isModelUnavailableError(status: number, bodyText: string): boolean {
  if (status !== 404 && status !== 400) return false;
  const lower = bodyText.toLowerCase();
  if (!lower.includes("model")) return false;
  return (
    lower.includes("model_not_found") ||
    lower.includes("does not exist") ||
    lower.includes("not found") ||
    lower.includes("decommission") ||
    lower.includes("invalid") ||
    lower.includes("no access") ||
    lower.includes("not available")
  );
}

export type ModelAttemptOutcome<T> =
  | { kind: "success"; value: T }
  | { kind: "model_unavailable"; error: string; providerStatus?: number }
  | { kind: "transient"; error: string; providerStatus?: number }
  | { kind: "content_rejected"; error: string; code: string }
  | { kind: "fatal"; error: string; code: string; providerStatus?: number };

export type ModelChainResult<T> =
  | { ok: true; value: T; model: string; attempts: number }
  | {
      ok: false;
      code: string;
      error: string;
      attempts: number;
      providerStatus?: number;
      model: string;
    };

/**
 * Run one AI generation across a model chain. Each model gets up to two
 * attempts: a transient failure retries the same model, a rejected
 * response (bad JSON, bio failed checks) retries the same model with
 * feedback about what was wrong, and a model-unavailable response moves
 * straight to the next model. Fatal failures (quota, auth) stop the
 * whole chain. `attempts` counts every provider call made.
 */
export async function runModelChain<T>(
  chain: string[],
  attemptModel: (
    model: string,
    ctx: { attempt: number; feedback: string | null }
  ) => Promise<ModelAttemptOutcome<T>>
): Promise<ModelChainResult<T>> {
  let attempts = 0;
  let feedback: string | null = null;
  let lastError = "AI analysis failed";
  let lastCode = "provider_error";
  let lastProviderStatus: number | undefined;
  let lastModel = chain[0] ?? "";

  for (const model of chain) {
    let modelAttempts = 0;
    while (modelAttempts < 2) {
      attempts++;
      modelAttempts++;
      lastModel = model;
      const outcome = await attemptModel(model, { attempt: attempts, feedback });

      if (outcome.kind === "success") {
        return { ok: true, value: outcome.value, model, attempts };
      }
      if (outcome.kind === "fatal") {
        return {
          ok: false,
          code: outcome.code,
          error: outcome.error,
          attempts,
          providerStatus: outcome.providerStatus,
          model,
        };
      }
      if (outcome.kind === "model_unavailable") {
        lastError = outcome.error;
        lastCode = "provider_error";
        lastProviderStatus = outcome.providerStatus;
        feedback = null;
        break; // next model — retrying a missing model cannot help
      }
      if (outcome.kind === "transient") {
        lastError = outcome.error;
        lastCode = "provider_error";
        lastProviderStatus = outcome.providerStatus;
        feedback = null;
        continue; // retry same model once, then fall through to next
      }
      // content_rejected: retry with feedback, then try the next model
      lastError = outcome.error;
      lastCode = outcome.code;
      lastProviderStatus = undefined;
      feedback = outcome.error;
    }
  }

  return {
    ok: false,
    code: lastCode,
    error: lastError,
    attempts,
    providerStatus: lastProviderStatus,
    model: lastModel,
  };
}

/**
 * Step 1.1 profile-save fix: the deployed analyze-resume function failed
 * every save with "Could not find the 'current_role' column of
 * 'profiles'" (PostgREST PGRST204) after the AI call had succeeded, so a
 * good bio was lost to one optional field. The real profiles schema
 * (migrations + generated types) has NO current_role column: `role` is
 * the account type ('job_seeker' / 'employer', set at sign-up), skills
 * live in user_skills, and there is no job-title/headline column. The
 * AI's current_role therefore has nowhere suitable to go on profiles —
 * it is returned in the response for the client to use later and is
 * NEVER written to profiles (writing a job title into `role` would
 * corrupt the account type).
 *
 * The profile update is built from a whitelist of columns verified to
 * exist, and a PGRST204 "column not found" error drops the named
 * column and retries, so one optional/missing field can never fail the
 * whole bio save. Mirrored in the edge function — keep in sync.
 */
export const PROFILE_AI_UPDATE_COLUMNS = ["bio"] as const;

/** Clean the AI's current_role into a short job title, or "" when unusable. */
export function sanitizeCurrentRole(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const title = raw.trim().replace(/\s+/g, " ");
  if (title.length < 2 || title.length > 80) return "";
  if (!/[a-zA-Z]/.test(title)) return "";
  if (/@|https?:|mailto:|tel:/i.test(title)) return "";
  if (/\+?\d[\d\s\-()]{5,}\d/.test(title)) return "";
  if (/^(skills?|experience|work history|education|summary|profile|contact|cv|resume)$/i.test(title)) {
    return "";
  }
  return title;
}

/**
 * Build the profiles update payload from candidate AI fields, keeping
 * only whitelisted columns that exist in the real schema. current_role
 * and role are excluded by design (see above); an empty bio is dropped
 * so a failed generation can never blank a stored bio.
 */
export function buildProfileUpdatePayload(
  fields: Record<string, unknown>
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const column of PROFILE_AI_UPDATE_COLUMNS) {
    const value = fields[column];
    if (typeof value === "string" && !value.trim()) continue;
    if (value === undefined || value === null) continue;
    payload[column] = value;
  }
  return payload;
}

export interface PostgrestLikeError {
  code?: string;
  message?: string;
}

/**
 * Extract the column named by a PostgREST "column not found" error
 * (PGRST204: "Could not find the 'current_role' column of 'profiles' in
 * the schema cache"). Returns null for any other error.
 */
export function extractMissingColumn(error: PostgrestLikeError | null | undefined): string | null {
  if (!error) return null;
  const message = typeof error.message === "string" ? error.message : "";
  const match = message.match(/Could not find the '([^']+)' column/);
  if (!match) return null;
  if (error.code && error.code !== "PGRST204") return null;
  return match[1];
}

export interface ProfileSaveOutcome {
  saved: boolean;
  droppedColumns: string[];
  reason: "saved" | "empty_payload" | "update_error";
}

/**
 * Run a profiles update that survives schema drift: when PostgREST
 * reports a missing column (PGRST204), drop that column from the
 * payload and retry, so the remaining fields (the bio) still save. Any
 * other error stops immediately. Never throws — the caller treats a
 * failed save as non-fatal because the AI result is also returned to
 * the client, which persists it through its own save path.
 */
export async function updateProfileWithColumnFallback(
  payload: Record<string, unknown>,
  runUpdate: (
    payload: Record<string, unknown>
  ) => Promise<{ error: PostgrestLikeError | null }>,
  onDrop?: (column: string) => void
): Promise<ProfileSaveOutcome> {
  const current: Record<string, unknown> = { ...payload };
  const droppedColumns: string[] = [];

  while (Object.keys(current).length > 0) {
    const { error } = await runUpdate({ ...current });
    if (!error) return { saved: true, droppedColumns, reason: "saved" };

    const missing = extractMissingColumn(error);
    if (!missing || !(missing in current)) {
      return { saved: false, droppedColumns, reason: "update_error" };
    }
    delete current[missing];
    droppedColumns.push(missing);
    onDrop?.(missing);
  }

  return { saved: false, droppedColumns, reason: "empty_payload" };
}

export type BioSaveAction = "save" | "protected" | "no_profile";

/**
 * Decide whether a generated bio may be written to profiles. A
 * hand-edited bio (bio_user_edited = true) is protected: the generated
 * bio is returned to the client for its Accept/Edit/Discard review
 * instead of being saved over the user's words. A missing profile row
 * (possible during sign-up, before the row exists) is also a skip —
 * the client's own upsert creates the row with the bio included.
 */
export function resolveBioSaveAction(
  profile: { id?: string; bio_user_edited?: boolean | null } | null | undefined
): BioSaveAction {
  if (!profile || !profile.id) return "no_profile";
  if (profile.bio_user_edited) return "protected";
  return "save";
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
