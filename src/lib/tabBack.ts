/**
 * Native-style back behaviour for the tab shell.
 *
 * Semantics:
 *
 * - Tab taps COLLAPSE history. The stack stays shallow:
 *   [entry page] [tab root] [guard] [forward pushes...].
 *   Back from a non-Feed tab root goes to Feed; back from
 *   Feed exits naturally. Tab hopping never retraces.
 * - Forward pushes return naturally. Avatar to Profile,
 *   Profile to "Post a job", a post detail, a chat: back
 *   returns to the page you came from. Profile is a
 *   forward push, never a tab root, and never arms a
 *   guard.
 * - At a non-Feed tab root a single guard entry (same URL,
 *   marked state) sits on top of the root entry, so back
 *   from a detail page lands on the guard and stays on the
 *   root, and the next back lands on the root entry and is
 *   replaced with Feed.
 * - Sign-in remnants never resurface. The machine logs
 *   every genuine forward push (router history index plus
 *   pathname). A back landing on /profile, /settings,
 *   /signin or /signup is allowed only when the log holds
 *   a genuine push to that exact history index this
 *   session; otherwise the landing is a pre-auth remnant
 *   from the sign-in redirect chain and is replaced with
 *   Feed.
 *
 * All pop decisions are made in onLocation (the router
 * location change), never in the raw popstate handler:
 * the router location is authoritative, so a correction
 * can never race the router applying the pop. The
 * machine is pure, which keeps full chained sessions
 * unit-testable.
 */

/** Top-level tab destinations. Jobs and Candidates are Feed segments. */
export const TAB_ROOT_PATHS = ["/feed", "/upload", "/messages", "/notifications"] as const;

export function isTabRootPath(pathname: string): boolean {
  return (TAB_ROOT_PATHS as readonly string[]).includes(pathname);
}

/**
 * Is this location a tab root VIEW? An open conversation
 * (/messages?c=...) is a detail view over the Messages root,
 * so back returns to the conversation list, not to Feed.
 */
export function isTabRootView(pathname: string, search: string): boolean {
  if (!isTabRootPath(pathname)) return false;
  if (pathname === "/messages" && new URLSearchParams(search).get("c")) return false;
  return true;
}

/** Tab roots that send back to Feed. Feed itself never redirects. */
export function isBackToFeedTabRoot(pathname: string): boolean {
  return pathname !== "/feed" && isTabRootPath(pathname);
}

/**
 * Pages that must never resurface from below the shell's
 * stack. Back may land on them only when this session
 * genuinely pushed them (avatar to Profile, a Settings
 * link, and so on).
 */
export const REMNANT_PATHS = ["/profile", "/settings", "/signin", "/signup"] as const;

export function isRemnantPath(pathname: string): boolean {
  return (REMNANT_PATHS as readonly string[]).includes(pathname);
}

export interface TabGuardState {
  rcGuard: string;
}

export function isTabGuardState(state: unknown): state is TabGuardState {
  return (
    typeof state === "object" &&
    state !== null &&
    typeof (state as TabGuardState).rcGuard === "string"
  );
}

/** Backwards-compatible alias for the pre-redesign marker name. */
export function isTabRootSentinel(state: unknown): boolean {
  return isTabGuardState(state);
}

/**
 * Decide a popstate landing in isolation: true means the
 * back press landed on a non-Feed tab root entry, so the
 * shell should replace it with Feed. The machine applies
 * the fuller rule (root entry versus pushed root entry,
 * remnant log); this helper stays for simple checks.
 */
export function shouldGoFeedOnPop(state: unknown, pathname: string, search = ""): boolean {
  if (isTabGuardState(state)) return false;
  return pathname !== "/feed" && isTabRootView(pathname, search);
}

export type TabBackAction =
  | { type: "navigate"; to: string; replace: boolean }
  | { type: "pushGuard"; root: string; url: string }
  | { type: "back" }
  | { type: "go"; delta: number };

export type NavKind = "POP" | "PUSH" | "REPLACE";

/** React Router stamps its entries with a numeric index. */
function idxOf(state: unknown): number | null {
  if (typeof state !== "object" || state === null) return null;
  const idx = (state as { idx?: unknown }).idx;
  return typeof idx === "number" ? idx : null;
}

/** Modal entries pushed by useModalHistory (same URL, marked state). */
function isModalState(state: unknown): boolean {
  return (
    typeof state === "object" &&
    state !== null &&
    typeof (state as { rcModal?: unknown }).rcModal === "string"
  );
}

