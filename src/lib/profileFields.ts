import { supabase } from "@/integrations/supabase/client";
import { canUseEmployerFeature } from "@/lib/entitlements";
import { recordEmployerUsage } from "@/lib/employerUsage";

/**
 * Fields for viewing someone else's profile.
 *
 * Step 1.2: `resume_url` is deliberately NOT here. A candidate's CV (which
 * contains their contact details) must never travel with the public profile
 * payload. It is fetched separately, only after the access check in
 * `fetchCandidateContactAccess` passes. Never add contact fields
 * (phone/email/date-of-birth/resume) to this list.
 */
export const PUBLIC_PROFILE_SELECT =
  "full_name, avatar_url, bio, location, role, active_mode, company_name, company_description, company_logo_url, company_website, company_industry, company_size, company_location, company_linkedin, company_twitter, company_instagram, company_facebook, company_tiktok, company_youtube, company_whatsapp, intro_video_url, last_active_at, languages, availability, availability_date";

/** Fields when loading/saving your own profile. */
export const OWN_PROFILE_SELECT =
  `${PUBLIC_PROFILE_SELECT}, resume_url, resume_blurred_url, company_website, company_industry, company_size, bio_user_edited, blur_phone_on_cv, age_verified`;

/**
 * Application statuses that keep an employer's CV access open (Step 1.2).
 * "rejected" and "withdrawn" end access, so anything not in this
 * list means locked. Shared by the contact-access check and the
 * invite dialog's already-applied marking.
 */
export const ACTIVE_APPLICATION_STATUSES = ["new", "viewed", "shortlisted", "pending"] as const;

export function isActiveApplicationStatus(
  status: string | null | undefined
): boolean {
  return (ACTIVE_APPLICATION_STATUSES as readonly string[]).includes(
    (status ?? "").toLowerCase()
  );
}

export function hasActiveApplication(statuses: readonly (string | null | undefined)[]): boolean {
  return statuses.some(isActiveApplicationStatus);
}

/**
 * Step 1.2 access check: may the signed-in viewer see this candidate's CV /
 * contact details? True only for the candidate themself, or an employer the
 * candidate has an active application with. Signed-out viewers: always false.
 *
 * Uses the `can_view_candidate_contact` RPC (Step 1.2 migration). If the RPC
 * is not deployed yet, falls back to the equivalent client-side query —
 * job_applications RLS already lets post owners see applications to their
 * own posts, and the storage policy remains the real gate either way.
 */
export async function fetchCandidateContactAccess(candidateId: string): Promise<boolean> {
  const { data: userData } = await supabase.auth.getUser();
  const viewerId = userData?.user?.id;
  if (!viewerId) return false;
  if (viewerId === candidateId) return true;

  const { data, error } = await supabase.rpc("can_view_candidate_contact", {
    candidate_id: candidateId,
  });

  let allowed: boolean;
  if (!error) {
    allowed = data === true;
  } else {
    // RPC missing (migration not applied yet): equivalent RLS-safe query.
    const { data: apps, error: appsError } = await supabase
      .from("job_applications")
      .select("status, posts!inner(user_id)")
      .eq("applicant_id", candidateId)
      .eq("posts.user_id", viewerId);
    if (appsError || !apps) return false;
    allowed = hasActiveApplication(apps.map((a) => a.status));
  }
  if (!allowed) return false;

  // Step 4.3 (silent): route employer contact access through the
  // entitlement check and count the unlock. The pilot plan grants
  // this to everyone, so access is unchanged today.
  if (!canUseEmployerFeature("contactUnlock")) return false;
  recordEmployerUsage("contact_unlocks");
  return true;
}

/**
 * Fetch a candidate's stored CV reference (storage path or legacy public
 * URL). Call ONLY after `fetchCandidateContactAccess` returned true — the
 * storage policy still refuses the actual file bytes to anyone else, but
 * the path itself should not be handed out before the check.
 */
/**
 * Does this candidate have a stored CV? Boolean only, via the
 * `candidate_has_resume` RPC: the CV path itself must never
 * reach viewers who have not passed the access check. Used as
 * one of the candidate signals for the public profile view.
 * If the RPC is not deployed yet, returns false (the other
 * candidate signals still apply).
 */
export async function fetchCandidateHasResume(candidateId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("candidate_has_resume", {
      candidate_id: candidateId,
    });
    if (error) return false;
    return data === true;
  } catch {
    // A failed signal lookup must never break the profile page:
    // the other candidate signals still decide the view.
    return false;
  }
}

export async function fetchCandidateResumeRef(candidateId: string): Promise<string> {
  const { data, error } = await supabase
    .from("profiles")
    .select("resume_url")
    .eq("user_id", candidateId)
    .maybeSingle();
  if (error || !data?.resume_url) return "";
  return data.resume_url;
}

/**
 * CV preview model (Muhammad, 2026-12-20): signed-in viewers can read
 * a candidate's CV with the contact line blurred; an employer with an
 * active application sees the full CV automatically; signed-out
 * visitors see no CV at all.
 */
export type CandidateCvView =
  | { kind: "full"; ref: string; blurredRef?: string }
  | { kind: "blurred"; ref: string }
  | { kind: "locked" }
  | { kind: "signin" }
  | { kind: "none" };

/**
 * Paid-era gate on the full CV: with the paywall on, an employer
 * without contactUnlock keeps seeing the blurred preview even after
 * the candidate applies, until they unlock. With the paywall off
 * (pilot) the full view passes through unchanged, so applications
 * unlock the CV automatically. The owner is always entitled.
 */
