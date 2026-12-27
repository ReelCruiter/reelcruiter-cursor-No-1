/**
 * Step 3.1: pure helpers for the shared Applied-state set.
 * Step 3.3b: the store now also tracks each application's status so a
 * rejected candidate sees "Not selected" (with Apply again) instead of
 * a misleading "Applied" button.
 * Kept separate from the store so they can be unit-tested without
 * pulling in the Supabase client.
 */

import type { ApplicationStatus } from "./applications";

/** Return a new set with `postId` added/removed (original untouched). */
export function withApplied(
  ids: ReadonlySet<string>,
  postId: string,
  applied: boolean
): Set<string> {
  const next = new Set(ids);
  if (applied) next.add(postId);
  else next.delete(postId);
  return next;
}

/** Has the user applied to this post? */
export function selectHasApplied(
  state: { appliedIds: ReadonlySet<string> },
  postId: string
): boolean {
  return state.appliedIds.has(postId);
}

/** Return a new status map with `postId` set (null removes it). */
export function withApplicationStatus(
  statuses: Readonly<Record<string, ApplicationStatus>>,
  postId: string,
  status: ApplicationStatus | null
): Record<string, ApplicationStatus> {
  const next = { ...statuses };
  if (status) next[postId] = status;
  else delete next[postId];
  return next;
}

export type CandidateApplyAction = "apply" | "withdraw" | "reapply";

export interface CandidateApplyState {
  kind: "none" | "active" | "rejected" | "withdrawn";
  /** Main button label shown to the candidate. */
  buttonLabel: string;
  /** What tapping the button should ask to confirm. */
  action: CandidateApplyAction;
}

/**
 * Candidate-facing apply state for a job, from their application
 * status. A rejected application is NOT "Applied": it shows
 * "Not selected" and offers Apply again (a fresh application that
 * replaces the rejected one). A withdrawn application shows
 * "Withdrawn" and also offers Apply again. Active applications
 * keep the Applied state whose tap offers Withdraw. No
 * application → Apply Now.
 */
export function candidateApplyState(
  status: ApplicationStatus | null | undefined
): CandidateApplyState {
  if (status === "rejected") {
    return { kind: "rejected", buttonLabel: "Not selected · Apply again", action: "reapply" };
  }
  if (status === "withdrawn") {
    return { kind: "withdrawn", buttonLabel: "You withdrew · Apply again", action: "reapply" };
  }
  if (status === "shortlisted") {
    return { kind: "active", buttonLabel: "Shortlisted · Withdraw", action: "withdraw" };
  }
  if (status === "viewed") {
    return { kind: "active", buttonLabel: "Viewed · Withdraw", action: "withdraw" };
  }
  if (status) {
    return { kind: "active", buttonLabel: "Applied · Withdraw", action: "withdraw" };
  }
  return { kind: "none", buttonLabel: "Apply Now", action: "apply" };
}