const splitTarget = (target: string): { pathname: string; search: string } => {
  const q = target.indexOf("?");
  return q === -1
    ? { pathname: target, search: "" }
    : { pathname: target.slice(0, q), search: target.slice(q) };
};

/**
 * The tab-shell back state machine. One instance lives in
 * Layout for the whole session.
 */
export class TabBackMachine {
  private pendingTab: string | null = null;
  private guardRoot: string | null = null;
  /** Root entry index the current guard was pushed for. */
  private guardRootIdx: number | null = null;
  /** Entries above the tab root entry (the guard counts as one). */
  private depth = 0;
  /** A tab root entry exists in this session's stack. */
  private rootArmed = false;
  private rootEntryIdx: number | null = null;
  /** Genuine forward pushes this session: history index to pathname. */
  private genuinePushes = new Map<number, string>();
  private currentPathname = "";
  private currentSearch = "";
  private currentState: unknown = null;
  private prevPathname = "";
  private lastIdx: number | null = null;
  private mounted = false;

  /**
   * Forget all shell state. Used on auth landing: history
   * entries from before sign-in are remnants, and back
   * must never resurrect them. The next tab root location
   * establishes a fresh root.
   */
  reset(): void {
    this.pendingTab = null;
    this.guardRoot = null;
    this.guardRootIdx = null;
    this.depth = 0;
    this.rootArmed = false;
    this.rootEntryIdx = null;
    this.genuinePushes.clear();
    this.lastIdx = null;
  }

  /** A bottom-tab / sidebar / avatar / logo tap. */
  tabTap(target: string): TabBackAction[] {
    const { pathname, search } = splitTarget(target);
    // Profile is a forward push (avatar tap), not a tab:
    // back returns to the page the user came from.
    if (pathname === "/profile") {
      if (this.currentPathname === "/profile") return [];
      return [{ type: "navigate", to: target, replace: false }];
    }
    const sameRootView =
      pathname === this.currentPathname && isTabRootView(pathname, this.currentSearch);
    if (sameRootView) {
      // Same tab: segment switches replace the search in place;
      // tapping the current tab with the same search is a no-op.
      if (search === this.currentSearch) return [];
      return [{ type: "navigate", to: target, replace: true }];
    }
    if (!this.rootArmed || this.depth === 0) {
      return [{ type: "navigate", to: target, replace: true }];
    }
    // Collapse: unwind to the root entry, then let the pop
    // landing replace it with the target tab.
    this.pendingTab = target;
    if (isTabGuardState(this.currentState)) return [{ type: "back" }];
    return [{ type: "go", delta: -this.depth }];
  }

  /**
   * Raw popstate landing. Decisions live in onLocation so
   * they cannot race the router applying the pop; this
   * handler only exists so Layout can keep one listener.
   */
  onPop(_state: unknown, _pathname: string, _search: string): TabBackAction[] {
    return [];
  }

  /** Record that the guard entry was pushed (history.state changed). */
  noteGuardPushed(root: string): void {
    this.currentState = { rcGuard: root } satisfies TabGuardState;
    this.guardRoot = root;
    this.guardRootIdx = this.rootEntryIdx;
    this.depth = 1;
    this.rootArmed = true;
  }

  /** Make the current entry the tab root entry, arming its guard. */
  private establishRoot(pathname: string, search: string, idx: number | null): TabBackAction[] {
    this.rootArmed = true;
    this.rootEntryIdx = idx ?? this.rootEntryIdx;
    this.depth = 0;
    if (this.rootEntryIdx !== null) {
      for (const key of [...this.genuinePushes.keys()]) {
        if (key <= this.rootEntryIdx) this.genuinePushes.delete(key);
      }
    }
    if (pathname === "/feed") {
      this.guardRoot = null;
      return [];
    }
    this.guardRoot = pathname;
    return [{ type: "pushGuard", root: pathname, url: `${pathname}${search}` }];
  }

  /** Replace a remnant landing with Feed and adopt it as the root. */
  private replaceRemnantWithFeed(idx: number | null): TabBackAction[] {
    this.guardRoot = null;
    this.guardRootIdx = null;
    this.depth = 0;
    this.rootArmed = true;
    if (idx !== null) this.rootEntryIdx = idx;
    if (this.rootEntryIdx !== null) {
      for (const key of [...this.genuinePushes.keys()]) {
        if (key <= this.rootEntryIdx) this.genuinePushes.delete(key);
      }
    }
    return [{ type: "navigate", to: "/feed", replace: true }];
  }

