/**
 * Which public profile view another viewer sees.
 *
 * The owner's own UI still follows their active_mode (tabs,
 * editing, their own profile page). For OTHER viewers the view
 * follows what the profile actually is, never the owner's
 * current mode: a job seeker who once switched to hiring mode
 * must still look like a candidate to employers, or the invite
 * flow breaks for exactly the users who try both sides.
 *
 * Candidate signals: seeker role, an Open to Work post, a
 * stored CV, or an active application with this viewer.
 * Recruiter signals: a recruiter role, or visible hiring posts.
 *
 * - Candidate signals only: candidate view.
 * - Recruiter signals only: employer view.
 * - Both (dual-mode user): hiring viewers and signed-out
 *   visitors see the candidate view; job-seeker viewers see
 *   the employer view, so each audience meets the side of the
 *   profile that is relevant to them.
 * - Neither: signed-out visitors see the employer view;
 *   signed-in viewers fall back to the profile's active_mode
 *   so a brand-new account keeps its chosen presentation.
 */

export type ProfileViewKind = "candidate" | "employer";
export type ProfileViewerKind = "hiring" | "seeker" | "signed_out";

export interface ProfileViewSignals {
  role?: string | null;
  activeMode?: string | null;
  hasOpenToWorkPost?: boolean;
  hasResume?: boolean;
  hasHiringPosts?: boolean;
  /** The viewer holds an active application from this profile. */
  hasActiveApplicationWithViewer?: boolean;
}

const RECRUITER_ROLES = new Set(["hiring", "employer", "hirer", "recruiter"]);

export function hasCandidateSignals(signals: ProfileViewSignals): boolean {
  return (
    signals.role === "job_seeker" ||
    !!signals.hasOpenToWorkPost ||
    !!signals.hasResume ||
    !!signals.hasActiveApplicationWithViewer
  );
}

export function hasRecruiterSignals(signals: ProfileViewSignals): boolean {
  return (
    RECRUITER_ROLES.has((signals.role ?? "").trim().toLowerCase()) ||
    !!signals.hasHiringPosts
  );
}

export function profileViewForOtherViewer(
  signals: ProfileViewSignals,
  viewer: ProfileViewerKind,
): ProfileViewKind {
  const candidate = hasCandidateSignals(signals);
  const recruiter = hasRecruiterSignals(signals);
  if (candidate && recruiter) {
    return viewer === "seeker" ? "employer" : "candidate";
  }
  if (candidate) return "candidate";
  if (recruiter) return "employer";
  if (viewer === "signed_out") return "employer";
  return signals.activeMode === "hiring" ? "employer" : "candidate";
}
