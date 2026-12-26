import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  countUnreadNotifications,
  countUnseenNotifications,
  decisionNotificationFor,
  formatBadgeCount,
  inviterLabel,
  isBadgeCounted,
  isDecisionNotification,
  markReadLocally,
  notificationHeadline,
  notificationPath,
  withdrawnNotificationFor,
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

  it("highlight count keeps seen-but-unread items and includes messages", () => {
    // Messages show in Alerts since the 2026-12-25 audit, so the
    // header unread count includes them; the badge still does not.
    expect(countUnreadNotifications(rows)).toBe(3);
  });

  it("rows without a seen value (pre-migration) count as unseen until read", () => {
    expect(
      countUnseenNotifications([
        { type: "like", read: false },
        { type: "like", read: true },
      ]),
    ).toBe(1);
  });

  // Step 4.2b: opening Alerts marks read (not only seen), so the
  // badge and the "N unread" header agree. Seen-only clearing left
  // the header saying "6 unread" with no badge.
  it("opening Alerts clears the badge AND the unread header count", () => {
    const afterOpen = markReadLocally(rows);
    expect(countUnseenNotifications(afterOpen)).toBe(0);
    expect(countUnreadNotifications(afterOpen)).toBe(0);
  });

  it("mark all as read clears both", () => {
    const afterMarkAll = rows.map((r) => ({ ...r, seen: true, read: true }));
    expect(countUnseenNotifications(afterMarkAll)).toBe(0);
    expect(countUnreadNotifications(afterMarkAll)).toBe(0);
  });

  // Step 3.3b regression: Emma opened Alerts with badge 2 and it
  // stayed. The badge predicate must count unseen only. Step 4.2b:
  // opening Alerts (markReadLocally) must zero the badge and the
  // header unread count together.
  it("isBadgeCounted is unseen + unread + non-message only", () => {
    expect(isBadgeCounted({ type: "application_rejected", read: false, seen: false })).toBe(true);
    expect(isBadgeCounted({ type: "application_rejected", read: false, seen: true })).toBe(false);
    expect(isBadgeCounted({ type: "like", read: true, seen: false })).toBe(false);
    expect(isBadgeCounted({ type: "message", read: false, seen: false })).toBe(false);
    expect(isBadgeCounted({ type: "follow", read: false })).toBe(true);
  });

  it("markReadLocally clears badge and header together on open", () => {
    const emmaRows = [
      { type: "application_shortlisted", read: false, seen: false },
      { type: "application_rejected", read: false, seen: false },
      { type: "message", read: false, seen: false },
    ];
    expect(countUnseenNotifications(emmaRows)).toBe(2);
    expect(countUnreadNotifications(emmaRows)).toBe(3);
    const afterOpen = markReadLocally(emmaRows);
    expect(countUnseenNotifications(afterOpen)).toBe(0);
    // The header uses countUnreadNotifications: it must reach 0 too,
    // so the page says "No alerts yet", not "2 unread".
    expect(countUnreadNotifications(afterOpen)).toBe(0);
    expect(afterOpen[0].read).toBe(true);
    expect(afterOpen[0].seen).toBe(true);
    // Message rows are marked too: they show in Alerts since the
    // 2026-12-25 audit (the Alerts badge still excludes them).
    expect(afterOpen[2].read).toBe(true);
    expect(afterOpen[2].seen).toBe(true);
    // Original rows are not mutated.
    expect(emmaRows[0].read).toBe(false);
    expect(emmaRows[0].seen).toBe(false);
  });

  it("markReadLocally is idempotent on already-read rows", () => {
    const readRows = [{ type: "like", read: true, seen: true }];
    expect(markReadLocally(readRows)).toEqual(readRows);
    expect(countUnreadNotifications(markReadLocally(readRows))).toBe(0);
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
    ).toBe("You are on the short list for Barista");
    expect(notificationHeadline("application_shortlisted", "Cafe Central")).toBe(
      "Cafe Central shortlisted you",
    );
  });

  it("rejected headline is kind and clear", () => {
    expect(
      notificationHeadline("application_rejected", "Cafe Central", { jobTitle: "Barista" }),
    ).toBe("Cafe Central did not select you for Barista this time");
    expect(notificationHeadline("application_rejected", "Cafe Central")).toBe(
      "Cafe Central did not select you this time",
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

  it("withdrawn headline names the candidate and the job", () => {
    expect(
      notificationHeadline("application_withdrawn", "Sara", { jobTitle: "Barista" }),
    ).toBe("Sara withdrew their application for Barista");
    expect(notificationHeadline("application_withdrawn", "Sara")).toBe(
      "Sara withdrew their application",
    );
    expect(
      notificationHeadline("application_withdrawn", "Sara", { jobTitle: "Barista" }),
    ).not.toMatch(/[—–]/);
  });

  it("withdrawn notifications open the job's applicants page", () => {
    expect(notificationPath("application_withdrawn", "cand-1", "post-1")).toBe(
      "/my-jobs/post-1/applications",
    );
    expect(notificationPath("application_withdrawn", "cand-1", null)).toBe("/my-jobs");
  });

  it("withdrawn is not a candidate decision notification", () => {
    expect(isDecisionNotification("application_withdrawn")).toBe(false);
  });
});

describe("withdrawnNotificationFor (mirrors the database trigger)", () => {
  it("withdrawing from any active status notifies the employer", () => {
    for (const from of ["new", "viewed", "shortlisted"] as const) {
      expect(withdrawnNotificationFor(from, "withdrawn", "Barista")).toEqual({
        type: "application_withdrawn",
        message: "Barista",
      });
    }
  });

  it("same-status saves and other moves never notify", () => {
    expect(withdrawnNotificationFor("withdrawn", "withdrawn", "Barista")).toBeNull();
    expect(withdrawnNotificationFor("withdrawn", "new", "Barista")).toBeNull();
    expect(withdrawnNotificationFor("new", "shortlisted", "Barista")).toBeNull();
    expect(withdrawnNotificationFor("rejected", "withdrawn", "Barista")).toEqual({
      type: "application_withdrawn",
      message: "Barista",
    });
  });

  it("stores a trimmed job-title snapshot, capped at 140 chars", () => {
    expect(withdrawnNotificationFor("new", "withdrawn", "  Barista  ")?.message).toBe("Barista");
    expect(withdrawnNotificationFor("new", "withdrawn", "")?.message).toBeNull();
    expect(withdrawnNotificationFor("new", "withdrawn", "x".repeat(200))?.message).toHaveLength(140);
  });

  it("push edge function carries the withdrawn copy and hiring URL", () => {
    const push = readFileSync(
      "supabase/functions/process-notification-push/index.ts",
      "utf8",
    );
    expect(push).toContain('"application_withdrawn"');
    expect(push).toContain('title: "Application withdrawn"');
    expect(push).toContain("withdrew their application for");
    expect(push).toContain(
      'row.type === "application" || row.type === "application_withdrawn"',
    );
    // Dispatch is service-caller only: user JWTs get a 401.
    expect(push).toContain("Unauthorized");
    expect(push).toContain("function isServiceCaller(req: Request)");
    expect(push).toContain("if (!isServiceCaller(req))");
    expect(push).toContain('"x-cron-secret"');
    expect(push).toContain('req.headers.get("apikey")');
    expect(push).toContain("SUPABASE_SERVICE_ROLE_KEY");
    // Atomic claim: first insert wins, duplicates skip, outcome recorded.
    expect(push).toContain('.from("notification_push_outbox")');
    expect(push).toContain("ignoreDuplicates: true");
    expect(push).toContain('reason: "claimed by another run"');
    expect(push).toContain("sent_count: sentCount");
    expect(push).toContain("last_error: lastError");
    expect(push.indexOf("notification_push_outbox")).toBeLessThan(
      push.indexOf("webpush.sendNotification"),
    );
    // Visible copy carries no long dashes (Muhammad rule).
    expect(push).not.toMatch(/[—–]/);
    expect(push).toContain("applied for ${preview}");
  });

  it("push edge function resolves actor names with the company then person fallback", () => {
    const push = readFileSync(
      "supabase/functions/process-notification-push/index.ts",
      "utf8",
    );
    expect(push).toContain("function resolveActorDisplayName(");
    expect(push).toContain('companyName || fullName || "Someone"');
    expect(push).toContain("resolveActorDisplayName({");
    // Withdrawn keeps the person-first rule: the actor is the candidate.
    expect(push).toContain('row.type === "application_withdrawn"');
    expect(push).not.toContain("actorHiring ? actorProfile?.company_name");
    // Follow pushes land on the actor profile by id, never by name.
    expect(push).toContain("url = `/user/${row.actor_id}`");
    expect(push).not.toContain("/user/${actorName}");
  });

  it("client never dispatches notification email/push, welcome stays", () => {
    const listener = readFileSync("src/components/NotificationListener.tsx", "utf8");
    expect(listener).not.toContain("dispatchNotificationEmail");
    expect(listener).not.toContain("dispatchNotificationPush");
    expect(listener).toContain("toast(headline");
    const email = readFileSync("src/lib/notificationEmail.ts", "utf8");
    expect(email).not.toContain("dispatchNotificationEmail");
    expect(email).toContain("dispatchWelcomeEmail");
    expect(email).toContain("{ welcome: true }");
    expect(existsSync("src/lib/notificationPush.ts")).toBe(false);
  });

  it("invite headline names the person and their company", () => {
    expect(
      notificationHeadline("invite", "reelcruiter.com", {
        jobTitle: "Barista",
        inviterPersonName: "Abbas",
        inviterCompanyName: "reelcruiter.com",
      }),
    ).toBe("Abbas from reelcruiter.com invited you to apply for Barista");
    expect(
      notificationHeadline("invite", "Cafe Central", {
        inviterCompanyName: "Cafe Central",
      }),
    ).toBe("Cafe Central invited you to apply for a job");
    expect(
      notificationHeadline("invite", "Abbas", {
        jobTitle: "Barista",
        inviterPersonName: "Abbas",
      }),
    ).toBe("Abbas invited you to apply for Barista");
    expect(notificationHeadline("invite", "Someone", { jobTitle: "Barista" })).toBe(
      "You were invited to apply for Barista",
    );
    expect(notificationHeadline("invite", "Someone")).toBe(
      "You were invited to apply for a job",
    );
  });

  it("inviterLabel joins person and company with plain fallbacks", () => {
    expect(inviterLabel("Abbas", "reelcruiter.com")).toBe("Abbas from reelcruiter.com");
    expect(inviterLabel(null, "Cafe Central")).toBe("Cafe Central");
    expect(inviterLabel("Abbas", null)).toBe("Abbas");
    expect(inviterLabel("  Abbas ", " Cafe Central ")).toBe("Abbas from Cafe Central");
    expect(inviterLabel(null, null)).toBeNull();
    expect(inviterLabel("", "  ")).toBeNull();
    expect(inviterLabel("Someone", "Company")).toBeNull();
    expect(inviterLabel("Member", "Cafe Central")).toBe("Cafe Central");
    expect(inviterLabel("Abbas", "reelcruiter.com")).not.toMatch(/[—–]/);
  });

  it("existing deep-links are unchanged", () => {
    expect(
      notificationHeadline("invite", "Cafe Central", { jobTitle: "Barista" }),
    ).toBe("Cafe Central invited you to apply for Barista");
    expect(notificationHeadline("invite", "Cafe Central")).toBe(
      "Cafe Central invited you to apply for a job",
    );
    expect(notificationPath("invite", "emp-1", "post-1")).toBe("/post/post-1");
    expect(notificationPath("invite", "emp-1", null)).toBe("/feed?segment=jobs");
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

describe("Notifications page wiring (Step 4.2b)", () => {
  const page = readFileSync("src/pages/Notifications.tsx", "utf8");

  it("opening the page marks notifications read, not only seen", () => {
    // Mode-separated Alerts: opening marks the current side's
    // visible notifications read (markVisibleRead), never the
    // hidden other-side ones.
    expect(page).toContain("markVisibleRead(rows, activeModeRef.current)");
    expect(page).toContain("notificationVisibleInMode(r, mode)");
    expect(page).not.toContain("markSeenLocally");
    // The read state is persisted, with local revert on failure.
    expect(page).toContain('if (!ok) {\n        setItems(loaded);');
    // Audit fix: this visit's arrivals are remembered so the
    // header never claims "caught up" over unread alerts.
    expect(page).toContain("setArrivedUnread(");
  });

  it("header shows the caught-up copy only when nothing is unread", () => {
    expect(page).toContain("notificationsHeaderText({");
    expect(page).toContain("{headerText}");
    // "Mark all read" only appears while something is unread.
    expect(page).toContain("{unread > 0 && (");
  });

  it("tapping a notification still marks it read and navigates", () => {
    expect(page).toContain("to={notificationPath(n.type, n.actor_id, n.post_id)}");
    expect(page).toContain("if (!n.read) markNotificationRead(n.id);");
  });

  it("notifications arriving while the page is open count as new and persist read", () => {
    expect(page).toContain("setArrivedUnread((prev) => new Set(prev).add(row.id))");
    expect(page).toContain("const next = [row, ...prev];");
    // Mode-separated Alerts: only arrivals visible on the
    // current side are marked read at once.
    expect(page).toContain("notificationVisibleInMode(row, activeModeRef.current)");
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
