import type { ParsedResume } from "@/lib/resumeParse";
import { canonicalSkillKey } from "@/lib/skillCanonical";

/**
 * Step 1.1 contract fix: the analyze-resume edge function identifies the
 * caller from the Authorization JWT. The client sends the signed-in
 * user's id in the body as a diagnostic only; the JWT identity always
 * wins (see resolveAnalyzeIdentity). The edge function mirrors these
 * helpers — keep the two in sync.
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
   * already uploaded it (profile re-upload). The edge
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
 * Parse a stored CV reference into bucket + path. Accepts a bare storage
 * path (Step 1.2: new uploads store paths), a legacy public URL, or a
 * signed URL into the "resumes" bucket.
 */
export function parseResumeStoragePath(
  url: string
): { bucket: string; path: string } | null {
  if (url && !url.includes("://") && !url.startsWith("data:") && !url.startsWith("blob:")) {
    const path = url.replace(/^\/+/, "");
    return path ? { bucket: RESUME_BUCKET, path } : null;
  }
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
 * Normalise a stored-CV path for ownership comparison: trim, drop
 * leading slashes, URL-decode, and drop a leading bucket prefix
 * ("resumes/"). The same file can be referenced in several of these
 * forms (bare path, signed-URL tail, bucket-prefixed), and a format
 * difference must never make a user look like a stranger to their
 * own CV. Mirrored in the edge function — keep the two in sync.
 */
export function normalizeResumePath(path: string): string {
  let out = typeof path === "string" ? path.trim() : "";
  if (!out) return "";
  try {
    out = decodeURIComponent(out);
  } catch {
    /* keep the raw form when it is not valid percent-encoding */
  }
  out = out.replace(/^\/+/, "");
  if (out.startsWith(`${RESUME_BUCKET}/`)) {
    out = out.slice(RESUME_BUCKET.length + 1).replace(/^\/+/, "");
  }
  return out;
}

/**
 * Decide which stored CV the edge function may read for this caller.
 * An explicit body resumePath is honoured only when it belongs to the
 * caller: either it is exactly the path recorded on their profile
 * (profiles.resume_url), or it sits under their own auth-user folder.
 * Both sides are normalised first, so format variants of the caller's
 * own path pass while another user's path is still rejected.
 * Otherwise the profile's stored path is used. Mirrored in the edge
 * function — keep the two in sync.
 */
export function resolveResumePathForUser(
  authUserId: string,
  profileResumePath: string,
  bodyResumePath: unknown
): ResumePathResolution {
  const profilePath = normalizeResumePath(profileResumePath);
  const bodyPath =
    typeof bodyResumePath === "string" ? normalizeResumePath(bodyResumePath) : "";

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
 * Groq model chain (updated 2026-12-21): the previous chain listed
 * two models Groq no longer serves, so every fallback attempt failed
 * with HTTP 404 model_not_found and a usable first result was thrown
 * away. The chain now starts with the current reasoning model, then
 * its smaller sibling, then a current vision-capable Llama. A
 * model-unavailable response (404 model_not_found, or a 400
 * invalid-model error) moves to the next model; transient failures
 * (5xx, network, timeout) retry the same model once; quota/auth
 * failures stop immediately. An env override (GROQ_MODEL /
 * OPENAI_MODEL / AI_MODEL) is placed first in the chain. Mirrored in
 * the edge function: keep in sync.
 */
export const GROQ_MODEL_CHAIN = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
];
export const OPENAI_MODEL_CHAIN = ["gpt-4o-mini"];
/** Cerebras backup (2026-12-26): same GPT-OSS 120B weights, Cerebras
 * model id has no "openai/" prefix. Only used when Groq fails AND a
 * CEREBRAS_API_KEY secret exists, so no key means no spend. */
export const CEREBRAS_MODEL_CHAIN = ["gpt-oss-120b"];

export type AiProviderLabel = "Groq" | "Cerebras" | "OpenAI";

/**
 * Provider order for CV analysis: Groq first, Cerebras backup second,
 * OpenAI last. A provider is included only when its API key exists.
 * AI_PROVIDER=cerebras/openai pins that provider alone; =groq keeps
 * the Cerebras backup. Mirrored in the edge function: keep in sync.
 */
export function orderAiProviders(input: {
  explicitProvider?: string | null;
  hasGroqKey: boolean;
  hasCerebrasKey: boolean;
  hasOpenAiKey: boolean;
}): AiProviderLabel[] {
  const explicit = (input.explicitProvider ?? "").trim().toLowerCase();
  if (explicit === "cerebras") return input.hasCerebrasKey ? ["Cerebras"] : [];
  if (explicit === "openai" || explicit === "chatgpt") {
    return input.hasOpenAiKey ? ["OpenAI"] : [];
  }
  const order: AiProviderLabel[] = [];
  if (input.hasGroqKey) order.push("Groq");
  if (input.hasCerebrasKey) order.push("Cerebras");
  if (explicit !== "groq" && input.hasOpenAiKey) order.push("OpenAI");
  return order;
}

export function buildModelChain(
  providerLabel: string,
  envModel?: string | null
): string[] {
  const defaults =
    providerLabel === "Groq"
      ? GROQ_MODEL_CHAIN
      : providerLabel === "Cerebras"
        ? CEREBRAS_MODEL_CHAIN
        : OPENAI_MODEL_CHAIN;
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

/**
 * True when the provider generated output but rejected it for failing
 * JSON validation (Groq: HTTP 400 "Failed to validate JSON" /
 * json_validate_failed, seen live 2026-12-25 on gpt-oss-120b). This
 * is a generation failure, not quota/auth: retrying with feedback and
 * then moving to the next model can succeed, so it must never be
 * fatal. Mirrored in the edge function: keep in sync.
 */
export function isProviderJsonValidationError(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 422) return false;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes("failed to validate json") ||
    lower.includes("json_validate_failed") ||
    lower.includes("json validation") ||
    lower.includes("failed to generate json") ||
    lower.includes("invalid json") ||
    lower.includes("response_format")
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
    ctx: { attempt: number; modelAttempt: number; feedback: string | null }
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
      const outcome = await attemptModel(model, { attempt: attempts, modelAttempt: modelAttempts, feedback });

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
export const PROFILE_AI_UPDATE_COLUMNS = ["bio", "languages", "location"] as const;

/** Experience levels the AI may report; anything else sanitises to "". */
export const EXPERIENCE_LEVELS = ["Entry level", "Mid level", "Senior", "Executive"] as const;

/**
 * Clean the AI's experience_level to one of EXPERIENCE_LEVELS, or ""
 * when unusable. Returned to the client only — profiles has no
 * experience_level column (live schema verified 2026-12-18: id,
 * user_id, full_name, bio, location, role, avatar_url, created_at,
 * updated_at, active_mode, company_name, company_website,
 * company_description, resume_url, industry, last_active_at,
 * date_of_birth, gender, languages, open_to_work, availability,
 * email_notifications_enabled, push_notifications_enabled,
 * company_location, bio_user_edited), so it is never written there.
 * A deployed variant that wrote experience_level outside the
 * whitelist/fallback returned a bare HTTP 500 after a successful AI
 * call (v14); the hard guarantee is that after a successful AI parse
 * the function ALWAYS returns HTTP 200 with the bio.
 */
export function sanitizeExperienceLevel(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim().replace(/\s+/g, " ").toLowerCase();
  return EXPERIENCE_LEVELS.find((level) => level.toLowerCase() === value) ?? "";
}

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
    if (Array.isArray(value) && value.length === 0) continue;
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
    let error: PostgrestLikeError | null;
    try {
      ({ error } = await runUpdate({ ...current }));
    } catch {
      // A thrown client/network error becomes an update_error outcome
      // here, so no caller can turn a save hiccup into a 500 that
      // loses a good bio (the v14 escape).
      return { saved: false, droppedColumns, reason: "update_error" };
    }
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
  profile:
    | { id?: string; bio?: string | null; bio_user_edited?: boolean | null }
    | null
    | undefined
): BioSaveAction {
  if (!profile || !profile.id) return "no_profile";
  // Update 10 (Muhammad's decision): an existing bio — AI-written or
  // hand-edited — is never overwritten on re-upload. The generated
  // bio is only saved when the profile bio is empty. bio_user_edited
  // stays tracked but no longer drives this decision.
  if (typeof profile.bio === "string" && profile.bio.trim()) return "protected";
  if (profile.bio_user_edited) return "protected";
  return "save";
}

/**
 * Step 1.1 experiences fix (Update 10): after a successful AI call
 * the deployed function inserted CV experiences with columns the
 * live table does not have (description/location/sort_order), got
 * PGRST204, and returned HTTP 500 — discarding a good AI bio. The
 * VERIFIED live `experiences` columns (2026-12-18) are exactly:
 * id, user_id, title, company, start_date (text, NOT NULL), end_date,
 * is_current, video_url, category (text, NOT NULL, default
 * 'Engineering'), created_at, updated_at. There is NO description,
 * NO sort_order and NO location column, so the insert payload uses
 * ONLY user_id, title, company, start_date, end_date, is_current
 * and (when valid) category. The PGRST204 column-drop retry stays
 * as belt-and-braces. The write is non-fatal, never deletes or
 * updates rows, and dedupes on (user_id, title, company, start_date)
 * so re-uploads cannot duplicate entries and manual rows are never
 * touched. Mirrors the helpers in
 * supabase/functions/analyze-resume/index.ts — keep in sync.
 */
export const EXPERIENCE_CATEGORIES: string[] = [
  "Hospitality",
  "Construction",
  "IT / Technology",
  "Software Engineering",
  "Data & Analytics",
  "Design & Creative",
  "Product Management",
  "Marketing",
  "Sales",
  "Customer Service",
  "Healthcare",
  "Logistics & Supply Chain",
  "Finance & Accounting",
  "Education & Training",
  "Engineering",
  "Manufacturing",
  "Retail",
  "Administration & Office",
  "Human Resources",
  "Legal",
  "Real Estate",
  "Media & Communications",
  "Transportation & Driving",
  "Agriculture",
  "Security",
  "Cleaning & Facilities",
  "Beauty & Wellness",
  "Sports & Fitness",
  "Arts & Entertainment",
  "Government & Public Sector",
  "Non-profit & NGO",
  "Other",
];

export type CvExperience = {
  title: string;
  company: string;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  /** Valid app category, or null = omit from the insert so the
   * table default ('Engineering') applies. Never sent as null. */
  category: string | null;
};

const EXPERIENCE_MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10,
  october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

/**
 * Normalise an AI-provided date to the live text format: "YYYY-MM"
 * when the month is known, plain "YYYY" when only the year is known
 * (start_date is NOT NULL text, so a bare year is a usable value).
 * Returns "" when no plausible year can be read — callers skip
 * entries whose start date normalises to "".
 */
export function normalizeExperienceDate(raw: unknown): string {
  const validYear = (year: number) => year >= 1950 && year <= 2100;
  const valid = (year: number, month: number) =>
    validYear(year) && month >= 1 && month <= 12
      ? `${year}-${String(month).padStart(2, "0")}`
      : "";

  if (typeof raw === "number" && Number.isInteger(raw)) {
    return validYear(raw) ? `${raw}` : "";
  }
  if (typeof raw !== "string") return "";
  const t = raw.trim();

  const iso = t.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (iso) return valid(Number(iso[1]), Number(iso[2]));
  const slash = t.match(/^(\d{1,2})\/(\d{4})$/);
  if (slash) return valid(Number(slash[2]), Number(slash[1]));
  const monthYear = t.match(/^([A-Za-z]+)\.?\s+(\d{4})$/);
  if (monthYear) {
    const month = EXPERIENCE_MONTHS[monthYear[1].toLowerCase()];
    if (month) return valid(Number(monthYear[2]), month);
    return "";
  }
  const yearOnly = t.match(/^(\d{4})$/);
  if (yearOnly) return validYear(Number(yearOnly[1])) ? yearOnly[1] : "";
  return "";
}

function cleanExperienceText(raw: unknown, maxLength: number): string {
  if (typeof raw !== "string") return "";
  const text = raw.trim().replace(/\s+/g, " ").slice(0, maxLength);
  if (/@|https?:|mailto:|tel:/i.test(text)) return "";
  if (/\+?\d[\d\s\-()]{6,}\d/.test(text)) return "";
  return text;
}

/**
 * Clean the AI's experiences array into insertable entries. An entry
 * needs a usable title and a start date with a readable year
 * (start_date is NOT NULL); entries without one are skipped. A
 * missing company falls back to "Unknown employer" like the client
 * parser. Categories are validated against the app's category list
 * (src/lib/categories.ts); an unmatched category becomes null, which
 * the insert builder omits so the table default applies (category
 * is NOT NULL and must never be sent as null). Capped at 12,
 * deduped within the list.
 */
export function sanitizeCvExperiences(raw: unknown): CvExperience[] {
  if (!Array.isArray(raw)) return [];
  const out: CvExperience[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const title = cleanExperienceText(rec.title, 120);
    if (title.length < 2) continue;
    const startDate = normalizeExperienceDate(rec.start_date ?? rec.startDate);
    if (!startDate) continue;
    const company = cleanExperienceText(rec.company, 120) || "Unknown employer";
    const isCurrent =
      rec.is_current === true ||
      rec.isCurrent === true ||
      (typeof rec.end_date === "string" && /present|current|now/i.test(rec.end_date));
    const endDate = isCurrent ? null : normalizeExperienceDate(rec.end_date ?? rec.endDate) || null;
    const categoryRaw = typeof rec.category === "string" ? rec.category.trim() : "";
    const category =
      EXPERIENCE_CATEGORIES.find((c) => c.toLowerCase() === categoryRaw.toLowerCase()) ??
      null;

    if (out.some((e) => experiencesAreDuplicates(e, { title, company, startDate, endDate, isCurrent }))) continue;

    out.push({
      title,
      company,
      startDate,
      endDate,
      isCurrent,
      category,
    });
    if (out.length >= 12) break;
  }
  return out;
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
  const titleMatch = titleA === titleB ||
    (shortT.length >= 2 && shortT.every((t) => longT.includes(t)));
  const startA = experienceStartParts(a.startDate);
  const startB = experienceStartParts(b.startDate);
  if (startA.year && startB.year && startA.year !== startB.year) return false;
  if (startA.month && startB.month && startA.month !== startB.month) return false;
  const companyA = canonicalCompanyKey(a.company);
  const companyB = canonicalCompanyKey(b.company);
  const unknownCompany = (c: string) => !c || c === "unknown employer" || c === "unknown";
  if (!unknownCompany(companyA) && !unknownCompany(companyB) &&
      !companyCoresOverlap(companyA, companyB)) return false;
  if (titleMatch) return true;
  // Heading-only entry ("Roni's Cafe") beside real role ("Manager"
  // at Roni's), same dates: one job. Also identical company+span
  // with translated titles.
  const compact = (s: string) => s.replace(/\s+/g, "");
  const headingOnly = (title: string, company: string) =>
    Boolean(title && company) &&
    (compact(title) === compact(company) || companyCoresOverlap(title, company));
  const endA = experienceStartParts(a.endDate);
  const endB = experienceStartParts(b.endDate);
  const sameEnd = (a.isCurrent && b.isCurrent) ||
    (endA.year && endA.year === endB.year &&
      (!endA.month || !endB.month || endA.month === endB.month));
  if (headingOnly(titleA, companyA) || headingOnly(titleA, companyB) ||
      headingOnly(titleB, companyA) || headingOnly(titleB, companyB)) {
    return Boolean(!endA.year || !endB.year || sameEnd);
  }
  return Boolean(startA.year && startA.year === startB.year && sameEnd);
}

/**
 * Canonical company core for experience dedupe (2026-12-25 live bug:
 * one upload created 6 entries for 3 roles because the edge saved AI
 * experiences with one company string and the client then inserted
 * parser variants with city/category suffixes, and exact keys never
 * collided). Strip parentheticals and anything after a comma, dash
 * or slash (city/category suffixes), punctuation and generic legal
 * suffixes, so "Hotel New York, Rotterdam", "Hotel New York
 * (Hospitality)" and "Hotel New York" share one key. Mirrored in
 * the edge function and src/lib/applyResumeToProfile.ts: keep in sync.
 */
export function canonicalCompanyKey(company: string): string {
  const core = normalizeExperienceText(
    company.replace(/\([^)]*\)/g, " ").split(/[,/\u2013\u2014-]|\s+-\s+/)[0]
  );
  return core
    .replace(/\b(bv|b v|nv|n v|ltd|limited|inc|gmbh|holding|group|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalExperienceTitleKey(title: string): string {
  return normalizeExperienceText(title.replace(/\([^)]*\)/g, " "));
}

/**
 * Dedupe key for (user_id, title, company, start_date) on canonical
 * title/company cores. Start date compares by year only when either
 * side lacks a month, handled by callers storing both keys; here the
 * full normalised date is used and buildExperienceInsertRows also
 * checks the year key.
 */
export function experienceDedupeKey(
  userId: string,
  title: string,
  company: string,
  startDate: string
): string {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return `${norm(userId)}|${canonicalExperienceTitleKey(title)}|${canonicalCompanyKey(company)}|${norm(startDate)}`;
}

export function experienceYearDedupeKey(
  userId: string,
  title: string,
  company: string,
  startDate: string
): string {
  const year = (startDate.match(/\d{4}/) ?? [""])[0];
  return experienceDedupeKey(userId, title, company, year);
}

/** Insert row for the verified live `experiences` schema: ONLY
 * these fields may ever be sent (no description/sort_order/location/
 * video_url — those columns do not exist or are not ours to set). */
export type ExperienceInsertRow = {
  user_id: string;
  title: string;
  company: string;
  start_date: string;
  end_date: string | null;
  is_current: boolean;
  /** Present only when the AI category matched the app list;
   * omitted otherwise so the NOT NULL column default applies. */
  category?: string;
};

/**
 * Build `experiences` insert rows from the verified live columns
 * only, skipping anything whose dedupe key already exists (existing
 * rows or earlier in this batch). Existing rows are never modified
 * or deleted. is_current rows always get end_date null.
 */
export function buildExperienceInsertRows(
  userId: string,
  experiences: CvExperience[],
  existingKeys: Set<string>,
  existingExperiences: ExperienceIdentity[] = []
): ExperienceInsertRow[] {
  const rows: ExperienceInsertRow[] = [];
  const seen = new Set(existingKeys);
  const known: ExperienceIdentity[] = [...existingExperiences];
  for (const exp of experiences) {
    const key = experienceDedupeKey(userId, exp.title, exp.company, exp.startDate);
    const yearKey = experienceYearDedupeKey(userId, exp.title, exp.company, exp.startDate);
    if (seen.has(key) || seen.has(yearKey)) continue;
    if (known.some((e) => experiencesAreDuplicates(e, exp))) continue;
    known.push(exp);
    seen.add(key);
    seen.add(yearKey);
    const row: ExperienceInsertRow = {
      user_id: userId,
      // Blank-title guard: heading-only entries keep a readable
      // title instead of an empty card heading.
      title: exp.title?.trim() || exp.company?.trim() || "Experience",
      company: exp.company,
      start_date: exp.startDate,
      end_date: exp.isCurrent ? null : exp.endDate,
      is_current: exp.isCurrent,
    };
    if (exp.category) row.category = exp.category;
    rows.push(row);
  }
  return rows;
}

export type ExperiencesSaveOutcome = {
  saved: boolean;
  inserted: number;
  droppedColumns: string[];
  reason: "saved" | "no_new" | "insert_error" | "empty_rows";
  /** Last PostgREST/client error detail, for logging. */
  errorCode?: string;
  errorMessage?: string;
};

/**
 * Insert experience rows, surviving schema drift: when PostgREST
 * reports a missing column (PGRST204), drop that column from every row
 * and retry, so the core columns still save. Never throws — callers
 * treat any failure as non-fatal.
 */
export async function insertExperiencesWithColumnFallback(
  rows: ExperienceInsertRow[],
  runInsert: (
    rows: Array<Record<string, unknown>>
  ) => Promise<{ error: PostgrestLikeError | null }>,
  onDrop?: (column: string) => void
): Promise<ExperiencesSaveOutcome> {
  if (rows.length === 0) {
    return { saved: true, inserted: 0, droppedColumns: [], reason: "no_new" };
  }
  let current: Array<Record<string, unknown>> = rows.map((r) => ({ ...r }));
  const droppedColumns: string[] = [];

  while (current.length > 0 && Object.keys(current[0]).length > 0) {
    let error: PostgrestLikeError | null;
    try {
      ({ error } = await runInsert(current.map((r) => ({ ...r }))));
    } catch (err) {
      // A thrown client/network error is an insert_error outcome,
      // never an exception escaping into the response path.
      return {
        saved: false,
        inserted: 0,
        droppedColumns,
        reason: "insert_error",
        errorCode: "thrown",
        errorMessage: err instanceof Error ? err.message.slice(0, 300) : "unknown",
      };
    }
    if (!error) {
      return { saved: true, inserted: rows.length, droppedColumns, reason: "saved" };
    }
    const missing = extractMissingColumn(error);
    if (!missing || !(missing in current[0])) {
      return {
        saved: false,
        inserted: 0,
        droppedColumns,
        reason: "insert_error",
        errorCode: error.code ?? "unknown",
        errorMessage: error.message?.slice(0, 300),
      };
    }
    current = current.map((r) => {
      const copy = { ...r };
      delete copy[missing];
      return copy;
    });
    droppedColumns.push(missing);
    onDrop?.(missing);
  }

  return { saved: false, inserted: 0, droppedColumns, reason: "empty_rows" };
}

/** Shape of the HTTP 200 body returned after a successful AI call. */
export type AnalyzeSuccessBody = {
  bio: string;
  /** Where the bio came from. The function only ever produces "ai"
   * (or "none" when no bio exists); "composed" is set client-side
   * when the CV-summary fallback is applied. */
  bioSource: "ai" | "composed" | "none";
  skills: string[];
  currentRole: string;
  experienceLevel: string;
  /** Spoken languages read from the CV (sanitised, at most 8). */
  languages: string[];
  /** City and country read from the CV contact line ("" when absent). */
  city: string;
  country: string;
  /** Work history read from the CV, newest first. */
  experiences: CvExperience[];
  profileSaved: boolean;
  bioProtected: boolean;
  droppedColumns: string[];
  experiencesSaved: boolean;
  experiencesInserted: number;
};

export type PostAiSaveDeps = {
  saveProfile: () => Promise<{
    saved: boolean;
    bioProtected: boolean;
    droppedColumns: string[];
  }>;
  saveExperiences: () => Promise<{ saved: boolean; inserted: number }>;
  onProfileSaveError?: (err: unknown) => void;
  onExperiencesSaveError?: (err: unknown) => void;
};

/**
 * Structural non-fatal guarantee (Update 10): the HTTP 200 body is
 * constructed FIRST from the AI result, then the profile and
 * experiences saves are attempted, each in its own try/catch. Any
 * save failure — returned error or thrown exception — only flips
 * its `*Saved` flag; the bio always reaches the client with
 * status 200. There is no path from here to a 500.
 */
export async function runPostAiSaves(
  ai: {
    bio: string;
    skills: string[];
    currentRole: string;
    experienceLevel: string;
    languages?: string[];
    city?: string;
    country?: string;
    experiences?: CvExperience[];
  },
  deps: PostAiSaveDeps
): Promise<{ status: 200; body: AnalyzeSuccessBody }> {
  const body: AnalyzeSuccessBody = {
    bio: ai.bio,
    bioSource: ai.bio.trim() ? "ai" : "none",
    skills: ai.skills,
    currentRole: ai.currentRole,
    experienceLevel: ai.experienceLevel,
    languages: ai.languages ?? [],
    city: ai.city ?? "",
    country: ai.country ?? "",
    experiences: ai.experiences ?? [],
    profileSaved: false,
    bioProtected: false,
    droppedColumns: [],
    experiencesSaved: false,
    experiencesInserted: 0,
  };
  try {
    const save = await deps.saveProfile();
    body.profileSaved = save.saved;
    body.bioProtected = save.bioProtected;
    body.droppedColumns = save.droppedColumns;
  } catch (err) {
    deps.onProfileSaveError?.(err);
  }
  try {
    const experiencesSave = await deps.saveExperiences();
    body.experiencesSaved = experiencesSave.saved;
    body.experiencesInserted = experiencesSave.inserted;
  } catch (err) {
    deps.onExperiencesSaveError?.(err);
  }
  return { status: 200, body };
}


/**
 * Clean the AI's languages array into storable language names.
 * Proficiency notes in brackets ("Dutch (native)") are stripped,
 * contact details and digit-heavy values are rejected, duplicates
 * collapse case-insensitively, and the list caps at 8 to match the
 * profile language limit. Mirrored in the edge function.
 */
export function sanitizeCvLanguages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item
      .replace(/\([^)]*\)/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
    if (cleaned.length < 2) continue;
    if (!/[A-Za-zÀ-ÿ]/.test(cleaned)) continue;
    if (/@|https?:|mailto:|tel:/i.test(cleaned)) continue;
    if (/\d/.test(cleaned)) continue;
    const titled = cleaned
      .split(" ")
      .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
      .join(" ");
    const key = titled.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(titled);
    if (out.length >= 8) break;
  }
  return out;
}

