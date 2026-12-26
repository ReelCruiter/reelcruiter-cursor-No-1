import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const a = readFileSync(
  "supabase/migrations/20261226120000_security_hardening_a.sql",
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
