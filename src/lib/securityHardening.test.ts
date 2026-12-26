import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const a = readFileSync(
  "supabase/migrations/20261226120000_security_hardening_a.sql",
  "utf8",
);
const c = readFileSync(
  "supabase/migrations/20261226070000_post_videos_read_policy.sql",
  "utf8",
);
const b = readFileSync(
  "supabase/migrations/20261226120100_security_hardening_b.sql",
  "utf8",
);

describe("security hardening migrations", () => {
  it("admin is UUID allowlist, not email claim", () => {
    expect(a).toContain("public.admin_users");
    expect(a).toContain("a.user_id = auth.uid()");
    expect(a).not.toContain("auth.jwt() ->> 'email'");
  });
  it("public view hides resume, whatsapp, admin and age", () => {
    const view = a.slice(a.indexOf("public.public_profiles"), a.indexOf("get_company_whatsapp"));
    expect(view).toContain("has_resume");
    expect(view).not.toContain("resume_url,");
    expect(view).not.toContain("company_whatsapp");
    expect(view).not.toContain("age_verified");
  });
  it("notifications cannot be forged by clients", () => {
    expect(a).toContain("REVOKE INSERT ON public.notifications");
    expect(a).toContain("GRANT UPDATE (read, seen)");
  });
  it("outboxes are internal only and push has a claim table", () => {
    expect(a).toContain("notification_email_outbox ENABLE ROW LEVEL SECURITY");
    expect(a).toContain("notification_push_outbox");
  });
  it("apply integrity and tamper guards exist", () => {
    expect(a).toContain("can_apply_to_post");
    expect(a).toContain("guard_job_application");
    expect(a).toContain("guard_message");
    expect(a).toContain("chat attachments participant read");
  });
  it("post-videos signed-in read re-asserted for signing", () => {
    expect(c).toContain('"post videos signed-in read"');
    expect(c).toContain("FOR SELECT TO authenticated");
    expect(c).toContain("bucket_id = 'post-videos'");
  });
  it("phase B restricts profiles to own row", () => {
    expect(b).toContain("auth.uid() = user_id");
    expect(b).toContain("REVOKE ALL ON public.profiles FROM PUBLIC, anon");
    expect(b).not.toContain("is_suspended,");
    expect(b).not.toContain("is_admin,");
    expect(a).not.toContain(".admin_blocked");
    expect(a).not.toContain("admin_blocked =");
    expect(a).not.toContain("candidate_profiles");
    expect(a).toContain("pr.is_suspended");
  });
});

