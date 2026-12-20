/**
 * Alerts display rules.
 *
 * Header: "You're all caught up" appears only when the list
 * is empty or everything listed is read. While this visit
 * still has unread arrivals, the header says how many are
 * new instead of claiming the user is caught up.
 *
 * Dedupe: identical notifications (same actor, type, post
 * and minute) collapse to one row, so a double insert in
 * the database never shows as two alerts.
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
  return "You're all caught up";
};

export const dedupeNotifications = <T extends NotificationDisplayRow>(
  rows: T[],
): T[] => {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const minute = row.created_at.slice(0, 16);
    const key = [row.actor_id, row.type, row.post_id ?? "", minute, row.message ?? ""].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
