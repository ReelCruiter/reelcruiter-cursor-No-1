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

function withFooter(lines: string[]): string {
  return [...lines.filter(Boolean), "", emailFooter()].join("\n");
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

function emailCopy(
  type: string,
  actorName: string,
  actorId: string,
  jobTitle: string | null,
  postId: string | null,
  preview: string | null,
  inviter: string | null = null,
) {
  switch (type) {
    case "message":
      return {
        subject: `${actorName} sent you a message on ReelCruiter`,
        body: withFooter([
          `${actorName} sent you a message on ReelCruiter.`,
          preview ? `Preview: "${preview}"` : "",
          `Open your inbox: ${SITE_URL}/messages`,
        ]),
      };
    case "application":
      return {
        subject: `${actorName} applied to your job on ReelCruiter`,
        body: withFooter([
          `${actorName} applied to your job${jobTitle ? `: ${jobTitle}` : ""}.`,
          preview ? `Note: "${preview}"` : "",
          `Review applications: ${SITE_URL}/my-jobs`,
        ]),
      };
    case "follow":
      return {
        subject: `${actorName} started following you on ReelCruiter`,
        body: withFooter([
          `${actorName} started following you on ReelCruiter.`,
          `View their profile: ${SITE_URL}/user/${actorId}`,
        ]),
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
            ? `View the job: ${SITE_URL}/post/${postId}`
            : `View your applications: ${SITE_URL}/applications`,
        ]),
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
          `Browse jobs: ${SITE_URL}/feed?segment=jobs`,
        ]),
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
      return {
        subject: label
          ? `${label} invited you to apply on ReelCruiter`
          : "You were invited to apply on ReelCruiter",
        body: withFooter([
          `${opening} They saw your profile and would like you to apply. If you apply, they can see your full profile and CV.`,
          postId
            ? `View the job: ${SITE_URL}/post/${postId}`
            : `Browse jobs: ${SITE_URL}/feed?segment=jobs`,
        ]),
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
  const actorName =
    (actorHiring ? actorProfile?.company_name : actorProfile?.full_name)?.trim() ||
    "Someone";

  let jobTitle: string | null = null;
  if (row.post_id) {
    const { data: post } = await admin
      .from("posts")
      .select("job_title")
      .eq("id", row.post_id)
      .maybeSingle();
    jobTitle = post?.job_title?.trim() || null;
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
