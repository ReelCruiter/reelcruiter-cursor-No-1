/**
 * Step 3.2 video-decode honesty: classify media failures so the player
 * can say the right thing.
 *
 * - "unsupported": the browser cannot decode this file (e.g. an HEVC
 *   phone video in a browser without an HEVC decoder). Re-signing or
 *   retrying can never fix it — show the poster and an honest
 *   "can't be played in this browser" message, and keep the video out
 *   of autoplay. (Transcoding arrives with the Phase 6 Mux pipeline.)
 * - "retryable": a network/transient failure — one automatic re-sign,
 *   then a Try again button (Step 2.1 behaviour).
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
    case MEDIA_ERR_SRC_NOT_SUPPORTED:
      return "unsupported";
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
 * Classify a rejected play() promise. NotSupportedError means the
 * browser refuses this source/format outright. AbortError (a pause or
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
      return "unsupported";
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
