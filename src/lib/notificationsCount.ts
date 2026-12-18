import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { awaitCurrentUserId } from "@/lib/authCache";

/**
 * Real-time Alerts badge count for the current user.
 *
 * Step 3.2: the badge counts UNSEEN notifications (not read, not seen).
 * Opening Alerts marks everything seen, so the badge clears while items
 * stay highlighted until tapped. Message notifications are excluded —
 * Messages has its own badge.
 *
 * The count is always re-read from the database (single source of
 * truth): on any notifications change (realtime), on auth change, and
 * when the tab regains focus.
 */
export function useUnreadNotificationCount() {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async (uid: string) => {
    const unseen = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", uid)
      .eq("read", false)
      .eq("seen", false)
      .neq("type", "message");
    if (!unseen.error) {
      setCount(unseen.count ?? 0);
      return;
    }
    // Pre-migration fallback: no `seen` column yet — count unread,
    // which is exactly the old badge behaviour.
    const unread = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", uid)
      .eq("read", false)
      .neq("type", "message");
    setCount(unread.count ?? 0);
  }, []);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let mounted = true;
    let currentUid: string | null = null;

    const onFocus = () => {
      if (currentUid) refresh(currentUid);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    awaitCurrentUserId().then((uid) => {
      if (!mounted) return;
      currentUid = uid;
      if (!uid) {
        setCount(0);
        return;
      }
      refresh(uid);
      channel = supabase
        .channel(`unread-notifs-${uid}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "notifications", filter: `recipient_id=eq.${uid}` },
          () => refresh(uid)
        )
        .subscribe();
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      const uid = session?.user?.id ?? null;
      currentUid = uid;
      if (uid) refresh(uid);
      else setCount(0);
    });

    return () => {
      mounted = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      if (channel) supabase.removeChannel(channel);
      sub.subscription.unsubscribe();
    };
  }, [refresh]);

  return { count };
}
