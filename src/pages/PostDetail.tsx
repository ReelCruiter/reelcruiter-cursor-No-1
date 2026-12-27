import Layout from "@/components/Layout";
import { useAuth } from "@/lib/authCache";
import type { VideoPost } from "@/lib/models";
import { formatJobTypeLabels, fetchPostByIdResult, dbRowToVideoPost, isEmployerPost } from "@/lib/posts";
import { isUuidLike } from "@/lib/routeAliases";
import { useParams, Link, useNavigate, useLocation } from "react-router-dom";
import { Heart, MessageCircle, Bookmark, MapPin, Briefcase, Clock, Send, ArrowLeft, Play, Share2, Trash2, MoreHorizontal, ThumbsUp, Smile, Image as ImageIcon, ChevronDown, Users, Settings2, UserRound } from "lucide-react";
import CurrencyIcon from "@/components/CurrencyIcon";
import { resolvePayCurrencyCode } from "@/lib/currencies";
import { useEffect, useRef, useState } from "react";
import UserAvatar from "@/components/UserAvatar";
import SecureVideo from "@/components/SecureVideo";
import { joinLocation, titleCaseName } from "@/lib/avatarDisplay";
import { useSavedJobs } from "@/lib/savedJobs";
import { addComment, deleteComment, fetchComments, fetchLikeStats, toggleCommentLike, toggleLike, type PostComment } from "@/lib/interactions";
import { applyToPost, reapplyToPost, withdrawApplication, fetchApplicantCount, formatApplicantCount, manageJobApplicationsPath, jobListingStatus } from "@/lib/applications";
import { declineInviteForJob, fetchViewerInviteForJob, inviteBannerText } from "@/lib/jobInvites";
import { displayPay } from "@/lib/jobPay";
import { useAppliedJobsStore } from "@/lib/appliedJobsStore";
import { candidateApplyState } from "@/lib/appliedJobs";
import { supabase } from "@/integrations/supabase/client";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { formatRelativeTime as fmtRelative, formatRelativeTimeShort } from "@/lib/time";
import PostActionsMenu from "@/components/PostActionsMenu";
import { isRealThumbnail } from "@/lib/videoPoster";
import { useSignedPosterUrl } from "@/lib/videoUrl";
import { sharePost } from "@/lib/sharePost";
import { maskContactDetails } from "@/lib/maskContactDetails";
import { useProfileStore } from "@/lib/profileStore";
import { useUserMode } from "@/lib/userMode";
import {
  afterDestinationSettles,
  modeSwitchToast,
  modeSwitchToastOptions,
  shouldAutoSwitchToSeekerForJob,
} from "@/lib/modeSwitch";
import { resolvePostDetailView } from "@/lib/postDetailView";
import { useAccountDisplay } from "@/lib/useAccountDisplay";
import { isJobListingPost, postBadge, postCardCtas, postCardText, postKindOf } from "@/lib/feedCards";
import ConfirmActionDialog from "@/components/ConfirmActionDialog";
import {
  applyConfirmation,
  reapplyConfirmation,
  withdrawConfirmation,
  type ConfirmableAction,
} from "@/lib/confirmActions";

const formatRelativeTime = (iso: string): string => {
  return formatRelativeTimeShort(iso);
};

const PostDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { mode: activeMode, switchMode } = useUserMode();
  const loadProfileFromDb = useProfileStore((s) => s.loadProfileFromDb);
  const loadPostsFromDb = useProfileStore((s) => s.loadPostsFromDb);
  const posts = useProfileStore((s) => s.posts);
  const cachedPost = posts.find((p) => p.id === id);
  // Fetched post is keyed by id so navigating post to post can
  // never render the previous post, and fetchSettledFor records
  // which id's fetch finished: "Post not found" is only honest
  // after that (see lib/postDetailView).
  const [fetched, setFetched] = useState<{ id: string; post: VideoPost } | null>(null);
  const [fetchSettledFor, setFetchSettledFor] = useState<string | null>(null);
  const [fetchFailedFor, setFetchFailedFor] = useState<string | null>(null);
  const [postReloadKey, setPostReloadKey] = useState(0);
  const post = cachedPost ?? (fetched?.id === id ? fetched.post : null);

  const { savedIds, toggleSave, userId } = useSavedJobs();
  const { userId: currentUserId } = useAuth();
  const isJobListing = post ? isJobListingPost(post) : false;
  const isOwnPost = !!currentUserId && !!post && post.userId === currentUserId;
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  // Step 3.1: Applied state from the shared store (same as feed cards).
  // Step 3.3b: status-aware — rejected shows "Not selected · Apply again".
  const applicationStatus = useAppliedJobsStore((s) => (id ? s.statusByPostId[id] ?? null : null));
  const applyState = candidateApplyState(applicationStatus);
  const applied = applyState.kind === "active";
  // Step 3.4: expired jobs show an Expired state and can't be applied to.
  const isExpired = !!post && isJobListing && jobListingStatus(post) === "expired";
  const payLabel = post ? displayPay(post) : "";
  const setStatus = useAppliedJobsStore((s) => s.setStatus);
  const hydrateApplied = useAppliedJobsStore((s) => s.hydrate);
  const [applicantCount, setApplicantCount] = useState<number | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [comment, setComment] = useState("");
  const [comments, setComments] = useState<PostComment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // The comment composer always shows the signed-in account:
  // company name and logo in hiring mode, personal name and
  // avatar otherwise. (A local full_name fetch showed the
  // wrong initials for employers.)
  const { displayName: myName, displayAvatar: myAvatar } = useAccountDisplay();
  // Step 1.2: posters are private-bucket files — sign them like the video.
  const signedPoster = useSignedPosterUrl(
    isRealThumbnail(post?.thumbnail) ? post?.thumbnail : undefined
  );
  const [composerOpen, setComposerOpen] = useState(false);
  const [sort, setSort] = useState<"top" | "newest">("newest");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);
  const saved = id ? savedIds.has(id) : false;
  // Invite to apply: a pending invite for this job shows a
  // banner with a Decline button. Applying works as usual and
  // flips the invite to applied by trigger.
  const [hasPendingInvite, setHasPendingInvite] = useState(false);
  // Any invite for this job (sent, applied or declined) ties
  // the viewer to it as a candidate, including links from
  // emails sent before ?mode= existed.
  const [hasInviteRelationship, setHasInviteRelationship] = useState(false);
  const [decliningInvite, setDecliningInvite] = useState(false);
  // The banner names the person and their company ("Abbas
  // from reelcruiter.com invited you..."), so resolve both
  // names from the job author's profile.
  const [inviterNames, setInviterNames] = useState<{
    person: string | null;
    company: string | null;
  }>({ person: null, company: null });
  useEffect(() => {
    if (!hasPendingInvite || !post?.userId) return;
    let cancelled = false;
    void supabase
      .from("public_profiles")
      .select("full_name, company_name")
      .eq("user_id", post.userId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setInviterNames({
          person: titleCaseName(data?.full_name) || null,
          company: data?.company_name?.trim() || null,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [hasPendingInvite, post?.userId]);
  useEffect(() => {
    if (!id || !currentUserId || isOwnPost) {
      setHasPendingInvite(false);
      setHasInviteRelationship(false);
      return;
    }
    let cancelled = false;
    void fetchViewerInviteForJob(id).then((invite) => {
      if (cancelled) return;
      setHasInviteRelationship(!!invite);
      setHasPendingInvite(invite?.status === "sent");
    });
    return () => {
      cancelled = true;
    };
  }, [id, currentUserId, isOwnPost, applied]);

  // Mode safety (Muhammad, 2026-12-20): a viewer tied to this
  // job as a candidate (any invite, or an active application)
  // belongs on the job-seeker side of this page, so the invite
  // banner and Apply work in seeker context even when the
  // employer side was used last. This also covers links from
  // emails sent before ?mode= existed. The job owner never
  // switches, and plain Feed browsing to an unrelated job
  // never switches either.
  const switchToSeekerSide = async (deferToast = false): Promise<boolean> => {
    const { error } = await switchMode("job_seeker");
    if (error) {
      toast.error(error);
      return false;
    }
    // Link landings defer the pop-up until the page settles
    // so it cannot expire during loading; the Apply guard is
    // a direct user action and keeps immediate feedback.
    const showToast = () =>
      toast.success(modeSwitchToast("job_seeker"), modeSwitchToastOptions());
    if (deferToast) afterDestinationSettles(showToast);
    else showToast();
    await Promise.all([loadProfileFromDb(), loadPostsFromDb()]);
    return true;
  };
  const autoSwitchedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!id || autoSwitchedForRef.current === id) return;
    if (
      shouldAutoSwitchToSeekerForJob({
        hasInviteRelationship,
        hasActiveApplication: applied,
        isOwnPost,
        activeMode,
      })
    ) {
      autoSwitchedForRef.current = id;
      void switchToSeekerSide(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, hasInviteRelationship, applied, isOwnPost, activeMode]);
  const handleDeclineInvite = async () => {
    if (!id || decliningInvite) return;
    setDecliningInvite(true);
    const result = await declineInviteForJob(id);
    setDecliningInvite(false);
    if (!result.ok) {
      toast.error("Could not decline the invite. Please try again.");
      return;
    }
    setHasPendingInvite(false);
    toast.success("Invite declined.");
  };

  // Load this post only when it is not already in the feed
  // cache. The fetch settles for this id either way (found or
  // not) so the page can tell "still loading" from "missing";
  // during a mode-switch landing the cache is replaced, and
  // the skeleton covers that gap instead of a not-found flash.
  useEffect(() => {
    if (!id) return;
    if (cachedPost) {
      setFetchSettledFor(id);
      return;
    }
    let cancelled = false;
    (async () => {
      setFetchFailedFor(null);
      // A malformed id can never match a post: honest missing,
      // no uuid-column query with junk.
      if (!isUuidLike(id)) {
        setFetchSettledFor(id);
        return;
      }
      // Transient failures retry twice; only a clean empty
      // result may call the post missing (2026-12-26).
      let row = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const result = await fetchPostByIdResult(id);
        if (cancelled) return;
        if (!result.error) {
          row = result.row;
          break;
        }
        if (attempt === 2) {
          setFetchFailedFor(id);
          setFetchSettledFor(id);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        if (cancelled) return;
      }
      if (!row) {
        setFetchSettledFor(id);
        return;
      }
      const { data: prof } = await supabase
        .from("public_profiles")
        .select("user_id, full_name, avatar_url, role, company_name, company_logo_url, active_mode")
        .eq("user_id", row.user_id)
        .maybeSingle();
      if (cancelled) return;
      setFetched({ id, post: dbRowToVideoPost(row, prof) });
      setFetchSettledFor(id);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, cachedPost, postReloadKey]);

  // Hydrate likes + comments from DB
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const [stats, list, appCount] = await Promise.all([
        fetchLikeStats(id),
        fetchComments(id),
        fetchApplicantCount(id),
      ]);
      void hydrateApplied(currentUserId ?? null);
      if (cancelled) return;
      setLiked(stats.likedByMe);
      setLikeCount(stats.count);
      setComments(list);
      setApplicantCount(appCount);
    })();
    return () => { cancelled = true; };
  }, [id]);

  // Realtime: keep applicant count in sync when applications are added/withdrawn.
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`applicants-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "job_applications", filter: `post_id=eq.${id}` },
        async () => {
          const next = await fetchApplicantCount(id);
          setApplicantCount(next);
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id]);

  // Step 3.3: Apply/Withdraw ask first (same as feed cards). The tap
  // runs the guards, then opens the confirmation; only confirming
  // runs the optimistic flow below. Cancelling changes nothing.
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmableAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const handleApply = async () => {
    if (!id || !post) return;
    if (isOwnPost && isJobListing) {
      navigate(manageJobApplicationsPath(id));
      return;
    }
    if (!currentUserId) {
      toast.error("Sign in to apply");
      navigate("/signin", {
        state: { from: `${location.pathname}${location.search}` },
      });
      return;
    }
    if (isExpired && applyState.action !== "withdraw") {
      toast.error("This job ended. You cannot apply.");
      return;
    }
    // Final guard: never run the apply flow from a hiring-mode
    // UI state. Switch to the job-seeker side first, then
    // continue with the normal confirmation.
    if (activeMode === "hiring") {
      const switched = await switchToSeekerSide();
      if (!switched) return;
    }
    setPendingConfirm(applyState.action);
  };

  const runConfirmedApplyAction = async () => {
    if (!id || !pendingConfirm || confirmBusy) return;
    setConfirmBusy(true);
    const reconcileCount = async () => {
      // The displayed count always comes from the database, so
      // seeker and employer views can never drift apart.
      setApplicantCount(await fetchApplicantCount(id));
    };
    try {
      if (pendingConfirm === "withdraw") {
        const previousStatus = applicationStatus;
        setStatus(id, "withdrawn");
        setApplicantCount((c) => (c === null ? c : Math.max(0, c - 1)));
        const res = await withdrawApplication(id);
        if (!res.ok) {
          setStatus(id, previousStatus);
          toast.error("Could not withdraw");
        } else {
          toast.success("Application withdrawn");
        }
        await reconcileCount();
        return;
      }
      if (pendingConfirm === "reapply") {
        // Reapplying after a withdrawal raises the applicant
        // count again (withdrawn rows are excluded); after a
        // rejection the count is unchanged. reconcileCount
        // reads the real number either way.
        const previousStatus = applicationStatus;
        setStatus(id, "new");
        const res = await reapplyToPost(id);
        if (!res.ok) {
          setStatus(id, previousStatus);
          toast.error(res.error || "Could not apply again");
        } else {
          toast.success("Application sent again");
        }
        await reconcileCount();
        return;
      }
      setStatus(id, "new");
      setApplicantCount((c) => (c === null ? c : c + 1));
      const res = await applyToPost(id);
      if (!res.ok) {
        setStatus(id, null);
        toast.error(res.error || "Could not apply");
      } else {
        toast.success("Application sent");
      }
      await reconcileCount();
    } finally {
      setConfirmBusy(false);
      setPendingConfirm(null);
    }
  };

  const handleToggleLike = async () => {
    if (!id) return;
    if (!currentUserId) {
      toast.error("Sign in to like posts");
      navigate("/signin");
      return;
    }
    // Optimistic
    const next = !liked;
    setLiked(next);
    setLikeCount((c) => c + (next ? 1 : -1));
    const res = await toggleLike(id);
    if (res.error) {
      // revert
      setLiked(!next);
      setLikeCount((c) => c + (next ? -1 : 1));
      toast.error("Could not update like");
    }
  };

  const handleToggleSave = async () => {
    if (!id) return;
    if (!userId) {
      toast.error("Sign in to save jobs");
      navigate("/signin");
      return;
    }
    const res = await toggleSave(id);
    if (res.error && res.error !== "not-signed-in") toast.error("Could not update saved jobs");
    else if (!res.error) toast.success(res.saved ? "Job saved" : "Removed from saved");
  };

  const handleSubmitComment = async () => {
    if (!id) return;
    const text = comment.trim();
    if (!text) return;
    if (!currentUserId) {
      toast.error("Sign in to comment");
      navigate("/signin");
      return;
    }
    setSubmitting(true);
    const { comment: created, error } = await addComment(id, text);
    setSubmitting(false);
    if (error || !created) {
      toast.error("Could not post comment");
      return;
    }
    setComments((prev) => [created, ...prev]);
    setComment("");
    setComposerOpen(false);
  };

  const handleDeleteComment = async (commentId: string) => {
    const prev = comments;
    setComments((c) => c.filter((x) => x.id !== commentId));
    const { error } = await deleteComment(commentId);
    if (error) {
      setComments(prev);
      toast.error("Could not delete comment");
    }
  };

  const handleToggleCommentLike = async (commentId: string) => {
    if (!currentUserId) {
      toast.error("Sign in to like comments");
      navigate("/signin");
      return;
    }
    const target = comments.find((c) => c.id === commentId);
    if (!target) return;
    const next = !target.likedByMe;
    setComments((cs) =>
      cs.map((c) =>
        c.id === commentId
          ? { ...c, likedByMe: next, likeCount: c.likeCount + (next ? 1 : -1) }
          : c
      )
    );
    const res = await toggleCommentLike(commentId);
    if (res.error) {
      // revert
      setComments((cs) =>
        cs.map((c) =>
          c.id === commentId
            ? { ...c, likedByMe: !next, likeCount: c.likeCount + (next ? -1 : 1) }
            : c
        )
      );
      toast.error("Could not update like");
    }
  };

  const handleSubmitReply = async (parentId: string) => {
    if (!id) return;
    const text = replyText.trim();
    if (!text) return;
    if (!currentUserId) {
      toast.error("Sign in to reply");
      navigate("/signin");
      return;
    }
    setReplySubmitting(true);
    const { comment: created, error } = await addComment(id, text, parentId);
    setReplySubmitting(false);
    if (error || !created) {
      toast.error("Could not post reply");
      return;
    }
    setComments((prev) => [created, ...prev]);
    setReplyText("");
    setReplyTo(null);
  };

  const handleShare = async () => {
    if (!id || !post) return;
    await sharePost(post);
  };

  const detailView = resolvePostDetailView({
    hasPost: !!post,
    fetchSettledForId: fetchSettledFor,
    fetchFailedForId: fetchFailedFor,
    id,
  });
  if (detailView === "loading") {
    return (
      <Layout>
        <div className="container py-6 max-w-2xl" aria-busy="true">
          <span className="sr-only">Loading post</span>
          <div className="h-10 w-20 rounded-full bg-muted animate-pulse mb-4" />
          <div className="aspect-[4/5] sm:aspect-video rounded-3xl bg-muted animate-pulse" />
          <div className="mt-5 space-y-3">
            <div className="h-6 w-2/3 rounded bg-muted animate-pulse" />
            <div className="h-4 w-1/3 rounded bg-muted animate-pulse" />
            <div className="h-4 w-full rounded bg-muted animate-pulse" />
            <div className="h-4 w-5/6 rounded bg-muted animate-pulse" />
          </div>
        </div>
      </Layout>
    );
  }
  if (!post && detailView === "error") {
    return (
      <Layout>
        <div className="container py-20 min-h-[60dvh] flex flex-col items-center justify-center text-center">
          <p className="text-lg text-muted-foreground">Couldn&apos;t load this post</p>
          <p className="text-sm text-muted-foreground mt-2">Check your connection and try again.</p>
          <button
            onClick={() => {
              setFetchFailedFor(null);
              setFetchSettledFor(null);
              setPostReloadKey((key) => key + 1);
            }}
            className="mt-4 text-primary hover:underline text-sm"
          >
            Try again
          </button>
          <button onClick={() => navigate("/feed", { replace: true })} className="mt-2 text-muted-foreground hover:underline text-sm">
            Back to Feed
          </button>
        </div>
      </Layout>
    );
  }
  if (!post) {
    return (
      <Layout>
        <div className="container py-20 min-h-[60dvh] flex flex-col items-center justify-center text-center">
          <p className="text-lg text-muted-foreground">Post not found</p>
          <p className="text-sm text-muted-foreground mt-2">This post may have been removed.</p>
          <button onClick={() => navigate("/feed", { replace: true })} className="mt-4 text-primary hover:underline text-sm">
            Back to Feed
          </button>
        </div>
      </Layout>
    );
  }

  const badge = postBadge(postKindOf(post));
  const cardText = postCardText(post);
  const ctas = postCardCtas(post, {
    isOwnPost,
    isExpired,
    applyAction: applyState.action,
    applyLabel: applyState.buttonLabel,
  });

  return (
    <Layout>
      <div className="container py-6 max-w-2xl">
        {/* Back button */}
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 h-10 text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        {/* Single unified card: author → video → details */}
        <article className="bg-card rounded-2xl card-shadow overflow-hidden">
          {/* Author header */}
          <header className="flex items-center gap-3 p-4 sm:p-5 border-b border-border">
            <Link to={`/user/${post.userId}`} className="flex-shrink-0">
              <UserAvatar
                src={post.userAvatar}
                name={post.userName}
                className="w-12 h-12 rounded-full ring-1 ring-border hover:ring-2 hover:ring-primary transition-all"
              />
            </Link>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Link
                  to={`/user/${post.userId}`}
                  title={post.userName}
                  className="font-heading font-bold text-card-foreground hover:text-primary transition-colors truncate min-w-0 max-w-full"
                >
                  {post.userName}
                </Link>
                <span
                  className="text-[10px] tracking-wide px-2 py-0.5 rounded-full font-bold"
                  style={{ backgroundColor: badge.backgroundColor, color: badge.color }}
                >
                  {badge.label}
                </span>
                {post.userId === currentUserId && (
                  <span className="text-[10px] tracking-wide bg-primary/10 text-primary px-2 py-0.5 rounded-full font-bold">
                    YOUR POST
                  </span>
                )}
              </div>
              {isEmployerPost(post) && post.userTitle && (
                <p className="text-xs text-muted-foreground mt-0.5">{post.userTitle}</p>
              )}
              <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                {post.createdAtIso ? fmtRelative(post.createdAtIso) : (post.daysAgo === 0 ? "just now" : `${post.daysAgo} days ago`)}
              </p>
            </div>
            <PostActionsMenu post={post} isOwner={isOwnPost} />
          </header>

          {/* Video Player */}
          <div className="relative aspect-video bg-black">
            {post.videoUrl ? (
              <SecureVideo
                src={post.videoUrl}
                poster={signedPoster}
                streamDirectly
                controls={videoReady}
                playsInline
                preload="metadata"
                onCanPlay={() => setVideoReady(true)}
                onLoadedMetadata={() => setVideoReady(true)}
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <div className="w-full h-full bg-muted flex items-center justify-center">
                <Play className="w-12 h-12 text-muted-foreground" />
              </div>
            )}
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6 space-y-5">
            {/* Job title */}
            <h1 className="text-xl sm:text-2xl font-heading font-bold text-card-foreground leading-tight">
              {cardText.title}
            </h1>

            {/* Meta */}
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
            {joinLocation(post.location.city, post.location.country) && (
            <span className="flex items-center gap-1.5">
              <MapPin className="w-4 h-4" />
              <span className="flex flex-col leading-tight">
                <span>{joinLocation(post.location.city, post.location.country)}</span>
                {isJobListing && post.fullAddress && (
                  <span className="text-xs text-muted-foreground/80">{post.fullAddress}</span>
                )}
              </span>
            </span>
            )}
            {isJobListing && (
              <span className="flex items-center gap-1.5">
                <Briefcase className="w-4 h-4" />
                {formatJobTypeLabels(post.jobType)}
              </span>
            )}
            {isJobListing && payLabel && (
              <span className="flex items-center gap-1.5">
                <CurrencyIcon currency={resolvePayCurrencyCode(post)} className="w-4 h-4" />
                {payLabel}
              </span>
            )}
            {isExpired && (
              <span className="flex items-center gap-1.5 font-semibold text-destructive">
                <Clock className="w-4 h-4" />
                Expired
              </span>
            )}
          </div>

          {/* Description */}
          {cardText.description && (
            <p className="text-card-foreground leading-relaxed whitespace-pre-line">
              {cardText.description}
            </p>
          )}

          {/* Actions — wrap to multiple rows on narrow screens so Apply Now is never cut off */}
          <div className="pt-4 border-t border-border space-y-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button
                onClick={handleToggleLike}
                className={`flex items-center gap-1.5 text-sm font-medium transition-colors ${
                  liked ? "text-destructive" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Heart className={`w-5 h-5 ${liked ? "fill-current" : ""}`} />
                {likeCount}
              </button>
              <button
                onClick={() => {
                  const el = document.getElementById("comments-section");
                  el?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <MessageCircle className="w-5 h-5" />
                {comments.length}
              </button>
              {isJobListing && (
                <button
                  onClick={handleToggleSave}
                  className={`flex items-center gap-1.5 text-sm font-medium transition-colors ${
                    saved ? "text-primary" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Bookmark className={`w-5 h-5 ${saved ? "fill-current" : ""}`} />
                  Save
                </button>
              )}
              <button
                onClick={handleShare}
                className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <Share2 className="w-5 h-5" />
                Share
              </button>
            </div>

            {isJobListing && (
              <div className="space-y-2">
                {hasPendingInvite && !isOwnPost && !applied && (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5">
                    <p className="flex-1 min-w-[12rem] text-sm font-medium text-foreground">
                      {inviteBannerText(inviterNames.person, inviterNames.company)}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleDeclineInvite()}
                      disabled={decliningInvite}
                      className="text-sm font-medium px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted transition-colors disabled:opacity-60"
                    >
                      {decliningInvite ? "Declining..." : "Decline"}
                    </button>
                  </div>
                )}
                <div
                  className="flex items-center gap-1.5 text-sm text-muted-foreground"
                  aria-live="polite"
                >
                  <Users className="w-4 h-4" />
                  <span className="font-medium text-foreground">
                    {applicantCount === null ? "Loading applicants…" : formatApplicantCount(applicantCount)}
                  </span>
                </div>
                {isExpired && !isOwnPost && (
                  <p className="text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2">
                    This job ended. You cannot apply..
                  </p>
                )}
                {isExpired && isOwnPost && (
                  <p className="text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2">
                    This job ended. Add 30 days in My Jobs to take applications again.
                  </p>
                )}
                {isExpired && !isOwnPost && applyState.action !== "withdraw" ? (
                  <button
                    type="button"
                    disabled
                    aria-label="This job has expired"
                    className="w-full flex items-center justify-center gap-1.5 text-sm font-semibold px-4 py-2.5 rounded-lg bg-muted text-muted-foreground cursor-not-allowed"
                  >
                    <Clock className="w-4 h-4" />
                    Expired
                  </button>
                ) : (
                <button
                type="button"
                onClick={handleApply}
                aria-label={
                  isOwnPost
                    ? "Manage Job"
                    : applyState.kind === "rejected"
                    ? `Not selected. Apply again to ${post?.jobTitle || "this job"}`
                    : applyState.kind === "withdrawn"
                    ? `You withdrew. Apply again to ${post?.jobTitle || "this job"}`
                    : applyState.buttonLabel
                }
                className={`w-full flex items-center justify-center gap-1.5 text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors ${
                  isOwnPost
                    ? "bg-primary text-primary-foreground hover:opacity-90"
                    : applyState.kind === "rejected"
                    ? "bg-destructive/10 text-destructive border border-destructive/30 hover:bg-destructive/15"
                    : applied
                    ? "bg-accent/20 text-accent border border-accent/30"
                    : // Step 3.1: orange action button, same as feed cards.
                      "bg-accent text-accent-foreground hover:opacity-90"
                }`}
                >
                  {isOwnPost ? <Settings2 className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                  {isOwnPost ? "Manage Job" : applyState.buttonLabel}
                </button>
                )}
              </div>
            )}
            {!isJobListing && (
              <div className="flex gap-2">
                {ctas.map((cta) => (
                  <button
                    key={cta.kind}
                    type="button"
                    onClick={() =>
                      navigate(cta.kind === "message" ? `/messages?to=${post.userId}&toMode=${["hiring","workplace"].includes(postKindOf(post)) ? "hiring" : "job_seeker"}` : `/user/${post.userId}`)
                    }
                    className={`flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors ${
                      cta.kind === "message"
                        ? "bg-muted text-foreground hover:bg-muted/70"
                        : "bg-primary text-primary-foreground hover:opacity-90"
                    }`}
                  >
                    {cta.kind === "message" ? (
                      <MessageCircle className="w-4 h-4" />
                    ) : (
                      <UserRound className="w-4 h-4" />
                    )}
                    {cta.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Comments section — LinkedIn style */}
          <section id="comments-section" className="pt-4 mt-2 border-t border-border">
            {/* Composer */}
            {currentUserId ? (
              <div className="flex gap-2 items-start">
                <UserAvatar src={myAvatar} name={myName} className="w-10 h-10 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div
                    className={`rounded-3xl border border-border bg-card transition-all ${
                      composerOpen ? "ring-1 ring-foreground/20" : "hover:bg-muted/40"
                    }`}
                  >
                    {!composerOpen ? (
                      <button
                        type="button"
                        onClick={() => setComposerOpen(true)}
                        className="w-full text-left px-4 py-2.5 text-sm text-muted-foreground font-medium"
                      >
                        Add a comment…
                      </button>
                    ) : (
                      <div className="px-4 pt-3 pb-2">
                        <textarea
                          value={comment}
                          autoFocus
                          onChange={(e) => setComment(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              handleSubmitComment();
                            }
                          }}
                          rows={1}
                          placeholder="Add a comment…"
                          className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none resize-none min-h-[24px] max-h-40 leading-6"
                          style={{ height: "auto" }}
                          onInput={(e) => {
                            const t = e.currentTarget;
                            t.style.height = "auto";
                            t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
                          }}
                        />
                        <div className="flex items-center justify-between pt-2 border-t border-border/60 mt-2">
                          <div className="flex items-center gap-1 text-muted-foreground">
                            <button
                              type="button"
                              aria-label="Add emoji"
                              className="p-2 rounded-full hover:bg-muted transition-colors"
                            >
                              <Smile className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              aria-label="Add image"
                              className="p-2 rounded-full hover:bg-muted transition-colors"
                            >
                              <ImageIcon className="w-4 h-4" />
                            </button>
                            <span className={`ml-1 text-[11px] ${comment.length > 480 ? "text-destructive" : "text-muted-foreground"}`}>
                              {comment.length}/500
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setComment("");
                                setComposerOpen(false);
                              }}
                              className="text-xs font-semibold text-muted-foreground hover:bg-muted px-3 py-1.5 rounded-full transition-colors"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={handleSubmitComment}
                              disabled={submitting || !comment.trim() || comment.length > 500}
                              className="text-xs font-bold bg-primary text-primary-foreground px-4 py-1.5 rounded-full hover:opacity-90 transition-opacity disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed"
                            >
                              {submitting ? "Posting…" : "Comment"}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 p-4 bg-muted/40 border border-border rounded-2xl">
                <p className="text-sm text-muted-foreground">Sign in to join the conversation.</p>
                <button
                  onClick={() => navigate("/signin")}
                  className="text-xs font-bold bg-primary text-primary-foreground px-4 py-2 rounded-full hover:opacity-90 transition-opacity"
                >
                  Sign in
                </button>
              </div>
            )}

            {/* Sort bar */}
            {comments.length > 0 && (
              <div className="flex items-center justify-end mt-4 mb-1">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors">
                      Most {sort === "top" ? "relevant" : "recent"}
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setSort("top")}>Most relevant</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setSort("newest")}>Most recent</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}

            {/* List */}
            {comments.length === 0 ? (
              <div className="text-center py-8 mt-2">
                <p className="text-sm text-muted-foreground">
                  No comments yet. Be the first to comment.
                </p>
              </div>
            ) : (
              (() => {
                const topLevel = comments.filter((c) => !c.parentId);
                const repliesByParent: Record<string, PostComment[]> = {};
                comments
                  .filter((c) => c.parentId)
                  .forEach((c) => {
                    const pid = c.parentId as string;
                    (repliesByParent[pid] = repliesByParent[pid] || []).push(c);
                  });
                Object.keys(repliesByParent).forEach((k) => {
                  repliesByParent[k].sort(
                    (a, b) =>
                      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
                  );
                });
                const sorted = [...topLevel].sort((a, b) =>
                  sort === "newest"
                    ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                    : 0
                );

                const renderComment = (c: PostComment, isReply = false) => {
                  const isMine = currentUserId === c.userId;
                  const isAuthor = c.userId === post.userId;
                  // Step 4.3: contact details in public comments are
                  // masked for everyone except the comment author, who
                  // sees their own text as written. When masking hides
                  // something, a short neutral note points people to
                  // direct messages instead.
                  const visibleContent = isMine
                    ? c.content
                    : maskContactDetails(c.content);
                  const contactDetailsHidden = visibleContent !== c.content;
                  const replies = repliesByParent[c.id] || [];
                  return (
                    <li key={c.id} className="flex gap-2 py-2 group">
                      <Link to={`/user/${c.userId}`} className="flex-shrink-0">
                        <UserAvatar
                          src={c.userAvatar}
                          name={c.userName}
                          className={isReply ? "w-8 h-8" : "w-10 h-10"}
                        />
                      </Link>
                      <div className="flex-1 min-w-0">
                        <div className="rounded-lg bg-muted/60 px-3 py-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Link
                                  to={`/user/${c.userId}`}
                                  className="text-sm font-bold text-foreground hover:text-primary truncate transition-colors"
                                >
                                  {c.userName}
                                </Link>
                                <span
                                  className="text-[11px] text-muted-foreground"
                                  title={new Date(c.createdAt).toLocaleString()}
                                >
                                  • {formatRelativeTimeShort(c.createdAt)}
                                </span>
                                {isAuthor && (
                                  <span className="text-[10px] font-semibold text-muted-foreground">
                                    • Author
                                  </span>
                                )}
                                {isMine && (
                                  <span className="text-[10px] font-semibold text-muted-foreground">
                                    • You
                                  </span>
                                )}
                              </div>
                            </div>
                            {isMine && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    aria-label="Comment options"
                                    className="text-muted-foreground hover:text-foreground p-1 -mr-1 -mt-1 rounded-full hover:bg-background/60 transition-colors"
                                  >
                                    <MoreHorizontal className="w-4 h-4" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onSelect={() => handleDeleteComment(c.id)}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Trash2 className="w-4 h-4 mr-2" /> Delete
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                          <p className="mt-1.5 text-sm text-foreground whitespace-pre-line break-words leading-relaxed">
                            {visibleContent}
                          </p>
                          {contactDetailsHidden && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Contact details are hidden here. Send them a direct message to
                              share your details.
                            </p>
                          )}
                        </div>
                        {/* Action row */}
                        <div className="flex items-center gap-1 px-2 mt-1 text-muted-foreground">
                          <button
                            type="button"
                            onClick={() => handleToggleCommentLike(c.id)}
                            className={`text-xs font-semibold px-2 py-1 rounded-md transition-colors inline-flex items-center gap-1 hover:bg-muted ${
                              c.likedByMe ? "text-primary" : "hover:text-foreground"
                            }`}
                          >
                            <ThumbsUp
                              className={`w-3.5 h-3.5 ${c.likedByMe ? "fill-current" : ""}`}
                            />
                            Like{c.likeCount > 0 ? ` · ${c.likeCount}` : ""}
                          </button>
                          {!isReply && (
                            <>
                              <span aria-hidden className="text-muted-foreground/60">·</span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!currentUserId) {
                                    toast.error("Sign in to reply");
                                    navigate("/signin");
                                    return;
                                  }
                                  setReplyTo((cur) => (cur === c.id ? null : c.id));
                                  setReplyText("");
                                }}
                                className="text-xs font-semibold hover:text-foreground hover:bg-muted px-2 py-1 rounded-md transition-colors"
                              >
                                Reply
                              </button>
                            </>
                          )}
                        </div>

                        {/* Reply composer */}
                        {!isReply && replyTo === c.id && currentUserId && (
                          <div className="flex gap-2 mt-2">
                            <UserAvatar
                              src={myAvatar}
                              name={myName}
                              className="w-8 h-8 flex-shrink-0"
                            />
                            <div className="flex-1 min-w-0 rounded-2xl border border-border bg-card px-3 pt-2 pb-1.5 ring-1 ring-foreground/10">
                              <textarea
                                value={replyText}
                                autoFocus
                                onChange={(e) => setReplyText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                                    e.preventDefault();
                                    handleSubmitReply(c.id);
                                  }
                                  if (e.key === "Escape") {
                                    setReplyTo(null);
                                    setReplyText("");
                                  }
                                }}
                                rows={1}
                                placeholder={`Reply to ${c.userName}…`}
                                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none resize-none min-h-[24px] max-h-32 leading-6"
                                onInput={(e) => {
                                  const t = e.currentTarget;
                                  t.style.height = "auto";
                                  t.style.height = `${Math.min(t.scrollHeight, 128)}px`;
                                }}
                              />
                              <div className="flex items-center justify-end gap-1 pt-1 mt-1 border-t border-border/60">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyTo(null);
                                    setReplyText("");
                                  }}
                                  className="text-xs font-semibold text-muted-foreground hover:bg-muted px-3 py-1.5 rounded-full transition-colors"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSubmitReply(c.id)}
                                  disabled={
                                    replySubmitting ||
                                    !replyText.trim() ||
                                    replyText.length > 500
                                  }
                                  className="text-xs font-bold bg-primary text-primary-foreground px-4 py-1.5 rounded-full hover:opacity-90 transition-opacity disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed"
                                >
                                  {replySubmitting ? "Posting…" : "Reply"}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Replies */}
                        {!isReply && replies.length > 0 && (
                          <ul className="mt-2 space-y-1">
                            {replies.map((r) => renderComment(r, true))}
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                };

                return (
                  <ul className="mt-2">{sorted.map((c) => renderComment(c))}</ul>
                );
              })()
            )}
          </section>
          </div>
        </article>
      </div>

      {/* Step 3.3: Apply/Withdraw confirmation. */}
      <ConfirmActionDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => { if (!open) setPendingConfirm(null); }}
        copy={
          pendingConfirm === "withdraw"
            ? withdrawConfirmation()
            : pendingConfirm === "reapply"
            ? reapplyConfirmation({ jobTitle: post?.jobTitle, companyName: post?.userName, previousStatus: applicationStatus === "withdrawn" ? "withdrawn" : "rejected" })
            : applyConfirmation({ jobTitle: post?.jobTitle, companyName: post?.userName })
        }
        busy={confirmBusy}
        onConfirm={runConfirmedApplyAction}
      />
    </Layout>
  );
};

export default PostDetail;
