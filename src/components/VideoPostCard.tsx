import { Heart, MessageCircle, Play, Pause, Bookmark, MapPin, Briefcase, Clock, Send, Volume2, VolumeX, Share2, Settings2, UserRound } from "lucide-react";
import CurrencyIcon from "@/components/CurrencyIcon";
import { resolvePayCurrencyCode } from "@/lib/currencies";
import { formatLocationLabel, joinLocation } from "@/lib/avatarDisplay";
import type { VideoPost } from "@/lib/models";
import { formatJobTypeLabels } from "@/lib/posts";
import { useProfileStore } from "@/lib/profileStore";
import { useSavedJobs } from "@/lib/savedJobs";
import { useRef, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import UserAvatar from "@/components/UserAvatar";
import SecureVideo from "@/components/SecureVideo";
import { toggleLike } from "@/lib/interactions";
import type { PostStats } from "@/lib/feedData";
import { applyToPost, reapplyToPost, withdrawApplication, manageJobApplicationsPath } from "@/lib/applications";
import { useAppliedJobsStore } from "@/lib/appliedJobsStore";
import { candidateApplyState } from "@/lib/appliedJobs";
import { displayPay } from "@/lib/jobPay";
import { jobListingStatus } from "@/lib/applications";
import { postKindOf, postBadge, isJobListingPost, postCardCtas, postCardText } from "@/lib/feedCards";
import { useAuth } from "@/lib/authCache";
import { useUserMode } from "@/lib/userMode";
import { modeSwitchToast, modeSwitchToastOptions } from "@/lib/modeSwitch";
import { formatRelativeTime } from "@/lib/time";
import { toast } from "sonner";
import PostActionsMenu from "@/components/PostActionsMenu";
import { isRealThumbnail } from "@/lib/videoPoster";
import { useSignedPosterUrl } from "@/lib/videoUrl";
import {
  AUTOPLAY_VISIBILITY_THRESHOLD,
  isCandidateEligible,
  isReadyToAttemptPlay,
  readAutoplayEnvironment,
  selectActiveVideo,
  tapPlayAction,
} from "@/lib/feedAutoplay";
import ConfirmActionDialog from "@/components/ConfirmActionDialog";
import {
  applyConfirmation,
  reapplyConfirmation,
  withdrawConfirmation,
  type ConfirmableAction,
} from "@/lib/confirmActions";
import { classifyPlayRejection } from "@/lib/videoPlaybackError";
import { sharePost } from "@/lib/sharePost";
import {
  UNMOUNT_VIEWPORTS,
  distanceToViewportPx,
  registerVideoWindow,
  reportVideoDistance,
  requestVideoMount,
} from "@/lib/videoWindowing";

// Step 2.4: single-video autoplay coordinator.
// Every mounted feed card reports its visibility ratio; the coordinator
// plays only the most visible card at/above 60% (muted), pauses the rest,
// honours tap-to-pause / tap-to-play overrides, and never autoplays when
// reduced-motion or data-saver is on. Signed-out cards have no playable
// element (Step 1.2 fail-closed), so they can never be started here.
interface FeedVideoEntry {
  el: HTMLVideoElement | null;
  ratio: number;
  ready: boolean;
  /** Step 3.2: browser proved it cannot decode this file — never autoplay. */
  unplayable: boolean;
  onUnsupported?: () => void;
}
const feedVideos = new Map<string, FeedVideoEntry>();
const userPausedIds = new Set<string>();
let userPlayId: string | null = null;
let unmutedId: string | null = null;

function safePlay(v: HTMLVideoElement, entry?: FeedVideoEntry) {
  v.playsInline = true;
  const p = v.play();
  if (p && typeof p.catch === "function") {
    p.catch((err) => {
      // Step 3.2: a NotSupportedError rejection means this browser can
      // never decode the file — mark it unplayable so the coordinator
      // stops counting it as playing and the card shows the honest
      // unsupported state instead of a play button that does nothing.
      if (entry && classifyPlayRejection(err) === "unsupported") {
        entry.unplayable = true;
        entry.onUnsupported?.();
        recomputeFeedAutoplay();
      }
      /* otherwise: autoplay blocked — user can tap to play */
    });
  }
}
function safePause(v: HTMLVideoElement | null) {
  if (v && !v.paused) {
    try { v.pause(); } catch { /* noop */ }
  }
}

function recomputeFeedAutoplay() {
  if (typeof document !== "undefined" && document.hidden) {
    feedVideos.forEach((e) => safePause(e.el));
    return;
  }
  const candidates = [...feedVideos.entries()]
    .filter(([id, e]) =>
      isCandidateEligible({
        hasElement: !!e.el,
        ready: e.ready,
        unplayable: e.unplayable,
        isUserPlay: id === userPlayId,
      })
    )
    .map(([id, e]) => ({ id, ratio: e.ratio }));
  const activeId = selectActiveVideo({
    candidates,
    env: readAutoplayEnvironment(),
    userPlayId,
    userPausedIds,
  });
  feedVideos.forEach((e, id) => {
    if (!e.el) return;
    if (id === activeId) {
      // Only one audible video: everything else stays muted (and paused).
      e.el.muted = id !== unmutedId;
      if (e.el.paused) safePlay(e.el, e);
    } else {
      safePause(e.el);
    }
  });
}

let visibilityListenerInstalled = false;
function ensureVisibilityListener() {
  if (visibilityListenerInstalled || typeof document === "undefined") return;
  visibilityListenerInstalled = true;
  document.addEventListener("visibilitychange", recomputeFeedAutoplay);
}

interface VideoPostCardProps {
  post: VideoPost;
  /**
   * Batched like/comment stats from the list page. The card
   * never fires its own stats queries on mount; list pages
   * fetch stats for the whole page in two queries.
   */
  stats?: PostStats;
  /** Batched signed poster URL from the list page, when signed. */
  signedPoster?: string;
}

const VideoPostCard = ({ post, stats, signedPoster: signedPosterProp }: VideoPostCardProps) => {
  // Step 1.2: posters are private-bucket files — sign them like the video.
  // List pages sign posters in one batch and pass the result in;
  // the single-sign hook only runs when no batch result exists.
  const fallbackPoster = useSignedPosterUrl(
    signedPosterProp === undefined && isRealThumbnail(post.thumbnail)
      ? post.thumbnail
      : undefined
  );
  const signedPoster = signedPosterProp ?? fallbackPoster;
  const [shouldMountVideo, setShouldMountVideo] = useState(false);
  // Nearing the 60% autoplay line: only then does the mounted video
  // load its metadata; before that it sits at preload="none".
  const [nearPlay, setNearPlay] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [videoUnsupported, setVideoUnsupported] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [liked, setLiked] = useState(stats?.likedByMe ?? false);
  const [likeCount, setLikeCount] = useState(stats?.likes ?? 0);
  const commentCount = stats?.comments ?? 0;
  // Once the viewer toggles the like, local optimistic state wins
  // over later prop refreshes for this card.
  const likeTouchedRef = useRef(false);
  const { userId: currentUserId } = useAuth();
  const { mode: activeMode, switchMode } = useUserMode();
  const loadProfileFromDb = useProfileStore((s) => s.loadProfileFromDb);
  const loadPostsFromDb = useProfileStore((s) => s.loadPostsFromDb);
  // Step 3.1: Applied state comes from the shared store so every copy of
  // this job (feed, recommended, post page) always agrees.
  // Step 3.3b: status-aware — a rejected application shows
  // "Not selected · Apply again", not "Applied".
  const applicationStatus = useAppliedJobsStore((s) => s.statusByPostId[post.id] ?? null);
  const applyState = candidateApplyState(applicationStatus);
  const applied = applyState.kind === "active";
  const setStatus = useAppliedJobsStore((s) => s.setStatus);
  const hydrateApplied = useAppliedJobsStore((s) => s.hydrate);
  const [muted, setMuted] = useState(true); // start muted for autoplay; user can unmute
  const videoWrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    setVideoReady(false);
    setVideoUnsupported(false);
  }, [post.videoUrl]);
  const isOwnPost = !!currentUserId && post.userId === currentUserId;
  const isJobListing = isJobListingPost(post);
  // Step 3.4: expired jobs stay visible on profiles/saved lists with a
  // clear Expired state instead of an Apply button.
  const listingStatus = isJobListing ? jobListingStatus(post) : "active";
  const isExpired = listingStatus === "expired";
  const payLabel = displayPay(post);
  const typeLabel = formatJobTypeLabels(post.jobType);
  const titleHasType =
    typeLabel.length > 0 &&
    post.jobTitle.toLowerCase().includes(typeLabel.toLowerCase());
  const { savedIds, toggleSave, userId } = useSavedJobs();
  const saved = savedIds.has(post.id);

  // Load the shared Applied set once per signed-in user.
  useEffect(() => {
    if (isJobListing) void hydrateApplied(currentUserId ?? null);
  }, [currentUserId, isJobListing, hydrateApplied]);

  // Adopt batched stats when they arrive or refresh, until the
  // viewer toggles the like (then optimistic state wins).
  useEffect(() => {
    likeTouchedRef.current = false;
    setLiked(stats?.likedByMe ?? false);
    setLikeCount(stats?.likes ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id]);
  useEffect(() => {
    if (!stats || likeTouchedRef.current) return;
    setLiked(stats.likedByMe);
    setLikeCount(stats.likes);
  }, [stats]);

  const handleToggleLike = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!currentUserId) {
      toast.error("Sign in to like posts");
      navigate("/signin");
      return;
    }
    likeTouchedRef.current = true;
    const next = !liked;
    setLiked(next);
    setLikeCount((c) => c + (next ? 1 : -1));
    const res = await toggleLike(post.id);
    if (res.error) {
      setLiked(!next);
      setLikeCount((c) => c + (next ? -1 : 1));
      toast.error("Could not update like");
    }
  };

  const handleToggleSave = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!userId) {
      toast.error("Sign in to save jobs");
      navigate("/signin");
      return;
    }
    const res = await toggleSave(post.id);
    if (res.error && res.error !== "not-signed-in") {
      toast.error("Could not update saved jobs");
    } else if (!res.error) {
      toast.success(res.saved ? "Job saved" : "Removed from saved");
    }
  };

  const handleManageJob = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!post.id?.trim()) {
      toast.error("Could not open job manager");
      navigate("/my-jobs");
      return;
    }
    navigate(manageJobApplicationsPath(post.id));
  };

  // Step 3.3: Apply/Withdraw ask first. The tap runs the guards
  // (own post → job manager, signed-out → sign in), then opens the
  // confirmation; only confirming runs the optimistic flow below.
  // Cancelling changes nothing.
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmableAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const handleApply = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    if (isOwnPost && isJobListing) {
      if (!post.id?.trim()) {
        toast.error("Could not open job manager");
        navigate("/my-jobs");
        return;
      }
      navigate(manageJobApplicationsPath(post.id));
      return;
    }
    if (!currentUserId) {
      toast.error("Sign in to apply");
      navigate("/signin", {
        state: { from: `/post/${post.id}` },
      });
      return;
    }
    if (post.userId === currentUserId) {
      toast.error("You can't apply to your own job");
      return;
    }
    // Step 3.4: expired jobs can't be applied to (withdraw stays possible).
    if (isExpired && applyState.action !== "withdraw") {
      toast.error("This job ended. You cannot apply.");
      return;
    }
    // Mode guard: never run the apply flow from a hiring-mode
    // UI state. Switch to the job-seeker side first, then
    // continue with the normal confirmation.
    if (activeMode === "hiring") {
      const { error } = await switchMode("job_seeker");
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(modeSwitchToast("job_seeker"), modeSwitchToastOptions());
      await Promise.all([loadProfileFromDb(), loadPostsFromDb()]);
    }
    setPendingConfirm(applyState.action);
  };

  const runConfirmedApplyAction = async () => {
    if (!pendingConfirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      if (pendingConfirm === "withdraw") {
        const previousStatus = applicationStatus;
        setStatus(post.id, "withdrawn");
        const res = await withdrawApplication(post.id);
        if (!res.ok) {
          setStatus(post.id, previousStatus);
          toast.error("Could not withdraw");
        } else {
          toast.success("Application withdrawn");
        }
        return;
      }
      if (pendingConfirm === "reapply") {
        const previousStatus = applicationStatus;
        setStatus(post.id, "new");
        const res = await reapplyToPost(post.id);
        if (!res.ok) {
          // Reactivation failed: the rejected or withdrawn
          // application is untouched, so restore its status.
          setStatus(post.id, previousStatus);
          toast.error(res.error || "Could not apply again");
        } else {
          toast.success("Application sent again");
        }
        return;
      }
      setStatus(post.id, "new");
      const res = await applyToPost(post.id);
      if (!res.ok) {
        setStatus(post.id, null);
        toast.error(res.error || "Could not apply");
      } else {
        toast.success("Application sent");
      }
    } finally {
      setConfirmBusy(false);
      setPendingConfirm(null);
    }
  };

  // Step 2.4: report visibility to the coordinator. Mount the <video>
  // only near the viewport (poster-first); the coordinator decides the
  // single playing card from all reported ratios.
  // Step 3.1: visibility is measured on the VIDEO element area, not the
  // whole (tall) card, so a fully visible video autoplays even when the
  // card's text below is still off-screen. Two observers: one with a
  // rootMargin only decides mounting; the ratio observer uses the real
  // viewport so ratios are never inflated by the mount margin.
  // Performance PR B: mounting is windowed. The card reports its
  // distance to the viewport; the windowing registry mounts the video
  // only within two viewport heights and caps mounted videos at six,
  // unmounting far cards back to their poster.
  useEffect(() => {
    ensureVisibilityListener();
    const entry: FeedVideoEntry = { el: null, ratio: 0, ready: false, unplayable: false };
    feedVideos.set(post.id, entry);
    const unregisterWindow = registerVideoWindow(post.id, setShouldMountVideo);
    const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;
    const windowObserver = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) {
          reportVideoDistance(post.id, null);
          return;
        }
        const vh = typeof window !== "undefined" ? window.innerHeight : viewportH;
        reportVideoDistance(
          post.id,
          distanceToViewportPx(e.boundingClientRect, { top: 0, bottom: vh }),
        );
      },
      {
        threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
        rootMargin: `${UNMOUNT_VIEWPORTS * viewportH}px 0px`,
      }
    );
    const ratioObserver = new IntersectionObserver(
      ([e]) => {
        entry.ratio = e.isIntersecting ? e.intersectionRatio : 0;
        setNearPlay(entry.ratio >= 0.5);
        // Leaving view clears manual overrides so the card can autoplay
        // again next time it scrolls in.
        if (entry.ratio < AUTOPLAY_VISIBILITY_THRESHOLD) {
          userPausedIds.delete(post.id);
          if (userPlayId === post.id && entry.ratio === 0) userPlayId = null;
          if (unmutedId === post.id && entry.ratio === 0) unmutedId = null;
        }
        recomputeFeedAutoplay();
      },
      { threshold: [0, 0.25, 0.5, 0.6, 0.75, 0.9, 1] }
    );
    if (videoWrapRef.current) {
      windowObserver.observe(videoWrapRef.current);
      ratioObserver.observe(videoWrapRef.current);
    }
    return () => {
      windowObserver.disconnect();
      ratioObserver.disconnect();
      unregisterWindow();
      safePause(entry.el);
      feedVideos.delete(post.id);
      userPausedIds.delete(post.id);
      if (userPlayId === post.id) userPlayId = null;
      if (unmutedId === post.id) unmutedId = null;
      recomputeFeedAutoplay();
    };
  }, [post.id]);

  // Windowing side effects: unmounting resets readiness so the
  // coordinator never treats a poster-only card as playable, and a
  // mounted video only starts loading once it nears the autoplay
  // line (preload="none" until then).
  useEffect(() => {
    if (!shouldMountVideo) {
      setVideoReady(false);
      setIsPlaying(false);
      return;
    }
    if (nearPlay) {
      const v = videoRef.current;
      if (v && v.readyState === 0) {
        try { v.load(); } catch { /* load is best-effort; play() also loads */ }
      }
    }
  }, [shouldMountVideo, nearPlay]);

  // Keep the coordinator's element/ready view in sync with the mounted video.
  useEffect(() => {
    const entry = feedVideos.get(post.id);
    if (!entry) return;
    entry.el = videoRef.current;
    entry.ready = videoReady && !videoUnsupported;
    entry.unplayable = videoUnsupported;
    entry.onUnsupported = () => setVideoUnsupported(true);
    recomputeFeedAutoplay();
  }, [post.id, post.videoUrl, shouldMountVideo, videoReady, videoUnsupported]);

  // Step 3.2b: "ready" means ready to ATTEMPT play. loadedmetadata is
  // enough — with preload="metadata" a browser may never fire
  // loadeddata/canplay until play() is called, so gating on those
  // deadlocked Ali's community video in the feed (black frame, tap did
  // nothing) while its detail page played via native controls.
  // Sync the coordinator entry here too: after a re-sign the <video>
  // remounts and videoReady may already be true, so the effect above
  // would not re-run to refresh entry.el.
  const handleVideoReady = () => {
    const v = videoRef.current;
    if (v && isReadyToAttemptPlay(v.readyState)) {
      setVideoReady(true);
      const entry = feedVideos.get(post.id);
      if (entry) {
        entry.el = v;
        entry.ready = !videoUnsupported;
        entry.unplayable = videoUnsupported;
        entry.onUnsupported = () => setVideoUnsupported(true);
        recomputeFeedAutoplay();
      }
    }
  };

  // Tap toggles play/pause (Step 2.4). Opening the post stays available
  // via the title and the comment action.
  const togglePlayPause = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Performance PR B: the card is showing its poster because the
    // video is windowed out (or beyond the mounted cap). A tap is
    // user intent: mount it ahead of the queue and let the
    // coordinator start it as soon as the element is ready.
    if (!shouldMountVideo && post.videoUrl && !videoUnsupported) {
      requestVideoMount(post.id);
      userPausedIds.delete(post.id);
      userPlayId = post.id;
      return;
    }
    const v = videoRef.current;
    const action = tapPlayAction({
      hasElement: !!v,
      unsupported: videoUnsupported,
      paused: v?.paused ?? true,
      ended: v?.ended ?? false,
    });
    // Step 3.2: an undecodable video can't start — tapping opens the
    // post (where the same honest message shows) instead of doing nothing.
    // Step 3.2b: same when no element exists yet (still signing). But a
    // mounted, paused element ALWAYS gets a play attempt, even before
    // loadeddata — the tap gesture makes play() load what it needs.
    if (action === "open-post" || !v) {
      navigate(`/post/${post.id}`);
      return;
    }
    if (action === "play" || action === "restart") {
      userPausedIds.delete(post.id);
      userPlayId = post.id;
      // Step 3.3: make the tap authoritative. Sync the coordinator
      // entry to the element the user actually tapped and mark it
      // ready, so the recompute below can never immediately re-pause
      // a just-tapped resume because of a stale entry (SecureVideo
      // remounts its <video> on re-sign; entry.el/ready sync via
      // effects and can lag). An ended clip seeks back to 0 first —
      // play() alone does not reliably restart it.
      const entry = feedVideos.get(post.id);
      if (entry) {
        entry.el = v;
        entry.ready = true;
        entry.unplayable = false;
      }
      if (action === "restart") {
        try { v.currentTime = 0; } catch { /* seek best-effort; play() still attempted */ }
      }
      safePlay(v, entry);
      recomputeFeedAutoplay();
    } else {
      userPausedIds.add(post.id);
      if (userPlayId === post.id) userPlayId = null;
      safePause(v);
      recomputeFeedAutoplay();
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;
    const next = !muted;
    setMuted(next);
    if (!next) {
      // Unmuting makes this the one audible (and playing) video.
      unmutedId = post.id;
      userPausedIds.delete(post.id);
      userPlayId = post.id;
    } else if (unmutedId === post.id) {
      unmutedId = null;
    }
    recomputeFeedAutoplay();
  };

  // Step 3.1 (Claude A): exact badge colours, text labels kept.
  const kind = postKindOf(post);
  const badge = postBadge(kind);
  const cardText = postCardText(post);
  const ctas = postCardCtas(post, {
    isOwnPost,
    isExpired,
    applyAction: applyState.action,
    applyLabel: applyState.buttonLabel,
  });

  // Step 3.1: tapping the card (outside the video and any button/link)
  // opens the post. Video taps still toggle play/pause (Step 2.4).
  const openPost = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a, button")) return;
    navigate(`/post/${post.id}`);
  };

  // Unified large video-first card used for ALL post kinds
  // (hiring, open-to-work, community, workplace). The previous mini
  // horizontal layout for hiring posts has been removed so every card
  // shows the full video prominently.
  return (
    <div
      onClick={openPost}
      data-feed-post-id={post.id}
      // Performance PR B: off-screen cards skip layout/paint. The
      // intrinsic size is remembered after first render (auto) for
      // this DOM node only, so a remounted Feed starts from the
      // 620px estimate; back-navigation scroll restoration is
      // anchored on this card's id instead of raw scrollY
      // (feedScrollAnchor.ts).
      className="bg-white dark:bg-card rounded-xl overflow-hidden card-shadow hover:card-shadow-hover transition-shadow duration-300 cursor-pointer [content-visibility:auto] [contain-intrinsic-size:auto_620px]"
    >
      {/* Video thumbnail */}
      <div ref={videoWrapRef} className="relative aspect-video bg-black overflow-hidden group cursor-pointer" onClick={togglePlayPause}>
        {post.videoUrl && shouldMountVideo ? (
          <SecureVideo
            ref={videoRef}
            src={post.videoUrl}
            streamDirectly
            className="w-full h-full object-cover"
            muted={muted}
            playsInline
            loop
            preload={nearPlay ? "metadata" : "none"}
            poster={signedPoster}
            onLoadedMetadata={handleVideoReady}
            onLoadedData={handleVideoReady}
            onCanPlay={handleVideoReady}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            onUnsupported={() => setVideoUnsupported(true)}
          />
        ) : post.videoUrl ? (
          signedPoster ? (
            // Step 2.3: show the real poster frame while the video mounts,
            // instead of a blank pulse block.
            <img src={signedPoster} alt="" loading="lazy" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full bg-muted animate-pulse" aria-hidden />
          )
        ) : (
          <div className="w-full h-full bg-muted flex items-center justify-center">
            <Play className="w-10 h-10 text-muted-foreground" />
          </div>
        )}
        {/* Step 3.2: no play affordance on a video this browser can't decode.
            Step 3.3: the overlay is a real button so the tap always
            reaches the play/pause handler (and is keyboard/screen-reader
            reachable) instead of relying on click pass-through. */}
        {!videoUnsupported && post.videoUrl && (!shouldMountVideo || videoReady || !nearPlay) && (
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? "Pause video" : "Play video"}
            className={`absolute inset-0 bg-foreground/20 flex items-center justify-center transition-opacity ${
              isPlaying ? "opacity-0 group-hover:opacity-100 focus-visible:opacity-100" : "opacity-100"
            }`}
          >
            <span className="w-14 h-14 rounded-full bg-card/90 flex items-center justify-center" aria-hidden>
              {isPlaying ? (
                <Pause className="w-6 h-6 text-primary" />
              ) : (
                <Play className="w-6 h-6 text-primary ml-0.5" />
              )}
            </span>
          </button>
        )}
        {post.videoUrl && videoReady && !videoUnsupported && (
          <button
            onClick={toggleMute}
            aria-label={muted ? "Unmute video" : "Mute video"}
            className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-foreground/60 hover:bg-foreground/80 flex items-center justify-center text-card transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        )}
        {/* Save button — only for hiring posts (job listings) */}
        {isJobListing && (
          <button
            onClick={handleToggleSave}
            aria-label={saved ? "Remove from saved" : "Save job"}
            className="absolute top-2 right-2 w-8 h-8 rounded-full bg-card/80 backdrop-blur-sm flex items-center justify-center hover:bg-card transition-colors"
          >
            <Bookmark className={`w-4 h-4 ${saved ? "fill-primary text-primary" : "text-foreground"}`} />
          </button>
        )}
      </div>

      {/* Content */}
      <div className="p-4 space-y-3">
        {/* User info row */}
        <div className="flex items-start gap-3">
          <Link to={`/user/${post.userId}`}>
            <UserAvatar
              src={post.userAvatar}
              name={post.userName}
              className="w-10 h-10 hover:ring-2 hover:ring-primary transition-all"
            />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Link to={`/user/${post.userId}`} title={post.userName} className="font-heading font-bold text-sm text-card-foreground truncate min-w-0 max-w-full hover:text-primary transition-colors">
                {post.userName}
              </Link>
              <span
                className="text-[10px] tracking-wide px-2 py-0.5 rounded-full font-bold"
                style={{ backgroundColor: badge.backgroundColor, color: badge.color }}
              >
                {badge.label}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{post.userTitle}</p>
          </div>
          <PostActionsMenu post={post} isOwner={isOwnPost} />
        </div>

        {/* Job title — opens the post (video tap now toggles play/pause) */}
        <Link to={`/post/${post.id}`} className="block">
          <h4 className="font-heading font-extrabold text-lg sm:text-xl text-card-foreground leading-tight tracking-tight hover:text-primary transition-colors">
            {cardText.title}
          </h4>
        </Link>

        {/* Meta: location, job type, salary — labels differ for Open-to-Work seekers vs Hiring posts */}
        {kind === "open_to_work" ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {(post.preferredLocation || post.location.city || post.location.country) && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                <span className="font-medium text-card-foreground/80">Preferred:</span>{" "}
                {formatLocationLabel(post.preferredLocation) || joinLocation(post.location.city, post.location.country)}
              </span>
            )}
            {!titleHasType && (
              <span className="flex items-center gap-1">
                <Briefcase className="w-3 h-3" />
                <span className="font-medium text-card-foreground/80">Looking for:</span>{" "}
                {typeLabel}
              </span>
            )}
            {payLabel && (
              <span className="flex items-center gap-1">
                <CurrencyIcon currency={resolvePayCurrencyCode(post)} className="w-3 h-3" />
                <span className="font-medium text-card-foreground/80">Expected:</span>{" "}
                {payLabel}
              </span>
            )}
            {post.immediateStart && (
              <span className="flex items-center gap-1 text-emerald-600 font-medium">
                <Clock className="w-3 h-3" />
                Available immediately
              </span>
            )}
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" />
              <span className="font-medium text-card-foreground/80">Posted:</span>{" "}
              {post.createdAtIso ? formatRelativeTime(post.createdAtIso) : (post.daysAgo === 0 ? "just now" : `${post.daysAgo} days ago`)}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {joinLocation(post.location.city, post.location.country) && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                {joinLocation(post.location.city, post.location.country)}
              </span>
            )}
            {isJobListing && !titleHasType && (
              <span className="flex items-center gap-1">
                <Briefcase className="w-3 h-3" />
                {typeLabel}
              </span>
            )}
            {isJobListing && payLabel && (
              <span className="flex items-center gap-1">
                <CurrencyIcon currency={resolvePayCurrencyCode(post)} className="w-3 h-3" />
                {payLabel}
              </span>
            )}
            {isExpired && (
              <span className="flex items-center gap-1 font-semibold text-destructive">
                <Clock className="w-3 h-3" />
                Expired
              </span>
            )}
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {post.createdAtIso ? formatRelativeTime(post.createdAtIso) : (post.daysAgo === 0 ? "just now" : `${post.daysAgo} days ago`)}
            </span>
          </div>
        )}

        {/* Description */}
        {cardText.description && (
          <p className="text-sm text-card-foreground leading-relaxed line-clamp-2">
            {cardText.description}
          </p>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2 border-t border-border">
          <button
            onClick={handleToggleLike}
            className={`flex items-center gap-1.5 text-sm transition-colors ${
              liked ? "text-destructive" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Heart className={`w-4 h-4 ${liked ? "fill-current" : ""}`} />
            {likeCount}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); navigate(`/post/${post.id}`); }}
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            {commentCount}
          </button>
          {isJobListing && (
            <button
              onClick={handleToggleSave}
              className={`flex items-center gap-1.5 text-sm transition-colors ${
                saved ? "text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Bookmark className={`w-4 h-4 ${saved ? "fill-current" : ""}`} />
              {saved ? "Saved" : "Save"}
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); sharePost(post); }}
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Share post"
          >
            <Share2 className="w-4 h-4" />
            Share
          </button>

          {post.category && (
            <span className="ml-auto text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full max-w-[45%] truncate">
              {post.category}
            </span>
          )}

          {/* Main action: jobs get Apply/Manage/Expired. Workplace,
              community and open-to-work posts are not jobs, so they
              get View profile and Message, never Apply Now. */}
          <div className="basis-full flex gap-2">
            {ctas.map((cta) =>
              cta.kind === "expired" ? (
                <button
                  key={cta.kind}
                  type="button"
                  disabled
                  aria-label="This job has expired"
                  className="flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-lg bg-muted text-muted-foreground cursor-not-allowed"
                >
                  <Clock className="w-3.5 h-3.5" />
                  {cta.label}
                </button>
              ) : (
                <button
                  key={cta.kind}
                  type="button"
                  onClick={(e) => {
                    if (cta.kind === "manage_job") return handleManageJob(e);
                    if (cta.kind === "apply") return handleApply(e);
                    e.stopPropagation();
                    e.preventDefault();
                    navigate(cta.kind === "message" ? `/messages?to=${post.userId}&toMode=${["hiring","workplace"].includes(postKindOf(post)) ? "hiring" : "job_seeker"}` : `/user/${post.userId}`);
                  }}
                  aria-label={
                    cta.kind === "apply" && applyState.kind === "rejected"
                      ? `Not selected. Apply again to ${post.jobTitle || "this job"}`
                      : cta.kind === "apply" && applyState.kind === "withdrawn"
                        ? `You withdrew. Apply again to ${post.jobTitle || "this job"}`
                        : cta.label
                  }
                  className={`flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-lg transition-colors ${
                    cta.kind === "manage_job" || cta.kind === "view_profile"
                      ? "bg-primary text-primary-foreground hover:opacity-90"
                      : cta.kind === "message"
                        ? "bg-muted text-foreground hover:bg-muted/70"
                        : applyState.kind === "rejected"
                          ? "bg-destructive/10 text-destructive border border-destructive/30 hover:bg-destructive/15"
                          : applied
                            ? "bg-accent/20 text-accent border border-accent/30"
                            : "bg-accent text-accent-foreground hover:opacity-90"
                  }`}
                >
                  {cta.kind === "manage_job" ? (
                    <Settings2 className="w-3.5 h-3.5" />
                  ) : cta.kind === "view_profile" ? (
                    <UserRound className="w-3.5 h-3.5" />
                  ) : cta.kind === "message" ? (
                    <MessageCircle className="w-3.5 h-3.5" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {cta.label}
                </button>
              ),
            )}
          </div>
        </div>
      </div>

      {/* Step 3.3: Apply/Withdraw confirmation. */}
      <ConfirmActionDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => { if (!open) setPendingConfirm(null); }}
        copy={
          pendingConfirm === "withdraw"
            ? withdrawConfirmation()
            : pendingConfirm === "reapply"
            ? reapplyConfirmation({ jobTitle: post.jobTitle, companyName: post.userName, previousStatus: applicationStatus === "withdrawn" ? "withdrawn" : "rejected" })
            : applyConfirmation({ jobTitle: post.jobTitle, companyName: post.userName })
        }
        busy={confirmBusy}
        onConfirm={runConfirmedApplyAction}
      />
    </div>
  );
};

export default VideoPostCard;
