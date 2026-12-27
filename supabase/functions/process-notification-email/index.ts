import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Phase 5 (emails). Sends notification emails through Resend from the
// verified reelcruiter.com domain. Mirrors the pure logic in
// src/lib/notificationEmailCopy.ts (this function is standalone, so
// the copy and rules are duplicated here and guarded by tests there).
//
// Entry points:
// - {"notification_id": "..."} processes one queued email (instant
//   dispatch from the queue trigger).
// - {"welcome": true} sends the one welcome email to the caller.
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
// Duplicate guard (2026-12-20): before sending, a run claims its
// row by setting sent_at while it is still NULL. Only the run
// whose claim update returns the row may send, so overlapping
// drains can never email the same notification twice.
//
// Rules (Muhammad, 2026-12-20): email goes out ONLY for a job
// invite, a new application and an unread message. Shortlisted,
// rejected, new follower, likes, comments and withdrawn stay
// in-app and push only. Invite and application emails are instant.
// Message emails are due 15 minutes after the notification
// (outbox.not_before) and only send if the message is still unread
// at send time. Every
// email carries a Settings unsubscribe footer plus a List-Unsubscribe
// header, and the per-user email_notifications_enabled setting gates
// all of it.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};


// Only server-side callers (database triggers / pg_cron) may dispatch
// notifications. A signed-in user's JWT or the anon/publishable key is
// NOT enough: that let any user trigger email/push for any
// notification_id. Accept the service role key as bearer token or
// apikey header, or the shared cron secret header.
function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isServiceCaller(req: Request): boolean {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const auth = req.headers.get("Authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ")
    ? auth.slice(7).trim()
    : "";
  if (timingSafeEqual(bearer, serviceRoleKey)) return true;
  if (timingSafeEqual(req.headers.get("apikey")?.trim() ?? "", serviceRoleKey)) {
    return true;
  }
  const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
  return timingSafeEqual(req.headers.get("x-cron-secret")?.trim() ?? "", cronSecret);
}

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://reelcruiter.com").replace(/\/$/, "");

const MESSAGE_EMAIL_DELAY_MS = 15 * 60 * 1000;

