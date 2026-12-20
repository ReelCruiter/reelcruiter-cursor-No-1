/**
 * Notification email copy + send decisions (pure, unit-tested).
 *
 * Phase 5 (emails): the edge function
 * supabase/functions/process-notification-email/index.ts mirrors this
 * module (Deno functions in this repo are standalone), and the
 * migration 20261219220000_phase5_outbox_fix.sql queues the same types.
 * Tests read both files so the three cannot drift apart.
 *
 * Rules:
 * - Emails go out for message, application, follow and the two
 *   application decision types (shortlisted / not selected).
 * - Decision and application emails are instant. Message emails wait
 *   15 minutes and only send if the message is still unread, so an
 *   active chat never spams the inbox.
 * - Every email ends with a Settings unsubscribe footer and carries a
 *   List-Unsubscribe header. The per-user email_notifications_enabled
 *   setting still gates everything (enforced in the edge function).
 * - All copy is dash-free (no em-dashes or en-dashes).
 */

import { inviterLabel } from "@/lib/notificationCopy";

export const EMAILABLE_NOTIFICATION_TYPES = [
  "message",
  "application",
  "follow",
  "application_shortlisted",
  "application_rejected",
  "invite",
] as const;

export type EmailableNotificationType = (typeof EMAILABLE_NOTIFICATION_TYPES)[number];

export function isEmailableNotificationType(type: string): type is EmailableNotificationType {
  return (EMAILABLE_NOTIFICATION_TYPES as readonly string[]).includes(type);
}

/** Message emails wait this long, then send only if still unread. */
export const MESSAGE_EMAIL_DELAY_MS = 15 * 60 * 1000;

export interface NotificationEmailContext {
  /** Display name of the actor (company name for hiring actors). */
  actorName: string;
  actorId: string;
  jobTitle?: string | null;
  postId?: string | null;
  preview?: string | null;
  siteUrl: string;
  /** Invite only: the inviting employer's personal name. */
  inviterPersonName?: string | null;
  /** Invite only: the inviting employer's company name. */
  inviterCompanyName?: string | null;
}

export interface NotificationEmailCopy {
  subject: string;
  body: string;
}

export function emailFooter(siteUrl: string): string {
  return `You are getting this because email notifications are on. Turn them off anytime in Settings: ${siteUrl}/settings`;
}

export function listUnsubscribeHeader(siteUrl: string): string {
  return `<${siteUrl}/settings>, <mailto:notifications@reelcruiter.com?subject=unsubscribe>`;
}

/**
 * Sender for notification emails. SUPPORT_FROM_EMAIL wins when set;
 * the fallback is the verified reelcruiter.com domain, never the
 * Resend sandbox address.
 */
export function resolveFromAddress(configured: string | undefined | null): string {
  const value = configured?.trim();
  return value ? value : "ReelCruiter <notifications@reelcruiter.com>";
}

export type OutboxRowDecision = "process" | "already_sent" | "previously_failed" | "not_due";

/**
 * What to do with one live outbox row. The live table has only
 * notification_id, created_at, sent_at, last_error and not_before:
 * sent_at set means sent (or closed), last_error set means the row
 * failed once and is never retried, and not_before gates delayed
 * message emails. Mirrors processOne in the edge function.
 */
export function outboxRowDecision(
  row: { sent_at: string | null; last_error: string | null; not_before: string | null },
  now: Date,
): OutboxRowDecision {
  if (row.sent_at) return "already_sent";
  if (row.last_error) return "previously_failed";
  if (row.not_before && Date.parse(row.not_before) > now.getTime()) return "not_due";
  return "process";
}

export type MessageEmailDecision = "send" | "not_due" | "already_read";

/**
 * Whether a message email may go out now: due only 15 minutes after
 * the notification was created, and only while the message is unread.
 */
export function messageEmailDecision(input: {
  notificationCreatedAt: string;
  now: Date;
  hasUnreadMessage: boolean;
}): MessageEmailDecision {
  const createdMs = Date.parse(input.notificationCreatedAt);
  if (Number.isNaN(createdMs) || input.now.getTime() - createdMs < MESSAGE_EMAIL_DELAY_MS) {
    return "not_due";
  }
  return input.hasUnreadMessage ? "send" : "already_read";
}

