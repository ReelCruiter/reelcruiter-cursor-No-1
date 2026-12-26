import Layout from "@/components/Layout";
import { awaitCurrentUserId } from "@/lib/authCache";
import UserAvatar from "@/components/UserAvatar";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Bell, UserPlus, Heart, MessageCircle, MessageSquare, Loader2, Briefcase, Star, X, MailPlus, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  countUnreadNotifications,
  isDecisionNotification,
  notificationHeadline,
  notificationPath,
  type AppNotificationType,
} from "@/lib/notificationCopy";
import { refreshNotificationBadge } from "@/lib/notificationsCount";
import { declineInviteForJob, fetchPendingInviteJobIds } from "@/lib/jobInvites";
import { toast } from "sonner";
import { titleCaseName } from "@/lib/avatarDisplay";
import { dedupeNotifications, notificationsHeaderText } from "@/lib/notificationDisplay";
import { useUserMode, type UserMode } from "@/lib/userMode";
import { notificationVisibleInMode } from "@/lib/modeSwitch";
import { PAGE_SIZE, hasMorePages, mergeUniqueById } from "@/lib/pagination";

type NotificationType = AppNotificationType;

interface NotificationRow {
  id: string;
  recipient_id: string;
  actor_id: string;
  type: NotificationType;
  post_id: string | null;
  message: string | null;
  read: boolean;
  /** Step 3.2: seen = Alerts was opened since this arrived (badge cleared). */
  seen?: boolean;
  created_at: string;
  role_context: "hiring" | "job_seeker";
}

interface ActorProfile {
  user_id: string;
  full_name: string | null;
  company_name: string | null;
  avatar_url: string | null;
}

interface JobSummary {
  id: string;
  job_title: string | null;
}

const iconFor = (type: NotificationType) => {
  switch (type) {
    case "follow": return UserPlus;
    case "message": return MessageSquare;
    case "like": return Heart;
    case "comment": return MessageCircle;
    case "application": return Briefcase;
    case "application_shortlisted": return Star;
    case "application_rejected": return X;
    case "application_withdrawn": return Undo2;
    case "invite": return MailPlus;
    case "system": return Bell;
  }
};

const timeAgo = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
};

