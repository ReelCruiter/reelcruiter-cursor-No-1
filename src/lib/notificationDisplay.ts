/**
 * Alerts display rules.
 *
 * Header: "You're all caught up" appears ONLY when the
 * notification list is empty. While this visit still has
 * unread arrivals, the header says how many are new. When
 * everything listed is read but the list is not empty, there
 * is no subheader at all: claiming "caught up" above a
 * visible list reads as a contradiction.
 *
 * Dedupe: duplicate notifications (same actor, type and
 * post) collapse to one row when they land within 24
 * hours of each other, so repeated alerts for the same
 * event never show as a stack of identical rows. Message
 * text is deliberately not part of the key: a retried
 * apply after the actor renamed their profile stores
 * different text for the same event, and the pair must
 * still collapse. The window is 24 hours, not minutes:
 * apply, withdraw and re-apply cycles spread duplicate
 * "applied" alerts across a whole day, and the employer
 * only needs the newest one.
 */
export interface NotificationDisplayRow {
  id: string;
  actor_id: string;
  type: string;
  post_id: string | null;
  message: string | null;
  created_at: string;
}

export const notificationsHeaderText = (input: {
  visibleCount: number;
  newCount: number;
  unreadCount: number;
}): string => {
  if (input.visibleCount === 0) return "You're all caught up";
  if (input.newCount > 0) return `${input.newCount} new`;
  if (input.unreadCount > 0) return `${input.unreadCount} unread`;
  return "";
};

/** Duplicate alerts closer than this collapse into one row. */
export const NOTIFICATION_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const dedupeNotifications = <T extends NotificationDisplayRow>(
  rows: T[],
): T[] => {
  const keptAt = new Map<string, number>();
  return rows.filter((row) => {
    const key = [row.actor_id, row.type, row.post_id ?? ""].join("|");
    const at = Date.parse(row.created_at);
    const previous = keptAt.get(key);
    if (previous !== undefined && Math.abs(at - previous) <= NOTIFICATION_DEDUPE_WINDOW_MS) {
      return false;
    }
    keptAt.set(key, at);
    return true;
  });
};
