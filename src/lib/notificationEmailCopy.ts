/**
 * Notification email copy + send decisions (pure, unit-tested).
 *
 * Phase 5 (emails): the edge function
 * supabase/functions/process-notification-email/index.ts mirrors this
 * module (Deno functions in this repo are standalone), and the
 * migration 20261220190000_email_policy.sql queues the same types.
 * Tests read both files so the three cannot drift apart.
 *
 * Rules (Muhammad, 2026-12-20):
 * - Email goes out ONLY for a job invite, a new application and an
 *   unread message, to both sides. Everything else (shortlisted,
 *   rejected, new follower, likes, comments, withdrawn, declined
 *   invites) stays in-app and push only, so email never feels like
 *   spam. Push is a separate system and never sends email.
 * - Invite and application emails are instant. Message emails wait
 *   15 minutes and only send if the message is still unread, so an
 *   active chat never spams the inbox.
 * - Every email ends with a Settings unsubscribe footer and carries a
 *   List-Unsubscribe header. The per-user email_notifications_enabled
 *   setting still gates everything (enforced in the edge function).
 * - All copy is dash-free (no em-dashes or en-dashes).
 * - Every email ships a branded HTML part (navy header with the real
 *   logo mark, one orange button, tidy footer) plus the plain text
 *   body as the fallback part, so long URLs never show as raw text.
 */

import { inviterLabel } from "@/lib/notificationCopy";

export const EMAILABLE_NOTIFICATION_TYPES = ["message", "application", "invite"] as const;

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
  /** Recipient display name; the first name greets them in HTML. */
  recipientName?: string | null;
  /** Job card detail, for example "Amsterdam, Netherlands". */
  jobLocation?: string | null;
  /** Job card detail, for example "Part time". */
  jobType?: string | null;
  /** Job card detail, for example "€15 per hour". */
  payLabel?: string | null;
  /** Recipient side for message links: hiring or job_seeker. */
  recipientRoleContext?: string | null;
}

export interface NotificationEmailCopy {
  subject: string;
  body: string;
  html: string;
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
  return value ? value : "Reelcruiter <notifications@reelcruiter.com>";
}

/**
 * Display name for the actor in notification emails and push
 * alerts. Hiring actors read as their company when one is set,
 * then their own name, so an employer without a company name
 * never shows as "Someone" while a real name exists (Muhammad,
 * 2026-12-20). Mirrored in both edge functions.
 */
export function resolveActorDisplayName(input: {
  fullName?: string | null;
  companyName?: string | null;
  isHiring?: boolean;
}): string {
  const fullName = input.fullName?.trim() || null;
  const companyName = input.companyName?.trim() || null;
  if (input.isHiring) return companyName || fullName || "Someone";
  return fullName || "Someone";
}

/**
 * Append the deep-link mode parameter to an email URL so the
 * app opens on the side the link belongs to (Muhammad,
 * 2026-12-20): seeker links open the job-seeker side, hiring
 * links open the employer side. Mirrored in the edge function.
 */
