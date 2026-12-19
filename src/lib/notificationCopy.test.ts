import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  countUnreadNotifications,
  countUnseenNotifications,
  decisionNotificationFor,
  formatBadgeCount,
  isBadgeCounted,
  isDecisionNotification,
  markSeenLocally,
  notificationHeadline,
  notificationPath,
} from "./notificationCopy";

describe("formatBadgeCount (Step 3.2: 9+ cap)", () => {
  it("shows exact counts up to 9", () => {
    expect(formatBadgeCount(0)).toBe("0");
    expect(formatBadgeCount(1)).toBe("1");
    expect(formatBadgeCount(9)).toBe("9");
  });

  it("caps above 9 at 9+", () => {
    expect(formatBadgeCount(10)).toBe("9+");
    expect(formatBadgeCount(99)).toBe("9+");
    expect(formatBadgeCount(250)).toBe("9+");
  });

  it("floors fractions and never goes negative", () => {
    expect(formatBadgeCount(3.7)).toBe("3");
    expect(formatBadgeCount(-2)).toBe("0");
  });
});

describe("unseen vs unread counting", () => {
  const rows = [
    { type: "like", read: false, seen: false },
    { type: "follow", read: false, seen: true },
    { type: "application", read: true, seen: true },
    { type: "message", read: false, seen: false },
  ];

  it("badge counts only unseen, non-message notifications", () => {
    expect(countUnseenNotifications(rows)).toBe(1);
  });

  it("highlight count keeps seen-but-unread items", () => {
    expect(countUnreadNotifications(rows)).toBe(2);
  });

  it("rows without a seen value (pre-migration) count as unseen until read", () => {
    expect(
      countUnseenNotifications([
        { type: "like", read: false },
        { type: "like", read: true },
      ]),
    ).toBe(1);
  });

  it("opening Alerts (all seen) clears the badge but not the highlights", () => {
    const afterOpen = rows.map((r) => ({ ...r, seen: true }));
    expect(countUnseenNotifications(afterOpen)).toBe(0);
    expect(countUnreadNotifications(afterOpen)).toBe(2);
  });

  it("mark all as read clears both", () => {
    const afterMarkAll = rows.map((r) => ({ ...r, seen: true, read: true }));
    expect(countUnseenNotifications(afterMarkAll)).toBe(0);
    expect(countUnreadNotifications(afterMarkAll)).toBe(0);
  });

  // Step 3.3b regression: Emma opened Alerts with badge 2 and it
  // stayed. The badge predicate must count unseen only, and opening
  // Alerts (markSeenLocally) must zero it without touching read.
  it("isBadgeCounted is unseen + unread + non-message only", () => {
    expect(isBadgeCounted({ type: "application_rejected", read: false, seen: false })).toBe(true);
    expect(isBadgeCounted({ type: "application_rejected", read: false, seen: true })).toBe(false);
    expect(isBadgeCounted({ type: "like", read: true, seen: false })).toBe(false);
    expect(isBadgeCounted({ type: "message", read: false, seen: false })).toBe(false);
    expect(isBadgeCounted({ type: "follow", read: false })).toBe(true);
  });

  it("markSeenLocally clears the badge on open but keeps unread highlights", () => {
    const emmaRows = [
      { type: "application_shortlisted", read: false, seen: false },
      { type: "application_rejected", read: false, seen: false },
      { type: "message", read: false, seen: false },
    ];
    expect(countUnseenNotifications(emmaRows)).toBe(2);
    const afterOpen = markSeenLocally(emmaRows);
    expect(countUnseenNotifications(afterOpen)).toBe(0);
    expect(countUnreadNotifications(afterOpen)).toBe(2);
    // Message rows are untouched (Messages badge is separate).
    expect(afterOpen[2].seen).toBe(false);
    // Original rows are not mutated.
    expect(emmaRows[0].seen).toBe(false);
  });
});

