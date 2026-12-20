/**
 * Native-style back behaviour for the tab shell.
 *
 * The history stack is kept shallow and predictable:
 *
 *   [entry page] [tab root] [guard] [detail pages...]
 *
 * - Tab switches REPLACE the current entry, never push, so tab
 *   hopping cannot stack history.
 * - At a non-Feed tab root a single guard entry (same URL,
 *   marked state) sits on top of the root entry. Back from a
 *   detail page lands on the guard and stays on the root; the
 *   next back lands on the root entry and is replaced with
 *   Feed. Back from Feed itself pops below the shell's stack:
 *   the landing entry (a pre-auth remnant from the sign-in
 *   redirect chain, say) is replaced with Feed so it can
 *   never resurface, and once nothing is left below, back
 *   exits naturally.
 * - Tab taps COLLAPSE the stack instead of leaving stale root
 *   entries behind: tapping a tab while the guard is on top
 *   first consumes the guard (history.back), then replaces the
 *   root entry underneath with the target tab. Tapping a tab
 *   from a detail page replaces the detail entry, then unwinds
 *   past the guard and the old root so the new root takes their
 *   place. Back from Feed therefore never resurrects an older
 *   tab, and repeated backs never cycle through tabs.
 *
 * The machine below is pure: Layout feeds it locations and
 * popstate events, and executes the actions it returns. That
 * keeps the exact audit sequences unit-testable.
 */

/** Top-level tab destinations. Jobs and Candidates are Feed segments. */
export const TAB_ROOT_PATHS = ["/feed", "/upload", "/messages", "/notifications", "/profile"] as const;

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
 * Decide a popstate landing: true means the back press landed
 * on a non-Feed tab root entry, so the shell should replace it
 * with Feed. Landings on the guard itself (back from a detail
 * page) and landings anywhere else keep normal behaviour.
 */
export function shouldGoFeedOnPop(state: unknown, pathname: string, search = ""): boolean {
  if (isTabGuardState(state)) return false;
  return pathname !== "/feed" && isTabRootView(pathname, search);
}