describe("migrations reference only live schema (CSV 2026-12-26)", () => {
  // Live production schema exported 2026-12-26: 25 tables, 225 columns,
  // 5 buckets. Every table/column/bucket the hardening migrations touch
  // must exist there (or be created by migration A itself). This guards
  // against guessed names such as candidate_profiles / is_verified /
  // admin_blocked, which do not exist live.
  const liveColumns: Record<string, string[]> = {
  "profiles": [
    "id",
    "user_id",
    "full_name",
    "bio",
    "location",
    "role",
    "avatar_url",
    "created_at",
    "updated_at",
    "active_mode",
    "company_name",
    "company_description",
    "intro_video_url",
    "company_website",
    "company_industry",
    "company_size",
    "company_logo_url",
    "resume_url",
    "company_linkedin",
    "company_twitter",
    "company_instagram",
    "company_facebook",
    "company_tiktok",
    "company_youtube",
    "company_whatsapp",
    "last_active_at",
    "email_notifications_enabled",
    "push_notifications_enabled",
    "company_location",
    "bio_user_edited",
    "blur_phone_on_cv",
    "age_verified",
    "languages",
    "availability",
    "resume_blurred_url",
    "availability_date",
    "is_admin",
    "is_suspended",
    "welcome_email_sent_at"
  ],
  "posts": [
    "id",
    "user_id",
    "tag",
    "job_title",
    "description",
    "category",
    "job_type",
    "salary",
    "city",
    "country",
    "video_url",
    "thumbnail_url",
    "is_public",
    "hidden_from_feed",
    "created_at",
    "updated_at",
    "is_workplace_video",
    "post_kind",
    "work_arrangement",
    "experience_level",
    "openings",
    "apply_url",
    "deadline",
    "immediate_start",
    "desired_role",
    "preferred_location",
    "full_address",
    "address_visibility",
    "expires_at",
    "pay_amount",
    "pay_amount_max",
    "pay_currency",
    "pay_period",
    "is_hidden"
  ],
  "conversations": [
    "id",
    "user1_id",
    "user2_id",
    "last_message",
    "last_message_at",
    "created_at",
    "role_context"
  ],
  "messages": [
    "id",
    "conversation_id",
    "sender_id",
    "recipient_id",
    "content",
    "attachment_url",
    "attachment_name",
    "attachment_type",
    "attachment_size",
    "read",
    "created_at"
  ],
  "job_applications": [
    "id",
    "post_id",
    "applicant_id",
    "cover_note",
    "status",
    "created_at",
    "decided_at"
  ],
  "notifications": [
    "id",
    "recipient_id",
    "actor_id",
    "type",
    "post_id",
    "message",
    "read",
    "created_at",
    "role_context",
    "seen"
  ],
  "user_blocks": [
    "id",
    "blocker_user_id",
    "blocked_user_id",
    "created_at"
  ],
  "notification_email_outbox": [
    "notification_id",
    "created_at",
    "sent_at",
    "last_error",
    "not_before",
    "attempts"
  ]
};
  const liveTables = ["comment_likes", "contact_inquiries", "conversation_deletes", "conversations", "employer_plans", "employer_usage", "experiences", "job_applications", "job_invites", "messages", "notification_email_outbox", "notifications", "post_comments", "post_likes", "posts", "profiles", "push_subscriptions", "saved_jobs", "support_messages", "user_blocks", "user_certificates", "user_education", "user_follows", "user_reports", "user_skills"];
  const liveBuckets = ["avatars", "chat-attachments", "post-videos", "resumes", "support-attachments"];
  const createdTables = ["admin_users", "notification_push_outbox", "public_profiles"];
  const createdColumns = [
    "notification_id", "claimed_at", "sent_at", "sent_count", "last_error",
  ];
  const sql = (a + "\n" + b).replace(/--.*/g, "");
  const noStrings = sql.replace(/'(?:[^']|'')*'/g, "''");

  it("every public.* table reference exists live or is created here", () => {
    const refs = new Set([...noStrings.matchAll(/\bpublic\.(\w+)/g)].map((m) => m[1]));
    const functions = new Set(
      [...noStrings.matchAll(/FUNCTION public\.(\w+)/g)].map((m) => m[1]),
    );
    functions.add("employer_has_feature"); // pre-existing live function
    for (const ref of refs) {
      expect(
        liveTables.includes(ref) || createdTables.includes(ref) || functions.has(ref),
        `public.${ref}`,
      ).toBe(true);
    }
  });

  it("every NEW./OLD. trigger column exists on a live table", () => {
    const all = new Set([...Object.values(liveColumns).flat(), ...createdColumns]);
    for (const m of noStrings.matchAll(/\b(?:NEW|OLD)\.(\w+)/g)) {
      expect(all.has(m[1]), `NEW/OLD.${m[1]}`).toBe(true);
    }
  });

  it("every GRANT column list exists on its live table", () => {
    for (const m of noStrings.matchAll(
      /GRANT\s+(?:INSERT|UPDATE)\s*\(([^)]+)\)\s*ON\s+(?:TABLE\s+)?public\.(\w+)/gi,
    )) {
      for (const col of m[1].split(",").map((s) => s.trim())) {
        expect(liveColumns[m[2]]?.includes(col), `${m[2]}.${col}`).toBe(true);
      }
    }
  });

  it("public_profiles view selects only live profiles columns", () => {
    const view = a.slice(a.indexOf("public.public_profiles"), a.indexOf("get_company_whatsapp"));
    const select = view.slice(view.indexOf("SELECT"), view.indexOf("FROM public.profiles"));
    const ids = [...select.matchAll(/\b([a-z_][a-z0-9_]*)\b/g)].map((m) => m[1]);
    for (const id of ids) {
      if (["select", "as", "has_resume", "is", "not", "null", "and"].includes(id)) continue;
      expect(liveColumns.profiles.includes(id), `view column ${id}`).toBe(true);
    }
  });

  it("every storage bucket referenced exists live", () => {
    for (const m of sql.matchAll(/bucket_id\s*=\s*'([^']+)'/g)) {
      expect(liveBuckets.includes(m[1]), `bucket ${m[1]}`).toBe(true);
    }
    for (const m of sql.matchAll(/\(\s*'([a-z-]+)',\s*'\1',/g)) {
      expect(liveBuckets.includes(m[1]), `bucket insert ${m[1]}`).toBe(true);
    }
  });

  it("no guessed schema names anywhere in A or B", () => {
    for (const bad of ["candidate_profiles", "recruiter_profiles", "is_verified", "admin_blocked", "rate_limits", "processor_locks", "email_queue"]) {
      expect(sql).not.toMatch(new RegExp(`\\b${bad}\\b`));
    }
  });
});