/**
 * Clean an AI-provided city or country name. Returns "" for anything
 * that is not a plausible place name (contact details, numbers,
 * section labels). Mirrored in the edge function.
 */
export function sanitizeCvPlace(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const text = raw.trim().replace(/\s+/g, " ").slice(0, 60);
  if (text.length < 2) return "";
  if (!/[A-Za-zÀ-ÿ]/.test(text)) return "";
  if (/@|https?:|mailto:|tel:/i.test(text)) return "";
  if (/\d/.test(text)) return "";
  if (/^(skills?|experience|work history|education|summary|profile|contact|cv|resume)$/i.test(text)) {
    return "";
  }
  return text;
}

/** One AI analysis result, after sanitising. */
export type CvAiResult = {
  bio: string;
  skills: string[];
  currentRole: string;
  experienceLevel: string;
  languages: string[];
  city: string;
  country: string;
  experiences: CvExperience[];
};

export const EMPTY_CV_AI_RESULT: CvAiResult = {
  bio: "",
  skills: [],
  currentRole: "",
  experienceLevel: "",
  languages: [],
  city: "",
  country: "",
  experiences: [],
};

/**
 * Merge two partial AI results, keeping the best of each field: the
 * first valid bio, the union of skills and languages, the first
 * non-empty place names, and the richer experiences list. Used so a
 * retry that improves one field never loses another field an earlier
 * attempt already produced. Mirrored in the edge function.
 */
