import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { friendlySpamError, isSpamLimitError } from "./spamLimits";

const sql = readFileSync(
  "supabase/migrations/20261226080000_spam_limits.sql",
  "utf8",
);

describe("spam limits migration", () => {
  it("limits messages, conversations, applications, posts and uploads", () => {
    expect(sql).toContain("spam_limit_messages_trg BEFORE INSERT ON public.messages");
    expect(sql).toContain("spam_limit_conversations_trg BEFORE INSERT ON public.conversations");
    expect(sql).toContain("spam_limit_applications_trg");
    expect(sql).toContain("spam_limit_posts_trg BEFORE INSERT ON public.posts");
    expect(sql).toContain("spam_limit_uploads_trg BEFORE INSERT ON storage.objects");
  });

  it("limits are generous so normal users are unaffected", () => {
    expect(sql).toContain(">= 30"); // messages in 5 minutes
    expect(sql).toContain(">= 300"); // messages in a day
    expect(sql).toContain(">= 50"); // applications in a day
    expect(sql).toContain(">= 200"); // uploads in a day
  });

  it("admins and system writes are exempt", () => {
    expect(sql.match(/public\.is_admin\(\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(sql).toContain("auth.uid() IS NULL");
  });

  it("re-applying after withdrawn or rejected counts too", () => {
    expect(sql).toContain("OLD.status IN ('withdrawn', 'rejected')");
    expect(sql).toContain("BEFORE INSERT OR UPDATE OF status");
  });

  it("error wording is plain English with a next step, no em dashes", () => {
    expect(sql).toContain("Please wait a few minutes and try again.");
    expect(sql).not.toContain("—");
  });

  it("uses only verified live table and column names", () => {
    expect(sql).toContain("NEW.sender_id");
    expect(sql).toContain("NEW.applicant_id");
    expect(sql).toContain("NEW.user_id");
    expect(sql).not.toContain("candidate_profiles");
    expect(sql).not.toContain("job_postings");
    expect(sql).not.toContain("admin_blocked");
  });
});

describe("friendlySpamError", () => {
  it("keeps the clear database wording", () => {
    const error = {
      message:
        "You have sent many messages in a short time. Please wait a few minutes and try again.",
    };
    expect(isSpamLimitError(error)).toBe(true);
    expect(friendlySpamError(error, "Failed to send")).toBe(error.message);
  });

  it("strips wrapper text before the clear sentence", () => {
    const error = {
      message:
        "storage error: You have uploaded many files in a short time. Please wait a while and try again.",
    };
    expect(friendlySpamError(error, "Upload failed")).toBe(
      "You have uploaded many files in a short time. Please wait a while and try again.",
    );
  });

  it("passes other errors through and uses the fallback when empty", () => {
    expect(friendlySpamError({ message: "Network error" }, "Failed")).toBe(
      "Network error",
    );
    expect(friendlySpamError(null, "Failed")).toBe("Failed");
    expect(isSpamLimitError({ message: "Network error" })).toBe(false);
  });
});
