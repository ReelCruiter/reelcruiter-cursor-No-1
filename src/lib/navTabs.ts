/**
 * Step 4.1: navigation wiring shared by the top bar, the mobile
 * bottom tabs and the desktop sidebar.
 *
 * The Candidates tab (employers) and the Jobs tab (job seekers) do
 * not open a new page. They deep-link into the matching Feed
 * segment through the `segment` query parameter, so the Feed stays
 * the single place where search and filtering live.
 */

export type FeedSegment = "all" | "jobs" | "open_to_work" | "community";

/** Height of the top bar in pixels. The Feed sticky chips row sits below it. */
export const TOPBAR_HEIGHT_PX = 56;

/** CSS variable the top bar publishes so sticky bars below it can offset. */
export const TOPBAR_HEIGHT_VAR = "--app-topbar-h";

/** Segments each role may open. Anything else falls back to "all". */
export function allowedSegments(isHiring: boolean): FeedSegment[] {
  return isHiring ? ["all", "open_to_work", "community"] : ["all", "jobs", "community"];
}

/**
 * Read the Feed segment from a `segment` query parameter, validated
 * against the viewer's role. Unknown or role-invalid values fall
 * back to "all", so a stale deep link can never strand the Feed.
 */
export function segmentFromParam(param: string | null | undefined, isHiring: boolean): FeedSegment {
  if (!param) return "all";
  return allowedSegments(isHiring).includes(param as FeedSegment) ? (param as FeedSegment) : "all";
}

/** Link target for a Feed segment. "all" keeps the clean /feed URL. */
export function feedSegmentTarget(segment: FeedSegment): string {
  return segment === "all" ? "/feed" : `/feed?segment=${segment}`;
}

export interface PrimaryTab {
  label: string;
  segment: FeedSegment;
  to: string;
}

/**
 * The role-aware second tab: Candidates for employers, Jobs for
 * job seekers. Follows the current mode, so switching mode in
 * Settings flips the label and the target straight away.
 */
export function primaryTab(isHiring: boolean): PrimaryTab {
  const segment: FeedSegment = isHiring ? "open_to_work" : "jobs";
  return {
    label: isHiring ? "Candidates" : "Jobs",
    segment,
    to: feedSegmentTarget(segment),
  };
}

/**
 * The functional search field lives in the top bar. On the Feed
 * page it is the real input: typing filters the Feed in place
 * through the shared feed search store. Everywhere else the top
 * bar search is a jump button that opens the Feed and focuses
 * that same field. One search on screen at a time, and on the
 * Feed it is the working one.
 */
export type TopBarSearchMode = "live" | "jump";

export function topBarSearchMode(pathname: string): TopBarSearchMode {
  return pathname === "/feed" ? "live" : "jump";
}

/** Top bar search jumps to the Feed search field and focuses it. */
export const FEED_SEARCH_TARGET = "/feed?focus=search";

/** Top bar filter button jumps to the Feed and opens the filter panel. */
export const FEED_FILTERS_TARGET = "/feed?filters=1";

/**
 * Step 4.2: filter target that keeps the Feed segment the viewer is
 * already on, so opening filters from the Jobs or Candidates tab
 * does not drop them back to All Posts.
 */
export function feedFiltersTarget(currentSearch: string): string {
  const segment = new URLSearchParams(currentSearch).get("segment");
  return segment ? `/feed?segment=${segment}&filters=1` : FEED_FILTERS_TARGET;
}

/** Search target that keeps the current Feed segment too. */
export function feedSearchTarget(currentSearch: string): string {
  const segment = new URLSearchParams(currentSearch).get("segment");
  return segment ? `/feed?segment=${segment}&focus=search` : FEED_SEARCH_TARGET;
}

export interface BottomTab {
  key: "feed" | "primary" | "upload" | "messages" | "notifications";
  label: string;
  to: string;
}

/**
 * Step 4.2: the five bottom tabs. There is no Profile tab: the
 * profile lives behind the top bar avatar (and the desktop
 * sidebar), so the bottom bar stays focused on finding jobs and
 * candidates.
 */
export function bottomTabs(isHiring: boolean): BottomTab[] {
  const primary = primaryTab(isHiring);
  return [
    { key: "feed", label: "Feed", to: "/feed" },
    { key: "primary", label: primary.label, to: primary.to },
    { key: "upload", label: "Upload", to: "/upload" },
    { key: "messages", label: "Messages", to: "/messages" },
    { key: "notifications", label: "Alerts", to: "/notifications" },
  ];
}

/** Role-aware search placeholder, shared by the top bar and the Feed. */
export function searchPlaceholderForMode(isHiring: boolean): string {
  return isHiring
    ? "Search job seeker profiles by name or location…"
    : "Search jobs, companies, location…";
}

/** The Feed tab is active on /feed while the "all" segment is showing. */
export function isFeedTabActive(
  pathname: string,
  segmentParam: string | null | undefined,
  isHiring: boolean
): boolean {
  return pathname === "/feed" && segmentFromParam(segmentParam, isHiring) === "all";
}

/** The Candidates/Jobs tab is active on /feed while its segment is showing. */
export function isPrimaryTabActive(
  pathname: string,
  segmentParam: string | null | undefined,
  isHiring: boolean
): boolean {
  return pathname === "/feed" && segmentFromParam(segmentParam, isHiring) === primaryTab(isHiring).segment;
}

/**
 * Top bar hide-on-scroll rule: hide while scrolling down past a
 * small threshold, show again on any scroll up, and always show
 * near the top of the page.
 */
export function nextTopBarHidden(previousY: number, currentY: number, currentlyHidden: boolean): boolean {
  if (currentY <= 8) return false;
  if (currentY > previousY && currentY > 96) return true;
  if (currentY < previousY) return false;
  return currentlyHidden;
}
