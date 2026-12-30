import { useEffect, useState, useCallback, useRef, useId } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { UserMode } from "./userMode";
import { awaitCurrentUserId } from "@/lib/authCache";
import {
  BLOCK_CHANGED_EVENT,
  getBlockStatus,
  type BlockStatus,
} from "@/lib/safety";
import { canUseEmployerFeature, employerChatReplyAllowed } from "@/lib/entitlements";
import { recordEmployerUsage } from "@/lib/employerUsage";
import { hasActiveApplication } from "@/lib/profileFields";
import { friendlySpamError } from "@/lib/spamLimits";
import { extractChatAttachmentRef } from "@/lib/chatAttachmentRef";
import {
  conversationModeForUser,
  conversationVisibleInMode,
  countUnreadForMode,
  oppositeMode,
  participantModesFor,
} from "@/lib/conversationModes";
import {
  isVideoFile,
  prepareVideoAttachment,
  videoStorageMeta,
} from "@/lib/videoUpload";

export {
  conversationModeForUser,
  conversationVisibleInMode,
  countUnreadForMode,
  oppositeMode,
  participantModesFor,
} from "@/lib/conversationModes";

const CHAT_BUCKET = "chat-attachments";
export { extractChatAttachmentRef };
const SIGNED_TTL_SECONDS = 60 * 60; // 1 hour

/**
 * Extract the storage path inside the chat-attachments bucket from any
 * Supabase Storage URL (public, signed, or authenticated). Returns the raw
 * input if it already looks like a path.
 */
export function extractChatAttachmentPath(urlOrPath: string): string | null {
  return extractChatAttachmentRef(urlOrPath)?.path ?? null;
}


/**
 * Generate a fresh signed URL for a chat attachment. Falls back to the
 * original URL if we can't parse a storage path (e.g. external link).
 */
export async function getChatAttachmentUrl(urlOrPath: string): Promise<string> {
  const ref = extractChatAttachmentRef(urlOrPath);
  if (!ref) return urlOrPath;
  // Legacy attachments may live in another bucket (for example
  // post-videos): sign in the bucket the stored URL names first,
  // then the chat bucket. If neither signs, throw so the UI shows
  // a clear unavailable state instead of a broken raw path.
  const buckets = [...new Set([ref.bucket, CHAT_BUCKET])];
  for (const bucket of buckets) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(ref.path, SIGNED_TTL_SECONDS);
    if (!error && data?.signedUrl) return data.signedUrl;
  }
  throw new Error("attachment unavailable");
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  recipient_id: string;
  content: string | null;
  attachment_url: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  attachment_size: number | null;
  read: boolean;
  created_at: string;
  pending?: boolean;
}

export interface ConversationRow {
  id: string;
  user1_id: string;
  user2_id: string;
  last_message: string | null;
  last_message_at: string;
  created_at: string;
  role_context: "hiring" | "job_seeker";
  user1_mode?: UserMode | null;
  user2_mode?: UserMode | null;
}

export interface ConversationListItem {
  id: string;
  otherUserId: string;
  otherUserName: string;
  otherUserAvatar: string | null;
  /** True when the counterpart is on the hiring side. */
  otherUserIsHiring: boolean;
  otherLastActiveAt: string | null;
  lastMessage: string | null;
  lastMessageAt: string;
  unreadCount: number;
  role_context: UserMode;
  myMode: UserMode;
  otherMode: UserMode;
}

/** First sender per legacy conversation, for mode inference. */
export async function fetchConversationInitiators(
  conversationIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!conversationIds.length) return map;
  const { data } = await supabase
    .from("messages")
    .select("conversation_id, sender_id, created_at")
    .in("conversation_id", conversationIds)
    .order("created_at", { ascending: true });
  (data ?? []).forEach((m) => {
    if (!map.has(m.conversation_id)) map.set(m.conversation_id, m.sender_id);
  });
  return map;
}

const orderedPair = (a: string, b: string): [string, string] =>
  a < b ? [a, b] : [b, a];

async function unhideConversation(conversationId: string, userId: string) {
  await supabase
    .from("conversation_deletes")
    .delete()
    .eq("conversation_id", conversationId)
    .eq("user_id", userId);
}

