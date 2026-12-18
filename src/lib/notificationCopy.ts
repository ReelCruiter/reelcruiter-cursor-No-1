/**
 * Notification copy + badge logic (pure, unit-tested).
 *
 * Step 3.2 (Claude D + audit additions):
 * - Candidates are notified when an employer shortlists or rejects their
 *   application ("application_shortlisted" / "application_rejected",
 *   created by a database trigger — see the Step 3.2 migration).
 * - The Alerts badge counts UNSEEN notifications: opening Alerts marks
 *   everything seen (badge clears) while items stay highlighted until
 *   tapped (read). "Mark all as read" clears both.
 * - Badge text caps at "9+".
 */

export type AppNotificationType =
  | "follow"
  | "message"
  | "like"
  | "comment"
  | "application"
  | "application_shortlisted"
  | "application_rejected";

export function isDecisionNotification(type: AppNotificationType): boolean {
  return type === "application_shortlisted" || type === "application_rejected";
}

export interface NotificationCopyContext {
  /** Job title snapshot (from the post, or the notification message). */
  jobTitle?: string | null;
}

export function notificationHeadline(
  type: AppNotificationType,
  actorName: string,
  context: NotificationCopyContext = {},
): string {
  const jobTitle = context.jobTitle?.trim() || null;
  switch (type) {
    case "follow":
      return `${actorName} started following you`;
    case "message":
      return `${actorName} sent you a message`;
    case "like":
      return `${actorName} liked your post`;
    case "comment":
      return `${actorName} commented on your post`;
    case "application":
      return `${actorName} applied to your job`;
    case "application_shortlisted":
      return jobTitle
        ? `You were shortlisted for ${jobTitle}`
        : `${actorName} shortlisted you`;
    case "application_rejected":
      return jobTitle
        ? `${actorName} decided not to move forward for ${jobTitle} this time`
        : `${actorName} decided not to move forward this time`;
  }
}

export function notificationPath(
  type: AppNotificationType,
  actorId: string,
  postId: string | null,
): string {
  if (type === "message") return `/messages?to=${actorId}`;
  if (type === "application") return postId ? `/my-jobs/${postId}/applications` : "/my-jobs";
  // Decision notifications open the candidate's own application list,
  // where the new status (Shortlisted / Not selected) is shown.
  if (isDecisionNotification(type)) return "/applications";
  if ((type === "like" || type === "comment") && postId) return `/post/${postId}`;
  return `/user/${actorId}`;
}

/** Badge text: exact up to 9, then "9+". Zero/negative render as "0". */
export function formatBadgeCount(count: number): string {
  const n = Math.max(0, Math.floor(count || 0));
  return n > 9 ? "9+" : String(n);
}

export interface NotificationSeenRow {
  type: string;
  read: boolean;
  /** Present after the Step 3.2 migration; absent on older rows/clients. */
  seen?: boolean | null;
}

/**
 * Unread-badge count: notifications that are neither read nor seen.
 * Message notifications are excluded (Messages has its own badge).
 * Rows without a `seen` value (pre-migration) count as unseen until read,
 * matching the old behaviour.
 */
export function countUnseenNotifications(rows: NotificationSeenRow[]): number {
  return rows.filter((r) => r.type !== "message" && !r.read && r.seen !== true).length;
}

/** Highlight count on the Alerts screen: everything not yet tapped/read. */
export function countUnreadNotifications(rows: NotificationSeenRow[]): number {
  return rows.filter((r) => r.type !== "message" && !r.read).length;
}

export type DecisionStatus = "new" | "viewed" | "shortlisted" | "rejected";

export interface DecisionNotification {
  type: "application_shortlisted" | "application_rejected";
  /** Job-title snapshot stored on the notification (survives post edits). */
  message: string | null;
}

/**
 * Which candidate notification (if any) an application status change
 * should create. Mirrors the database trigger in the Step 3.2 migration:
 * only a genuine change INTO shortlisted/rejected notifies — re-saving
 * the same status, or moving to new/viewed, never does.
 */
export function decisionNotificationFor(
  previousStatus: DecisionStatus,
  nextStatus: DecisionStatus,
  jobTitle: string | null | undefined,
): DecisionNotification | null {
  if (previousStatus === nextStatus) return null;
  if (nextStatus !== "shortlisted" && nextStatus !== "rejected") return null;
  const title = jobTitle?.trim() ? jobTitle.trim().slice(0, 140) : null;
  return {
    type: nextStatus === "shortlisted" ? "application_shortlisted" : "application_rejected",
    message: title,
  };
}
