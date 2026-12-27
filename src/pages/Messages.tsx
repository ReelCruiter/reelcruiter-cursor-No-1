import Layout from "@/components/Layout";
import { useState, useRef, useEffect, useMemo } from "react";
import {
  Send, ArrowLeft, Paperclip, Trash2, Loader2, Check, CheckCheck,
  Video as VideoIcon, Smile, MessageSquarePlus, Sparkles,
  Briefcase,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import BlockReportMenu from "@/components/BlockReportMenu";
import UserAvatar from "@/components/UserAvatar";
import ChatAttachment from "@/components/ChatAttachment";
import { motion, AnimatePresence } from "framer-motion";
import {
  useConversations,
  useConversationMessages,
  openConversationWithUser,
  conversationModeForUser,
  fetchConversationInitiators,
  oppositeMode,
  formatChatTime,
  formatRelativeShort,
  type ConversationListItem,
  type ConversationRow,
} from "@/lib/messaging";
import { supabase } from "@/integrations/supabase/client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { useUserMode } from "@/lib/userMode";
import { chatMessageDisplay } from "@/lib/maskContactDetails";
import { initialsForName } from "@/lib/avatarDisplay";
import { resolveAvatarUrl } from "@/lib/avatarImage";
import { chatContactUnlocked } from "@/lib/entitlements";
import { MESSAGES_PANEL_HEIGHT_CLASS, newThreadHintFor } from "@/lib/messagesLayout";
import { unblockUser } from "@/lib/safety";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const QUICK_EMOJIS = [
  "😀", "😂", "😊", "😍", "🥰", "😎", "🙂", "😉",
  "👍", "👏", "🙏", "💪", "🎉", "🔥", "✨", "❤️",
  "💯", "😅", "🤔", "😢", "😮", "🙌", "👋", "💼",
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Filter = "all" | "unread" | "video" | "people";

const isVideoPreview = (s: string | null) => !!s && /^🎥/.test(s);
const isMediaPreview = (s: string | null) => !!s && /^(🎥|📷|📎)/.test(s);

const squarePalette = [
  "from-orange-400 to-rose-400",
  "from-fuchsia-500 to-pink-400",
  "from-purple-500 to-fuchsia-500",
  "from-sky-400 to-indigo-400",
  "from-violet-500 to-purple-500",
  "from-blue-500 to-indigo-500",
  "from-emerald-400 to-teal-500",
  "from-amber-400 to-orange-500",
];
const initialsOf = initialsForName;
const gradientFor = (name?: string | null) => {
  if (!name) return squarePalette[0];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return squarePalette[h % squarePalette.length];
};
const SquareAvatar = ({ src, name, size = 56 }: { src?: string | null; name?: string | null; size?: number }) => (
  <div
    className={`relative flex-shrink-0 rounded-2xl overflow-hidden bg-gradient-to-br ${gradientFor(name)} flex items-center justify-center text-white font-heading font-bold`}
    style={{ width: size, height: size, fontSize: size * 0.34 }}
  >
    {src ? (
      <img
        src={resolveAvatarUrl(src)}
        alt={name ?? "User"}
        loading="lazy"
        className="absolute inset-0 w-full h-full object-cover"
        draggable={false}
        onContextMenu={(e) => e.preventDefault()}
      />
    ) : (
      <span>{initialsOf(name)}</span>
    )}
  </div>
);

const Messages = () => {
  const { mode, switchMode } = useUserMode();
  const isHiring = mode === "hiring";
  const { conversations, loading, currentUserId, hideConversation, refresh } = useConversations(mode);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  // The open conversation lives in the URL (?c=<id>) and is
  // PUSHED, so browser back returns to the conversation list
  // instead of leaving Messages (audit tests 4 and 11).
  const selectedId = searchParams.get("c");
  const openConversation = (id: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("c", id);
    setSearchParams(params);
  };
  const closeConversation = () => navigate(-1);
  const [newMsg, setNewMsg] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [directChat, setDirectChat] = useState<ConversationListItem | null>(null);
  const [wrongMode, setWrongMode] = useState<"hiring" | "job_seeker" | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? directChat,
    [conversations, selectedId, directChat]
  );

  // When opening from a profile link, the thread may exist under a different mode filter.
  useEffect(() => {
    if (!selectedId || !currentUserId) {
      setDirectChat(null);
      setWrongMode(null);
      return;
    }
    if (conversations.some((c) => c.id === selectedId)) {
      setDirectChat(null);
      setWrongMode(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data: conv } = await supabase
        .from("conversations")
        .select("id, user1_id, user2_id, last_message, last_message_at, role_context, user1_mode, user2_mode")
        .eq("id", selectedId)
        .maybeSingle();
      if (!conv || cancelled) return;

      const otherId = conv.user1_id === currentUserId ? conv.user2_id : conv.user1_id;
      const { data: profile } = await supabase
        .from("public_profiles")
        .select("full_name, avatar_url, company_name, company_logo_url, active_mode")
        .eq("user_id", otherId)
        .maybeSingle();
      if (cancelled) return;

      const initiators =
        !conv.user1_mode && !conv.user2_mode
          ? await fetchConversationInitiators([conv.id])
          : new Map<string, string>();
      if (cancelled) return;
      const myMode =
        conversationModeForUser(conv as ConversationRow, currentUserId, initiators.get(conv.id) ?? null) ??
        (mode ?? "job_seeker");
      const otherMode =
        conversationModeForUser(conv as ConversationRow, otherId, initiators.get(conv.id) ?? null) ??
        oppositeMode(myMode);
      if (myMode !== (mode ?? "job_seeker")) {
        setWrongMode(myMode);
        setDirectChat(null);
        return;
      }
      setWrongMode(null);
      const hiringSide = otherMode === "hiring";
      setDirectChat({
        id: conv.id,
        otherUserId: otherId,
        otherUserName: hiringSide
          ? profile?.company_name || profile?.full_name || "User"
          : profile?.full_name || "User",
        otherUserAvatar: hiringSide
          ? profile?.company_logo_url || profile?.avatar_url || null
          : profile?.avatar_url || null,
        otherUserIsHiring: hiringSide,
        lastMessage: conv.last_message,
        lastMessageAt: conv.last_message_at,
        unreadCount: 0,
        role_context: conv.role_context as "hiring" | "job_seeker",
        myMode,
        otherMode,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId, conversations, currentUserId, mode]);

  const { messages, loading: msgLoading, loadError: msgLoadError, hasOlder, loadingOlder, loadOlder, retryLoad, blocked, sendText, sendAttachment, refreshBlockStatus } = useConversationMessages(
    wrongMode ? null : selectedId,
    currentUserId,
    selected?.otherUserId ?? null,
    selected?.myMode ?? mode
  );

  const filtered = useMemo(() => {
    let list = conversations;
    if (filter === "unread") list = list.filter((c) => c.unreadCount > 0);
    if (filter === "video") list = list.filter((c) => isVideoPreview(c.lastMessage));
    if (filter === "people") list = list.filter((c) => !isMediaPreview(c.lastMessage));
    return list;
  }, [conversations, filter]);

  const totalUnread = useMemo(
    () => conversations.reduce((n, c) => n + (c.unreadCount > 0 ? 1 : 0), 0),
    [conversations]
  );

  // Cold deep link straight into a conversation (/messages?c=):
  // seed the list entry underneath so back returns to the list
  // instead of leaving the app.
  const seededDeepLink = useRef(false);
  useEffect(() => {
    if (seededDeepLink.current) return;
    seededDeepLink.current = true;
    const c = searchParams.get("c");
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (!c || idx > 0) return;
    setSearchParams(new URLSearchParams(), { replace: true });
    requestAnimationFrame(() => {
      const next = new URLSearchParams();
      next.set("c", c);
      setSearchParams(next);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open conversation from ?to=<userId>
  useEffect(() => {
    const to = searchParams.get("to");
    if (!to || !currentUserId) return;
    (async () => {
      if (!UUID_RE.test(to)) {
        toast.error("This is a demo profile and can't be messaged. Try a real user.");
        searchParams.delete("to");
        setSearchParams(searchParams, { replace: true });
        return;
      }
      const toModeParam = searchParams.get("toMode");
      const otherMode =
        toModeParam === "hiring" || toModeParam === "job_seeker"
          ? toModeParam
          : oppositeMode(mode ?? "job_seeker");
      const { id, error } = await openConversationWithUser(
        currentUserId,
        to,
        mode ?? "job_seeker",
        otherMode,
      );
      if (error) toast.error(error);
      const params = new URLSearchParams(searchParams);
      params.delete("to");
      params.delete("toMode");
      setSearchParams(params, { replace: true });
      if (id) {
        refresh();
        // Push the conversation above the list entry so back
        // returns to the list, exactly like tapping a thread.
        requestAnimationFrame(() => {
          const next = new URLSearchParams();
          next.set("c", id);
          setSearchParams(next);
        });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentUserId]);

  const lastMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    // Only follow new messages at the end. Loading older
    // messages must not pull the reader back to the bottom.
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lastMessageId, selectedId]);

  const handleSend = async () => {
    if (!newMsg.trim() || !selected || sending) return;
    if (blocked !== "none") {
      toast.error("You cannot send messages here.");
      return;
    }
    setSending(true);
    const text = newMsg;
    setNewMsg("");
    const { error } = await sendText(text);
    setSending(false);
    if (error) {
      toast.error(error);
      setNewMsg(text);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selected) return;
    if (blocked !== "none") {
      toast.error("You cannot send messages here.");
      return;
    }
    setUploading(true);
    const { error } = await sendAttachment(file);
    setUploading(false);
    if (error) toast.error(error);
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    const { error } = await hideConversation(confirmDelete);
    if (error) toast.error(error);
    else {
      toast.success("Chat deleted");
      if (selectedId === confirmDelete) navigate("/messages", { replace: true });
    }
    setConfirmDelete(null);
  };

  const handleUnblock = async () => {
    if (!selected) return;
    const { ok, error } = await unblockUser(selected.otherUserId);
    if (!ok) {
      toast.error(error || "Could not unblock user");
      return;
    }
    toast.success(`${selected.otherUserName} unblocked`);
    refreshBlockStatus();
  };

  const blockedBanner =
    blocked === "you-blocked"
      ? "You blocked this user. Unblock to send messages again."
      : blocked === "blocked-you"
      ? "You cannot message this person."
      : null;

  // Group messages by day
  const groupedMessages = useMemo(() => {
    const groups: Array<{ label: string; items: typeof messages }> = [];
    const fmt = (iso: string) => {
      const d = new Date(iso);
      const today = new Date();
      const yest = new Date();
      yest.setDate(today.getDate() - 1);
      const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
      if (sameDay(d, today)) return "Today";
      if (sameDay(d, yest)) return "Yesterday";
      return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
    };
    messages.forEach((m) => {
      const label = fmt(m.created_at);
      const last = groups[groups.length - 1];
      if (!last || last.label !== label) groups.push({ label, items: [m] });
      else last.items.push(m);
    });
    return groups;
  }, [messages]);

  const insertEmoji = (emoji: string) => {
    setNewMsg((prev) => prev + emoji);
    setEmojiOpen(false);
  };

  const emptyInboxHint = isHiring
    ? "Message candidates from their profile to start a conversation."
    : "Tap Message on a job or profile to start chatting.";

  const newThreadHint = newThreadHintFor(selected?.otherUserIsHiring);

  return (
    <Layout>
      <div className="container py-4 sm:py-8 max-w-6xl">
        <div className={`bg-card/60 backdrop-blur-sm rounded-3xl card-shadow overflow-hidden flex ${MESSAGES_PANEL_HEIGHT_CLASS} border border-border/50`}>
          {/* Conversation List */}
          <div
            className={`flex-shrink-0 flex-col bg-background/30 border-border/60 ${
              selectedId
                ? "hidden sm:flex sm:w-[340px] lg:w-[400px] border-r"
                : "flex w-full flex-1"
            }`}
          >
            {/* Header */}
            <div className="px-5 pt-6 pb-3 bg-background">
              <div className="flex items-center justify-between">
                <h1 className="text-[34px] leading-none font-heading font-extrabold tracking-tight">
                  Messages
                </h1>
              </div>

              <div className="flex gap-1.5 mt-3 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1 snap-x scroll-px-1">
                {([
                  { id: "all", label: "All" },
                  { id: "unread", label: `Unread${totalUnread ? ` · ${totalUnread}` : ""}` },
                  { id: "video", label: "Video" },
                  { id: "people", label: isHiring ? "Candidates" : "Recruiters" },
                ] as Array<{ id: Filter; label: string }>).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFilter(f.id)}
                    className={`shrink-0 snap-start px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all ${
                      filter === f.id
                        ? "bg-foreground text-background shadow-sm"
                        : "bg-muted/50 text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
                <span aria-hidden className="flex-shrink-0 w-3" />
              </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden pb-3 bg-background">
              {loading ? (
                <div className="space-y-2 px-4 pt-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-4 py-3 animate-pulse">
                      <div className="w-14 h-14 rounded-2xl bg-muted flex-shrink-0" />
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="h-3 w-1/2 rounded bg-muted" />
                        <div className="h-2.5 w-3/4 rounded bg-muted/70" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filtered.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-primary/15 to-accent/15 flex items-center justify-center mb-4">
                    <Sparkles className="w-7 h-7 text-primary" />
                  </div>
                  <p className="text-sm font-semibold text-foreground mb-1">
                    {filter !== "all" ? "No matches" : "No messages yet"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {filter !== "all"
                      ? "Try a different filter."
                      : emptyInboxHint}
                  </p>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {filtered.map((conv, idx) => {
                    const isVid = isVideoPreview(conv.lastMessage);
                    const active = selectedId === conv.id;
                    const recentlyActive =
                      Date.now() - new Date(conv.lastMessageAt).getTime() < 5 * 60 * 1000;
                    const activeLabel = (() => {
                      const diff = (Date.now() - new Date(conv.lastMessageAt).getTime()) / 1000;
                      if (diff < 60) return "Active now";
                      if (diff < 3600) return `Last message ${Math.floor(diff / 60)} min ago`;
                      if (diff < 86400) return `Last message ${Math.floor(diff / 3600)} hours ago`;
                      if (diff < 86400 * 7) return `Last message ${Math.floor(diff / 86400)} days ago`;
                      return `Last active on ${new Date(conv.lastMessageAt).toLocaleDateString()}`;
                    })();
                    const preview = conv.lastMessage || "Say hi 👋";
                    return (
                      <motion.button
                        key={conv.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: -20 }}
                        transition={{ delay: Math.min(idx * 0.02, 0.2), duration: 0.2 }}
                        whileTap={{ scale: 0.985 }}
                        onClick={() => openConversation(conv.id)}
                        className={`w-full px-5 py-3.5 flex items-start gap-4 text-left border-b border-border/60 transition-colors ${
                          active ? "bg-muted/60" : "hover:bg-muted/40"
                        }`}
                      >
                        <SquareAvatar
                          src={conv.otherUserAvatar}
                          name={conv.otherUserName}
                          size={56}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="conversation-name font-heading font-extrabold text-[15px] leading-tight text-foreground" title={conv.otherUserName}>
                              {conv.otherUserName}
                            </span>
                            <span className="flex items-center gap-1 flex-shrink-0 text-[12px] font-medium text-muted-foreground pt-0.5">
                              <CheckCheck
                                className={`w-4 h-4 ${conv.unreadCount === 0 ? "text-primary" : "text-muted-foreground/60"}`}
                                strokeWidth={2.25}
                              />
                              <span>{formatRelativeShort(conv.lastMessageAt)}</span>
                            </span>
                          </div>
                          <p className="text-[12px] text-muted-foreground mt-0.5 truncate">
                            {activeLabel}
                          </p>
                          <p
                            className={`text-[14px] mt-1 line-clamp-2 flex items-start gap-1.5 ${
                              conv.unreadCount > 0 ? "text-foreground font-semibold" : "text-foreground/85"
                            }`}
                          >
                            {isVid && <VideoIcon className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />}
                            <span className="truncate">{preview}</span>
                            {conv.unreadCount > 0 && (
                              <span className="ml-auto flex-shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center">
                                {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                              </span>
                            )}
                          </p>
                        </div>
                      </motion.button>
                    );
                  })}
                </AnimatePresence>
              )}
            </div>
          </div>

          {/* Chat Area — only visible once a conversation is selected */}
          <div className={`flex-1 flex-col min-w-0 relative ${selectedId ? "flex" : "hidden"}`}>
            {wrongMode ? (
              <div className="my-auto flex flex-col items-center text-center px-6 py-16">
                <p className="text-base font-heading font-bold mb-2">
                  This chat is on your {wrongMode === "hiring" ? "employer" : "job seeker"} side
                </p>
                <p className="text-sm text-muted-foreground max-w-sm mb-5">
                  Employer messages and job seeker messages are separate. Switch side to open this chat.
                </p>
                <Button
                  type="button"
                  onClick={async () => {
                    const { error } = await switchMode(wrongMode);
                    if (error) toast.error(error);
                  }}
                >
                  Switch to {wrongMode === "hiring" ? "employer" : "job seeker"} side
                </Button>
              </div>
            ) : selected ? (
              <>
                {/* Sticky chat header */}
                <div className="px-3 sm:px-5 py-3 border-b border-border/60 flex items-center gap-1 sm:gap-2 bg-card/80 backdrop-blur-md sticky top-0 z-10">
                  <button
                    onClick={closeConversation}
                    className="sm:hidden w-10 h-10 flex items-center justify-center shrink-0 text-muted-foreground hover:text-foreground rounded-full hover:bg-muted"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <Link
                    to={`/user/${selected.otherUserId}`}
                    className="flex items-center gap-3 flex-1 min-w-0 group"
                  >
                    <div className="relative">
                      <UserAvatar
                        src={selected.otherUserAvatar}
                        name={selected.otherUserName}
                        className="w-10 h-10 ring-2 ring-background group-hover:ring-primary/40 transition-all"
                      />
                      {Date.now() - new Date(selected.lastMessageAt).getTime() < 5 * 60 * 1000 && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-green-500 ring-2 ring-card" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p
                        className="font-heading font-bold text-sm text-card-foreground group-hover:text-primary transition-colors truncate"
                        title={selected.otherUserName}
                      >
                        {selected.otherUserName}
                      </p>
                      <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <span className={`inline-block w-1.5 h-1.5 rounded-full ${
                          Date.now() - new Date(selected.lastMessageAt).getTime() < 5 * 60 * 1000
                            ? "bg-green-500"
                            : "bg-muted-foreground/50"
                        }`} />
                        {Date.now() - new Date(selected.lastMessageAt).getTime() < 5 * 60 * 1000
                          ? "Active now"
                          : `Last message ${formatRelativeShort(selected.lastMessageAt)} ago`}
                      </p>
                    </div>
                  </Link>
                  <button
                    onClick={() => setConfirmDelete(selected.id)}
                    className="w-10 h-10 flex items-center justify-center shrink-0 rounded-full text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                    title="Delete chat"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <BlockReportMenu
                    targetUserId={selected.otherUserId}
                    targetUserName={selected.otherUserName}
                  />
                </div>

                {/* Messages */}
                <div className="flex flex-col flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-4 space-y-4 bg-gradient-to-b from-background/40 via-background/20 to-background/40">
                  {hasOlder && !msgLoading && (
                    <div className="flex justify-center">
                      <Button type="button" size="sm" variant="outline" disabled={loadingOlder} onClick={() => void loadOlder()}>
                        {loadingOlder ? "Loading..." : "Load older messages"}
                      </Button>
                    </div>
                  )}
                  {msgLoadError && messages.length === 0 ? (
                    <div className="my-auto text-center py-6 space-y-3">
                      <p className="text-sm text-muted-foreground">Messages could not load. Check your connection.</p>
                      <Button type="button" size="sm" onClick={retryLoad}>Try again</Button>
                    </div>
                  ) : msgLoading ? (
                    <div className="space-y-3">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className={`flex ${i % 2 ? "justify-end" : "justify-start"}`}>
                          <div className={`h-10 rounded-2xl bg-muted animate-pulse ${i % 2 ? "w-40" : "w-56"}`} />
                        </div>
                      ))}
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="my-auto flex flex-col items-center text-center py-6">
                      <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-primary/20 via-accent/15 to-primary/10 flex items-center justify-center mb-4 shadow-lg">
                        <MessageSquarePlus className="w-9 h-9 text-primary" />
                      </div>
                      <p className="text-base font-heading font-bold mb-1">Start the conversation</p>
                      <p className="text-xs text-muted-foreground max-w-xs">
                        {newThreadHint}
                      </p>
                    </div>
                  ) : (
                    groupedMessages.map((group) => (
                      <div key={group.label} className="space-y-2">
                        <div className="flex justify-center my-2">
                          <span className="text-[10px] font-semibold text-muted-foreground bg-muted/60 backdrop-blur-sm px-3 py-1 rounded-full tracking-wider uppercase">
                            {group.label}
                          </span>
                        </div>
                        {group.items.map((msg, i) => {
                          const isMe = msg.sender_id === currentUserId;
                          const prev = group.items[i - 1];
                          const next = group.items[i + 1];
                          const isFirstOfBurst = !prev || prev.sender_id !== msg.sender_id;
                          const isLastOfBurst = !next || next.sender_id !== msg.sender_id;
                          const hasMedia = !!msg.attachment_url;
                          const isVid = msg.attachment_type?.startsWith("video/");
                          const mediaOnly = hasMedia && isVid && !msg.content;
                          // Step 4.3: while the paywall is off,
                          // chatContactUnlocked() is true and every
                          // message renders exactly as written. The
                          // masking and unlock notice below only
                          // become reachable when the flag turns on.
                          const display = chatMessageDisplay(msg.content ?? "", {
                            viewerIsEmployer: isHiring,
                            isOwnMessage: isMe,
                            contactUnlocked: chatContactUnlocked(),
                          });
                          return (
                            <motion.div
                              key={msg.id}
                              initial={{ opacity: 0, y: 6, scale: 0.98 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              transition={{ duration: 0.18 }}
                              className={`flex items-end gap-2 ${isMe ? "justify-end" : "justify-start"}`}
                            >
                              {!isMe && (
                                <div className={`flex-shrink-0 transition-opacity ${isLastOfBurst ? "opacity-100" : "opacity-0"}`}>
                                  <UserAvatar
                                    src={selected.otherUserAvatar}
                                    name={selected.otherUserName}
                                    className="w-7 h-7"
                                  />
                                </div>
                              )}
                              <div
                                className={`max-w-[78%] sm:max-w-[65%] text-sm break-words ${
                                  mediaOnly
                                    ? ""
                                    : isMe
                                    ? `px-3.5 py-2.5 shadow-sm bg-gradient-to-br from-primary to-primary/90 text-primary-foreground rounded-3xl ${isLastOfBurst ? "rounded-br-md" : ""} ${!isFirstOfBurst ? "rounded-tr-md" : ""}`
                                    : `px-3.5 py-2.5 shadow-sm bg-card text-foreground border border-border/60 rounded-3xl ${isLastOfBurst ? "rounded-bl-md" : ""} ${!isFirstOfBurst ? "rounded-tl-md" : ""}`
                                } ${msg.pending ? "opacity-70" : ""}`}
                              >
                                {msg.attachment_url && (
                                  <ChatAttachment
                                    url={msg.attachment_url}
                                    name={msg.attachment_name}
                                    type={msg.attachment_type}
                                    size={msg.attachment_size}
                                    isMe={isMe}
                                  />
                                )}
                                {msg.content && <p className="whitespace-pre-wrap leading-relaxed">{display.text}</p>}
                                {display.showUnlockNotice && (
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    Pay to unlock this chat to see contact details.
                                  </p>
                                )}
                                <span
                                  className={`text-[10px] mt-1 flex items-center gap-1 ${
                                    mediaOnly
                                      ? "text-muted-foreground justify-end pr-1"
                                      : isMe
                                      ? "text-primary-foreground/70 justify-end"
                                      : "text-muted-foreground"
                                  }`}
                                >
                                  {formatChatTime(msg.created_at)}
                                  {isMe &&
                                    (msg.pending ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : msg.read ? (
                                      <CheckCheck className={`w-3 h-3 ${mediaOnly ? "text-primary" : "text-sky-300"}`} />
                                    ) : (
                                      <Check className="w-3 h-3" />
                                    ))}
                                </span>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Floating composer */}
                <div className="p-3 sm:p-4 border-t border-border/60 bg-card/80 backdrop-blur-md">
                  {blockedBanner ? (
                    <div className="text-center py-2 space-y-2">
                      <p className="text-xs text-muted-foreground">{blockedBanner}</p>
                      {blocked === "you-blocked" && (
                        <Button size="sm" variant="outline" onClick={handleUnblock}>
                          Unblock user
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-end gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,video/*,application/pdf,.doc,.docx,.txt"
                        onChange={handleFile}
                        className="hidden"
                      />
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading}
                        className="w-11 h-11 flex-shrink-0 bg-muted text-muted-foreground rounded-full flex items-center justify-center hover:text-primary hover:bg-primary/10 transition-all disabled:opacity-50 active:scale-95"
                        title="Attach file or video"
                      >
                        {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                      </button>
                      <div className="flex-1 min-w-0 relative flex items-center bg-muted/70 rounded-full">
                        <input
                          value={newMsg}
                          onChange={(e) => setNewMsg(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), handleSend())}
                          placeholder="Write a message…"
                          className="flex-1 min-w-0 bg-transparent rounded-full pl-5 pr-10 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                        />
                        <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="absolute right-2 w-8 h-8 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10 flex items-center justify-center transition-colors"
                              aria-label="Add emoji"
                            >
                              <Smile className="w-4 h-4" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent side="top" align="end" className="w-[17rem] p-2">
                            <div className="grid grid-cols-8 gap-0.5">
                              {QUICK_EMOJIS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => insertEmoji(emoji)}
                                  className="text-xl leading-none p-2 rounded-lg hover:bg-muted transition-colors"
                                  aria-label={`Insert ${emoji}`}
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          </PopoverContent>
                        </Popover>
                      </div>
                      <motion.button
                        whileTap={{ scale: 0.9 }}
                        onClick={handleSend}
                        disabled={sending || !newMsg.trim()}
                        className="w-11 h-11 flex-shrink-0 rounded-full flex items-center justify-center disabled:opacity-40 shadow-lg transition-all bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-primary/30 disabled:shadow-none"
                        title="Send message"
                      >
                        {sending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </motion.button>
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              It will leave your list. The other person will still see it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Layout>
  );
};

export default Messages;