export function withModeParam(url: string, mode: "seeker" | "hiring"): string {
  return url.includes("?") ? `${url}&mode=${mode}` : `${url}?mode=${mode}`;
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

/** Escape a value for HTML text and attribute contexts. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0]?.trim();
  return first ? first : null;
}

interface EmailHtmlParts {
  siteUrl: string;
  preheader: string;
  eyebrow: string;
  heading: string;
  recipientName?: string | null;
  paragraphs: string[];
  quote?: string | null;
  jobCard?: { title: string; meta: string | null } | null;
  ctaLabel: string;
  ctaUrl: string;
  note?: string | null;
}

/**
 * Branded HTML shell shared by every notification email. Inline
 * styles only, no scripts, no external assets beyond the hosted logo
 * mark. The wordmark text carries the brand when images are blocked.
 * All interpolated values must already be escaped by the caller.
 */
function emailHtmlTemplate(parts: EmailHtmlParts): string {
  const site = escapeHtml(parts.siteUrl);
  const greetingName = firstNameOf(parts.recipientName);
  const greeting = greetingName
    ? `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155;">Hi ${escapeHtml(greetingName)},</p>`
    : "";
  const paragraphs = parts.paragraphs
    .filter(Boolean)
    .map(
      (line) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155;">${line}</p>`,
    )
    .join("");
  const quote = parts.quote
    ? `<div style="border-left:3px solid #F97316;background:#FFF7ED;border-radius:8px;padding:12px 14px;margin:0 0 16px;font-size:14px;line-height:1.5;color:#334155;">&ldquo;${parts.quote}&rdquo;</div>`
    : "";
  const jobCard = parts.jobCard
    ? `<div style="border:1px solid #E5E9F2;border-radius:12px;padding:14px 16px;background:#F8FAFC;margin:0 0 18px;"><div style="font-size:16px;font-weight:bold;color:#1A2744;">${parts.jobCard.title}</div>${
        parts.jobCard.meta
          ? `<div style="font-size:13px;color:#64748B;margin-top:4px;">${parts.jobCard.meta}</div>`
          : ""
      }</div>`
    : "";
  const note = parts.note
    ? `<p style="margin:14px 0 0;font-size:13px;line-height:1.5;color:#64748B;">${parts.note}</p>`
    : "";
  return [
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${parts.preheader}</div>`,
    `<div role="presentation" style="background:#F4F6FA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">`,
    `<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E9F2;border-radius:16px;overflow:hidden;">`,
    `<div style="background:#1A2744;padding:16px 24px;"><img src="${site}/reelcruiter-logo.png" width="40" height="40" alt="Reelcruiter" style="border:0;border-radius:9px;vertical-align:middle;"><span style="font-size:21px;font-weight:bold;color:#FFFFFF;vertical-align:middle;margin-left:10px;">Reel<span style="color:#FB923C;">Cruiter</span></span></div>`,
    `<div style="padding:24px;">`,
    `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#F97316;margin:0 0 8px;">${parts.eyebrow}</div>`,
    `<h1 style="margin:0 0 14px;font-size:23px;line-height:1.25;color:#1A2744;">${parts.heading}</h1>`,
    greeting,
    paragraphs,
    quote,
    jobCard,
    `<a href="${escapeHtml(parts.ctaUrl)}" style="display:block;text-align:center;background:#F97316;color:#FFFFFF;text-decoration:none;font-size:16px;font-weight:bold;border-radius:999px;padding:14px 20px;">${parts.ctaLabel}</a>`,
    note,
    `<div style="border-top:1px solid #E5E9F2;margin-top:20px;padding-top:14px;font-size:12px;line-height:1.5;color:#64748B;">You are receiving this because email notifications are on. <a href="${site}/settings" style="color:#F97316;font-weight:bold;text-decoration:none;">Manage email settings</a></div>`,
    `</div>`,
    `</div>`,
    `</div>`,
  ].join("");
}

function jobCardFor(
  ctx: NotificationEmailContext,
  jobTitle: string | null,
): { title: string; meta: string | null } | null {
  if (!jobTitle) return null;
  const meta = [ctx.jobLocation, ctx.jobType, ctx.payLabel]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" · ");
  return { title: escapeHtml(jobTitle), meta: meta ? escapeHtml(meta) : null };
}

export function notificationEmailCopy(
  type: string,
  ctx: NotificationEmailContext,
): NotificationEmailCopy | null {
  const siteUrl = ctx.siteUrl.replace(/\/$/, "");
  const actorName = ctx.actorName.trim() || "Someone";
  const jobTitle = ctx.jobTitle?.trim() || null;
  const preview = ctx.preview?.trim() || null;
  const actor = escapeHtml(actorName);
  const job = jobTitle ? escapeHtml(jobTitle) : null;
  const jobCard = jobCardFor(ctx, jobTitle);
  // Deep-link mode context: candidate-facing links open the
  // job-seeker side, employer links open the employer side.
  const seekerJobUrl = ctx.postId
    ? withModeParam(`${siteUrl}/post/${ctx.postId}`, "seeker")
    : null;
  const seekerJobsUrl = withModeParam(`${siteUrl}/feed?segment=jobs`, "seeker");
  const hiringJobsUrl = withModeParam(`${siteUrl}/my-jobs`, "hiring");
  const inboxUrl =
    ctx.recipientRoleContext === "hiring"
      ? withModeParam(`${siteUrl}/messages`, "hiring")
      : ctx.recipientRoleContext === "job_seeker"
        ? withModeParam(`${siteUrl}/messages`, "seeker")
        : `${siteUrl}/messages`;

  switch (type) {
    case "message":
      return {
        subject: `${actorName} sent you a message on Reelcruiter`,
        body: withFooter(siteUrl, [
          `${actorName} sent you a message on Reelcruiter.`,
          preview ? `Preview: "${preview}"` : "",
          `Open your inbox: ${inboxUrl}`,
        ]),
        html: emailHtmlTemplate({
          siteUrl,
          preheader: `${actor} sent you a message on Reelcruiter.`,
          eyebrow: "New message",
          heading: `${actor} sent you a message`,
          recipientName: ctx.recipientName,
          paragraphs: [`${actor} sent you a message on Reelcruiter.`],
          quote: preview ? escapeHtml(preview) : null,
          ctaLabel: "Open your inbox",
          ctaUrl: inboxUrl,
        }),
      };
    case "application":
      return {
        subject: `${actorName} applied to your job on Reelcruiter`,
        body: withFooter(siteUrl, [
          `${actorName} applied to your job${jobTitle ? `: ${jobTitle}` : ""}.`,
          preview ? `Note: "${preview}"` : "",
          `Review applications: ${hiringJobsUrl}`,
        ]),
        html: emailHtmlTemplate({
          siteUrl,
          preheader: job
            ? `${actor} applied to ${job}.`
            : `${actor} applied to your job.`,
          eyebrow: "New application",
          heading: `${actor} applied to your job`,
          recipientName: ctx.recipientName,
          paragraphs: [
            `${actor} applied to your job${job ? `: ${job}` : ""}. Review their profile and CV when you are ready.`,
          ],
          quote: preview ? escapeHtml(preview) : null,
          jobCard,
          ctaLabel: "Review applications",
          ctaUrl: hiringJobsUrl,
        }),
      };
    case "invite": {
      // Name the person and their company: "Abbas from
      // reelcruiter.com invited you to apply on Reelcruiter".
      const label =
        inviterLabel(ctx.inviterPersonName, ctx.inviterCompanyName) ??
        inviterLabel(actorName, null);
      const opening = label
        ? jobTitle
          ? `${label} invited you to apply for ${jobTitle} on Reelcruiter.`
          : `${label} invited you to apply for a job on Reelcruiter.`
        : jobTitle
          ? `You were invited to apply for ${jobTitle} on Reelcruiter.`
          : "You were invited to apply for a job on Reelcruiter.";
      const labelHtml = label ? escapeHtml(label) : null;
      return {
        subject: label
          ? `${label} invited you to apply on Reelcruiter`
          : "You were invited to apply on Reelcruiter",
        body: withFooter(siteUrl, [
          `${opening} They saw your profile and would like you to apply. Your phone number and email address stay private until you choose to apply. If you apply, they can see them on your full CV.`,
          ctx.postId
            ? `View the job: ${seekerJobUrl}`
            : `Browse jobs: ${seekerJobsUrl}`,
        ]),
        html: emailHtmlTemplate({
          siteUrl,
          preheader: labelHtml
            ? `${labelHtml} invited you to apply${job ? ` for ${job}` : ""}.`
            : `You were invited to apply${job ? ` for ${job}` : ""}.`,
          eyebrow: "Job invite",
          heading: labelHtml
            ? `${labelHtml} invited you to apply`
            : "You were invited to apply",
          recipientName: ctx.recipientName,
          paragraphs: [
            `${labelHtml ? `${labelHtml} saw your profile` : "An employer saw your profile"} and would like you to apply${job ? ` for ${job}` : " for a job"}. Your phone number and email address stay private until you choose to apply. If you apply, they can see them on your full CV.`,
          ],
          jobCard,
          ctaLabel: "View job and apply",
          ctaUrl: seekerJobUrl ?? seekerJobsUrl,
          note: "Not interested? You can ignore this invite. Nothing is shared with the employer unless you apply.",
        }),
      };
    }
    default:
      return null;
  }
}