  /** Every router location change. */
  onLocation(pathname: string, search: string, state: unknown, navKind: NavKind): TabBackAction[] {
    const prevPathname = this.prevPathname;
    const prevStateWasGuard = isTabGuardState(this.currentState);
    this.prevPathname = pathname;
    this.currentPathname = pathname;
    this.currentSearch = search;
    this.currentState = state;
    const idx = idxOf(state);
    const delta = idx !== null && this.lastIdx !== null ? idx - this.lastIdx : null;
    if (idx !== null) this.lastIdx = idx;

    if (!this.mounted) {
      this.mounted = true;
      if (isTabRootView(pathname, search)) {
        return this.establishRoot(pathname, search, idx);
      }
      // Deep-linked detail page: no root below yet. Back
      // exits naturally, and the first tab tap establishes
      // a root by replacing this entry.
      return [];
    }

    // Auth landing: arriving on Feed from sign-in/sign-up
    // starts a clean shell. Anything below in history is a
    // pre-auth remnant and must never resurface on back.
    if (pathname === "/feed" && (prevPathname === "/signin" || prevPathname === "/signup")) {
      this.genuinePushes.clear();
      return this.establishRoot(pathname, search, idx);
    }

    if (navKind === "PUSH") {
      if (idx !== null) this.genuinePushes.set(idx, pathname);
      if (!this.rootArmed && isTabRootView(pathname, search)) {
        return this.establishRoot(pathname, search, idx);
      }
      // Forward push: a detail page, Profile, or a plain
      // Link onto a tab root (Profile's "Post a job" CTA).
      // All return naturally on back; none arms a guard.
      this.depth += 1;
      return [];
    }

    if (navKind === "REPLACE") {
      if (idx !== null && this.genuinePushes.has(idx)) {
        this.genuinePushes.set(idx, pathname);
      }
      if (isTabRootView(pathname, search)) {
        return this.establishRoot(pathname, search, idx);
      }
      return [];
    }

    // POP: the router has applied the back/forward press.
    // Decide here, where the landing is authoritative.
    if (this.pendingTab) {
      const to = this.pendingTab;
      this.pendingTab = null;
      return [{ type: "navigate", to, replace: true }];
    }
    if (isModalState(state)) return [];
    if (isTabGuardState(state)) {
      if (state.rcGuard === this.guardRoot) {
        this.depth = 1;
        return [];
      }
      // Forward re-entry: back replaced the root entry
      // with Feed, clearing guardRoot, but this guard was
      // pushed for the current root entry. Adopt it so
      // forward returns to the tab root view naturally.
      if (
        this.guardRootIdx !== null &&
        this.guardRootIdx === this.rootEntryIdx &&
        isTabRootPath(state.rcGuard)
      ) {
        this.guardRoot = state.rcGuard;
        this.depth = 1;
        return [];
      }
      // Stale guard from before an auth landing or a
      // collapse. Never resurrect that old tab root.
      return this.replaceRemnantWithFeed(idx);
    }
    // A pop off the guard entry lands on the root entry:
    // guard entries carry no router index, so the index
    // delta reads zero while the depth drops to the root.
    const depthAfter = prevStateWasGuard ? 0 : delta !== null ? this.depth + delta : this.depth - 1;
    if (delta === 0 && !prevStateWasGuard) {
      // Same-entry pop (a modal closing onto its base
      // entry). The modal hook owns it; depth is unchanged.
      return [];
    }
    if (isRemnantPath(pathname)) {
      const genuine = idx !== null && this.genuinePushes.get(idx) === pathname;
      if (!genuine) return this.replaceRemnantWithFeed(idx);
      this.depth = Math.max(0, depthAfter);
      return [];
    }
    if (isTabRootView(pathname, search)) {
      if (depthAfter <= 0 && this.rootArmed) {
        // Landed on the root entry itself.
        this.depth = 0;
        if (pathname === "/feed") return [];
        this.guardRoot = null;
        return [{ type: "navigate", to: "/feed", replace: true }];
      }
      // A pushed tab root entry (opened by a forward push):
      // staying here is the natural landing.
      this.depth = Math.max(0, depthAfter);
      return [];
    }
    // Detail landing (post, conversation, user profile...).
    this.depth = Math.max(0, depthAfter);
    if (!this.rootArmed && depthAfter < 0) this.depth = 0;
    return [];
  }
}
