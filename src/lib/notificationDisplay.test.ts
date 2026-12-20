import { describe, expect, it } from "vitest";
import { dedupeNotifications, notificationsHeaderText } from "./notificationDisplay";

describe("notificationsHeaderText", () => {
  it("never claims caught up while new arrivals are unread", () => {
    expect(notificationsHeaderText({ visibleCount: 3, newCount: 2, unreadCount: 2 })).toBe("2 new");
    expect(notificationsHeaderText({ visibleCount: 3, newCount: 0, unreadCount: 1 })).toBe("1 unread");
  });

  it("shows caught up only when the list is empty", () => {
    expect(notificationsHeaderText({ visibleCount: 0, newCount: 0, unreadCount: 0 })).toBe("You're all caught up");
  });

  it("shows no subheader when everything is read but the list is not empty", () => {
    expect(notificationsHeaderText({ visibleCount: 4, newCount: 0, unreadCount: 0 })).toBe("");
    expect(notificationsHeaderText({ visibleCount: 1, newCount: 0, unreadCount: 0 })).toBe("");
  });
});

describe("dedupeNotifications", () => {
  const row = (id: string, created_at: string, extra: Partial<Record<string, string | null>> = {}) => ({
    id,
    actor_id: "actor-1",
    type: "application",
    post_id: "post-1",
    message: null,
    created_at,
    ...extra,
  });

  it("collapses identical rows from a double insert", () => {
    const rows = [row("a", "2026-12-20T10:15:01Z"), row("b", "2026-12-20T10:15:44Z")];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a"]);
  });

  it("collapses duplicates hours apart inside the 24 hour window", () => {
    const rows = [
      row("a", "2026-12-20T10:15:01Z"),
      row("b", "2026-12-20T16:40:30Z"),
      row("c", "2026-12-21T09:14:59Z"),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a"]);
  });

  it("keeps a repeat that lands after the 24 hour window", () => {
    const rows = [
      row("a", "2026-12-20T10:15:01Z"),
      row("b", "2026-12-21T10:16:00Z"),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("collapses the live audit shape: six applied alerts across twenty hours", () => {
    // Newest first, as the Alerts list renders them. One
    // applicant applied, withdrew and re-applied across a
    // day of test rounds; the employer sees one alert.
    const rows = [
      row("f", "2026-12-19T13:47:51Z"),
      row("e", "2026-12-19T13:23:05Z"),
      row("d", "2026-12-19T12:03:15Z"),
      row("c", "2026-12-19T10:11:01Z"),
      row("b", "2026-12-19T06:35:10Z"),
      row("a", "2026-12-18T17:24:57Z"),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["f"]);
  });

  it("keeps distinct notifications", () => {
    const rows = [
      row("a", "2026-12-20T10:15:01Z"),
      row("b", "2026-12-20T10:16:01Z", { actor_id: "actor-2" }),
      row("c", "2026-12-20T10:15:30Z", { type: "follow", post_id: null }),
      row("d", "2026-12-20T10:17:00Z", { post_id: "post-2" }),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("collapses duplicates whose stored message text differs", () => {
    // A retried apply after the actor renamed their profile
    // stores different text for the same event; the pair is
    // still one alert.
    const rows = [
      row("a", "2026-12-20T10:15:01Z", { message: "TEST QA Emma applied to your job" }),
      row("b", "2026-12-20T10:18:20Z", { message: "TEST QA Candidate Emma applied to your job" }),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a"]);
  });

  it("buckets null-post rows by actor and type only", () => {
    const rows = [
      row("a", "2026-12-20T10:15:01Z", { type: "follow", post_id: null }),
      row("b", "2026-12-20T10:16:01Z", { type: "follow", post_id: null, message: "Started following you" }),
      row("c", "2026-12-20T10:16:30Z", { type: "like", post_id: null }),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a", "c"]);
  });

  it("collapses the audit duplicate shape: same actor, type, post and text twice in a row", () => {
    const rows = [
      row("a", "2026-12-19T12:00:10Z", { message: "Applied to your job" }),
      row("b", "2026-12-19T12:03:40Z", { message: "Applied to your job" }),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a"]);
  });
});
