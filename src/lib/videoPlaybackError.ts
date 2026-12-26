/**
 * Step 3.2 video-decode honesty: classify media failures so the player
 * can say the right thing.
 *
 * - "unsupported": MEDIA_ERR_DECODE only — the browser fetched the file
 *   but cannot decode it (e.g. an HEVC phone video in a browser without
 *   an HEVC decoder). Re-signing can never fix that; show the poster and
 *   an honest "can't be played in this browser" message.
 * - "retryable": network failures and MEDIA_ERR_SRC_NOT_SUPPORTED.
 *   Browsers also fire code 4 for an expired/wrong signed URL or a
 *   missing object, so it must get one automatic re-sign before any
 *   honest "can't be played right now" + Try again state.
 * - "ignore": aborts and autoplay-policy rejections — not failures;
 *   the user can still tap to play.
 */

export const MEDIA_ERR_ABORTED = 1;
export const MEDIA_ERR_NETWORK = 2;
export const MEDIA_ERR_DECODE = 3;
export const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

export type PlaybackFailureKind = "unsupported" | "retryable" | "ignore";

/** Classify a MediaError code from a <video> error event. */
export function classifyMediaErrorCode(
  code: number | null | undefined,
): PlaybackFailureKind {
  switch (code) {
    case MEDIA_ERR_DECODE:
      return "unsupported";
    case MEDIA_ERR_SRC_NOT_SUPPORTED:
      return "retryable";
    case MEDIA_ERR_ABORTED:
      return "ignore";
    case MEDIA_ERR_NETWORK:
      return "retryable";
    default:
      // Unknown/absent code: treat as retryable so the Step 2.1
      // re-sign + Try again path still gets its chance.
      return "retryable";
  }
}

/**
 * Classify a rejected play() promise. NotSupportedError is ambiguous
 * (bad/expired source as well as format), so it must not condemn the
 * video: the media error event classifies precisely and SecureVideo
 * re-signs once on code 4. AbortError (a pause or
 * load interrupted the play request) and NotAllowedError (autoplay
 * policy) are not failures.
 */
export function classifyPlayRejection(error: unknown): PlaybackFailureKind {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  switch (name) {
    case "NotSupportedError":
      return "ignore";
    case "AbortError":
    case "NotAllowedError":
      return "ignore";
    default:
      // Unknown rejections don't condemn the video: real failures also
      // surface through the error event, which classifies precisely.
      return "ignore";
  }
}

/** Read the MediaError code off a video element, if it has one. */
export function mediaErrorCodeOf(
  el: { error?: { code: number } | null } | null | undefined,
): number | null {
  const code = el?.error?.code;
  return typeof code === "number" ? code : null;
}

export type VideoRetryStage = "resign" | "blob" | "failed";
/** Direct signed-stream failure: re-sign once, then fetch as blob
 * (bypasses range/faststart issues), then honest failure. */
export function nextVideoRetryStage(attempt: number): VideoRetryStage {
  return attempt <= 0 ? "resign" : attempt === 1 ? "blob" : "failed";
}
