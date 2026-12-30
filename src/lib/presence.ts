import { supabase } from "@/integrations/supabase/client";

export const ACTIVE_NOW_MS = 5 * 60 * 1000;
const PING_THROTTLE_MS = 60 * 1000;

let lastPingAt = 0;

export async function touchLastActive(userId: string): Promise<void> {
  const now = Date.now();
  if (now - lastPingAt < PING_THROTTLE_MS) return;
  lastPingAt = now;

  const iso = new Date().toISOString();
  await supabase.from("profiles").update({ last_active_at: iso }).eq("user_id", userId);
}

export function isActiveNow(iso: string | null | undefined): boolean {
  if (!iso) return false;
  return Date.now() - new Date(iso).getTime() < ACTIVE_NOW_MS;
}

export function formatLastActive(
  iso: string | null | undefined,
  now: number = Date.now(),
): string | null {
  if (!iso) return null;

  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return null;

  const diff = Math.max(0, (now - at) / 1000);
  if (diff * 1000 < ACTIVE_NOW_MS) return "Active now";
  if (diff < 3600) {
    const minutes = Math.floor(diff / 60);
    return `Last active ${minutes} min ago`;
  }
  if (diff < 86400) {
    const hours = Math.floor(diff / 3600);
    return `Last active ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  if (diff < 86400 * 7) {
    const days = Math.floor(diff / 86400);
    return `Last active ${days} ${days === 1 ? "day" : "days"} ago`;
  }
  return `Last active on ${new Date(iso).toLocaleDateString()}`;
}

/**
 * Presence for a conversation header/list. A conversation row is created
 * before the first message and its last_message_at starts at creation time,
 * so that timestamp must never be presented as the other person's activity.
 * Only profiles.last_active_at describes when that person used the app.
 */
export function formatConversationPresence(
  lastMessage: string | null | undefined,
  otherLastActiveAt: string | null | undefined,
  now: number = Date.now(),
): string | null {
  const presence = formatLastActive(otherLastActiveAt, now);
  if (presence) return presence;
  return lastMessage ? null : "No messages yet";
}