function withFooter(siteUrl: string, lines: string[]): string {
  return [...lines.filter(Boolean), "", emailFooter(siteUrl)].join("\n");
}

export function notificationEmailCopy(
  type: string,
  ctx: NotificationEmailContext,
): NotificationEmailCopy | null {
  const siteUrl = ctx.siteUrl.replace(/\/$/, "");
  const actorName = ctx.actorName.trim() || "Someone";
  const jobTitle = ctx.jobTitle?.trim() || null;
  const preview = ctx.preview?.trim() || null;

  switch (type) {
    case "message":
      return {
        subject: `${actorName} sent you a message on ReelCruiter`,
        body: withFooter(siteUrl, [
          `${actorName} sent you a message on ReelCruiter.`,
          preview ? `Preview: "${preview}"` : "",
          `Open your inbox: ${siteUrl}/messages`,
        ]),
      };
    case "application":
      return {
        subject: `${actorName} applied to your job on ReelCruiter`,
        body: withFooter(siteUrl, [
          `${actorName} applied to your job${jobTitle ? `: ${jobTitle}` : ""}.`,
          preview ? `Note: "${preview}"` : "",
          `Review applications: ${siteUrl}/my-jobs`,
        ]),
      };
    case "follow":
      return {
        subject: `${actorName} started following you on ReelCruiter`,
        body: withFooter(siteUrl, [
          `${actorName} started following you on ReelCruiter.`,
          `View their profile: ${siteUrl}/user/${ctx.actorId}`,
        ]),
      };
    case "application_shortlisted":
      return {
        subject: jobTitle
          ? `You were shortlisted for ${jobTitle} at ${actorName}`
          : `You were shortlisted by ${actorName}`,
        body: withFooter(siteUrl, [
          jobTitle
            ? `Good news: ${actorName} shortlisted you for ${jobTitle}. They can now see your full profile and CV. Keep an eye on your messages, they may reach out soon.`
            : `Good news: ${actorName} shortlisted you for a job you applied to. They can now see your full profile and CV. Keep an eye on your messages, they may reach out soon.`,
          ctx.postId
            ? `View the job: ${siteUrl}/post/${ctx.postId}`
            : `View your applications: ${siteUrl}/applications`,
        ]),
      };
    case "application_rejected":
      return {
        subject: jobTitle
          ? `Update on your application for ${jobTitle}`
          : "Update on your application",
        body: withFooter(siteUrl, [
          jobTitle
            ? `Thanks for applying for ${jobTitle} at ${actorName}. They have decided to move forward with other candidates this time. New jobs are added often, take a look at the latest roles near you.`
            : `Thanks for applying with ${actorName}. They have decided to move forward with other candidates this time. New jobs are added often, take a look at the latest roles near you.`,
          `Browse jobs: ${siteUrl}/feed?segment=jobs`,
        ]),
      };
    case "invite": {
      // Name the person and their company: "Abbas from
      // reelcruiter.com invited you to apply on ReelCruiter".
      const label =
        inviterLabel(ctx.inviterPersonName, ctx.inviterCompanyName) ??
        inviterLabel(actorName, null);
      const opening = label
        ? jobTitle
          ? `${label} invited you to apply for ${jobTitle} on ReelCruiter.`
          : `${label} invited you to apply for a job on ReelCruiter.`
        : jobTitle
          ? `You were invited to apply for ${jobTitle} on ReelCruiter.`
          : "You were invited to apply for a job on ReelCruiter.";
      return {
        subject: label
          ? `${label} invited you to apply on ReelCruiter`
          : "You were invited to apply on ReelCruiter",
        body: withFooter(siteUrl, [
          `${opening} They saw your profile and would like you to apply. If you apply, they can see your full profile and CV.`,
          ctx.postId
            ? `View the job: ${siteUrl}/post/${ctx.postId}`
            : `Browse jobs: ${siteUrl}/feed?segment=jobs`,
        ]),
      };
    }
    default:
      return null;
  }
}