export type WelcomeEmailRole = "job_seeker" | "employer";

/**
 * The one welcome email after sign-up (official wording agreed
 * 2026-12-23, approved to build 2026-12-26). One per side, short,
 * benefit subject, one button, no founder story. This is the one
 * exception to the invite/application/message email policy.
 * Mirrored in the process-notification-email edge function.
 */
export function welcomeEmailCopy(
  role: WelcomeEmailRole,
  recipientName: string | null | undefined,
  siteUrl: string,
): NotificationEmailCopy {
  const site = siteUrl.replace(/\/$/, "");
  const first = firstNameOf(recipientName);
  const greeting = first ? `Hi ${first},` : "Hi,";
  if (role === "employer") {
    const ctaUrl = withModeParam(`${site}/upload?tab=hiring`, "hiring");
    return {
      subject: "See candidates before you interview them",
      body: withFooter(site, [
        greeting,
        "See who candidates really are before the interview.",
        "Post your job, watch short candidate videos, and invite the right people to apply. Fewer wasted interviews, better choices for your guests.",
        `Post a job: ${ctaUrl}`,
        "Reelcruiter",
      ]),
      html: emailHtmlTemplate({
        siteUrl: site,
        preheader: "See who candidates really are before the interview.",
        eyebrow: "Welcome to Reelcruiter",
        heading: "See candidates before you interview them",
        recipientName,
        paragraphs: [
          "See who candidates really are before the interview.",
          "Post your job, watch short candidate videos, and invite the right people to apply. Fewer wasted interviews, better choices for your guests.",
        ],
        ctaLabel: "Post a job",
        ctaUrl,
      }),
    };
  }
  const ctaUrl = withModeParam(`${site}/onboarding`, "seeker");
  return {
    subject: "Your profile is half done. Add your video.",
    body: withFooter(site, [
      greeting,
      "Show employers who you are, even before the first interview.",
      "Upload your CV and we build half your profile for you. Then add a thirty second video so managers meet the real you, not just your last job title.",
      `Finish my profile: ${ctaUrl}`,
      "Reelcruiter",
    ]),
    html: emailHtmlTemplate({
      siteUrl: site,
      preheader: "Show employers who you are, even before the first interview.",
      eyebrow: "Welcome to Reelcruiter",
      heading: "Your profile is half done. Add your video.",
      recipientName,
      paragraphs: [
        "Show employers who you are, even before the first interview.",
        "Upload your CV and we build half your profile for you. Then add a thirty second video so managers meet the real you, not just your last job title.",
      ],
      ctaLabel: "Finish my profile",
      ctaUrl,
    }),
  };
}