describe("decisionNotificationFor", () => {
  it("shortlisting a new or reviewed application notifies the candidate", () => {
    expect(decisionNotificationFor("new", "shortlisted", "Barista")).toEqual({
      type: "application_shortlisted",
      message: "Barista",
    });
    expect(decisionNotificationFor("viewed", "shortlisted", "Barista")?.type).toBe(
      "application_shortlisted",
    );
  });

  it("rejecting notifies, including un-shortlisting into a rejection", () => {
    expect(decisionNotificationFor("new", "rejected", "Barista")).toEqual({
      type: "application_rejected",
      message: "Barista",
    });
    expect(decisionNotificationFor("shortlisted", "rejected", "Barista")?.type).toBe(
      "application_rejected",
    );
  });

  it("reversing a rejection into a shortlist notifies again (a new decision)", () => {
    expect(decisionNotificationFor("rejected", "shortlisted", "Barista")?.type).toBe(
      "application_shortlisted",
    );
  });

  it("same-status saves and moves to new/viewed never notify", () => {
    expect(decisionNotificationFor("shortlisted", "shortlisted", "Barista")).toBeNull();
    expect(decisionNotificationFor("rejected", "rejected", "Barista")).toBeNull();
    expect(decisionNotificationFor("new", "viewed", "Barista")).toBeNull();
    expect(decisionNotificationFor("shortlisted", "viewed", "Barista")).toBeNull();
    expect(decisionNotificationFor("rejected", "new", "Barista")).toBeNull();
  });

  it("stores a trimmed job-title snapshot, capped at 140 chars", () => {
    expect(decisionNotificationFor("new", "rejected", "  Barista  ")?.message).toBe("Barista");
    expect(decisionNotificationFor("new", "rejected", "")?.message).toBeNull();
    expect(decisionNotificationFor("new", "rejected", null)?.message).toBeNull();
    expect(decisionNotificationFor("new", "rejected", "x".repeat(200))?.message).toHaveLength(140);
  });
});

describe("decision copy and deep-links", () => {
  it("shortlisted headline names the job", () => {
    expect(
      notificationHeadline("application_shortlisted", "Cafe Central", { jobTitle: "Barista" }),
    ).toBe("You were shortlisted for Barista");
    expect(notificationHeadline("application_shortlisted", "Cafe Central")).toBe(
      "Cafe Central shortlisted you",
    );
  });

  it("rejected headline is kind and clear", () => {
    expect(
      notificationHeadline("application_rejected", "Cafe Central", { jobTitle: "Barista" }),
    ).toBe("Cafe Central decided not to move forward for Barista this time");
    expect(notificationHeadline("application_rejected", "Cafe Central")).toBe(
      "Cafe Central decided not to move forward this time",
    );
  });

  it("existing headlines are unchanged", () => {
    expect(notificationHeadline("application", "Sara")).toBe("Sara applied to your job");
    expect(notificationHeadline("follow", "Sara")).toBe("Sara started following you");
    expect(notificationHeadline("like", "Sara")).toBe("Sara liked your post");
    expect(notificationHeadline("comment", "Sara")).toBe("Sara commented on your post");
    expect(notificationHeadline("message", "Sara")).toBe("Sara sent you a message");
  });

  it("decision notifications open the candidate's applications", () => {
    expect(notificationPath("application_shortlisted", "emp-1", "post-1")).toBe("/applications");
    expect(notificationPath("application_rejected", "emp-1", "post-1")).toBe("/applications");
  });

  it("existing deep-links are unchanged", () => {
    expect(notificationPath("application", "cand-1", "post-1")).toBe(
      "/my-jobs/post-1/applications",
    );
    expect(notificationPath("application", "cand-1", null)).toBe("/my-jobs");
    expect(notificationPath("message", "user-1", null)).toBe("/messages?to=user-1");
    expect(notificationPath("like", "user-1", "post-1")).toBe("/post/post-1");
    expect(notificationPath("follow", "user-1", null)).toBe("/user/user-1");
  });

  it("isDecisionNotification only matches the two decision types", () => {
    expect(isDecisionNotification("application_shortlisted")).toBe(true);
    expect(isDecisionNotification("application_rejected")).toBe(true);
    expect(isDecisionNotification("application")).toBe(false);
    expect(isDecisionNotification("like")).toBe(false);
  });
});

describe("decision trigger migration (Step 3.2 ambiguity fix)", () => {
  const migration = readFileSync(
    "supabase/migrations/20261219080000_step32_trigger_fix.sql",
    "utf8"
  );

  it("replaces the trigger function with collision-free variable names", () => {
    expect(migration).toContain(
      "CREATE OR REPLACE FUNCTION public.notify_application_decision()"
    );
    expect(migration).toContain("v_owner_id UUID;");
    expect(migration).toContain("v_job_title TEXT;");
    // The live bug: a bare `job_title` variable shadowed posts.job_title.
    expect(migration).not.toMatch(/(^|\s)job_title TEXT;/m);
    expect(migration).not.toContain("INTO owner_id, job_title");
  });

  it("alias-qualifies the post lookup and keeps the decision logic", () => {
    expect(migration).toContain(
      "SELECT p.user_id, p.job_title INTO v_owner_id, v_job_title"
    );
    expect(migration).toContain("WHERE p.id = NEW.post_id");
    expect(migration).toContain("NEW.status NOT IN ('shortlisted', 'rejected')");
    expect(migration).toContain("LEFT(NULLIF(TRIM(v_job_title), ''), 140)");
  });
});