export function mergeCvAiResults(a: CvAiResult, b: CvAiResult): CvAiResult {
  const union = (
    xs: string[],
    ys: string[],
    cap: number,
    keyOf: (value: string) => string = (value) => value.toLowerCase()
  ) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of [...xs, ...ys]) {
      const key = keyOf(v) || v.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(v);
      if (out.length >= cap) break;
    }
    return out;
  };
  const expKeys = new Set<string>();
  const experiences: CvExperience[] = [];
  for (const exp of [...a.experiences, ...b.experiences]) {
    const key = `${exp.title.toLowerCase()}|${exp.company.toLowerCase()}|${exp.startDate}`;
    if (expKeys.has(key)) continue;
    expKeys.add(key);
    experiences.push(exp);
    if (experiences.length >= 12) break;
  }
  return {
    bio: a.bio || b.bio,
    // Skills union on canonical keys so a retry that rewords a
    // skill ("Team Leadership" for "Team Management") does not
    // spend a second slot on the same competency.
    skills: union(a.skills, b.skills, 8, canonicalSkillKey),
    currentRole: a.currentRole || b.currentRole,
    experienceLevel: a.experienceLevel || b.experienceLevel,
    languages: union(a.languages, b.languages, 8),
    city: a.city || b.city,
    country: a.country || b.country,
    experiences,
  };
}

