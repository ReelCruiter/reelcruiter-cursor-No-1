import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const INBOX_EMAIL = Deno.env.get("SUPPORT_TEAM_EMAIL") ?? "reelcruiter@gmail.com";

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function sendContactEmail(payload: {
  name: string;
  email: string;
  subject: string;
  message: string;
  userId?: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey) {
    return { sent: false, reason: "RESEND_API_KEY not configured" };
  }

  const from =
    Deno.env.get("SUPPORT_FROM_EMAIL") ?? "Reelcruiter <notifications@reelcruiter.com>";

  const lines = [
    "New Reelcruiter contact form message",
    "",
    `Name: ${payload.name}`,
    `Email: ${payload.email}`,
    payload.userId ? `User ID: ${payload.userId}` : "User ID: (not signed in)",
    `Subject: ${payload.subject}`,
    "",
    payload.message,
  ];

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [INBOX_EMAIL],
      reply_to: payload.email,
      subject: `[Reelcruiter Contact] ${payload.subject}`,
      text: lines.join("\n"),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    return { sent: false, reason: body || `Resend HTTP ${res.status}` };
  }

  return { sent: true };
}


function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

// Professional auto-reply (Muhammad, 2026-12-26): every support or
// contact message gets an immediate confirmation with a reference and
// a clear reply timeline, so nobody is left wondering.
async function sendSupportAutoReply(payload: {
  to: string;
  reference: string;
  subject: string;
}): Promise<{ sent: boolean }> {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey || !payload.to) return { sent: false };
  const from = Deno.env.get("SUPPORT_FROM_EMAIL") ??
    "Reelcruiter Support <notifications@reelcruiter.com>";
  const site = (Deno.env.get("SITE_URL") ?? "https://reelcruiter.com").replace(/\/$/, "");
  const subject = `We received your message [${payload.reference}]`;
  const text = [
    "Hi,", "",
    "Thank you for contacting Reelcruiter support. We have received your message and our team will look into it.",
    "",
    `Your reference: ${payload.reference}`,
    `Subject: ${payload.subject}`,
    "",
    "We will reply to this email within 48 hours. Most messages get a reply sooner.",
    "You do not need to send your message again. If you have more details, just reply to this email and keep the reference in the subject.",
    "",
    "Urgent safety issue? If someone is in danger, contact your local emergency services first. For urgent account safety problems, reply to this email with URGENT in the subject and we will prioritise it.",
    "",
    "Thank you for your patience.",
    "Reelcruiter Support",
    "Reel like TikTok reels, cruiter like recruiter. R-E-E-L, reelcruiter.com, not real.",
  ].join("\n");
  const html = [
    `<div style="background:#F4F6FA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">`,
    `<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E9F2;border-radius:16px;overflow:hidden;">`,
    `<div style="background:#1A2744;padding:16px 24px;"><img src="${site}/reelcruiter-logo.png" width="40" height="40" alt="Reelcruiter" style="border:0;border-radius:9px;vertical-align:middle;"><span style="font-size:21px;font-weight:bold;color:#FFFFFF;vertical-align:middle;margin-left:10px;">Reel<span style="color:#FB923C;">Cruiter</span></span></div>`,
    `<div style="padding:24px;">`,
    `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#F97316;margin:0 0 8px;">Support</div>`,
    `<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:#1A2744;">We received your message</h1>`,
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155;">Thank you for contacting Reelcruiter support. Our team will look into it and <strong>reply to this email within 48 hours</strong>. Most messages get a reply sooner.</p>`,
    `<div style="background:#FFF7ED;border:1px solid #FED7AA;border-radius:12px;padding:14px 16px;margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">Your reference: <strong>${escapeHtml(payload.reference)}</strong><br>Subject: ${escapeHtml(payload.subject)}</div>`,
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155;">You do not need to send your message again. If you have more details, just reply to this email and keep the reference in the subject.</p>`,
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:#64748B;">Urgent safety issue? If someone is in danger, contact your local emergency services first. For urgent account safety problems, reply with URGENT in the subject and we will prioritise it.</p>`,
    `<div style="border-top:1px solid #E5E9F2;padding-top:14px;font-size:12px;line-height:1.5;color:#64748B;">Thank you for your patience.<br>Reelcruiter Support<br>Reel like TikTok reels, cruiter like recruiter. R-E-E-L, reelcruiter.com, not real.</div>`,
    `</div></div></div>`,
  ].join("");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [payload.to], reply_to: "support@reelcruiter.com", subject, text, html }),
  });
  return { sent: res.ok };
}

function supportReference(id: string): string {
  return `RC-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json().catch(() => ({}));

    // Honeypot — bots fill hidden fields; pretend success.
    if (typeof body.website === "string" && body.website.trim()) {
      return new Response(JSON.stringify({ success: true, emailSent: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (!name || name.length > 80) {
      return new Response(JSON.stringify({ error: "Please enter your name" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!email || !isValidEmail(email) || email.length > 200) {
      return new Response(JSON.stringify({ error: "Please enter a valid email" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!subject || subject.length > 120) {
      return new Response(JSON.stringify({ error: "Please enter a subject" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!message || message.length > 2000) {
      return new Response(JSON.stringify({ error: "Please enter your message" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Server not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let userId: string | undefined;
    const authHeader = req.headers.get("Authorization");
    if (authHeader) {
      const anonKey =
        Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await userClient.auth.getUser();
      userId = userData.user?.id;
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: inserted, error: insertError } = await admin
      .from("contact_inquiries").insert({
        name, email, subject, message, user_id: userId ?? null,
      }).select("id").single();

    if (insertError) {
      return new Response(JSON.stringify({ error: "Could not save your message" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const mail = await sendContactEmail({ name, email, subject, message, userId });
    if (!mail.sent) {
      console.warn("Contact email not sent:", mail.reason);
    }

    const reference = supportReference(inserted?.id ?? crypto.randomUUID());
    const autoReply = await sendSupportAutoReply({ to: email, reference, subject });
    return new Response(JSON.stringify({
      success: true, emailSent: mail.sent,
      autoReplySent: autoReply.sent, reference, replyWithinHours: 48,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