const Notifications = () => {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [actors, setActors] = useState<Record<string, ActorProfile>>({});
  const [jobs, setJobs] = useState<Record<string, JobSummary>>({});
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  // Notifications that were unread when this visit loaded.
  // The header and dots describe this visit's arrivals even
  // though opening Alerts already marked them read in the
  // database for the badge.
  const [arrivedUnread, setArrivedUnread] = useState<Set<string>>(new Set());
  // Job ids with a pending invite for me: invite rows for these
  // jobs offer a Decline button right in Alerts.
  const [pendingInviteJobs, setPendingInviteJobs] = useState<Set<string>>(new Set());
  const [decliningJob, setDecliningJob] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Mode-separated Alerts (Muhammad, 2026-12-20): this page
  // shows and marks read only the current side's
  // notifications. Refs keep realtime and load callbacks on
  // the latest side without resubscribing.
  const { mode: activeMode } = useUserMode();
  const activeModeRef = useRef<UserMode | null>(activeMode);
  activeModeRef.current = activeMode;
  const itemsRef = useRef<NotificationRow[]>([]);

  const declineInvite = async (jobId: string) => {
    if (decliningJob) return;
    setDecliningJob(jobId);
    const result = await declineInviteForJob(jobId);
    setDecliningJob(null);
    if (!result.ok) {
      toast.error("Could not decline the invite. Please try again.");
      return;
    }
    setPendingInviteJobs((prev) => {
      const next = new Set(prev);
      next.delete(jobId);
      return next;
    });
    toast.success("Invite declined.");
  };

  // Mark read (and seen). Pre-migration the `seen` column does not exist
  // yet, so fall back to a read-only update rather than failing the tap.
  const persistRead = async (
    apply: (patch: { read: boolean; seen?: boolean }) => PromiseLike<{ error: unknown }>,
  ): Promise<boolean> => {
    const first = await apply({ read: true, seen: true });
    if (!first.error) return true;
    const second = await apply({ read: true });
    return !second.error;
  };

  // Step 4.2b: opening Alerts marks everything read (and seen), so the
  // badge and the "N unread" header agree. Before this, opening only
  // marked seen: the badge cleared while the header still said unread.
  // If the update fails, local state reverts so the header and the
  // "Mark all read" button stay honest.
  //
  // Mode-separated Alerts: only notifications visible on the
  // current side are marked. The other side's unread items
  // stay unread until he switches there. Switching sides on
  // this page runs the same marking for the new side.
  const markVisibleRead = (loaded: NotificationRow[], mode: UserMode | null) => {
    const visibleUnread = loaded.filter(
      (r) => !r.read && notificationVisibleInMode(r, mode),
    );
    setArrivedUnread(new Set(visibleUnread.map((r) => r.id)));
    if (visibleUnread.length === 0) return;
    const ids = visibleUnread.map((r) => r.id);
    void persistRead((patch) =>
      supabase.from("notifications").update(patch).in("id", ids),
    ).then((ok) => {
      if (!ok) {
        setItems(loaded);
      }
      // Step 3.3b: tell the shared badge store to re-read the count
      // now that rows are read, so the badge clears on open even if
      // a realtime event is missed.
      void refreshNotificationBadge();
    });
  };

  const load = async (before?: string) => {
    if (before) setLoadingMore(true); else setLoading(true);
    setLoadError(false);
    const uid = await awaitCurrentUserId();
    setUserId(uid);
    if (!uid) {
      setItems([]);
      setLoading(false);
      return;
    }
    let query = supabase
      .from("notifications")
      .select("*")
      .eq("recipient_id", uid)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    if (before) query = query.lt("created_at", before);
    const { data, error } = await query;
    if (error) {
      setLoadError(true);
      setLoading(false);
      setLoadingMore(false);
      return;
    }
    const fetched = (data ?? []) as NotificationRow[];
    setHasMore(hasMorePages(fetched.length));
    const rows = before ? mergeUniqueById(itemsRef.current, fetched) : fetched;
    setItems(rows);
    itemsRef.current = rows;
    if (!before) markVisibleRead(rows, activeModeRef.current);
    void fetchPendingInviteJobIds().then(setPendingInviteJobs);

    const actorIds = Array.from(new Set(rows.map((r) => r.actor_id)));
    if (actorIds.length > 0) {
      const { data: profiles } = await supabase
        .from("public_profiles")
        .select("user_id, full_name, company_name, avatar_url")
        .in("user_id", actorIds);
      const map: Record<string, ActorProfile> = {};
      (profiles ?? []).forEach((p) => { map[p.user_id] = p as ActorProfile; });
      setActors((prev) => ({ ...prev, ...map }));
    }

    const postIds = Array.from(
      new Set(rows.map((r) => r.post_id).filter((id): id is string => !!id))
    );
    if (postIds.length > 0) {
      const { data: postRows } = await supabase
        .from("posts")
        .select("id, job_title")
        .in("id", postIds);
      const jmap: Record<string, JobSummary> = {};
      (postRows ?? []).forEach((p) => { jmap[p.id] = p as JobSummary; });
      setJobs((prev) => ({ ...prev, ...jmap }));
    }
    setLoading(false);
    setLoadingMore(false);
  };

  useEffect(() => {
    load();
  }, []);

  // Switching sides while on Alerts refreshes the list to the
  // new side and marks that side's visible items read, the
  // same as opening Alerts on that side. The list itself
  // re-derives from activeMode at render.
  useEffect(() => {
    if (!userId) return;
    markVisibleRead(itemsRef.current, activeMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, userId]);

  // Realtime: prepend new notifications
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel("notifications-feed")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${userId}` },
        async (payload) => {
          const row = payload.new as NotificationRow;
          // A notification arriving while Alerts is open is read at
          // once (Step 4.2b), so the badge and header stay at zero.
          // Mode-separated Alerts: only arrivals visible on the
          // current side are marked; other-side arrivals stay
          // unread for their own side.
          const visibleHere = notificationVisibleInMode(row, activeModeRef.current);
          if (visibleHere) {
            setArrivedUnread((prev) => new Set(prev).add(row.id));
          }
          setItems((prev) => {
            const next = [row, ...prev];
            itemsRef.current = next;
            return next;
          });
          if (visibleHere) {
            void persistRead((patch) =>
              supabase.from("notifications").update(patch).eq("id", row.id),
            ).then(() => {
              void refreshNotificationBadge();
            });
          }
          if (!actors[row.actor_id]) {
            const { data } = await supabase
              .from("public_profiles")
              .select("user_id, full_name, company_name, avatar_url")
              .eq("user_id", row.actor_id)
              .maybeSingle();
            if (data) setActors((a) => ({ ...a, [row.actor_id]: data as ActorProfile }));
          }
          if (row.post_id && !jobs[row.post_id]) {
            const { data } = await supabase
              .from("posts")
              .select("id, job_title")
              .eq("id", row.post_id)
              .maybeSingle();
            if (data) setJobs((j) => ({ ...j, [data.id]: data as JobSummary }));
          }
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId, actors, jobs]);

  const markNotificationRead = (notificationId: string) => {
    setItems((prev) => {
      const next = prev.map((n) => (n.id === notificationId ? { ...n, read: true, seen: true } : n));
      itemsRef.current = next;
      return next;
    });
    void persistRead((patch) =>
      supabase
        .from("notifications")
        .update(patch)
        .eq("id", notificationId)
        .eq("read", false),
    ).then((ok) => {
      if (!ok) {
        setItems((prev) => prev.map((n) => (n.id === notificationId ? { ...n, read: false } : n)));
      } else {
        void refreshNotificationBadge();
      }
    });
  };

  const markAllRead = () => {
    if (!userId || markingAll) return;
    setMarkingAll(true);
    const previous = items;
    // Mode-separated Alerts: "Mark all read" covers only
    // the current side's visible notifications.
    const visibleIds = new Set(
      items
        .filter((n) => notificationVisibleInMode(n, activeMode))
        .map((n) => n.id),
    );
    setItems((prev) => {
      const next = prev.map((n) => (visibleIds.has(n.id) ? { ...n, read: true, seen: true } : n));
      itemsRef.current = next;
      return next;
    });
    void persistRead((patch) =>
      supabase
        .from("notifications")
        .update(patch)
        .in("id", Array.from(visibleIds))
        .eq("read", false),
    ).then((ok) => {
      setMarkingAll(false);
      if (!ok) setItems(previous);
      else void refreshNotificationBadge();
    });
  };

  // Alerts includes message notifications (audit 2026-12-25:
  // a new message only showed as a Messages badge, never in
  // Alerts). Mode-separated Alerts: only the current side's
  // notifications show; neutral events show on both sides.
  const visible = dedupeNotifications(
    items.filter((n) => notificationVisibleInMode(n, activeMode)),
  );
  const unread = countUnreadNotifications(visible);
  const newThisVisit = visible.filter((n) => arrivedUnread.has(n.id) && !n.read).length;
  const headerText = notificationsHeaderText({
    visibleCount: visible.length,
    newCount: newThisVisit,
    unreadCount: unread,
  });

  return (
    <Layout>
      <div className="container py-8 max-w-2xl">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-heading font-bold text-foreground flex items-center gap-2">
              <Bell className="w-7 h-7" /> Alerts
            </h1>
            {headerText && (
              <p className="text-muted-foreground mt-1 text-sm">
                {headerText}
              </p>
            )}
          </div>
          {unread > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={markAllRead}
              disabled={markingAll}
              className="flex-shrink-0 mt-1"
            >
              {markingAll ? "Marking…" : "Mark all read"}
            </Button>
          )}
        </div>

        {loadError && visible.length === 0 ? (
          <div className="text-center py-20 bg-card rounded-xl card-shadow">
            <Bell className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground mb-4">Alerts could not load. Check your connection.</p>
            <Button type="button" onClick={() => void load()}>Try again</Button>
          </div>
        ) : loading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : visible.length === 0 ? (
          <div className="text-center py-20 bg-card rounded-xl card-shadow">
            <Bell className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground">No new activity yet.</p>
          </div>
        ) : (
          <ul className="bg-card rounded-xl card-shadow overflow-hidden divide-y divide-border">
            {visible.map((n) => {
              const Icon = iconFor(n.type);
              const actor = actors[n.actor_id];
              const decision = isDecisionNotification(n.type);
              const invite = n.type === "invite";
              const withdrawn = n.type === "application_withdrawn";
              // Decision and invite notifications come from an employer:
              // prefer the company name so the headline reads naturally.
              const name = titleCaseName(
                (decision || invite
                  ? actor?.company_name?.trim() || actor?.full_name
                  : actor?.full_name) || "Someone",
              );
              const job = n.post_id ? jobs[n.post_id] : undefined;
              // Decision, invite and withdrawn notifications store
              // the job title as a snapshot in `message`, so the
              // headline survives post edits/deletes.
              const jobTitle =
                job?.job_title?.trim() ||
                (decision || invite || withdrawn ? n.message?.trim() || null : null);
              const headline = notificationHeadline(n.type, name, {
                jobTitle,
                // Invite headlines name the person and their
                // company: "Abbas from reelcruiter.com invited
                // you to apply for Barista".
                inviterPersonName: invite ? titleCaseName(actor?.full_name) : null,
                inviterCompanyName: invite ? actor?.company_name?.trim() || null : null,
              });
              let secondary: string | null = null;
              if (n.type === "application") {
                secondary = jobTitle ? `Job: ${jobTitle}` : null;
              } else if (withdrawn) {
                secondary = "Review your applicants. You can invite them to apply again from their profile.";
              } else if (invite) {
                secondary = "View the job and apply.";
              } else if (decision) {
                secondary =
                  n.type === "application_shortlisted"
                    ? `Good news from ${name}. See your application.`
                    : "See your applications.";
              } else if (n.type === "comment" && n.message) {
                secondary = `"${n.message}"`;
              } else if (n.message && n.message.trim() && n.message.trim() !== headline) {
                secondary = n.message;
              }
              const canDecline =
                invite && !!n.post_id && pendingInviteJobs.has(n.post_id);
              return (
                <li key={n.id} className="flex items-stretch">
                  <Link
                    to={notificationPath(n.type, n.actor_id, n.post_id)}
                    onClick={() => {
                      if (!n.read) markNotificationRead(n.id);
                    }}
                    className={`flex flex-1 min-w-0 items-center gap-3 p-4 hover:bg-muted/40 transition-colors ${
                      n.read ? "" : "bg-primary/5"
                    }`}
                  >
                    <div className="relative">
                      <UserAvatar src={actor?.avatar_url} name={name} className="w-11 h-11" />
                      <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-card border border-border flex items-center justify-center">
                        <Icon className="w-3 h-3 text-primary" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-card-foreground">
                        {decision ? (
                          <span className="font-semibold">{headline}</span>
                        ) : (
                          <>
                            <span className="font-semibold">{name}</span>{" "}
                            <span className="text-muted-foreground">
                              {headline.replace(name, "").trim()}
                            </span>
                          </>
                        )}
                      </p>
                      {secondary && (
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{secondary}</p>
                      )}
                      <p className="text-[11px] text-muted-foreground mt-0.5">{timeAgo(n.created_at)}</p>
                    </div>
                    {!n.read && <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0" />}
                  </Link>
                  {canDecline && (
                    <div className="flex items-center pr-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={decliningJob === n.post_id}
                        onClick={() => void declineInvite(n.post_id!)}
                      >
                        {decliningJob === n.post_id ? "Declining..." : "Decline"}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {hasMore && visible.length > 0 && (
          <div className="flex justify-center mt-4">
            <Button type="button" variant="outline" disabled={loadingMore}
              onClick={() => void load(items[items.length - 1]?.created_at)}>
              {loadingMore ? "Loading..." : "Load more alerts"}
            </Button>
          </div>
        )}
      </div>
    </Layout>
  );
};

export default Notifications;