/** True when an AI result carries something worth saving. */
export function cvAiResultUsable(result: CvAiResult): boolean {
  return (
    result.bio.trim().length > 0 ||
    result.experiences.length > 0 ||
    result.skills.length >= 3
  );
}

export type CvAttemptDecision =
  | { action: "accept" }
  | { action: "retry"; feedback: string }
  | { action: "reject"; feedback: string };

/**
 * Decide what to do with one model attempt's sanitised result.
 * Partial results are never thrown away: a good bio with an empty
 * experiences array earns one retry on the same model with explicit
 * feedback, then is accepted as-is. The same applies to a missing
 * bio when skills or experiences are usable. Only a result with no
 * usable bio, skills or experiences is rejected outright.
 * Mirrored in the edge function.
 */
export function classifyCvAiAttempt(
  result: CvAiResult,
  bioReason: string,
  modelAttempt: number
): CvAttemptDecision {
  const hasBio = result.bio.trim().length > 0;
  if (hasBio && result.experiences.length > 0) return { action: "accept" };
  if (hasBio && result.experiences.length === 0) {
    if (modelAttempt < 2) {
      return {
        action: "retry",
        feedback:
          "the experiences array was empty. List every job from the CV work history in experiences, each with its job title, company name, start_date, end_date (null when still in the role) and is_current. Keep the same fresh bio",
      };
    }
    return { action: "accept" };
  }
  if (!hasBio && cvAiResultUsable(result)) {
    if (modelAttempt < 2) {
      return {
        action: "retry",
        feedback: bioReason || "the bio was missing or unusable",
      };
    }
    return { action: "accept" };
  }
  return {
    action: "reject",
    feedback: bioReason || "the response held no usable bio, skills or experiences",
  };
}

