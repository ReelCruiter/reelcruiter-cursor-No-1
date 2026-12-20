import { useEffect } from "react";
import { create } from "zustand";
import { supabase } from "@/integrations/supabase/client";
import { awaitCurrentUserId } from "@/lib/authCache";
import { fetchActiveMode, onModeChange } from "@/lib/userMode";
import { countBadgeNotifications } from "@/lib/modeSwitch";

/**
 * Real-time Alerts badge count for the current user.
 *
 * Step 3.2: the badge counts UNSEEN notifications (not read, not seen).
 * Step 4.2b: opening Alerts marks everything read and seen, so the
 * badge clears and the page header agrees. Message notifications are
 * excluded — Messages has its own badge.
 *
 * Step 3.3b fix: the count lives in ONE shared store with ONE realtime
 * subscription. Previously every component calling the hook created
 * its own channel with the SAME name (`unread-notifs-<uid>`): the
 * sidebar subscribed first, and the bottom nav's attempt to add
 * callbacks to the already-subscribed channel threw, leaving the
 * visible mobile badge with no live updates — it stayed at "2" after
 * Alerts was opened until a remount/focus refreshed it.
 *
 * The count is always re-read from the database (single source of
 * truth): on any notifications change (realtime), on auth change,
 * when the tab regains focus, and when the Alerts screen reports it
 * has marked rows read (refreshNotificationBadge).
 */

interface NotificationBadgeState {
  count: number;
  uid: string | null;
  started: boolean;
}

export const useNotificationBadgeStore = create<NotificationBadgeState>(() => ({
  count: 0,
  uid: null,
  started: false,
}));

async function fetchBadgeCount(uid: string): Promise<number> {
  // Mode-separated Alerts (Muhammad, 2026-12-20): the badge
  // counts only unseen notifications visible on the current
  // side. The other side's unread items stay unread until he
  // switches there. Rows are counted with the shared helper
  // so the badge and the Alerts list always agree.
  const mode = await fetchActiveMode();
  const withSeen = await supabase
    .from("notifications")
    .select("id, type, read, seen, role_context")
    .eq("recipient_id", uid)
    .eq("read", false)
    .neq("type", "message");
  if (!withSeen.error) return countBadgeNotifications(withSeen.data ?? [], mode);
  // Pre-migration fallback: no `seen` column yet — count unread
  // visible in mode, the old badge behaviour scoped per side.
  const withoutSeen = await supabase
    .from("notifications")
    .select("id, type, read, role_context")
    .eq("recipient_id", uid)
    .eq("read", false)
    .neq("type", "message");
  return countBadgeNotifications(withoutSeen.data ?? [], mode);
}

/** Re-read the badge count from the database for the signed-in user. */
export async function refreshNotificationBadge(): Promise<void> {
  const uid = useNotificationBadgeStore.getState().uid;
  if (!uid) return;
  const count = await fetchBadgeCount(uid);
  // Ignore stale results if the user changed while fetching.
  if (useNotificationBadgeStore.getState().uid === uid) {
    useNotificationBadgeStore.setState({ count });
  }
}

let channel: ReturnType<typeof supabase.channel> | null = null;

function subscribeFor(uid: string | null) {
  if (channel) {
    supabase.removeChannel(channel);
    channel = null;
  }
  useNotificationBadgeStore.setState({ uid, count: uid ? useNotificationBadgeStore.getState().count : 0 });
  if (!uid) return;
  void refreshNotificationBadge();
  channel = supabase
    .channel(`unread-notifs-${uid}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "notifications", filter: `recipient_id=eq.${uid}` },
      () => void refreshNotificationBadge()
    )
    .subscribe();
}

/** Start the shared badge subscription once (idempotent). */
export function startNotificationBadge() {
  if (useNotificationBadgeStore.getState().started) return;
  useNotificationBadgeStore.setState({ started: true });

  const onFocus = () => void refreshNotificationBadge();
  const onVisibility = () => {
    if (document.visibilityState === "visible") onFocus();
  };
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);

  // Switching sides recomputes the badge for the new side.
  // Guard on actual change: fetchActiveMode notifies listeners
  // on every read, and an unguarded refresh would loop.
  let lastMode: string | null = null;
  onModeChange((m) => {
    if (m === lastMode) return;
    lastMode = m;
    void refreshNotificationBadge();
  });

  void awaitCurrentUserId().then((uid) => subscribeFor(uid));

  supabase.auth.onAuthStateChange((_e, session) => {
    const uid = session?.user?.id ?? null;
    if (uid !== useNotificationBadgeStore.getState().uid) subscribeFor(uid);
  });
}

export function useUnreadNotificationCount() {
  const count = useNotificationBadgeStore((s) => s.count);
  useEffect(() => {
    startNotificationBadge();
  }, []);
  return { count };
}
