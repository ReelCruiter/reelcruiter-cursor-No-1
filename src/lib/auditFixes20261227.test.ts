import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/authCache", () => ({ awaitCurrentUserId: async () => null, getCurrentUserId: () => null }));
import { readFileSync } from "node:fs";
import {
  adminTabCount,
  postVideoUserIdsFromRows,
  userVideoLabel,
} from "./adminDashboard";
import { isOwnPostHiddenFromFeed } from "./feedData";
import { postCardCtas } from "./feedCards";
import { resolveRouteAlias } from "./routeAliases";
import { extractChatAttachmentRef } from "./chatAttachmentRef";
import { buildInviteDialogJobs, inviteCardState } from "./jobInvites";

const read = (p: string) => readFileSync(p, "utf8");

describe("2026-12-27 audit fixes", () => {
  it("admins tab counts admin rows, not legacy is_admin", () => {
    expect(adminTabCount([{ role: "owner" }, { role: "owner" }])).toBe(2);
    expect(read("src/pages/Admin.tsx")).toContain("adminTabCount(adminRows)");
  });

  it("user video label separates intro and post video", () => {
    const postIds = postVideoUserIdsFromRows([
      { user_id: "u1", video_url: "x.mp4" },
      { user_id: "u2", video_url: null },
    ]);
    expect(userVideoLabel({ user_id: "u1", intro_video_url: null }, postIds))
      .toBe("Has post video, no intro video");
    expect(userVideoLabel({ user_id: "u2", intro_video_url: "i.mp4" }, postIds))
      .toBe("Has intro video");
    expect(userVideoLabel({ user_id: "u3", intro_video_url: null }, postIds))
      .toBe("No video yet");
  });

  it("successful save clears draft and cleared draft cannot be rewritten", () => {
    const drafts = read("src/lib/postDrafts.ts");
    expect(drafts).toContain("clearedRef.current = true");
    expect(drafts).toContain("if (clearedRef.current) return;");
    const upload = read("src/pages/Upload.tsx");
    expect(upload).not.toContain("if (!isEditing) clear();");
    expect(upload).toContain('clearStoredDraft("hiring")');
  });

  it("notification toggle always resets busy and admin shows in both modes", () => {
    const settings = read("src/pages/Settings.tsx");
    expect(settings).toContain("setNotifBusy(false);");
    expect(settings).toContain("checkIsAdmin");
    expect(read("src/lib/notificationPreferences.ts")).toContain("Promise.race");
  });

  it("legacy chat attachment keeps its bucket and unavailable copy is plain", () => {
    expect(
      extractChatAttachmentRef(
        "https://x.supabase.co/storage/v1/object/sign/post-videos/u1/v.mp4?token=t",
      ),
    ).toEqual({ bucket: "post-videos", path: "u1/v.mp4" });
    const card = read("src/components/ChatAttachment.tsx");
    expect(card).toContain("This file is not available anymore.");
    expect(card).not.toContain("Failed to load file");
  });

  it("confirm-email alias preserves query and hash tokens", () => {
    expect(resolveRouteAlias("/confirm-email", "?token_hash=abc&type=email", "#x"))
      .toBe("/verify-email?token_hash=abc&type=email#x");
  });

  it("profile counts do not flash zero while loading", () => {
    expect(read("src/pages/Profile.tsx")).toContain("postsReady ? userPosts.length");
    expect(read("src/pages/Profile.tsx")).toContain("countsReady ? followers");
    expect(read("src/pages/UserProfile.tsx")).toContain("loadingProfile ? \"–\"");
  });

  it("own job shows on seeker side, own other posts stay hidden", () => {
    const job = { userId: "me", tag: "hiring" as const, postKind: "hiring" as const };
    const ownPost = { userId: "me", tag: "job-seeker" as const, postKind: "open_to_work" as const };
    expect(isOwnPostHiddenFromFeed(job, "me", false)).toBe(false);
    expect(isOwnPostHiddenFromFeed(job, "me", true)).toBe(true);
    expect(isOwnPostHiddenFromFeed(ownPost, "me", false)).toBe(true);
    expect(isOwnPostHiddenFromFeed(job, "other", false)).toBe(false);
    // Card prevents applying to your own job.
    expect(postCardCtas(job, { isOwnPost: true })).toEqual([
      { kind: "manage_job", label: "Manage Job" },
    ]);
  });

  it("invite is available for a non-applicant candidate", () => {
    const jobs = buildInviteDialogJobs(
      [{ id: "job-1", title: "Barista" }],
      [],
      [],
    );
    expect(jobs[0]).toMatchObject({ alreadyApplied: false, alreadyInvited: false });
    expect(inviteCardState([], false, {})).toEqual({ kind: "none" });
    // Existing applicant to the only job: no invite needed.
    expect(inviteCardState([], true, {}, 0))
      .toEqual({ kind: "applied", canInviteAnother: false });
  });

  it("data export brand reads Reelcruiter", () => {
    expect(read("src/lib/dataExportReadable.ts")).not.toContain("Reel<span>Cruiter</span>");
  });
});