/**
 * Build the profiles fields an AI result may write, honouring the
 * fill-only-when-empty rules: the bio only when the bio save action
 * allows it, languages only when the profile has none, and location
 * only when the profile location is empty. Location is stored in
 * profiles.location as "City, Country" (the format the client
 * reads back). Mirrored in the edge function.
 */
export function buildAiProfileSaveFields(
  profile: {
    id?: string;
    bio?: string | null;
    bio_user_edited?: boolean | null;
    languages?: string[] | null;
    location?: string | null;
  },
  ai: CvAiResult
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (ai.bio.trim() && resolveBioSaveAction(profile) === "save") {
    fields.bio = ai.bio;
  }
  // Muhammad's rule (2026-12-21): fill only what is not done.
  // Languages merge additively: existing ones stay, missing CV
  // languages are added, capped at 8.
  const existingLanguages = Array.isArray(profile.languages) ? profile.languages : [];
  if (ai.languages.length > 0) {
    const seen = new Set(existingLanguages.map((l) => l.toLowerCase().trim()));
    const merged = [...existingLanguages];
    for (const lang of ai.languages) {
      const key = lang.toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(lang);
      if (merged.length >= 8) break;
    }
    if (merged.length > existingLanguages.length) {
      fields.languages = merged;
    }
  }
  const existingLocation = typeof profile.location === "string" ? profile.location.trim() : "";
  if (!existingLocation && (ai.city || ai.country)) {
    fields.location = [ai.city, ai.country].filter(Boolean).join(", ");
  }
  return fields;
}

