import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPPORT_TEAM_EMAIL = Deno.env.get("SUPPORT_TEAM_EMAIL") ?? "reelcruiter@gmail.com";
const SUPPORT_BUCKET = "support-attachments";
const SIGNED_URL_TTL_SEC = 60 * 60 * 24 * 7;

type AttachmentInput = {
  path: string;
  name: string;
  contentType: string;
};

function parseAttachments(raw: unknown): AttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const path = typeof (item as AttachmentInput).path === "string"
        ? (item as AttachmentInput).path.trim()
        : "";
      const name = typeof (item as AttachmentInput).name === "string"
        ? (item as AttachmentInput).name.trim()
        : "attachment";
      const contentType = typeof (item as AttachmentInput).contentType === "string"
        ? (item as AttachmentInput).contentType.trim()
        : "application/octet-stream";
      if (!path) return null;
      return { path, name, contentType };
    })
    .filter((item): item is AttachmentInput => item !== null)
    .slice(0, 5);
}

type SupportAttachmentLink = { name: string; url: string | null };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function notifySupportInbox(payload: {
  userEmail: string;
  userId: string;
  subject: string;
  message: string;
  attachments: SupportAttachmentLink[];
}): Promise<{ sent: boolean; reason?: string }> {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey) {
    return { sent: false, reason: "RESEND_API_KEY not configured" };
  }

  const from =
    Deno.env.get("SUPPORT_FROM_EMAIL") ?? "Reelcruiter Support <notifications@reelcruiter.com>";

  const subject = `New support message: ${payload.subject}`;
  const fromLine = payload.userEmail || "a Reelcruiter user";
  const messageText = payload.message || "(no message text)";

  // Plain fallback stays short: no raw long signed URLs. The HTML
  // version carries each attachment behind a clear button.
  const lines = [
    "New Reelcruiter support message",
    "",
    `From: ${fromLine}`,
    `Subject: ${payload.subject}`,
    "",
    messageText,
  ];
  if (payload.attachments.length > 0) {
    lines.push(
      "",
      `Attachments (${payload.attachments.length}): ${payload.attachments.map((a) => a.name).join(", ")}`,
      "Open this email in HTML, or Admin > Support in Reelcruiter, to view attachments.",
    );
  }
  lines.push("", "Reply to this email to answer the user.");

  const site = (Deno.env.get("SITE_URL") ?? "https://reelcruiter.com").replace(/\/$/, "");
  const attachmentButtons = payload.attachments
    .map((a) =>
      a.url
        ? `<a href="${escapeHtml(a.url)}" style="display:block;text-align:center;background:#F97316;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:bold;border-radius:999px;padding:13px 20px;margin:0 0 10px;">View attachment: ${escapeHtml(a.name)}</a>`
        : `<p style="margin:0 0 10px;font-size:14px;color:#64748B;">Attachment ${escapeHtml(a.name)}: link unavailable, see Admin &gt; Support.</p>`,
    )
    .join("");
  const html = [
    `<div style="background:#F4F6FA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">`,
    `<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E9F2;border-radius:16px;overflow:hidden;">`,
    `<div style="background:#1A2744;padding:16px 24px;"><img src="${site}/reelcruiter-logo.png" width="40" height="40" alt="Reelcruiter" style="border:0;border-radius:9px;vertical-align:middle;"><span style="font-size:21px;font-weight:bold;color:#FFFFFF;vertical-align:middle;margin-left:10px;">Reel<span style="color:#FB923C;">Cruiter</span></span></div>`,
    `<div style="padding:24px;">`,
    `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#F97316;margin:0 0 8px;">Support</div>`,
    `<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:#1A2744;">${escapeHtml(payload.subject)}</h1>`,
    `<p style="margin:0 0 14px;font-size:14px;color:#64748B;">From ${escapeHtml(fromLine)}</p>`,
    `<div style="border-left:3px solid #F97316;background:#FFF7ED;border-radius:8px;padding:12px 14px;margin:0 0 18px;font-size:15px;line-height:1.55;color:#334155;white-space:pre-wrap;">${escapeHtml(messageText)}</div>`,
    attachmentButtons,
    payload.attachments.length > 0
      ? `<p style="margin:4px 0 0;font-size:12px;color:#64748B;">Attachment links work for 7 days.</p>`
      : "",
    `<div style="border-top:1px solid #E5E9F2;margin-top:20px;padding-top:14px;font-size:12px;line-height:1.5;color:#64748B;">Reply to this email to answer the user. Also in <a href="${site}/admin" style="color:#F97316;font-weight:bold;text-decoration:none;">Admin &gt; Support</a>.</div>`,
    `</div></div></div>`,
  ].join("");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [SUPPORT_TEAM_EMAIL],
      reply_to: payload.userEmail || undefined,
      subject,
      text: lines.join("\n"),
      html,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    return { sent: false, reason: body || `Resend HTTP ${res.status}` };
  }

  return { sent: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey =
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));

    // Admin reply from the dashboard: permission-checked in the
    // database, email goes to the original sender only, then the
    // message is marked done and the action is audit logged.
    if (body.action === "admin_reply") {
      const kind = body.kind === "contact_inquiries"
        ? "contact_inquiries" : "support_messages";
      const id = typeof body.id === "string" ? body.id.trim() : "";
      const reply = typeof body.message === "string" ? body.message.trim() : "";
      if (!id || !reply || reply.length > 4000) {
        return new Response(JSON.stringify({ error: "Write a reply first." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: canSupport, error: permError } = await userClient
        .rpc("admin_has_permission", { p_key: "support_manage" });
      if (permError || canSupport !== true) {
        return new Response(JSON.stringify({ error: "Your role cannot reply to support." }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!serviceRoleKey) {
        return new Response(JSON.stringify({ error: "Email is not set up on the server." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const admin = createClient(supabaseUrl, serviceRoleKey);
      const { data: row, error: rowError } = await admin
        .from(kind).select("id,email,subject,message,admin_notes").eq("id", id).single();
      if (rowError || !row?.email) {
        return new Response(JSON.stringify({ error: "That message was not found." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const resendKey = Deno.env.get("RESEND_API_KEY");
      if (!resendKey) {
        return new Response(JSON.stringify({ error: "Email is not set up on the server." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const from = Deno.env.get("SUPPORT_FROM_EMAIL") ??
        "Reelcruiter Support <notifications@reelcruiter.com>";
      const site = (Deno.env.get("SITE_URL") ?? "https://reelcruiter.com").replace(/\/$/, "");
      const subject = `Re: ${row.subject || "Your Reelcruiter message"}`;
      const text = [
        "Hi,", "", reply, "",
        "Thank you for contacting Reelcruiter support.",
        "Reelcruiter. Reel like TikTok reels, cruiter like recruiter.",
        "R-E-E-L, reelcruiter.com, not real.",
      ].join("\n");
      const html = [
        `<div style="background:#F4F6FA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">`,
        `<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E9F2;border-radius:16px;overflow:hidden;">`,
        `<div style="background:#1A2744;padding:16px 24px;"><img src="${site}/reelcruiter-logo.png" width="40" height="40" alt="Reelcruiter" style="border:0;border-radius:9px;vertical-align:middle;"><span style="font-size:21px;font-weight:bold;color:#FFFFFF;vertical-align:middle;margin-left:10px;">Reel<span style="color:#FB923C;">Cruiter</span></span></div>`,
        `<div style="padding:24px;">`,
        `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#F97316;margin:0 0 8px;">Support reply</div>`,
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155;white-space:pre-wrap;">${escapeHtml(reply)}</p>`,
        `<div style="border-top:1px solid #E5E9F2;padding-top:14px;font-size:12px;line-height:1.5;color:#64748B;">Reelcruiter. Reel like TikTok reels, cruiter like recruiter. R-E-E-L, reelcruiter.com, not real.</div>`,
        `</div></div></div>`,
      ].join("");
      const mailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from, to: [row.email], reply_to: "support@reelcruiter.com",
          subject, text, html,
        }),
      });
      if (!mailRes.ok) {
        return new Response(JSON.stringify({ error: "The email could not be sent. Please try again." }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Save the reply text on the ticket (admin_notes) so the
      // dashboard shows what was sent, not only the replied date.
      // Earlier replies are kept above the new one.
      const repliedAt = new Date().toISOString();
      const savedReply = [
        typeof row.admin_notes === "string" ? row.admin_notes.trim() : "",
        reply,
      ].filter(Boolean).join("\n\n---\n\n");
      await admin.from(kind).update({
        status: "done", replied_at: repliedAt, admin_notes: savedReply,
      }).eq("id", id);
      await userClient.rpc("admin_log_action", {
        p_action: "support_reply_sent", p_target_type: kind,
        p_target_id: id, p_details: {},
      });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const attachments = parseAttachments(body.attachments);

    if (!subject) {
      return new Response(JSON.stringify({ error: "Subject is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!message && attachments.length === 0) {
      return new Response(JSON.stringify({ error: "Message or attachment is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (subject.length > 120 || message.length > 2000) {
      return new Response(JSON.stringify({ error: "Message is too long" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const user = userData.user;
    const userEmail = user.email ?? "";

    for (const attachment of attachments) {
      if (!attachment.path.startsWith(`${user.id}/`)) {
        return new Response(JSON.stringify({ error: "Invalid attachment" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const attachmentLinks: SupportAttachmentLink[] = [];
    if (attachments.length > 0 && serviceRoleKey) {
      const admin = createClient(supabaseUrl, serviceRoleKey);
      for (const attachment of attachments) {
        const { data, error } = await admin.storage
          .from(SUPPORT_BUCKET)
          .createSignedUrl(attachment.path, SIGNED_URL_TTL_SEC);
        attachmentLinks.push({
          name: attachment.name,
          url: error || !data?.signedUrl ? null : data.signedUrl,
        });
      }
    } else {
      attachments.forEach((attachment) => {
        attachmentLinks.push({ name: attachment.name, url: null });
      });
    }

    const { error: insertError } = await userClient.from("support_messages").insert({
      user_id: user.id,
      email: userEmail,
      subject,
      message: message || "(attachments only)",
      attachments,
    });

    if (insertError) {
      return new Response(JSON.stringify({ error: insertError.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const mail = await notifySupportInbox({
      userEmail,
      userId: user.id,
      subject,
      message,
      attachments: attachmentLinks,
    });

    if (!mail.sent) {
      console.warn("Support email not sent:", mail.reason);
    }

    return new Response(JSON.stringify({ success: true, emailSent: mail.sent }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
