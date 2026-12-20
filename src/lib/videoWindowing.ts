/**
 * Feed video windowing (pure selection logic + a small registry).
 *
 * Every feed card used to mount its <video> within 300px of the
 * viewport and keep it mounted forever, so a long scroll session
 * accumulated dozens of live video elements. Now a card's video
 * mounts only while the card is within about two viewport heights,
 * at most six videos are mounted at once (the nearest ones), and
 * far cards show their poster instead. The autoplay coordinator in
 * feedAutoplay.ts is unchanged: it still picks the single playing
 * video from the mounted, ready ones.
 */

/** Hard cap on simultaneously mounted <video> elements. */
export const MAX_MOUNTED_VIDEOS = 6;

/** Cards farther than this many viewport heights unmount their video. */
export const UNMOUNT_VIEWPORTS = 2;

/**
 * Mounted cards get this much distance credit during selection so
 * two cards at a similar distance do not swap mount state back and
 * forth while the user scrolls slowly.
 */
export const MOUNT_HYSTERESIS_PX = 200;

export interface WindowingCandidate {
  id: string;
  /** Pixels between the card and the viewport; 0 when on screen. */
  distancePx: number;
  /** The user tapped this card: it mounts ahead of nearer cards. */
  priority?: boolean;
}

/**
 * Choose which candidates may mount: priority cards first, then the
 * nearest by distance (mounted cards keep a hysteresis credit),
 * capped at MAX_MOUNTED_VIDEOS.
 */
export function selectMountedIds(
  candidates: WindowingCandidate[],
  mountedIds: ReadonlySet<string> = new Set(),
  cap: number = MAX_MOUNTED_VIDEOS,
): Set<string> {
  const effective = (c: WindowingCandidate) =>
    c.distancePx - (mountedIds.has(c.id) ? MOUNT_HYSTERESIS_PX : 0);
  const sorted = [...candidates].sort((a, b) => {
    const priorityDelta = Number(b.priority ?? false) - Number(a.priority ?? false);
    if (priorityDelta !== 0) return priorityDelta;
    return effective(a) - effective(b);
  });
  return new Set(sorted.slice(0, Math.max(0, cap)).map((c) => c.id));
}

/** Vertical gap between a rect and the viewport rect; 0 when overlapping. */
export function distanceToViewportPx(
  rect: { top: number; bottom: number },
  viewport: { top: number; bottom: number },
): number {
  if (rect.bottom < viewport.top) return viewport.top - rect.bottom;
  if (rect.top > viewport.bottom) return rect.top - viewport.bottom;
  return 0;
}

/** True when a card is inside the mount window (within 2 viewports). */
export function isWithinMountWindow(
  distancePx: number,
  viewportHeightPx: number,
): boolean {
  return distancePx <= UNMOUNT_VIEWPORTS * Math.max(0, viewportHeightPx);
}

// ----------------------------- Registry -----------------------------

interface WindowingEntry {
  distancePx: number | null;
  priority: boolean;
  mounted: boolean;
  listener: (mounted: boolean) => void;
}

const entries = new Map<string, WindowingEntry>();

function recomputeMounted(): void {
  const candidates: WindowingCandidate[] = [];
  const mountedIds = new Set<string>();
  entries.forEach((entry, id) => {
    if (entry.mounted) mountedIds.add(id);
    if (entry.distancePx !== null) {
      candidates.push({ id, distancePx: entry.distancePx, priority: entry.priority });
    }
  });
  const next = selectMountedIds(candidates, mountedIds);
  entries.forEach((entry, id) => {
    const shouldMount = next.has(id);
    if (shouldMount !== entry.mounted) {
      entry.mounted = shouldMount;
      entry.listener(shouldMount);
    }
  });
}

/** Register a card; the listener fires whenever its mount state flips. */
export function registerVideoWindow(
  id: string,
  listener: (mounted: boolean) => void,
): () => void {
  entries.set(id, { distancePx: null, priority: false, mounted: false, listener });
  return () => {
    entries.delete(id);
    recomputeMounted();
  };
}

/**
 * Report a card's distance to the viewport. Pass null when the card
 * is outside the mount window: its video unmounts and any tap
 * priority is forgotten.
 */
export function reportVideoDistance(id: string, distancePx: number | null): void {
  const entry = entries.get(id);
  if (!entry) return;
  entry.distancePx = distancePx;
  if (distancePx === null) entry.priority = false;
  recomputeMounted();
}

/** The user tapped this card's poster: mount it ahead of the queue. */
export function requestVideoMount(id: string): void {
  const entry = entries.get(id);
  if (!entry) return;
  entry.priority = true;
  if (entry.distancePx === null) entry.distancePx = 0;
  recomputeMounted();
}

/** Test helper: how many videos are currently mounted. */
export function mountedVideoCount(): number {
  let count = 0;
  entries.forEach((e) => {
    if (e.mounted) count += 1;
  });
  return count;
}

/** Test helper: forget every registration. */
export function resetVideoWindowing(): void {
  entries.clear();
}