export type AnalyzeIdentityResolution =
  | {
      ok: true;
      userId: string;
      /** "verified": Auth API confirmed the token. "jwt": token subject
       * decoded locally; the caller must still prove the token through
       * an RLS-scoped query before any CV data is read or saved. */
      source: "verified" | "jwt";
      /** The body carried a different userId; it was ignored. */
      bodyMismatch: boolean;
    }
  | { ok: false; status: 401; code: "unauthorized" };

/**
 * Extract the `sub` (subject = auth user id) claim from a Bearer JWT
 * without verifying the signature. Returns "" for anything that is
 * not a well-formed, unexpired JWT with a subject (publishable keys,
 * legacy anon keys and garbage all yield ""). The subject alone never
 * proves identity: the edge function either confirms it through the
 * Auth API (getUser) or proves the token through an RLS-scoped query,
 * which PostgREST rejects for a forged or expired token.
 */
export function decodeJwtSubject(token: string | null | undefined): string {
  if (typeof token !== "string") return "";
  const raw = token.trim().replace(/^Bearer\s+/i, "");
  const parts = raw.split(".");
  if (parts.length !== 3) return "";
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4);
    const json = atob(padded);
    const claims = JSON.parse(json) as { sub?: unknown; exp?: unknown };
    if (typeof claims.exp === "number" && claims.exp * 1000 <= Date.now()) {
      return "";
    }
    return typeof claims.sub === "string" ? claims.sub.trim() : "";
  } catch {
    return "";
  }
}

