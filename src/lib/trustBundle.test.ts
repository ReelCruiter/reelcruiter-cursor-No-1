import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assembleExportData } from "@/lib/dataExportShape";

describe("trust bundle: deletion and export completeness", () => {
  const del = readFileSync("supabase/functions/delete-account/index.ts", "utf8");

  it("deletes files from every user bucket", () => {
    for (const bucket of ["resumes", "post-videos", "post-media", "avatars", "chat-attachments", "support-attachments"]) {
      expect(del).toContain(`"${bucket}"`);
    }
  });

  it("deletes every user table and never reports partial success", () => {
    for (const table of ["comment_likes", "post_comments", "post_likes", "saved_jobs", "user_certificates", "push_subscriptions", "conversation_deletes", "job_invites", "employer_usage", "contact_inquiries"]) {
      expect(del).toContain(`"${table}"`);
    }
    expect(del).toContain("Some of your data could not be deleted. Please try again.");
  });

  it("export shape carries certificates, saved jobs, follows and support", () => {
    const out = assembleExportData({
      userId: "u1", email: null, profile: null, experiences: [], skills: [],
      education: [], applicationsSent: [], posts: [], applicationsReceived: [],
      conversations: [], messages: [], files: [],
      certificates: [{ name: "Food safety" }], savedJobs: [{ post_id: "p1" }],
      follows: [{ following_id: "u2" }], supportMessages: [{ message: "hi" }],
    });
    expect(out.certificates).toHaveLength(1);
    expect(out.saved_jobs).toHaveLength(1);
    expect(out.follows).toHaveLength(1);
    expect(out.support_messages).toHaveLength(1);
  });
});
