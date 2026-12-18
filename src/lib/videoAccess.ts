/**
 * Step 2.4 wording fix: distinguish "you must sign in" from a genuine
 * playback failure. A private-bucket video that could not be signed
 * because there is no auth session is access-blocked ("Sign in to watch
 * this video"); a signing/playback failure WITH a session is a real
 * error worth a retry.
 *
 * Step 3.2: a video the browser cannot decode at all (unsupported
 * codec) is its own state — retrying can never fix it, so it shows
 * "This video can't be played in this browser" instead of Try again.
 * The sign-in lock still wins for signed-out viewers: without a session
 * we never even learn whether the file would decode.
 */
export type VideoAccessState = "locked" | "unsupported" | "error" | "ready";

export function videoAccessState(input: {
  accessBlocked: boolean;
  error: boolean;
  playbackFailed: boolean;
  unsupported?: boolean;
}): VideoAccessState {
  if (input.accessBlocked) return "locked";
  if (input.unsupported) return "unsupported";
  if (input.error || input.playbackFailed) return "error";
  return "ready";
}
