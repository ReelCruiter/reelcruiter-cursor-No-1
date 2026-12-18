/**
 * Step 2.4 wording fix: distinguish "you must sign in" from a genuine
 * playback failure. A private-bucket video that could not be signed
 * because there is no auth session is access-blocked ("Sign in to watch
 * this video"); a signing/playback failure WITH a session is a real
 * error worth a retry.
 */
export type VideoAccessState = "locked" | "error" | "ready";

export function videoAccessState(input: {
  accessBlocked: boolean;
  error: boolean;
  playbackFailed: boolean;
}): VideoAccessState {
  if (input.accessBlocked) return "locked";
  if (input.error || input.playbackFailed) return "error";
  return "ready";
}