export function applyCvEntitlement(
  view: CandidateCvView,
  entitled: boolean
): CandidateCvView {
  if (view.kind !== "full" || entitled) return view;
  return view.blurredRef ? { kind: "blurred", ref: view.blurredRef } : { kind: "locked" };
}

/** Pure mapping from the candidate_cv_access RPC payload to a view. */
export function cvViewFromAccessPayload(data: unknown): CandidateCvView {
  if (!data || typeof data !== "object") return { kind: "locked" };
  const access = (data as { access?: unknown }).access;
  const path = (data as { path?: unknown }).path;
  const blurredPath = (data as { blurred_path?: unknown }).blurred_path;
  if (access === "full" && typeof path === "string" && path) {
    return {
      kind: "full",
      ref: path,
      blurredRef:
        typeof blurredPath === "string" && blurredPath ? blurredPath : undefined,
    };
  }
  if (access === "blurred" && typeof path === "string" && path) {
    return { kind: "blurred", ref: path };
  }
  if (access === "none") return { kind: "none" };
  return { kind: "locked" };
}

/**
 * Which CV copy may this viewer open? Uses the candidate_cv_access RPC
 * (migration 20261220200000), which returns the original path only to
 * the owner or an employer with an active application, the blurred
 * preview path to any other signed-in viewer, and no path otherwise.
 * The storage policy enforces the same split server-side. Before the
 * migration is applied, falls back to the old Step 1.2 behaviour
 * (full CV after the access check, locked otherwise) so nothing leaks.
 */
export async function fetchCandidateCvView(candidateId: string): Promise<CandidateCvView> {
  const { data: userData } = await supabase.auth.getUser();
  const viewerId = userData?.user?.id;
  if (!viewerId) return { kind: "signin" };

  const { data, error } = await supabase.rpc("candidate_cv_access", {
    candidate_id: candidateId,
  });
  if (!error && data) {
    const view = cvViewFromAccessPayload(data);
    if (view.kind === "full" && viewerId !== candidateId) {
      // Paid-era gate (silent while the paywall is off): the full CV
      // needs contactUnlock; without it the employer keeps the
      // blurred preview even after the candidate applied. The RPC
      // and storage policy enforce the same rule server-side.
      const entitled = canUseEmployerFeature("contactUnlock");
      if (entitled) recordEmployerUsage("contact_unlocks");
      return applyCvEntitlement(view, entitled);
    }
    return view;
  }

  // RPC missing (migration not applied yet): old gated behaviour.
  const allowed = await fetchCandidateContactAccess(candidateId).catch(() => false);
  if (!allowed) return { kind: "locked" };
  const ref = await fetchCandidateResumeRef(candidateId).catch(() => "");
  return ref ? { kind: "full", ref } : { kind: "none" };
}

function isMissingColumn(error: { message?: string; code?: string } | null, column: string): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    msg.includes(column) ||
    error.code === "PGRST204" ||
    error.code === "42703"
  );
}

export function isMissingCompanyLocationColumn(error: { message?: string; code?: string } | null): boolean {
  return isMissingColumn(error, "company_location");
}

/** Step 1.1: true while the bio_user_edited migration has not been applied yet. */
export function isMissingBioUserEditedColumn(error: { message?: string; code?: string } | null): boolean {
  return isMissingColumn(error, "bio_user_edited");
}

/** Step 1.3: true while the blur_phone_on_cv migration has not been applied yet. */
export function isMissingBlurPhoneColumn(error: { message?: string; code?: string } | null): boolean {
  return isMissingColumn(error, "blur_phone_on_cv");
}

/** CV preview model: true while the resume_blurred_url migration has not been applied yet. */
export function isMissingBlurredResumeColumn(error: { message?: string; code?: string } | null): boolean {
  return isMissingColumn(error, "resume_blurred_url");
}

/** Step 4.2: true while the languages/availability migration has not been applied yet. */
export function isMissingStep42Columns(error: { message?: string; code?: string } | null): boolean {
  return isMissingColumn(error, "languages") || isMissingColumn(error, "availability");
}

/** Availability date: true while the availability_date migration has not been applied yet. */
export function isMissingAvailabilityDateColumn(
  error: { message?: string; code?: string } | null
): boolean {
  return isMissingColumn(error, "availability_date");
}

/**
 * Load a profile row, with fallback when `company_location` is not migrated yet.
 */
export async function fetchProfileRow(userId: string, fields: string) {
  const withCompanyLocation = `${fields}, company_location`;

  let result = await supabase
    .from("profiles")
    .select(withCompanyLocation)
    .eq("user_id", userId)
    .maybeSingle();

  if (
    result.error &&
    (isMissingCompanyLocationColumn(result.error) ||
      isMissingBioUserEditedColumn(result.error) ||
      isMissingBlurPhoneColumn(result.error) ||
      isMissingBlurredResumeColumn(result.error) ||
      isMissingStep42Columns(result.error) ||
      isMissingAvailabilityDateColumn(result.error))
  ) {
    // Retry without the not-yet-migrated columns so profile loading keeps
    // working before the migrations are applied.
    const legacyFields = fields
      .split(",")
      .map((f) => f.trim())
      .filter(
        (f) =>
          f !== "bio_user_edited" &&
          f !== "blur_phone_on_cv" &&
          f !== "resume_blurred_url" &&
          f !== "languages" &&
          f !== "availability" &&
          f !== "availability_date"
      )
      .join(", ");
    result = await supabase.from("profiles").select(legacyFields).eq("user_id", userId).maybeSingle();
  }

  return result;
}
