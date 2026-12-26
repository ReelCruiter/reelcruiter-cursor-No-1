import { forwardRef, useEffect, useRef, useState } from "react";
import { Lock, RotateCcw, VideoOff } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { seekToFirstFrame, useSecureVideoUrl } from "@/lib/videoUrl";
import { videoAccessState } from "@/lib/videoAccess";
import { classifyMediaErrorCode, mediaErrorCodeOf, nextVideoRetryStage } from "@/lib/videoPlaybackError";

type Props = Omit<React.VideoHTMLAttributes<HTMLVideoElement>, "src"> & {
  src: string;
  /** Optional placeholder shown while the signed/blob URL is loading. */
  fallback?: React.ReactNode;
  /** Stream via signed URL (fast start). Default false uses blob for harder downloads. */
  streamDirectly?: boolean;
  /** Called once when the browser proves it cannot decode this file. */
  onUnsupported?: () => void;
};

/**
 * <video> wrapper that streams the source through a short-lived signed URL
 * fetched as a blob, so the native player has no shareable/downloadable file
 * URL. Adds `controlsList`, `disablePictureInPicture`, and a context-menu
 * blocker as additional deterrents.
 *
 * Step 2.1/2.3 hardening:
 * - A signing or playback failure shows an honest message with a Retry
 *   button instead of a silent black box / endless spinner. One automatic
 *   re-sign is attempted first (covers expired signed URLs). Nothing plays
 *   when signing fails, so Step 1.2's fail-closed behaviour is unchanged.
 * - `playsInline` is on by default (mobile WebViews refuse/black-screen
 *   inline playback without it — the own-profile player lacked it).
 * - A paused video with no poster seeks to its first real frame once
 *   metadata loads, so cards show a frame instead of black.
 *
 * Decode honesty:
 * - MEDIA_ERR_DECODE is NOT retried — re-signing can never fix a codec.
 *   The player shows the poster with "This video can't be played in
 *   this browser".
 * - MEDIA_ERR_SRC_NOT_SUPPORTED (code 4) also fires for expired/wrong
 *   signed URLs, so it gets one automatic re-sign, then the honest
 *   "can't be played right now" + Try again state with poster kept.
 */
const SecureVideo = forwardRef<HTMLVideoElement, Props>(function SecureVideo(
  {
    src,
    fallback,
    streamDirectly = false,
    controlsList,
    onContextMenu,
    onLoadedData,
    onLoadedMetadata,
    onError,
    onUnsupported,
    poster,
    className,
    ...rest
  },
  ref
) {
  const { url, loading, error, accessBlocked, retry, retryAsBlob } = useSecureVideoUrl(src, { streamDirectly });
  const navigate = useNavigate();
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const autoRetriedRef = useRef(0);

  useEffect(() => {
    setPlaybackFailed(false);
    setUnsupported(false);
    autoRetriedRef.current = 0;
  }, [src]);

  const guard = [
    "nodownload",
    "noremoteplayback",
    "noplaybackrate",
    controlsList || "",
  ]
    .filter(Boolean)
    .join(" ");

  const handleRetry = () => {
    setPlaybackFailed(false);
    autoRetriedRef.current = 0;
    retry();
  };

  if (loading) {
    // Reserve the same box the video will occupy (the caller's
    // className carries aspect-video on profile surfaces). The
    // old w-full h-full box collapsed to a thin strip in an
    // auto-height parent and the page jumped when the video
    // arrived (2026-12-20 desktop audit).
    return (
      fallback ?? (
        <div
          className={`bg-black flex items-center justify-center ${className ?? "w-full h-full"}`}
          role="status"
          aria-label="Loading video"
        >
          <div className="w-8 h-8 rounded-full border-2 border-card/40 border-t-card animate-spin" />
        </div>
      )
    );
  }

  if (!url || error || playbackFailed || unsupported) {
    // Fail closed, but never silently: no playable source is exposed here.
    // Step 2.4: signed-out viewers get a sign-in prompt, not a fake error.
    const state = videoAccessState({ accessBlocked, error, playbackFailed, unsupported });
    if (state === "unsupported") {
      // Step 3.2: this browser cannot decode the file. No Try again —
      // retrying cannot fix a codec. Show the poster when we have one.
      return (
        <div
          className={`relative bg-black overflow-hidden ${className ?? "w-full h-full"}`}
          role="status"
        >
          {poster && (
            <img
              src={poster}
              alt=""
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover opacity-60"
              aria-hidden
            />
          )}
          <div className="relative w-full h-full flex flex-col items-center justify-center gap-2 text-center px-4 py-6">
            <VideoOff className="w-6 h-6 text-card/70" aria-hidden />
            <p className="text-xs text-card/80">This video can’t be played in this browser.</p>
          </div>
        </div>
      );
    }
    if (state === "locked") {
      return (
        <div
          className={`bg-black flex flex-col items-center justify-center gap-2 text-center px-4 py-6 ${className ?? "w-full h-full"}`}
          role="status"
        >
          <Lock className="w-6 h-6 text-card/70" aria-hidden />
          <p className="text-xs text-card/80">Sign in to watch this video</p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate("/signin");
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-card bg-card/15 hover:bg-card/25 rounded-full px-3 py-1.5 transition-colors"
          >
            Sign in
          </button>
        </div>
      );
    }
    return (
      <div
        className={`relative bg-black overflow-hidden flex flex-col items-center justify-center gap-2 text-center px-4 py-6 ${className ?? "w-full h-full"}`}
        role="status"
      >
        {poster && (
          <img
            src={poster}
            alt=""
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover opacity-60"
            aria-hidden
          />
        )}
        <VideoOff className="relative w-6 h-6 text-card/70" aria-hidden />
        <p className="relative text-xs text-card/80">This video can’t be played right now.</p>
        <button
          type="button"
          onClick={handleRetry}
          className="relative inline-flex items-center gap-1.5 text-xs font-semibold text-card bg-card/15 hover:bg-card/25 rounded-full px-3 py-1.5 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Try again
        </button>
      </div>
    );
  }

  return (
    <video
      ref={ref}
      src={url}
      poster={poster}
      playsInline
      controlsList={guard}
      disablePictureInPicture
      className={className}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu?.(e);
      }}
      onLoadedMetadata={(e) => {
        if (!poster && !rest.autoPlay) seekToFirstFrame(e.currentTarget);
        onLoadedMetadata?.(e);
      }}
      onLoadedData={(e) => {
        onLoadedData?.(e);
      }}
      onError={(e) => {
        onError?.(e);
        const kind = classifyMediaErrorCode(mediaErrorCodeOf(e.currentTarget));
        if (kind === "unsupported") {
          // Codec failure: re-signing cannot help. Say so honestly and
          // let the parent drop this video from autoplay/play affordances.
          setUnsupported(true);
          onUnsupported?.();
          return;
        }
        if (kind === "ignore") return;
        const stage = nextVideoRetryStage(autoRetriedRef.current);
        autoRetriedRef.current += 1;
        if (stage === "resign") retry();
        else if (stage === "blob") retryAsBlob();
        else setPlaybackFailed(true);
      }}
      {...rest}
    />
  );
});

export default SecureVideo;
