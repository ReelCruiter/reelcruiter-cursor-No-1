/**
 * Step 2.4: feed autoplay coordination (pure logic).
 *
 * Rules (Claude's prompt B + audit constraints):
 * - A feed video autoplays (muted) only when at least 60% of its card is
 *   visible, and only ONE video plays at a time: the most visible one.
 * - Scrolling away pauses it. A manual tap-pause sticks until the card
 *   leaves view; a manual tap-play wins over the visibility pick.
 * - No autoplay at all when the user prefers reduced motion or has
 *   data-saver on — poster + tap-to-play instead.
 * - Signed-out users never get a signed URL (Step 1.2 fail-closed), so
 *   autoplay can never bypass access control; the coordinator simply has
 *   no playable element to start.
 */

export const AUTOPLAY_VISIBILITY_THRESHOLD = 0.6;

export interface VisibilityCandidate {
  id: string;
  /** IntersectionObserver ratio, 0..1. */
  ratio: number;
}

/**
 * Pick the video that should be playing: the highest visibility ratio at
 * or above the threshold. Ties go to the first candidate (stable order =
 * feed order). Returns null when nothing qualifies.
 */
export function pickMostVisible(
  candidates: VisibilityCandidate[],
  threshold: number = AUTOPLAY_VISIBILITY_THRESHOLD
): string | null {
  let best: VisibilityCandidate | null = null;
  for (const c of candidates) {
    if (!Number.isFinite(c.ratio) || c.ratio < threshold) continue;
    if (!best || c.ratio > best.ratio) best = c;
  }
  return best?.id ?? null;
}

export interface AutoplayEnvironment {
  reducedMotion: boolean;
  saveData: boolean;
}

/** Autoplay is allowed only when neither reduced-motion nor data-saver is on. */
export function autoplayAllowed(env: AutoplayEnvironment): boolean {
  return !env.reducedMotion && !env.saveData;
}

export interface ActiveSelectionInput {
  candidates: VisibilityCandidate[];
  /** Environment gates (reduced motion / data saver). */
  env: AutoplayEnvironment;
  /** Card the user explicitly tapped to play (wins while still on screen). */
  userPlayId?: string | null;
  /** Cards the user explicitly paused; autoplay must not resume them. */
  userPausedIds?: ReadonlySet<string>;
  threshold?: number;
}

/**
 * Decide which single video (if any) should be playing right now.
 * - A user-played card keeps playing while any part of it is on screen,
 *   even when autoplay is gated off (manual play is always allowed).
 * - Otherwise, when autoplay is allowed, the most visible card at/above
 *   the threshold plays — unless the user paused it.
 */
export function selectActiveVideo(input: ActiveSelectionInput): string | null {
  const { candidates, env, userPlayId, userPausedIds } = input;
  const threshold = input.threshold ?? AUTOPLAY_VISIBILITY_THRESHOLD;

  if (userPlayId) {
    const mine = candidates.find((c) => c.id === userPlayId);
    if (mine && mine.ratio > 0) return userPlayId;
  }

  if (!autoplayAllowed(env)) return null;

  const picked = pickMostVisible(candidates, threshold);
  if (!picked) return null;
  if (userPausedIds?.has(picked)) return null;
  return picked;
}

/**
 * Step 3.2b: when is a feed video "ready" enough to attempt playback?
 *
 * The card used to wait for `loadeddata`/`canplay`. With
 * `preload="metadata"` a browser is allowed to stop at HAVE_METADATA
 * (loadedmetadata only) and never fire those events until play() is
 * requested — a deadlock: the coordinator never played the card and
 * taps navigated away instead of attempting play. Ali's community
 * video (a 6.5 MB phone recording) hit exactly this in the feed while
 * playing fine on its detail page, where the native controls call
 * play() directly. Small faststart clips happened to fire loadeddata
 * under metadata preload, which hid the bug.
 *
 * HAVE_METADATA is enough: play() itself drives further loading.
 */
export const HAVE_METADATA = 1;

export function isReadyToAttemptPlay(readyState: number): boolean {
  return Number.isFinite(readyState) && readyState >= HAVE_METADATA;
}

export type TapPlayAction = "play" | "restart" | "pause" | "open-post";

export interface TapPlayInput {
  /** A <video> element is mounted (signed URL resolved, not locked). */
  hasElement: boolean;
  /** The browser proved it cannot decode this file (Step 3.2). */
  unsupported: boolean;
  /** The element is currently paused. */
  paused: boolean;
  /** Playback reached the end (element.ended). */
  ended?: boolean;
}

/**
 * Step 3.2b: what a tap on the card's video area should do.
 * - No element yet (still signing/loading) or an undecodable file:
 *   open the post, where the honest state shows.
 * - Element present and paused: ALWAYS attempt play — even before
 *   loadeddata/canplay. A tap is a user gesture; play() forces the
 *   browser to load what it needs (this is how the detail page's
 *   native controls succeed where the card used to deadlock).
 * - Element present and playing: pause.
 *
 * Step 3.3: an ended clip restarts from 0. play() on an ended element
 * is not reliable across browsers (some stay on the last frame), so
 * the tap handler seeks to 0 first. Ended implies paused, so it is
 * checked before the plain paused case.
 */
export function tapPlayAction(input: TapPlayInput): TapPlayAction {
  if (!input.hasElement || input.unsupported) return "open-post";
  if (input.ended) return "restart";
  return input.paused ? "play" : "pause";
}

export interface CandidateEligibilityInput {
  /** A <video> element is mounted for this card. */
  hasElement: boolean;
  /** Metadata loaded (ready to attempt play, Step 3.2b). */
  ready: boolean;
  /** Browser proved it cannot decode this file (Step 3.2). */
  unplayable: boolean;
  /** This is the card the user just tapped to play. */
  isUserPlay: boolean;
}

/**
 * Step 3.3: may this card take part in the coordinator's pick?
 *
 * Autoplay candidates must be ready — but the card the user just
 * tapped to play must ALWAYS be eligible while its element is
 * mounted, even if its `ready` flag is momentarily stale. The flag
 * is synced through React effects, and SecureVideo remounts its
 * <video> when a signed URL is refreshed, so `ready`/`el` can lag
 * the real element. Before this, a resume tap called play() and the
 * coordinator's recompute — seeing the tapped card missing from the
 * candidates — immediately paused it again: tap-to-resume appeared
 * to do nothing (Ali's 5s community card, live test 2026-12-19).
 * A tap is a user gesture; play() forces loading, so readiness must
 * not gate a manual play.
 */
export function isCandidateEligible(input: CandidateEligibilityInput): boolean {
  if (!input.hasElement || input.unplayable) return false;
  return input.ready || input.isUserPlay;
}

/** Read the current autoplay environment from the browser (SSR-safe). */
export function readAutoplayEnvironment(): AutoplayEnvironment {
  if (typeof window === "undefined") {
    return { reducedMotion: false, saveData: false };
  }
  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection;
  return { reducedMotion, saveData: !!connection?.saveData };
}