/**
 * Identity for CV analysis (2026-12-21 403 fix). The caller's JWT is
 * the only identity: the Auth-API-verified user id wins, then the
 * decoded JWT subject (proven downstream through RLS). A body userId
 * is never trusted as identity and never blocks the call: when it
 * disagrees with the JWT identity it is ignored and flagged, because
 * every database and storage operation runs through the caller's own
 * token under RLS, so analysing "as" a body-supplied id is
 * impossible. The previous contract rejected a signed-in user's own
 * upload with 403 whenever the network getUser() result and the body
 * id disagreed, and accepted a body-only identity with no token at
 * all; both failure modes are removed. No JWT identity means 401.
 */
export function resolveAnalyzeIdentity(input: {
  verifiedUserId: string | null | undefined;
  jwtSubject: string | null | undefined;
  bodyUserId: unknown;
}): AnalyzeIdentityResolution {
  const verified =
    typeof input.verifiedUserId === "string" ? input.verifiedUserId.trim() : "";
  const subject =
    typeof input.jwtSubject === "string" ? input.jwtSubject.trim() : "";
  const bodyId = typeof input.bodyUserId === "string" ? input.bodyUserId.trim() : "";

  const userId = verified || subject;
  if (!userId) return { ok: false, status: 401, code: "unauthorized" };
  return {
    ok: true,
    userId,
    source: verified ? "verified" : "jwt",
    bodyMismatch: Boolean(bodyId && bodyId !== userId),
  };
}
