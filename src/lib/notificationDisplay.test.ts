import { describe, expect, it } from "vitest";
import { dedupeNotifications, notificationsHeaderText } from "./notificationDisplay";

describe("notificationsHeaderText", () => {
  it("never claims caught up while new arrivals are unread", () => {
    expect(notificationsHeaderText({ visibleCount: 3, newCount: 2, unreadCount: 2 })).toBe("2 new");
    expect(notificationsHeaderText({ visibleCount: 3, newCount: 0, unreadCount: 1 })).toBe("1 unread");
  });

  it("shows caught up only when empty or all read", () => {
    expect(notificationsHeaderText({ visibleCount: 0, newCount: 0, unreadCount: 0 })).toBe("You're all caught up");
    expect(notificationsHeaderText({ visibleCount: 4, newCount: 0, unreadCount: 0 })).toBe("You're all caught up");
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

  it("keeps distinct notifications", () => {
    const rows = [
      row("a", "2026-12-20T10:15:01Z"),
      row("b", "2026-12-20T10:16:01Z"),
      row("c", "2026-12-20T10:15:30Z", { type: "follow", post_id: null }),
    ];
    expect(dedupeNotifications(rows).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});
