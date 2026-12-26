import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";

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

const SITE_URL = Deno.env.get("SITE_URL") ?? "https://reelcruiter.com";

type NotificationRow = {
  id: string;
  recipient_id: string;
  actor_id: string;
  type:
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
  post_id: string | null;
  message: string | null;
  role_context: string | null;
};

function absoluteUrl(path: string) {
  if (path.startsWith("http")) return path;
  return `${SITE_URL.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

// Push is device level like email, so push links carry the
// side they belong to (Muhammad, 2026-12-20): tapping one
// opens the app on the related side via the ?mode= deep link.
// Mirrors withModeParam in src/lib/notificationEmailCopy.ts.
function withModeParam(url: string, mode: "seeker" | "hiring"): string {
  return url.includes("?") ? `${url}&mode=${mode}` : `${url}?mode=${mode}`;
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

function modeParamForRoleContext(
  roleContext: string | null,
): "seeker" | "hiring" | null {
  if (roleContext === "hiring") return "hiring";
  if (roleContext === "job_seeker") return "seeker";
  return null;
}

function pushCopy(
  type: NotificationRow["type"],
  actorName: string,
  preview: string | null,
) {
  switch (type) {
    case "message":
      return {
        title: "New message",
        body: preview ? `${actorName}: ${preview}` : `${actorName} sent you a message`,
        url: "/messages",
      };
    case "application":
      return {
        title: "New job application",
        body: preview ? `${actorName} applied for ${preview}` : `${actorName} applied to your job`,
        url: "/my-jobs",
      };
    case "follow":
      return {
        title: "New follower",
        body: `${actorName} started following you`,
        // The payload builder replaces this with /user/<actor_id>;
        // never put a display name in a profile URL.
        url: "/notifications",
      };
    case "like":
      return {
        title: "New like",
        body: `${actorName} liked your post`,
        url: "/notifications",
      };
    case "comment":
      return {
        title: "New comment",
        body: preview ? `${actorName}: ${preview}` : `${actorName} commented on your post`,
        url: "/notifications",
      };
    // Step 3.2: application decisions (preview holds the job title).
    case "application_shortlisted":
      return {
        title: "You were shortlisted",
        body: preview
          ? `You are on the short list for ${preview}`
          : `${actorName} shortlisted you`,
        url: "/applications",
      };
    case "application_rejected":
      return {
        title: "Application update",
        body: preview
          ? `${actorName} did not select you for ${preview} this time`
          : `${actorName} did not select you this time`,
        url: "/applications",
      };
    // A candidate withdrew: the employer hears about it in-app
    // and by push, never by email (preview holds the job title).
    case "application_withdrawn":
      return {
        title: "Application withdrawn",
        body: preview
          ? `${actorName} withdrew their application for ${preview}`
          : `${actorName} withdrew their application`,
        url: "/my-jobs",
      };
    case "invite":
      return {
        title: "Job invite",
        body: preview
          ? `${actorName} invited you to apply for ${preview}`
          : `${actorName} invited you to apply for a job`,
        url: "/notifications",
      };
    case "system":
      return {
        title: "Message from Reelcruiter",
        body: preview || "You have a new notification",
        url: "/notifications",
      };
    default:
      return {
        title: "Reelcruiter",
        body: preview ? `${actorName}: ${preview}` : "You have a new notification",
        url: "/notifications",
      };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    if (!isServiceCaller(req)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    if (!publicKey || !privateKey) {
      return new Response(JSON.stringify({ sent: false, reason: "VAPID keys not configured" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    webpush.setVapidDetails("mailto:reelcruiter@gmail.com", publicKey, privateKey);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    const body = await req.json().catch(() => ({}));
    const notificationId =
      typeof body.notification_id === "string" ? body.notification_id.trim() : "";

    if (!notificationId) {
      return new Response(JSON.stringify({ error: "notification_id required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: notification, error: notifError } = await admin
      .from("notifications")
      .select("id, recipient_id, actor_id, type, post_id, message, created_at, role_context")
      .eq("id", notificationId)
      .maybeSingle();

    if (notifError || !notification) {
      return new Response(JSON.stringify({ error: "Notification not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const row = notification as NotificationRow;

    // Atomic claim: the first run to insert the outbox row owns this
    // notification's push; overlapping trigger/cron/client retries
    // insert nothing (ignoreDuplicates) and skip, so one notification
    // can never push twice. Fail closed if the claim cannot be made.
    const { data: claimed, error: claimError } = await admin
      .from("notification_push_outbox")
      .upsert(
        { notification_id: notificationId },
        { onConflict: "notification_id", ignoreDuplicates: true },
      )
      .select("notification_id");
    if (claimError) {
      return new Response(JSON.stringify({ error: claimError.message }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!claimed?.length) {
      return new Response(
        JSON.stringify({ skipped: true, reason: "claimed by another run" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const finishClaim = async (sentCount: number, lastError: string | null) => {
      await admin
        .from("notification_push_outbox")
        .update({
          sent_at: new Date().toISOString(),
          sent_count: sentCount,
          last_error: lastError,
        })
        .eq("notification_id", notificationId);
    };

    const { data: profile } = await admin
      .from("profiles")
      .select("push_notifications_enabled, full_name, company_name, active_mode")
      .eq("user_id", row.recipient_id)
      .maybeSingle();

    if (profile?.push_notifications_enabled === false) {
      await finishClaim(0, "user opted out");
      return new Response(JSON.stringify({ skipped: true, reason: "user opted out" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", row.recipient_id);

    if (!subs?.length) {
      await finishClaim(0, "no subscriptions");
      return new Response(JSON.stringify({ skipped: true, reason: "no subscriptions" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: actorProfile } = await admin
      .from("profiles")
      .select("full_name, company_name, active_mode")
      .eq("user_id", row.actor_id)
      .maybeSingle();

    const actorHiring = actorProfile?.active_mode === "hiring";
    // A withdrawn notification's actor is the candidate, so the
    // person's name leads even if they last used the employer
    // side; company name is only a fallback there.
    const actorName =
      row.type === "application_withdrawn"
        ? actorProfile?.full_name?.trim() ||
          actorProfile?.company_name?.trim() ||
          "Someone"
        : resolveActorDisplayName({
            fullName: actorProfile?.full_name,
            companyName: actorProfile?.company_name,
            isHiring: actorHiring,
          });

    let url = "/notifications";
    if (row.type === "message") url = "/messages";
    else if (row.type === "application" || row.type === "application_withdrawn") {
      url = row.post_id ? `/my-jobs/${row.post_id}/applications` : "/my-jobs";
    } else if (
      row.type === "application_shortlisted" ||
      row.type === "application_rejected"
    ) {
      url = "/applications";
    } else if (row.type === "invite" && row.post_id) {
      url = `/post/${row.post_id}`;
    } else if ((row.type === "like" || row.type === "comment") && row.post_id) {
      url = `/post/${row.post_id}`;
    } else if (row.type === "follow") {
      url = `/user/${row.actor_id}`;
    }

    // Land on the side this notification belongs to. Message
    // pushes stay neutral, like message emails.
    const modeParam =
      row.type === "message" ? null : modeParamForRoleContext(row.role_context);
    if (modeParam) url = withModeParam(url, modeParam);

    const copy = pushCopy(row.type, actorName, row.message);
    const payload = JSON.stringify({
      title: copy.title,
      body: copy.body,
      url: absoluteUrl(url),
      tag: row.id,
    });

    let sent = 0;
    let lastError: string | null = null;
    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
        );
        sent += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        lastError =
          (err as Error).message || (status ? `HTTP ${status}` : "push failed");
        if (status === 404 || status === 410) {
          await admin.from("push_subscriptions").delete().eq("id", sub.id);
        }
      }
    }

    await finishClaim(sent, lastError);
    return new Response(JSON.stringify({ sent, total: subs.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
