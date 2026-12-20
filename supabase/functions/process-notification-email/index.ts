import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Phase 5 (emails). Sends notification emails through Resend from the
// verified reelcruiter.com domain. Mirrors the pure logic in
// src/lib/notificationEmailCopy.ts (this function is standalone, so
// the copy and rules are duplicated here and guarded by tests there).
//
// Entry points:
// - {"notification_id": "..."} processes one queued email (instant
//   dispatch from the queue trigger).
// - {"process_due": true} drains every due outbox row. pg_cron calls
//   this every minute (see migration 20261219220000_phase5_outbox_fix.sql);
//   it is what sends delayed message emails.
//
// Live outbox schema (verified 2026-12-19): notification_id (PK),
// created_at, sent_at (NULL = unsent), last_error, not_before. There
// are no extra tracking columns. Retry rule: the drain only
// picks rows with sent_at IS NULL AND last_error IS NULL. A failed
// send records last_error and is then excluded forever, so stale rows
// can never resend in a loop. There is no automatic retry by design.
//
// Rules: application, follow and decision emails are instant. Message
// emails are due 15 minutes after the notification (outbox.not_before)
// and only send if the message is still unread at send time. Every
// email carries a Settings unsubscribe footer plus a List-Unsubscribe
// header, and the per-user email_notifications_enabled setting gates
// all of it.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://reelcruiter.com").replace(/\/$/, "");

const MESSAGE_EMAIL_DELAY_MS = 15 * 60 * 1000;

const EMAILABLE_TYPES = [
  "message",
  "application",
  "follow",
  "application_shortlisted",
  "application_rejected",
  "invite",
];

type NotificationRow = {
  id: string;
  recipient_id: string;
  actor_id: string;
  type: string;
  post_id: string | null;
  message: string | null;
  created_at: string;
};

function emailFooter(): string {
  return `You are getting this because email notifications are on. Turn them off anytime in Settings: ${SITE_URL}/settings`;
}

function listUnsubscribeHeader(): string {
  return `<${SITE_URL}/settings>, <mailto:notifications@reelcruiter.com?subject=unsubscribe>`;
}

function resolveFromAddress(): string {
  const configured = Deno.env.get("SUPPORT_FROM_EMAIL")?.trim();
  return configured ? configured : "ReelCruiter <notifications@reelcruiter.com>";
}

// Mirrors resolveActorDisplayName in src/lib/notificationEmailCopy.ts:
// hiring actors read as their company, then their own name, so an
// employer without a company name never shows as "Someone" while a
// real name exists.
function resolveActorDisplayName(input: {
  fullName?: string | null;
  companyName?: string | null;
  isHiring?: boolean;
}): string {
  const fullName = input.fullName?.trim() || null;
  const companyName = input.companyName?.trim() || null;
  if (input.isHiring) return companyName || fullName || "Someone";
  return fullName || "Someone";
}

function withFooter(lines: string[]): string {
  return [...lines.filter(Boolean), "", emailFooter()].join("\n");
}