const EMAILABLE_TYPES = ["message", "application", "invite"];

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
  return configured ? configured : "Reelcruiter <notifications@reelcruiter.com>";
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
  // Mirrors CURRENCIES in src/lib/currencies.ts: keep the two in sync.
  const SYMBOLS: Record<string, string> = {
    EUR: "€", USD: "$", GBP: "£", CHF: "CHF", PLN: "zł", SEK: "kr",
    NOK: "kr", DKK: "kr", CZK: "Kč", HUF: "Ft", RON: "lei", BGN: "лв",
    TRY: "₺", AED: "AED", SAR: "SAR", QAR: "QAR", INR: "₹", PKR: "Rs",
    BDT: "৳", PHP: "₱", IDR: "Rp", AUD: "A$", CAD: "C$", NZD: "NZ$",
    JPY: "¥", CNY: "¥", ZAR: "R", NGN: "₦", KES: "KSh", EGP: "E£",
    MAD: "MAD", BRL: "R$", MXN: "MX$",
  };
  const LEGACY: Record<string, string> = {
    "€": "EUR", "$": "USD", "£": "GBP", "₹": "INR", "¥": "JPY",
    "A$": "AUD", "C$": "CAD", "NZ$": "NZD", "R$": "BRL",
  };
  const normalized = LEGACY[(currency ?? "").trim()] ?? code;
  const symbol = SYMBOLS[normalized] ?? `${normalized} `;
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
  recipientRoleContext: string | null = null,
) {
  const actor = escapeHtml(actorName);
  const job = jobTitle ? escapeHtml(jobTitle) : null;
  const seekerJobUrl = postId
    ? withModeParam(`${SITE_URL}/post/${postId}`, "seeker")
    : null;
  const seekerJobsUrl = withModeParam(`${SITE_URL}/feed?segment=jobs`, "seeker");
  const hiringJobsUrl = withModeParam(`${SITE_URL}/my-jobs`, "hiring");
  const inboxUrl =
    recipientRoleContext === "hiring"
      ? withModeParam(`${SITE_URL}/messages`, "hiring")
      : recipientRoleContext === "job_seeker"
        ? withModeParam(`${SITE_URL}/messages`, "seeker")
        : `${SITE_URL}/messages`;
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
        subject: `${actorName} sent you a message on Reelcruiter`,
        body: withFooter([
          `${actorName} sent you a message on Reelcruiter.`,
          preview ? `Preview: "${preview}"` : "",
          `Open your inbox: ${inboxUrl}`,
        ]),
        html: emailHtmlTemplate({
          preheader: `${actor} sent you a message on Reelcruiter.`,
          eyebrow: "New message",
          heading: `${actor} sent you a message`,
          recipientName,
          paragraphs: [`${actor} sent you a message on Reelcruiter.`],
          quote: preview ? escapeHtml(preview) : null,
          ctaLabel: "Open your inbox",
          ctaUrl: inboxUrl,
        }),
      };
    case "application":
      return {
        subject: `${actorName} applied to your job on Reelcruiter`,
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
    case "invite": {
      // Name the person and their company: "Abbas from
      // reelcruiter.com invited you to apply on Reelcruiter".
      const label = inviter ?? inviterLabel(actorName, null);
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
        body: withFooter([
          `${opening} They saw your profile and would like you to apply. Your phone number and email address stay private until you choose to apply. If you apply, they can see them on your full CV.`,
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

type ProcessResult = {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  status?: number;
};


// One welcome email after sign-up (official wording 2026-12-23,
// approved to build 2026-12-26). Mirrors welcomeEmailCopy in
// src/lib/notificationEmailCopy.ts. Short, benefit subject, one
// button, no founder story. Sent once: the profile row is claimed
// by setting welcome_email_sent_at only while it is NULL, so
// revisiting onboarding can never resend it. Accounts created
// before approval never get one.
const WELCOME_EMAIL_FROM = "2026-12-26T04:41:00Z";

function welcomeCopy(role: "job_seeker" | "employer", recipientName: string | null) {
  const first = firstNameOf(recipientName);
  const greeting = first ? `Hi ${first},` : "Hi,";
  if (role === "employer") {
    const ctaUrl = `${SITE_URL}/upload?tab=hiring&mode=hiring`;
    return {
      subject: "See candidates before you interview them",
      body: withFooter([
        greeting,
        "See who candidates really are before the interview.",
        "Post your job, watch short candidate videos, and invite the right people to apply. Fewer wasted interviews, better choices for your guests.",
        `Post a job: ${ctaUrl}`,
        "Reelcruiter",
      ]),
      html: emailHtmlTemplate({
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
  const ctaUrl = `${SITE_URL}/onboarding?mode=seeker`;
  return {
    subject: "Your profile is half done. Add your video.",
    body: withFooter([
      greeting,
      "Show employers who you are, even before the first interview.",
      "Upload your CV and we build half your profile for you. Then add a thirty second video so managers meet the real you, not just your last job title.",
      `Finish my profile: ${ctaUrl}`,
      "Reelcruiter",
    ]),
    html: emailHtmlTemplate({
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

async function processWelcome(
  admin: ReturnType<typeof createClient>,
  req: Request,
): Promise<ProcessResult> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return { sent: false, error: "Unauthorized", status: 401 };
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey =
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  const user = userData?.user;
  if (userError || !user?.email) {
    return { sent: false, error: "Unauthorized", status: 401 };
  }
  if (Date.parse(user.created_at) < Date.parse(WELCOME_EMAIL_FROM)) {
    return { sent: false, skipped: true, reason: "account predates welcome email" };
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("full_name, company_name, role, active_mode, email_notifications_enabled, welcome_email_sent_at")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) {
    // Migration not applied yet: stay silent, never break onboarding.
    return { sent: false, skipped: true, reason: "welcome claim unavailable" };
  }
  if (!profile) return { sent: false, skipped: true, reason: "no profile yet" };
  if (profile.welcome_email_sent_at) {
    return { sent: false, skipped: true, reason: "already sent" };
  }
  if (profile.email_notifications_enabled === false) {
    return { sent: false, skipped: true, reason: "user opted out" };
  }

  // Atomic claim: only the run that sets the timestamp may send.
  const { data: claimed, error: claimError } = await admin
    .from("profiles")
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("welcome_email_sent_at", null)
    .select("user_id")
    .maybeSingle();
  if (claimError) return { sent: false, error: claimError.message, status: 502 };
  if (!claimed) return { sent: false, skipped: true, reason: "claimed by another run" };

  const metaRole = (user.user_metadata as { role?: string } | null)?.role;
  const isEmployer =
    profile.role === "employer" ||
    profile.role === "hiring" ||
    profile.active_mode === "hiring" ||
    metaRole === "employer";
  const copy = welcomeCopy(
    isEmployer ? "employer" : "job_seeker",
    profile.full_name ?? profile.company_name ?? null,
  );

  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey) return { sent: false, reason: "RESEND_API_KEY missing", status: 502 };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: resolveFromAddress(),
      to: [user.email],
      subject: copy.subject,
      text: copy.body,
      html: copy.html,
      headers: { "List-Unsubscribe": listUnsubscribeHeader() },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    return { sent: false, error: errText || `HTTP ${res.status}`, status: 502 };
  }
  return { sent: true };
}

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
    .select("id, recipient_id, actor_id, type, post_id, message, created_at, role_context")
    .eq("id", notificationId)
    .maybeSingle();

  if (notifError || !notification) {
    return { sent: false, error: "Notification not found", status: 404 };
  }

  const row = notification as NotificationRow;
  if (!EMAILABLE_TYPES.includes(row.type)) {
    // Close the row: types outside the email policy never send,
    // including rows queued before the policy changed.
    await markDone(admin, notificationId, "type not emailable");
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

  // Claim the row before any send decision. pg_cron drains every
  // minute and runs can overlap; setting sent_at only while it is
  // still NULL means exactly one run wins the row and every other
  // run skips it, so one notification can never produce two
  // emails. The claim sits after the not-due checks above, so a
  // delayed message row is never claimed early. Every path below
  // is terminal: skip paths record their note in last_error on
  // the claimed row, failures record last_error (closed forever,
  // as before), and success refreshes sent_at to the send time.
  const { data: claimed, error: claimError } = await admin
    .from("notification_email_outbox")
    .update({ sent_at: new Date().toISOString() })
    .eq("notification_id", notificationId)
    .is("sent_at", null)
    .select("notification_id")
    .maybeSingle();

  if (claimError) {
    return { sent: false, error: claimError.message, status: 502 };
  }

  if (!claimed) {
    return { sent: false, skipped: true, reason: "claimed by another run" };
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
    row.role_context ?? null,
  );
  if (!copy) {
    await markDone(admin, notificationId, "no copy for type");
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

    if (body.welcome === true) {
      const result = await processWelcome(admin, req);
      return new Response(JSON.stringify(result), {
        status: result.status ?? 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Welcome above is the only user-authenticated entry point (it
    // sends to the caller only, claimed once). Notification dispatch
    // and the drain are service-caller only.
    if (!isServiceCaller(req)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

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
