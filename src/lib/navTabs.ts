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

/** Height of the top bar in pixels. The Feed sticky search bar sits below it. */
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

/** Top bar search jumps to the Feed search field and focuses it. */
export const FEED_SEARCH_TARGET = "/feed?focus=search";

/** Top bar filter button jumps to the Feed and opens the filter panel. */
export const FEED_FILTERS_TARGET = "/feed?filters=1";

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