function escapeHtml(value: string): string {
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

type EmailHtmlParts = {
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
};

// Branded HTML shell shared by every notification email. Mirrors
// emailHtmlTemplate in src/lib/notificationEmailCopy.ts. Inline
// styles only; the wordmark text carries the brand when the hosted
// logo image is blocked. Values must arrive already escaped.
function emailHtmlTemplate(parts: EmailHtmlParts): string {
  const site = escapeHtml(SITE_URL);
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
    `<div style="background:#1A2744;padding:16px 24px;"><img src="${site}/reelcruiter-logo.png" width="40" height="40" alt="ReelCruiter" style="border:0;border-radius:9px;vertical-align:middle;"><span style="font-size:21px;font-weight:bold;color:#FFFFFF;vertical-align:middle;margin-left:10px;">Reel<span style="color:#FB923C;">Cruiter</span></span></div>`,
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

function formatPayAmount(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : String(Math.round(amount * 100) / 100);
}

function formatPayLabel(
  amount: number | null | undefined,
  amountMax: number | null | undefined,
  currency: string | null | undefined,
  period: string | null | undefined,
): string | null {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return null;
  const code = (currency ?? "EUR").trim().toUpperCase();
  const symbol = code === "EUR" ? "€" : code === "GBP" ? "£" : code === "USD" ? "$" : `${code} `;
  const per =
    period === "hour"
      ? "per hour"
      : period === "month"
        ? "per month"
        : period === "year"
          ? "per year"
          : period
            ? `per ${period}`
            : "";
  const base =
    amountMax !== null && amountMax !== undefined && amountMax !== amount
      ? `${symbol}${formatPayAmount(amount)} to ${symbol}${formatPayAmount(amountMax)}`
      : `${symbol}${formatPayAmount(amount)}`;
  return per ? `${base} ${per}` : base;
}

// Who invited the candidate, for candidate-facing invite copy.
// Mirrors inviterLabel in src/lib/notificationCopy.ts: person
// and company together ("Abbas from reelcruiter.com"), then
// either alone, then null. Placeholder names count as missing.
function inviterLabel(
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

// Mirrors withModeParam in src/lib/notificationEmailCopy.ts:
// email links carry the side they belong to so the app opens
// in job-seeker or employer view as appropriate.
function withModeParam(url: string, mode: "seeker" | "hiring"): string {
  return url.includes("?") ? `${url}&mode=${mode}` : `${url}?mode=${mode}`;
}

function emailCopy(
  type: string,
  actorName: string,
  actorId: string,
  jobTitle: string | null,
  postId: string | null,
  preview: string | null,
  inviter: string | null = null,
  recipientName: string | null = null,
  jobLocation: string | null = null,
  jobType: string | null = null,
  payLabel: string | null = null,
) {
  const actor = escapeHtml(actorName);
  const job = jobTitle ? escapeHtml(jobTitle) : null;
  const seekerJobUrl = postId
    ? withModeParam(`${SITE_URL}/post/${postId}`, "seeker")
    : null;
  const seekerJobsUrl = withModeParam(`${SITE_URL}/feed?segment=jobs`, "seeker");
  const seekerApplicationsUrl = withModeParam(`${SITE_URL}/applications`, "seeker");
  const hiringJobsUrl = withModeParam(`${SITE_URL}/my-jobs`, "hiring");
  const jobMeta = [jobLocation, jobType, payLabel]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" · ");
  const jobCard = jobTitle
    ? { title: escapeHtml(jobTitle), meta: jobMeta ? escapeHtml(jobMeta) : null }
    : null;
  switch (type) {
    case "message":
      return {
        subject: `${actorName} sent you a message on ReelCruiter`,
        body: withFooter([
          `${actorName} sent you a message on ReelCruiter.`,
          preview ? `Preview: "${preview}"` : "",
          `Open your inbox: ${SITE_URL}/messages`,
        ]),
        html: emailHtmlTemplate({
          preheader: `${actor} sent you a message on ReelCruiter.`,
          eyebrow: "New message",
          heading: `${actor} sent you a message`,
          recipientName,
          paragraphs: [`${actor} sent you a message on ReelCruiter.`],
          quote: preview ? escapeHtml(preview) : null,
          ctaLabel: "Open your inbox",
          ctaUrl: `${SITE_URL}/messages`,
        }),
      };
    case "application":
      return {
        subject: `${actorName} applied to your job on ReelCruiter`,
        body: withFooter([
          `${actorName} applied to your job${jobTitle ? `: ${jobTitle}` : ""}.`,
          preview ? `Note: "${preview}"` : "",
          `Review applications: ${hiringJobsUrl}`,
        ]),
        html: emailHtmlTemplate({
          preheader: job
            ? `${actor} applied to ${job}.`
            : `${actor} applied to your job.`,
          eyebrow: "New application",
          heading: `${actor} applied to your job`,
          recipientName,
          paragraphs: [
            `${actor} applied to your job${job ? `: ${job}` : ""}. Review their profile and CV when you are ready.`,
          ],
          quote: preview ? escapeHtml(preview) : null,
          jobCard,
          ctaLabel: "Review applications",
          ctaUrl: hiringJobsUrl,
        }),
      };
    case "follow":
      return {
        subject: `${actorName} started following you on ReelCruiter`,
        body: withFooter([
          `${actorName} started following you on ReelCruiter.`,
          `View their profile: ${SITE_URL}/user/${actorId}`,
        ]),
        html: emailHtmlTemplate({
          preheader: `${actor} started following you on ReelCruiter.`,
          eyebrow: "New follower",
          heading: `${actor} started following you`,
          recipientName,
          paragraphs: [`${actor} started following you on ReelCruiter.`],
          ctaLabel: "View profile",
          ctaUrl: `${SITE_URL}/user/${actorId}`,
        }),
      };
    case "application_shortlisted":
      return {
        subject: jobTitle
          ? `You were shortlisted for ${jobTitle} at ${actorName}`
          : `You were shortlisted by ${actorName}`,
        body: withFooter([
          jobTitle
            ? `Good news: ${actorName} shortlisted you for ${jobTitle}. They can now see your full profile and CV. Keep an eye on your messages, they may reach out soon.`
            : `Good news: ${actorName} shortlisted you for a job you applied to. They can now see your full profile and CV. Keep an eye on your messages, they may reach out soon.`,
          postId
            ? `View the job: ${seekerJobUrl}`
            : `View your applications: ${seekerApplicationsUrl}`,
        ]),
        html: emailHtmlTemplate({
          preheader: job
            ? `You were shortlisted for ${job} at ${actor}.`
            : `You were shortlisted by ${actor}.`,
          eyebrow: "Good news",
          heading: "You were shortlisted",
          recipientName,
          paragraphs: [
            job
              ? `Good news: ${actor} shortlisted you for ${job}. They can now see your full profile and CV. Keep an eye on your messages, they may reach out soon.`
              : `Good news: ${actor} shortlisted you for a job you applied to. They can now see your full profile and CV. Keep an eye on your messages, they may reach out soon.`,
          ],
          jobCard,
          ctaLabel: postId ? "View job" : "View your applications",
          ctaUrl: seekerJobUrl ?? seekerApplicationsUrl,
        }),
      };
    case "application_rejected":
      return {
        subject: jobTitle
          ? `Update on your application for ${jobTitle}`
          : "Update on your application",
        body: withFooter([
          jobTitle
            ? `Thanks for applying for ${jobTitle} at ${actorName}. They have decided to move forward with other candidates this time. New jobs are added often, take a look at the latest roles near you.`
            : `Thanks for applying with ${actorName}. They have decided to move forward with other candidates this time. New jobs are added often, take a look at the latest roles near you.`,
          `Browse jobs: ${seekerJobsUrl}`,
        ]),
        html: emailHtmlTemplate({
          preheader: job
            ? `Update on your application for ${job}.`
            : "Update on your application.",
          eyebrow: "Application update",
          heading: "Update on your application",
          recipientName,
          paragraphs: [
            job
              ? `Thanks for applying for ${job} at ${actor}. They have decided to move forward with other candidates this time. New jobs are added often, take a look at the latest roles near you.`
              : `Thanks for applying with ${actor}. They have decided to move forward with other candidates this time. New jobs are added often, take a look at the latest roles near you.`,
          ],
          ctaLabel: "Browse jobs",
          ctaUrl: seekerJobsUrl,
        }),
      };
    case "invite": {
      // Name the person and their company: "Abbas from
      // reelcruiter.com invited you to apply on ReelCruiter".
      const label = inviter ?? inviterLabel(actorName, null);
      const opening = label
        ? jobTitle
          ? `${label} invited you to apply for ${jobTitle} on ReelCruiter.`
          : `${label} invited you to apply for a job on ReelCruiter.`
        : jobTitle
          ? `You were invited to apply for ${jobTitle} on ReelCruiter.`
          : "You were invited to apply for a job on ReelCruiter.";
      const labelHtml = label ? escapeHtml(label) : null;
      return {
        subject: label
          ? `${label} invited you to apply on ReelCruiter`
          : "You were invited to apply on ReelCruiter",
        body: withFooter([
          `${opening} They saw your profile and would like you to apply. If you apply, they can see your full profile and CV.`,
          postId
            ? `View the job: ${seekerJobUrl}`
            : `Browse jobs: ${seekerJobsUrl}`,
        ]),
        html: emailHtmlTemplate({
          preheader: labelHtml
            ? `${labelHtml} invited you to apply${job ? ` for ${job}` : ""}.`
            : `You were invited to apply${job ? ` for ${job}` : ""}.`,
          eyebrow: "Job invite",
          heading: labelHtml
            ? `${labelHtml} invited you to apply`
            : "You were invited to apply",
          recipientName,
          paragraphs: [
            `${labelHtml ? `${labelHtml} saw your profile` : "An employer saw your profile"} and would like you to apply${job ? ` for ${job}` : " for a job"}. Your CV and contact details stay private until you choose to apply. If you apply, they can see your full profile and CV.`,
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

type ProcessResult = {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  status?: number;
};

async function markDone(
  admin: ReturnType<typeof createClient>,
  notificationId: string,
  note: string,
) {
  await admin
    .from("notification_email_outbox")
    .update({ sent_at: new Date().toISOString(), last_error: note })
    .eq("notification_id", notificationId);
}

async function processOne(
  admin: ReturnType<typeof createClient>,
  notificationId: string,
): Promise<ProcessResult> {
  const { data: outbox } = await admin
    .from("notification_email_outbox")
    .select("notification_id, sent_at, last_error, not_before")
    .eq("notification_id", notificationId)
    .maybeSingle();

  if (!outbox) {
    return { sent: false, skipped: true, reason: "not in outbox" };
  }

  if (outbox.sent_at) {
    return { sent: false, skipped: true, reason: "already sent" };
  }

  // A row with last_error already failed once. It is closed for good:
  // no retries, so stale rows can never resend in a loop.
  if (outbox.last_error) {
    return { sent: false, skipped: true, reason: "previously failed" };
  }

  // Delayed rows (message emails) stay queued until due. The drain
  // picks them up; an early call changes nothing.
  if (outbox.not_before && Date.parse(outbox.not_before) > Date.now()) {
    return { sent: false, skipped: true, reason: "not due yet" };
  }

  const { data: notification, error: notifError } = await admin
    .from("notifications")
    .select("id, recipient_id, actor_id, type, post_id, message, created_at")
    .eq("id", notificationId)
    .maybeSingle();

  if (notifError || !notification) {
    return { sent: false, error: "Notification not found", status: 404 };
  }

  const row = notification as NotificationRow;
  if (!EMAILABLE_TYPES.includes(row.type)) {
    return { sent: false, skipped: true, reason: "type not emailable" };
  }

  // Message emails: due 15 minutes after the notification, and only
  // while the message is still unread. The notification carries no
  // message id, so the check is: any unread message from this actor
  // to this recipient that existed when the notification was created.
  if (row.type === "message") {
    const createdMs = Date.parse(row.created_at);
    if (Number.isNaN(createdMs) || Date.now() - createdMs < MESSAGE_EMAIL_DELAY_MS) {
      return { sent: false, skipped: true, reason: "not due yet" };
    }
    const cutoff = new Date(createdMs + 5000).toISOString();
    const { data: unread } = await admin
      .from("messages")
      .select("id")
      .eq("sender_id", row.actor_id)
      .eq("recipient_id", row.recipient_id)
      .eq("read", false)
      .lte("created_at", cutoff)
      .limit(1);
    if (!unread || unread.length === 0) {
      await markDone(admin, notificationId, "message already read");
      return { sent: false, skipped: true, reason: "already read" };
    }
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("email_notifications_enabled, full_name, company_name, active_mode")
    .eq("user_id", row.recipient_id)
    .maybeSingle();

  if (profile?.email_notifications_enabled === false) {
    await markDone(admin, notificationId, "disabled by user");
    return { sent: false, skipped: true, reason: "user opted out" };
  }

  const { data: recipientAuth } = await admin.auth.admin.getUserById(row.recipient_id);
  const recipientEmail = recipientAuth?.user?.email;
  if (!recipientEmail) {
    await admin
      .from("notification_email_outbox")
      .update({ last_error: "no email on account" })
      .eq("notification_id", notificationId);
    return { sent: false, skipped: true, reason: "no recipient email" };
  }

  const { data: actorProfile } = await admin
    .from("profiles")
    .select("full_name, company_name, active_mode")
    .eq("user_id", row.actor_id)
    .maybeSingle();

  const actorHiring = actorProfile?.active_mode === "hiring";
  const actorName = resolveActorDisplayName({
    fullName: actorProfile?.full_name,
    companyName: actorProfile?.company_name,
    isHiring: actorHiring,
  });

  let jobTitle: string | null = null;
  let jobLocation: string | null = null;
  let jobType: string | null = null;
  let payLabel: string | null = null;
  if (row.post_id) {
    const { data: post } = await admin
      .from("posts")
      .select("job_title, city, country, job_type, pay_amount, pay_amount_max, pay_currency, pay_period")
      .eq("id", row.post_id)
      .maybeSingle();
    jobTitle = post?.job_title?.trim() || null;
    jobLocation =
      [post?.city?.trim(), post?.country?.trim()].filter(Boolean).join(", ") || null;
    jobType = post?.job_type?.trim() || null;
    payLabel = formatPayLabel(
      post?.pay_amount,
      post?.pay_amount_max,
      post?.pay_currency,
      post?.pay_period,
    );
  }
  // Decision notifications store the job title snapshot in message;
  // it survives post edits and deletions.
  if (
    !jobTitle &&
    (row.type === "application_shortlisted" || row.type === "application_rejected")
  ) {
    jobTitle = row.message?.trim() || null;
  }

  // Invite copy names the person and their company; other
  // types keep the single actor name.
  const inviter =
    row.type === "invite"
      ? inviterLabel(actorProfile?.full_name, actorProfile?.company_name)
      : null;
  const copy = emailCopy(
    row.type,
    actorName,
    row.actor_id,
    jobTitle,
    row.post_id,
    row.message,
    inviter,
    profile?.full_name ?? null,
    jobLocation,
    jobType,
    payLabel,
  );
  if (!copy) {
    return { sent: false, skipped: true, reason: "no copy for type" };
  }

  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey) {
    await admin
      .from("notification_email_outbox")
      .update({ last_error: "RESEND_API_KEY not configured" })
      .eq("notification_id", notificationId);
    return { sent: false, reason: "RESEND_API_KEY missing", status: 502 };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: resolveFromAddress(),
      to: [recipientEmail],
      subject: copy.subject,
      text: copy.body,
      html: copy.html,
      headers: {
        "List-Unsubscribe": listUnsubscribeHeader(),
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    await admin
      .from("notification_email_outbox")
      .update({ last_error: errText || `HTTP ${res.status}` })
      .eq("notification_id", notificationId);
    return { sent: false, error: errText, status: 502 };
  }

  await admin
    .from("notification_email_outbox")
    .update({ sent_at: new Date().toISOString(), last_error: null })
    .eq("notification_id", notificationId);

  return { sent: true };
}

async function processDue(admin: ReturnType<typeof createClient>) {
  // Due = unsent, never failed, and past its not_before time. Rows
  // with a last_error are excluded on purpose (no infinite retry).
  const { data: due } = await admin
    .from("notification_email_outbox")
    .select("notification_id")
    .is("sent_at", null)
    .is("last_error", null)
    .lte("not_before", new Date().toISOString())
    .order("not_before", { ascending: true })
    .limit(50);

  const summary = { processed: 0, sent: 0, skipped: 0, failed: 0 };
  for (const row of due ?? []) {
    summary.processed += 1;
    try {
      const result = await processOne(admin, row.notification_id);
      if (result.sent) summary.sent += 1;
      else if (result.skipped) summary.skipped += 1;
      else summary.failed += 1;
    } catch {
      summary.failed += 1;
    }
  }
  return summary;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    const body = await req.json().catch(() => ({}));

    if (body.process_due === true) {
      const summary = await processDue(admin);
      return new Response(JSON.stringify({ drained: true, ...summary }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const notificationId =
      typeof body.notification_id === "string" ? body.notification_id.trim() : "";

    if (!notificationId) {
      return new Response(JSON.stringify({ error: "notification_id required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const result = await processOne(admin, notificationId);
    return new Response(JSON.stringify(result), {
      status: result.status ?? 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