async function findConversationId(
  currentUserId: string,
  otherUserId: string,
  currentMode: UserMode,
  otherMode: UserMode = oppositeMode(currentMode),
): Promise<string | null> {
  const [u1, u2] = orderedPair(currentUserId, otherUserId);
  const modes = participantModesFor(currentUserId, currentMode, otherUserId, otherMode);
  const { data } = await supabase
    .from("conversations")
    .select("id, user1_id, user2_id, role_context, user1_mode, user2_mode")
    .eq("user1_id", u1)
    .eq("user2_id", u2);
  const exact = (data ?? []).find(
    (c) => c.user1_mode === modes.user1_mode && c.user2_mode === modes.user2_mode,
  );
  if (exact) return exact.id;
  // Pre-migration legacy row: role_context was the initiator
  // side and the recipient was the opposite side, so a legacy
  // cross-side thread matches either direction of this pair.
  const legacy = (data ?? []).find(
    (c) =>
      !c.user1_mode &&
      !c.user2_mode &&
      ((c.role_context === currentMode && otherMode === oppositeMode(currentMode)) ||
        (c.role_context === otherMode && currentMode === oppositeMode(otherMode))),
  );
  return legacy?.id ?? null;
}

/**
 * Step 4.3 (silent): does this candidate have an active application
 * with the signed-in employer? Applicant conversations are part of
 * the hiring process and are never treated as outreach. Errors count
 * as "exempt" so a failed check can never block a conversation.
 */
async function hasActiveApplicationFrom(
  applicantId: string,
  employerId: string
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("job_applications")
      .select("status, posts!inner(user_id)")
      .eq("applicant_id", applicantId)
      .eq("posts.user_id", employerId);
    if (error || !data) return true;
    return hasActiveApplication(data.map((a) => a.status));
  } catch {
    return true;
  }
}

/**
 * Get-or-create the conversation between current user and another user.
 * Returns the conversation id, or null on error (e.g. blocked).
 */
export async function getOrCreateConversation(
  currentUserId: string,
  otherUserId: string,
  roleContext: UserMode = "job_seeker",
  otherRoleContext: UserMode = oppositeMode(roleContext)
): Promise<{ id: string | null; error: string | null }> {
  if (currentUserId === otherUserId) {
    return { id: null, error: "You can't message yourself" };
  }
  const [u1, u2] = orderedPair(currentUserId, otherUserId);

  let existingId = await findConversationId(currentUserId, otherUserId, roleContext, otherRoleContext);
  if (existingId) {
    await unhideConversation(existingId, currentUserId);
    return { id: existingId, error: null };
  }

  // Step 4.3 (silent): a brand new employer-initiated conversation
  // with someone who has not applied counts as outreach. Route it
  // through the entitlement check and count it. The pilot plan
  // grants this to everyone, so nothing changes today. Conversations
  // with applicants are exempt and are never gated or counted.
  let isOutreach = false;
  if (roleContext === "hiring") {
    isOutreach = !(await hasActiveApplicationFrom(otherUserId, currentUserId));
    if (isOutreach && !canUseEmployerFeature("outreachCredits")) {
      return { id: null, error: "Could not start this conversation" };
    }
  }

  const modes = participantModesFor(currentUserId, roleContext, otherUserId, otherRoleContext);
  let { data, error } = await supabase
    .from("conversations")
    .insert({ user1_id: u1, user2_id: u2, role_context: roleContext, ...modes })
    .select("id")
    .single();
  // Deploy-before-migration safety: if participant-mode columns
  // are not live yet, create the legacy-shaped row instead of
  // breaking chat. The migration backfills exact modes.
  if (error && (error.code === "PGRST204" || error.code === "42703")) {
    ({ data, error } = await supabase
      .from("conversations")
      .insert({ user1_id: u1, user2_id: u2, role_context: roleContext })
      .select("id")
      .single());
  }

  if (error) {
    // Another thread may exist (legacy schema or concurrent create).
    if (error.code === "23505") {
      existingId = await findConversationId(
        currentUserId,
        otherUserId,
        roleContext,
        otherRoleContext,
      );
      if (existingId) {
        await unhideConversation(existingId, currentUserId);
        return { id: existingId, error: null };
      }
    }
    return { id: null, error: friendlySpamError(error, "Could not start this conversation") };
  }
  if (isOutreach) recordEmployerUsage("outreach_sent");
  return { id: data.id, error: null };
}

/**
 * Open the thread for this exact side pairing only. The same
 * two people can have a separate employer-side thread and
 * job-seeker-side thread; never merge or fall back to the
 * other side's thread (Muhammad, 2026-12-27).
 */
