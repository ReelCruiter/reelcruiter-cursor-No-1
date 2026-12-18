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