export type TabBackAction =
  | { type: "navigate"; to: string; replace: true }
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
  private guardBelow = false;
  private detailDepth = 0;
  private currentPathname = "";
  private currentSearch = "";
  private currentState: unknown = null;
  private prevPathname = "";
  /**
   * Entries sitting above the tab root entry (the guard
   * counts as one, each detail push adds one). A pop that
   * starts at zero has left the shell's stack: whatever it
   * lands on below (a pre-auth Profile remnant, an old
   * Settings entry) must never resurface, so the landing
   * is replaced with Feed instead.
   */
  private aboveRoot = 0;
  /** A tab root has been armed, so the shell owns the stack bottom. */
  private rootArmed = false;
  /** Profile was genuinely opened this session (avatar or tab tap). */
  private profileVisited = false;
  private mounted = false;
  private lastIdx: number | null = null;

  /**
   * Forget all shell state. Used on auth landing: history
   * entries from before sign-in (a Profile root and its
   * guard, say) are remnants, and back must never resurrect
   * them. Stale guard landings are replaced with Feed.
   */
  reset(): void {
    this.pendingTab = null;
    this.guardRoot = null;
    this.guardBelow = false;
    this.detailDepth = 0;
    this.aboveRoot = 0;
    this.rootArmed = false;
    this.profileVisited = false;
  }

  /** A bottom-tab / sidebar / avatar / logo tap. */
  tabTap(target: string): TabBackAction[] {
    const { pathname, search } = splitTarget(target);
    if (pathname === "/profile") this.profileVisited = true;
    const sameRootView =
      pathname === this.currentPathname && isTabRootView(pathname, this.currentSearch);
    if (sameRootView) {
      // Same tab: segment switches replace the search in place;
      // tapping the current tab with the same search is a no-op.
      if (search === this.currentSearch) return [];
      return [{ type: "navigate", to: target, replace: true }];
    }
    if (isTabGuardState(this.currentState)) {
      // Consume the guard first; the pop landing replaces the
      // root entry underneath with the target tab.
      this.pendingTab = target;
      return [{ type: "back" }];
    }
    return [{ type: "navigate", to: target, replace: true }];
  }

  /** A popstate landing (browser back/forward). */
  onPop(state: unknown, pathname: string, search: string): TabBackAction[] {
    this.currentPathname = pathname;
    this.currentSearch = search;
    this.currentState = state;
    const idx = idxOf(state);
    const idxDelta = idx !== null && this.lastIdx !== null ? idx - this.lastIdx : null;
    if (idx !== null) this.lastIdx = idx;
    if (this.pendingTab) {
      const to = this.pendingTab;
      this.pendingTab = null;
      return [{ type: "navigate", to, replace: true }];
    }
    // Modal pops land back on the entry the modal was opened
    // from (same router index), and forward pops can land on
    // a modal entry itself. The modal hook owns both; the
    // shell depth does not change.
    if (idxDelta === 0 || isModalState(state)) return [];
    if (isTabGuardState(state)) {
      if (state.rcGuard !== this.guardRoot) {
        // Stale guard: armed before an auth landing or a
        // Feed collapse. Never resurrect that old tab root;
        // replace the landing entry with Feed instead.
        this.reset();
        return [{ type: "navigate", to: "/feed", replace: true }];
      }
      this.guardBelow = false;
      this.detailDepth = 0;
      this.aboveRoot = 1;
      return [];
    }
    // A pop that starts at the root entry leaves the shell's
    // stack. Whatever sits below (a pre-auth Profile or
    // Settings remnant from the sign-in redirect chain) must
    // never resurface: replace the landing with Feed.
    const startedAtRoot = this.rootArmed && this.aboveRoot === 0;
    if (idxDelta === null || idxDelta < 0) {
      this.aboveRoot = Math.max(0, this.aboveRoot - 1);
    } else if (isTabRootView(pathname, search)) {
      this.aboveRoot = 0;
    } else {
      this.aboveRoot += idxDelta;
    }
    if (startedAtRoot) {
      this.aboveRoot = 0;
      if (pathname === "/feed") return [];
      return [{ type: "navigate", to: "/feed", replace: true }];
    }
    // A Profile landing the user never opened this session is
    // a remnant even if depth tracking desynced.
    if (pathname === "/profile" && !this.profileVisited) {
      this.aboveRoot = 0;
      return [{ type: "navigate", to: "/feed", replace: true }];
    }
    if ((pathname === "/signin" || pathname === "/signup") && this.rootArmed) {
      this.aboveRoot = 0;
      return [{ type: "navigate", to: "/feed", replace: true }];
    }
    if (shouldGoFeedOnPop(state, pathname, search)) {
      this.guardRoot = null;
      this.guardBelow = false;
      this.detailDepth = 0;
      this.aboveRoot = 0;
      return [{ type: "navigate", to: "/feed", replace: true }];
    }
    return [];
  }

  /** Record that the guard entry was pushed (history.state changed). */
  noteGuardPushed(root: string): void {
    this.currentState = { rcGuard: root } satisfies TabGuardState;
    this.guardRoot = root;
    this.guardBelow = false;
    this.aboveRoot = 1;
    this.rootArmed = true;
  }

  /** Every router location change (after pop handling). */
  onLocation(pathname: string, search: string, state: unknown, navKind: NavKind): TabBackAction[] {
    const prevPathname = this.prevPathname;
    this.prevPathname = pathname;
    this.currentPathname = pathname;
    this.currentSearch = search;
    this.currentState = state;
    const idx = idxOf(state);
    if (idx !== null) this.lastIdx = idx;
    const isMount = !this.mounted;
    this.mounted = true;
    if (pathname === "/profile" && navKind !== "POP") this.profileVisited = true;

    // Auth landing: arriving on Feed from sign-in/sign-up
    // starts a clean shell. Anything below in history is a
    // pre-auth remnant and must never resurface on back.
    if (
      pathname === "/feed" &&
      (prevPathname === "/signin" || prevPathname === "/signup")
    ) {
      this.reset();
      this.rootArmed = true;
      this.aboveRoot = 0;
      return [];
    }

    // A plain Link push onto a tab root (Profile's "Post a
    // job" CTA, a Messages tile, a My Jobs button) must
    // collapse like a tab tap, not stack a second root +
    // guard pair. Unwind to the current root entry and let
    // the pending tab replace it, so ONE back from the new
    // root reaches Feed.
    if (
      navKind === "PUSH" &&
      isTabRootView(pathname, search) &&
      !isTabGuardState(state) &&
      prevPathname !== "" &&
      prevPathname !== pathname
    ) {
      this.pendingTab = `${pathname}${search}`;
      const delta = -(this.detailDepth + (this.guardRoot ? 2 : 1));
      this.guardBelow = false;
      this.detailDepth = 0;
      return [{ type: "go", delta }];
    }

    // A pop landing on a root entry is owned by onPop (pending
    // tab replace, or root-back to Feed). Arming a guard here
    // would resurrect the root the pop is leaving. The mount
    // location is the exception: React Router reports it as
    // POP, and a deep-linked tab root still needs its guard.
    if (
      navKind === "POP" &&
      !isMount &&
      isTabRootView(pathname, search) &&
      !isTabGuardState(state)
    ) {
      this.rootArmed = true;
      this.aboveRoot = 0;
      return [];
    }

    if (!isTabRootView(pathname, search)) {
      // Detail view (post, profile, conversation, settings...).
      if (navKind === "PUSH") {
        this.aboveRoot += 1;
        if (this.guardRoot) {
          this.guardBelow = true;
          this.detailDepth += 1;
        }
      } else if (navKind === "POP") {
        this.detailDepth = Math.max(0, this.detailDepth - 1);
        if (this.detailDepth === 0 && isTabGuardState(state)) this.guardBelow = false;
      }
      return [];
    }

    // Tab root view.
    if (isTabGuardState(state) && state.rcGuard === pathname) {
      this.guardRoot = pathname;
      this.guardBelow = false;
      this.detailDepth = 0;
      this.aboveRoot = 1;
      this.rootArmed = true;
      return [];
    }

    if (this.guardBelow && navKind === "REPLACE") {
      // Arrived by replacing a detail entry while an old root +
      // guard sit below. Unwind to the old root entry and let
      // the pending tab replace it, collapsing the stack.
      this.pendingTab = `${pathname}${search}`;
      const delta = -(this.detailDepth + 1);
      this.guardBelow = false;
      this.detailDepth = 0;
      return [{ type: "go", delta }];
    }

    this.detailDepth = 0;
    this.guardBelow = false;
    this.rootArmed = true;
    if (pathname === "/feed") {
      this.guardRoot = null;
      this.aboveRoot = 0;
      return [];
    }
    this.guardRoot = pathname;
    this.aboveRoot = 1;
    return [{ type: "pushGuard", root: pathname, url: `${pathname}${search}` }];
  }
}
