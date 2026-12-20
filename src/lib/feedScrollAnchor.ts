import { candidateSignature, type FeedFilters } from "@/lib/searchFilters";

/**
 * Anchor-based Feed scroll restoration.
 *
 * Feed cards use `content-visibility: auto` with an estimated
 * intrinsic height (620px) until they first render. The browser
 * only remembers a card's true height for that exact DOM node,
 * so after leaving the Feed and coming back every card starts
 * from the estimate again. Native scroll restoration then
 * replays the old scrollY against estimated heights and lands
 * on the wrong card (seen live 2026-12-20: back from the last
 * post of 22 landed about two cards too high).
 *
 * Instead of trusting raw scrollY, the Feed remembers an
 * anchor: the topmost visible card (post or candidate) and how
 * far its top edge sat from the viewport top. On return it
 * scrolls so that same card sits at that same offset, then
 * corrects once more after posters and nearby cards settle.
 * Raw scrollY stays as the fallback when the anchor card is
 * gone (for example it was deleted while away).
 */

export type ScrollAnchorKind = "post" | "candidate";

export interface ScrollAnchor {
  kind: ScrollAnchorKind;
  id: string;
  /** Card top edge relative to the viewport top at capture. */
  offsetTop: number;
  /** Raw scroll position at capture, the fallback target. */
  scrollY: number;
}

export interface AnchorCandidate {
  kind: ScrollAnchorKind;
  id: string;
  /** getBoundingClientRect().top, relative to the viewport. */
  top: number;
  /** getBoundingClientRect().bottom, relative to the viewport. */
  bottom: number;
}

/**
 * The card to anchor on: the first one (in document order)
 * whose bottom edge is still below the viewport top, so a card
 * scrolled halfway off the top stays the anchor. When the
 * viewport sits below every card (scrolled past the list end),
 * the last card is the anchor. Null when there are no cards.
 */
export function pickTopmostAnchor(
  items: AnchorCandidate[],
  scrollY: number,
): ScrollAnchor | null {
  if (items.length === 0) return null;
  const chosen = items.find((item) => item.bottom > 0) ?? items[items.length - 1];
  return {
    kind: chosen.kind,
    id: chosen.id,
    offsetTop: chosen.top,
    scrollY,
  };
}

/**
 * Scroll position that puts the anchor card back at its stored
 * offset from the viewport top.
 */
export function anchorScrollTarget(
  currentScrollY: number,
  currentRectTop: number,
  anchor: ScrollAnchor,
): number {
  return currentScrollY + (currentRectTop - anchor.offsetTop);
}

export type RestorePlan = "anchor" | "scrollY" | "none";

/** What to restore with: the anchor card, raw scrollY, or nothing. */
export function decideRestore(
  anchor: ScrollAnchor | null | undefined,
  anchorElementFound: boolean,
): RestorePlan {
  if (!anchor) return "none";
  return anchorElementFound ? "anchor" : "scrollY";
}

/**
 * The settle-retry may only run while the page still sits where
 * the restore left it. If scrollY moved, the user scrolled and
 * the retry must not fight them.
 */
export function shouldRetryRestore(
  scrollYAfterRestore: number,
  currentScrollY: number,
  tolerancePx = 2,
): boolean {
  return Math.abs(currentScrollY - scrollYAfterRestore) <= tolerancePx;
}

/**
 * One anchor per exact Feed view (user, role, segment, search,
 * filters), so a search restore never lands in the browse list
 * and one account never inherits another's position.
 */
export function feedViewKey(input: {
  userId: string | null | undefined;
  isHiring: boolean;
  segment: string;
  search: string;
  filters: FeedFilters;
}): string {
  return [
    input.userId ?? "",
    input.isHiring ? "hiring" : "seeking",
    input.segment,
    candidateSignature(input.search, input.filters),
  ].join("|");
}
