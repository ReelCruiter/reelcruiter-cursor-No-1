/**
 * Native-style back behaviour for the tab shell.
 *
 * Tab switches replace the current history entry instead of
 * pushing a new one, so the history stack stays shallow: entry
 * page, then at most one tab root, then any detail pages opened
 * from it. Back from a detail page returns to its tab root as
 * usual. Back from a tab root (other than Feed) goes to Feed,
 * and back from Feed is left to the browser, so the app can be
 * exited naturally. Nothing here traps the user in a loop.
 *
 * How the tab-root back works: when a non-Feed tab root becomes
 * current, a sentinel history entry with the same URL is pushed.
 * The first back press lands on that sentinel (same screen, no
 * visible change needed when arriving from a detail page). The
 * next back press lands on the tab root entry itself, and that
 * is the moment we replace it with Feed. From Feed, no sentinel
 * is armed, so back behaves normally.
 */

/** Top-level tab destinations. Jobs and Candidates are Feed segments. */
export const TAB_ROOT_PATHS = ["/feed", "/upload", "/messages", "/notifications", "/profile"] as const;

export function isTabRootPath(pathname: string): boolean {
  return (TAB_ROOT_PATHS as readonly string[]).includes(pathname);
}

/** Tab roots that send back to Feed. Feed itself never redirects. */
export function isBackToFeedTabRoot(pathname: string): boolean {
  return pathname !== "/feed" && isTabRootPath(pathname);
}

export interface TabRootSentinelState {
  rcTabRoot: string;
}

export function isTabRootSentinel(state: unknown): state is TabRootSentinelState {
  return (
    typeof state === "object" &&
    state !== null &&
    typeof (state as TabRootSentinelState).rcTabRoot === "string"
  );
}

/**
 * Decide a popstate landing: true means the back press consumed
 * the sentinel and landed on a non-Feed tab root entry, so the
 * shell should replace it with Feed. Landings on the sentinel
 * itself (back from a detail page) and landings anywhere else
 * keep normal browser behaviour.
 */
export function shouldGoFeedOnPop(state: unknown, pathname: string): boolean {
  if (isTabRootSentinel(state)) return false;
  return isBackToFeedTabRoot(pathname);
}