export async function openConversationWithUser(
  currentUserId: string,
  otherUserId: string,
  preferredRole: UserMode = "job_seeker",
  otherRole: UserMode = oppositeMode(preferredRole),
): Promise<{ id: string | null; error: string | null }> {
  if (currentUserId === otherUserId) {
    return { id: null, error: "You can't message yourself" };
  }
  const existingId = await findConversationId(
    currentUserId,
    otherUserId,
    preferredRole,
    otherRole,
  );
  if (existingId) {
    await unhideConversation(existingId, currentUserId);
    return { id: existingId, error: null };
  }
  return getOrCreateConversation(currentUserId, otherUserId, preferredRole, otherRole);
}

/**
 * Unread message count for the current side only. Employer-side
 * unread never badges the job-seeker side and vice versa
 * (Muhammad, 2026-12-27).
 */
export function useUnreadMessageCount(roleContext?: UserMode | null) {
  const mode: UserMode = roleContext ?? "job_seeker";
  const [count, setCount] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  // Step 3.3b: unique channel per hook instance. The sidebar and the
  // bottom nav both call this hook; sharing one channel name made the
  // second subscription throw, leaving one badge without live updates.
  const instanceId = useId().replace(/[^a-zA-Z0-9]/g, "");

  const refresh = useCallback(
    async (uid: string) => {
      const { data: unread } = await supabase
        .from("messages")
        .select("conversation_id")
        .eq("recipient_id", uid)
        .eq("read", false);
      const ids = (unread ?? []).map((m) => m.conversation_id);
      if (!ids.length) {
        setCount(0);
        return;
      }
      const { data: convs } = await supabase
        .from("conversations")
        .select("id, user1_id, user2_id, role_context, user1_mode, user2_mode")
        .in("id", Array.from(new Set(ids)));
      const legacyIds = (convs ?? [])
        .filter((c) => !c.user1_mode && !c.user2_mode)
        .map((c) => c.id);
      const initiators = await fetchConversationInitiators(legacyIds);
      setCount(
        countUnreadForMode(
          ids,
          ((convs ?? []) as ConversationRow[]).map((c) => ({ ...c, initiatorId: initiators.get(c.id) ?? null })),
          uid,
          mode,
        ),
      );
    },
    [mode],
  );

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let mounted = true;

    awaitCurrentUserId().then((uid) => {
      if (!mounted) return;
      setUserId(uid);
      if (!uid) {
        setCount(0);
        return;
      }
      refresh(uid);
      channel = supabase
        .channel(`unread-msgs-${uid}-${instanceId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "messages", filter: `recipient_id=eq.${uid}` },
          () => refresh(uid)
        )
        .subscribe();
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      const uid = session?.user?.id ?? null;
      setUserId(uid);
      if (uid) refresh(uid);
      else setCount(0);
    });

    return () => {
      mounted = false;
      if (channel) supabase.removeChannel(channel);
      sub.subscription.unsubscribe();
    };
  }, [refresh, instanceId]);

  return { count, userId };
}

/**
 * List of conversations for the current user, with the other participant's
 * profile, last message preview, and unread count. Excludes hidden ones.
 * Only threads belonging to the current side are shown:
 * employer messages and job-seeker messages are separate
 * inboxes even for the same person (Muhammad, 2026-12-27).
 */
export function useConversations(activeMode?: UserMode | null) {
  const mode: UserMode = activeMode ?? "job_seeker";
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (uid: string) => {
    setLoading(true);

    const [{ data: convs }, { data: hiddenRows }] = await Promise.all([
      supabase
        .from("conversations")
        .select("*")
        .or(`user1_id.eq.${uid},user2_id.eq.${uid}`)
        .order("last_message_at", { ascending: false }),
      supabase
        .from("conversation_deletes")
        .select("conversation_id, deleted_at")
        .eq("user_id", uid),
    ]);

    const hidden = new Map<string, string>();
    (hiddenRows ?? []).forEach((r: any) => hidden.set(r.conversation_id, r.deleted_at));

    const legacyIds = (convs ?? [])
      .filter((c) => !c.user1_mode && !c.user2_mode)
      .map((c) => c.id);
    const initiators = await fetchConversationInitiators(legacyIds);
    const visible = ((convs ?? []) as ConversationRow[]).filter((c) => {
      if (!conversationVisibleInMode(c, uid, mode, initiators.get(c.id) ?? null)) {
        return false;
      }
      const hAt = hidden.get(c.id);
      if (!hAt) return true;
      // Re-show conversation if a new message arrived after deletion
      return new Date(c.last_message_at).getTime() > new Date(hAt).getTime();
    });

    if (visible.length === 0) {
      setConversations([]);
      setLoading(false);
      return;
    }

    const otherIds = Array.from(
      new Set(visible.map((c) => (c.user1_id === uid ? c.user2_id : c.user1_id)))
    );

    const [{ data: profiles }, { data: unreadRows }] = await Promise.all([
      supabase
        .from("public_profiles")
        .select("user_id, full_name, avatar_url, company_name, company_logo_url, active_mode, last_active_at")
        .in("user_id", otherIds),
      supabase
        .from("messages")
        .select("conversation_id")
        .eq("recipient_id", uid)
        .eq("read", false)
        .in(
          "conversation_id",
          visible.map((c) => c.id)
        ),
    ]);

    const profMap = new Map<string, any>();
    (profiles ?? []).forEach((p: any) => profMap.set(p.user_id, p));

    const unreadMap = new Map<string, number>();
    (unreadRows ?? []).forEach((r: any) => {
      unreadMap.set(r.conversation_id, (unreadMap.get(r.conversation_id) ?? 0) + 1);
    });

    const items: ConversationListItem[] = visible.map((c) => {
      const otherId = c.user1_id === uid ? c.user2_id : c.user1_id;
      const p = profMap.get(otherId);
      const myMode = conversationModeForUser(c, uid, initiators.get(c.id) ?? null) ?? mode;
      const otherMode =
        conversationModeForUser(c, otherId, initiators.get(c.id) ?? null) ??
        oppositeMode(myMode);
      // Show company name/logo only when the other person is in
      // this thread as an employer, not merely because they last
      // used the employer side elsewhere.
      const isHiringSide = otherMode === "hiring";
      const displayName = isHiringSide
        ? p?.company_name || p?.full_name || "User"
        : p?.full_name || "User";
      const displayAvatar = isHiringSide
        ? p?.company_logo_url || p?.avatar_url || null
        : p?.avatar_url || null;
      return {
        id: c.id,
        otherUserId: otherId,
        otherUserName: displayName,
        otherUserAvatar: displayAvatar,
        otherUserIsHiring: isHiringSide,
        otherLastActiveAt: p?.last_active_at ?? null,
        lastMessage: c.last_message,
        lastMessageAt: c.last_message_at,
        unreadCount: unreadMap.get(c.id) ?? 0,
        role_context: (c.role_context as UserMode) ?? myMode,
        myMode,
        otherMode,
      };
    });

    setConversations(items);
    setLoading(false);
  }, [mode]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let mounted = true;

    awaitCurrentUserId().then((uid) => {
      if (!mounted) return;
      setCurrentUserId(uid);
      if (!uid) {
        setConversations([]);
        setLoading(false);
        return;
      }
      load(uid);
      const debouncedReload = () => {
        if (reloadTimer.current) clearTimeout(reloadTimer.current);
        reloadTimer.current = setTimeout(() => load(uid), 400);
      };
      channel = supabase
        .channel(`conv-list-${uid}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "messages", filter: `recipient_id=eq.${uid}` },
          debouncedReload
        )
        .subscribe();
    });

    return () => {
      mounted = false;
      if (reloadTimer.current) clearTimeout(reloadTimer.current);
      if (channel) supabase.removeChannel(channel);
    };
  }, [load]);

  const hideConversation = useCallback(
    async (conversationId: string) => {
      if (!currentUserId) return { error: "Not signed in" };
      // Upsert: delete existing then insert with current timestamp
      await supabase
        .from("conversation_deletes")
        .delete()
        .eq("conversation_id", conversationId)
        .eq("user_id", currentUserId);
      const { error } = await supabase
        .from("conversation_deletes")
        .insert({ conversation_id: conversationId, user_id: currentUserId });
      if (!error) {
        setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      }
      return { error: error?.message ?? null };
    },
    [currentUserId]
  );

  return { conversations, loading, currentUserId, hideConversation, refresh: () => currentUserId && load(currentUserId) };
}

