/**
 * Step 3.3: confirmations for consequential one-tap actions.
 *
 * Apply, Withdraw and Reject used to fire instantly with zero
 * confirmation — a stray tap applied, withdrew, or rejected someone.
 * They now ask first; cancelling changes nothing. Shortlist stays
 * one-tap: it is positive and reversible.
 *
 * This module is pure copy/gating logic so the wording and the
 * "which actions ask" rule are unit-testable without rendering.
 */

export type ConfirmableAction = "apply" | "withdraw" | "reject" | "reapply";

export interface ConfirmationCopy {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Style the confirm button as destructive (withdraw/reject). */
  destructive: boolean;
}

/** Actions that must ask before they run. Shortlist/reviewed never do. */
export function requiresConfirmation(
  action: ConfirmableAction | "shortlist" | "reviewed",
): boolean {
  return (
    action === "apply" ||
    action === "withdraw" ||
    action === "reject" ||
    action === "reapply"
  );
}

function clean(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function applyConfirmation(input: {
  jobTitle?: string | null;
  companyName?: string | null;
}): ConfirmationCopy {
  const job = clean(input.jobTitle);
  const company = clean(input.companyName);
  const title = job
    ? company
      ? `Apply to ${job} at ${company}?`
      : `Apply to ${job}?`
    : "Apply to this job?";
  return {
    title,
    description:
      "The employer will see your profile, videos, CV, phone and email. They can message you here.",
    confirmLabel: "Apply",
    cancelLabel: "Cancel",
    destructive: false,
  };
}

/**
 * Step 3.3b: applying again after a rejection. The fresh application
 * replaces the rejected one, so the employer considers the candidate
 * from scratch.
 */
export function reapplyConfirmation(input: {
  jobTitle?: string | null;
  companyName?: string | null;
  /** Why the previous application ended: rejected or withdrawn. */
  previousStatus?: "rejected" | "withdrawn" | null;
}): ConfirmationCopy {
  const job = clean(input.jobTitle);
  const company = clean(input.companyName);
  const title = job
    ? company
      ? `Apply again to ${job} at ${company}?`
      : `Apply again to ${job}?`
    : "Apply again to this job?";
  const opening =
    input.previousStatus === "withdrawn"
      ? "You withdrew your previous application."
      : "Your previous application was not selected.";
  return {
    title,
    description: `${opening} Applying again sends a fresh application. The employer will see your profile, videos, CV, phone and email. They can message you here.`,
    confirmLabel: "Apply again",
    cancelLabel: "Cancel",
    destructive: false,
  };
}

export function withdrawConfirmation(): ConfirmationCopy {
  return {
    title: "Withdraw your application?",
    description:
      "The employer will no longer see your phone and email. They cannot choose you for this job. You can apply again if the job is still open.",
    confirmLabel: "Withdraw",
    cancelLabel: "Keep application",
    destructive: true,
  };
}

export function rejectConfirmation(input: {
  candidateName?: string | null;
}): ConfirmationCopy {
  const name = clean(input.candidateName);
  return {
    title: name ? `Do not select ${name}?` : "Do not select this applicant?",
    description:
      "They will see that you did not select them. You can change this later in Not selected.",
    confirmLabel: "Not selected",
    cancelLabel: "Cancel",
    destructive: true,
  };
}
