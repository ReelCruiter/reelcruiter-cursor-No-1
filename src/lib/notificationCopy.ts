/**
 * Notification copy + badge logic (pure, unit-tested).
 *
 * Step 3.2 (Claude D + audit additions):
 * - Candidates are notified when an employer shortlists or rejects their
 *   application ("application_shortlisted" / "application_rejected",
 *   created by a database trigger — see the Step 3.2 migration).
 * - The Alerts badge counts UNSEEN notifications. Step 4.2b: opening
 *   Alerts marks everything read and seen, so the badge and the page
 *   header ("N unread") always agree. Before 4.2b opening only marked
 *   seen, which cleared the badge while the header still said unread.
 * - Badge text caps at "9+".
 */

export type AppNotificationType =
  | "follow"
  | "message"
  | "like"
  | "comment"
  | "application"
  | "application_shortlisted"
  | "application_rejected"
  | "application_withdrawn"
  | "invite"
  | "system";

export function isDecisionNotification(type: AppNotificationType): boolean {
  return type === "application_shortlisted" || type === "application_rejected";
}

export interface NotificationCopyContext {
  /** Job title snapshot (from the post, or the notification message). */
  jobTitle?: string | null;
  /** Invite only: the inviting employer's personal name. */
  inviterPersonName?: string | null;
  /** Invite only: the inviting employer's company name. */
  inviterCompanyName?: string | null;
}

/**
 * Who invited the candidate, for candidate-facing invite copy.
 * Muhammad's format (2026-12-20): "Abbas from reelcruiter.com
 * invited you...", person and company together. Fallbacks:
 * person missing gives the company alone, company missing
 * gives the person alone, both missing gives null so callers
 * use their generic wording. Placeholder display names count
 * as missing. Pure: unit-tested, mirrored in the email edge
 * function.
 */
export function inviterLabel(
  personName: string | null | undefined,
  companyName: string | null | undefined,
): string | null {
  const clean = (value: string | null | undefined): string | null => {
    const name = (value ?? "").trim();
    if (!name || name === "Someone" || name === "Member" || name === "Company") return null;
    return name;
  };
  const person = clean(personName);
  const company = clean(companyName);
  if (person && company) return `${person} from ${company}`;
  return person ?? company;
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
        ? `You are on the short list for ${jobTitle}`
        : `${actorName} shortlisted you`;
    case "application_rejected":
      return jobTitle
        ? `${actorName} did not select you for ${jobTitle} this time`
        : `${actorName} did not select you this time`;
    case "application_withdrawn":
      return jobTitle
        ? `${actorName} withdrew their application for ${jobTitle}`
        : `${actorName} withdrew their application`;
    case "system":
      return "Message from Reelcruiter";
    case "invite": {
      // Name the person and their company: "Abbas from
      // reelcruiter.com invited you to apply for Barista".
      const label =
        inviterLabel(context.inviterPersonName, context.inviterCompanyName) ??
        inviterLabel(actorName, null);
      if (!label) {
        return jobTitle
          ? `You were invited to apply for ${jobTitle}`
          : "You were invited to apply for a job";
      }
      return jobTitle
        ? `${label} invited you to apply for ${jobTitle}`
        : `${label} invited you to apply for a job`;
    }
  }
}

export function notificationPath(
  type: AppNotificationType,
  actorId: string,
  postId: string | null,
): string {
  if (type === "system") return "/notifications";
  if (type === "invite") return postId ? `/post/${postId}` : "/feed?segment=jobs";
  if (type === "message") return `/messages?to=${actorId}`;
  if (type === "application" || type === "application_withdrawn") {
    return postId ? `/my-jobs/${postId}/applications` : "/my-jobs";
  }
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
 * Does this notification count toward the Alerts badge?
 * Only unseen, unread, non-message notifications do. Opening Alerts
 * marks rows read and seen (Step 4.2b), so the badge clears.
 * Rows without a `seen` value (pre-migration) count as unseen until
 * read, matching the old behaviour.
 */
export function isBadgeCounted(row: NotificationSeenRow): boolean {
  return row.type !== "message" && !row.read && row.seen !== true;
}

/** Unread-badge count: notifications that are neither read nor seen. */
export function countUnseenNotifications(rows: NotificationSeenRow[]): number {
  return rows.filter(isBadgeCounted).length;
}

/**
 * Opening Alerts (Step 4.2b): mark every visible row read and
 * seen, so the badge and the page header agree. Pure so the
 * behaviour is unit-testable: after this, both
 * countUnseenNotifications and countUnreadNotifications are 0.
 * Message rows are included (audit 2026-12-25: messages show in
 * Alerts too); the Alerts badge itself still excludes them
 * because Messages has its own badge.
 */
export function markReadLocally<T extends NotificationSeenRow>(rows: T[]): T[] {
  return rows.map((r) => ({ ...r, read: true, seen: true }));
}

/** Header count on the Alerts screen: everything not yet read. Opening the screen marks all read (Step 4.2b), so this is 0 after load. */
export function countUnreadNotifications(rows: NotificationSeenRow[]): number {
  return rows.filter((r) => !r.read).length;
}

export type DecisionStatus =
  | "new"
  | "viewed"
  | "shortlisted"
  | "rejected"
  | "withdrawn";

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

export interface WithdrawnNotification {
  type: "application_withdrawn";
  /** Job-title snapshot stored on the notification (survives post edits). */
  message: string | null;
}

/**
 * Which employer notification (if any) an application status
 * change should create when a candidate withdraws. Mirrors the
 * database trigger: only a genuine change INTO "withdrawn"
 * notifies the employer, in-app and by push, never by email.
 */
export function withdrawnNotificationFor(
  previousStatus: DecisionStatus,
  nextStatus: DecisionStatus,
  jobTitle: string | null | undefined,
): WithdrawnNotification | null {
  if (previousStatus === nextStatus) return null;
  if (nextStatus !== "withdrawn") return null;
  const title = jobTitle?.trim() ? jobTitle.trim().slice(0, 140) : null;
  return { type: "application_withdrawn", message: title };
}