/**
 * Messages for a single conversation, with realtime updates,
 * send/upload helpers, and read tracking.
 */
export function useConversationMessages(
  conversationId: string | null,
  currentUserId: string | null,
  otherUserId: string | null,
  myMode?: UserMode | null
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [blocked, setBlocked] = useState<BlockStatus>("none");
  const seenIds = useRef<Set<string>>(new Set());
  // Paid-era chat gate (silent while the paywall is off): an employer
  // sender needs chatReply to send, including replies to applicants.
  // Job seekers always send free. Reading is never gated.
  const senderIsEmployerRef = useRef(false);
  useEffect(() => {
    if (myMode) {
      senderIsEmployerRef.current = myMode === "hiring";
      return;
    }
    if (!currentUserId) return;
    let cancelled = false;
    void supabase
      .from("profiles")
      .select("active_mode")
      .eq("user_id", currentUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) {
          senderIsEmployerRef.current = data?.active_mode === "hiring";
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserId, myMode]);
  const replyGateError = (): string | null =>
    employerChatReplyAllowed(senderIsEmployerRef.current)
      ? null
      : "Sending is not available right now.";

  const checkBlocked = useCallback(async () => {
    if (!otherUserId) {
      setBlocked("none");
      return;
    }
    setBlocked(await getBlockStatus(otherUserId));
  }, [otherUserId]);

  const markRead = useCallback(async () => {
    if (!conversationId || !currentUserId) return;
    await supabase
      .from("messages")
      .update({ read: true })
      .eq("conversation_id", conversationId)
      .eq("recipient_id", currentUserId)
      .eq("read", false);
    // Reading the conversation also clears its message
    // notifications, so the Alerts badge never lags behind.
    if (otherUserId) {
      await supabase
        .from("notifications")
        .update({ read: true, seen: true })
        .eq("recipient_id", currentUserId)
        .eq("actor_id", otherUserId)
        .eq("type", "message")
        .eq("role_context", myMode ?? "job_seeker")
        .eq("read", false);
    }
  }, [conversationId, currentUserId, otherUserId, myMode]);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let active = true;

    (async () => {
      setLoading(true);
      setLoadError(false);
      seenIds.current = new Set();
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (!active) return;
      if (error) { setLoadError(true); setLoading(false); return; }
      const fetched = (data ?? []) as ChatMessage[];
      setHasOlder(fetched.length >= 50);
      const list = [...fetched].reverse();
      list.forEach((m) => seenIds.current.add(m.id));
      setMessages(list);
      setLoading(false);
      markRead();
    })();

    channel = supabase
      .channel(`messages-${conversationId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const m = payload.new as ChatMessage;
          if (seenIds.current.has(m.id)) return;
          seenIds.current.add(m.id);
          setMessages((prev) => {
            // Replace any pending message with same content from same sender if present
            const idx = prev.findIndex(
              (p) => p.pending && p.sender_id === m.sender_id && (p.content ?? "") === (m.content ?? "")
            );
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = m;
              return next;
            }
            return [...prev, m];
          });
          if (m.recipient_id === currentUserId) markRead();
        }
      )
      .subscribe();

    checkBlocked();

    const onBlockChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ userId: string }>).detail;
      if (detail?.userId === otherUserId) checkBlocked();
    };
    window.addEventListener(BLOCK_CHANGED_EVENT, onBlockChanged);

    const blockChannel =
      currentUserId && otherUserId
        ? supabase
            .channel(`blocks-${currentUserId}-${otherUserId}`)
            .on(
              "postgres_changes",
              { event: "*", schema: "public", table: "user_blocks" },
              () => checkBlocked()
            )
            .subscribe()
        : null;

    return () => {
      active = false;
      window.removeEventListener(BLOCK_CHANGED_EVENT, onBlockChanged);
      if (channel) supabase.removeChannel(channel);
      if (blockChannel) supabase.removeChannel(blockChannel);
    };
  }, [conversationId, currentUserId, otherUserId, markRead, checkBlocked, reloadTick]);

  const loadOlder = useCallback(async () => {
    if (!conversationId || loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    const { data, error } = await supabase.from("messages").select("*")
      .eq("conversation_id", conversationId)
      .lt("created_at", messages[0].created_at)
      .order("created_at", { ascending: false }).limit(50);
    setLoadingOlder(false);
    if (error) { setLoadError(true); return; }
    const fetched = (data ?? []) as ChatMessage[];
    setHasOlder(fetched.length >= 50);
    const older = [...fetched].reverse().filter((m) => !seenIds.current.has(m.id));
    older.forEach((m) => seenIds.current.add(m.id));
    setMessages((prev) => [...older, ...prev]);
  }, [conversationId, loadingOlder, messages]);

  const sendText = useCallback(
    async (text: string) => {
      if (!conversationId || !currentUserId || !otherUserId) return { error: "Not ready" };
      const trimmed = text.trim();
      if (!trimmed) return { error: null };

      const blockStatus = await getBlockStatus(otherUserId);
      if (blockStatus !== "none") {
        setBlocked(blockStatus);
        return { error: "You cannot send messages here." };
      }

      const gateError = replyGateError();
      if (gateError) return { error: gateError };

      const tempId = `tmp-${Date.now()}-${Math.random()}`;
      const optimistic: ChatMessage = {
        id: tempId,
        conversation_id: conversationId,
        sender_id: currentUserId,
        recipient_id: otherUserId,
        content: trimmed,
        attachment_url: null,
        attachment_name: null,
        attachment_type: null,
        attachment_size: null,
        read: false,
        created_at: new Date().toISOString(),
        pending: true,
      };
      setMessages((prev) => [...prev, optimistic]);

      const { data, error } = await supabase
        .from("messages")
        .insert({
          conversation_id: conversationId,
          sender_id: currentUserId,
          recipient_id: otherUserId,
          content: trimmed,
        })
        .select("*")
        .single();

      if (error || !data) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        return { error: friendlySpamError(error, "Failed to send") };
      }

      seenIds.current.add(data.id);
      setMessages((prev) => prev.map((m) => (m.id === tempId ? (data as ChatMessage) : m)));

      await supabase
        .from("conversations")
        .update({ last_message: trimmed.slice(0, 200), last_message_at: new Date().toISOString() })
        .eq("id", conversationId);

      return { error: null };
    },
    [conversationId, currentUserId, otherUserId]
  );

  const sendAttachment = useCallback(
    async (file: File) => {
      if (!conversationId || !currentUserId || !otherUserId) return { error: "Not ready" };

      const blockStatus = await getBlockStatus(otherUserId);
      if (blockStatus !== "none") {
        setBlocked(blockStatus);
        return { error: "You cannot send messages here." };
      }

      const gateError = replyGateError();
      if (gateError) return { error: gateError };

      const MAX = 20 * 1024 * 1024;

      // Videos get the same preparation as every other video in
      // the app: probe, compress large files, convert formats the
      // other side may not play, verify the output. The 20MB cap
      // then applies to the prepared file, so a big phone clip is
      // shrunk instead of refused.
      let uploadFile = file;
      let displayName = file.name;
      if (isVideoFile(file)) {
        const prepared = await prepareVideoAttachment(file, {
          maxBytes: MAX,
          tooLargeMessage: "Max file size is 20MB",
        });
        if (prepared.ok === false) return { error: prepared.error };
        uploadFile = prepared.file;
        if (prepared.compressed) displayName = prepared.file.name;
      } else if (file.size > MAX) {
        return { error: "Max file size is 20MB" };
      }

      const isVideo = isVideoFile(uploadFile);
      const { ext, contentType } = isVideo
        ? videoStorageMeta(uploadFile)
        : {
            ext: uploadFile.name.split(".").pop() || "bin",
            contentType: uploadFile.type,
          };
      const path = `${currentUserId}/${conversationId}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.${ext}`;

      const { error: upErr } = await supabase.storage
        .from("chat-attachments")
        .upload(path, uploadFile, { contentType, upsert: false });
      if (upErr) return { error: friendlySpamError(upErr, "Upload failed") };

      const isImage = uploadFile.type.startsWith("image/");
      const preview = isVideo
        ? "🎥 Video message"
        : isImage
        ? "📷 Photo"
        : `📎 ${file.name}`;

      const { data, error } = await supabase
        .from("messages")
        .insert({
          conversation_id: conversationId,
          sender_id: currentUserId,
          recipient_id: otherUserId,
          // Store the storage path; we generate signed URLs on read so the
          // bucket can stay private.
          attachment_url: path,
          attachment_name: displayName,
          attachment_type: contentType,
          attachment_size: uploadFile.size,
        })
        .select("*")
        .single();
      if (error || !data) return { error: friendlySpamError(error, "Failed to send") };

      seenIds.current.add(data.id);
      setMessages((prev) => [...prev, data as ChatMessage]);

      await supabase
        .from("conversations")
        .update({ last_message: preview, last_message_at: new Date().toISOString() })
        .eq("id", conversationId);

      return { error: null };
    },
    [conversationId, currentUserId, otherUserId]
  );

  return { messages, loading, loadError, hasOlder, loadingOlder, loadOlder, retryLoad: () => setReloadTick((n) => n + 1), blocked, sendText, sendAttachment, refreshBlockStatus: checkBlocked };
}

export function formatChatTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatRelativeShort(iso: string) {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d`;
  return d.toLocaleDateString();
}