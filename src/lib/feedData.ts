/**
 * Performance PR A: paginated, batched feed data (pure helpers).
 *
 * The Feed used to load every public post in one unbounded query,
 * then fire three stats queries plus one poster-signing request
 * per card. This module holds the pure pieces of the replacement:
 *
 * - page sizing and id chunking for batched queries;
 * - segment kind groups in the Feed's priority order, so server
 *   pages arrive in exactly the order the old client sort produced
 *   (priority kind first, then newest first);
 * - PostgREST filter strings that replicate the old client-side
 *   segment and job-expiry rules in the query;
 * - batched like/comment stats mapping;
 * - the client-side filter pipeline, kept for search mode where
 *   tokenised text search and author-based filters cannot be
 *   expressed exactly in one query.
 *
 * Search and filter approach (documented in the PR): with no
 * search text and no client-only filters, the Feed pages fully
 * server-side (segment, structured filters and expiry in the
 * query, exact head counts for totals). With search text or a
 * client-only filter (distance, language, availability, has
 * video), the Feed scans server pages newest-first (segment and
 * structured filters still in the query), applies the exact old
 * client pipeline to the scanned posts, and stops at 200 matches
 * or 1000 scanned posts. Counts then describe the matches found;
 * when the scan cap stopped the search early the label says so
 * with a "+" instead of pretending to be a global total.
 */

import type { VideoPost } from "@/lib/models";
import { isJobAcceptingApplications } from "@/lib/applications";
import {
  dedupePostsById,
  postKindOf,
  type FeedPostKind,
  type FeedSegment,
} from "@/lib/feedCards";
import { addDays, toIsoDate } from "@/lib/jobExpiry";
import {
  EMPTY_AUTHOR_META,
  matchesTokens,
  postMatchesFilters,
  postSearchFields,
  tokeniseQuery,
  type AuthorMeta,
  type FeedFilters,
} from "@/lib/searchFilters";

/** Posts per infinite-scroll page. */
export const FEED_PAGE_SIZE = 20;
/** Server rows fetched per scan step in search mode. */
export const SEARCH_SCAN_PAGE = 100;
/** Search mode stops once this many posts match. */
export const SEARCH_MATCH_CAP = 200;
/** Search mode never scans more than this many server rows. */
export const SEARCH_SCAN_CAP = 1000;
/** Max ids per .in() call (authors, stats, seeker meta). */
export const ID_CHUNK_SIZE = 100;

/** Split ids into chunks of at most `size` for .in() queries. */
export function chunkIds(ids: readonly string[], size = ID_CHUNK_SIZE): string[][] {
  const clean = [...new Set(ids.filter(Boolean))];
  const out: string[][] = [];
  for (let i = 0; i < clean.length; i += size) {
    out.push(clean.slice(i, i + size));
  }
  return out;
}

/**
 * Merge a freshly fetched page into the loaded list: existing
 * order wins, new posts append, a post id never appears twice
 * (pages can overlap when new posts land between fetches).
 */
export function mergeFeedPages<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[]
): T[] {
  return dedupePostsById([...existing, ...incoming]);
}

// ----- Batched stats -----

export interface PostStats {
  likes: number;
  comments: number;
  likedByMe: boolean;
}

export const EMPTY_POST_STATS: PostStats = { likes: 0, comments: 0, likedByMe: false };

/**
 * Fold batched like rows (post_id + user_id) and comment rows
 * (post_id) into per-post stats. One likes query yields both the
 * counts and the viewer's own likes.
 */
export function buildPostStats(
  postIds: readonly string[],
  likeRows: readonly { post_id: string; user_id: string }[],
  commentRows: readonly { post_id: string }[],
  myUserId: string | null | undefined
): Record<string, PostStats> {
  const out: Record<string, PostStats> = {};
  for (const id of postIds) out[id] = { ...EMPTY_POST_STATS };
  for (const row of likeRows) {
    const stats = out[row.post_id];
    if (!stats) continue;
    stats.likes += 1;
    if (myUserId && row.user_id === myUserId) stats.likedByMe = true;
  }
  for (const row of commentRows) {
    const stats = out[row.post_id];
    if (stats) stats.comments += 1;
  }
  return out;
}

// ----- Segment groups in priority order -----

/**
 * One priority group: posts of these kinds, newest first. The old
 * client sort put the viewer's primary kind first, then recency
 * (daysAgo ascending over a created_at-desc list is exactly
 * created_at descending within a group). Paging group by group
 * reproduces that order server-side.
 */
export interface FeedKindGroup {
  kinds: FeedPostKind[];
}

/** Priority groups for a role + segment, in display order. */
export function segmentGroups(isHiring: boolean, segment: FeedSegment): FeedKindGroup[] {
  if (isHiring) {
    if (segment === "open_to_work") return [{ kinds: ["open_to_work"] }];
    if (segment === "community") return [{ kinds: ["community"] }];
    // Employer "All Posts": Open to Work first, then Community.
    return [{ kinds: ["open_to_work"] }, { kinds: ["community"] }];
  }
  if (segment === "jobs") return [{ kinds: ["hiring"] }];
  if (segment === "community") return [{ kinds: ["community"] }];
  // Job seeker "All Posts": Jobs first, then Workplace + Community
  // interleaved by recency (both were priority 1 in the old sort).
  return [{ kinds: ["hiring"] }, { kinds: ["workplace", "community"] }];
}

/** Every kind a role + segment can show (for client-side guards). */
export function segmentKinds(isHiring: boolean, segment: FeedSegment): Set<FeedPostKind> {
  return new Set(segmentGroups(isHiring, segment).flatMap((g) => g.kinds));
}

/**
 * PostgREST or-filter matching one post kind, replicating
 * dbRowToVideoPost + postKindOf: an explicit post_kind wins;
 * legacy rows (post_kind null) fall back to is_workplace_video,
 * then the tag. post_kind values are constrained by the
 * validate_post_kind trigger to the four kinds or null.
 */
export function kindOrFilter(kind: FeedPostKind): string {
  switch (kind) {
    case "hiring":
      return "post_kind.eq.hiring,and(post_kind.is.null,is_workplace_video.eq.false,tag.eq.hiring)";
    case "workplace":
      return "post_kind.eq.workplace,and(post_kind.is.null,is_workplace_video.eq.true)";
    case "open_to_work":
      return "post_kind.eq.open_to_work";
    default:
      return "post_kind.eq.community,and(post_kind.is.null,is_workplace_video.eq.false,tag.neq.hiring)";
  }
}

/** Or-filter for a whole priority group (one or more kinds). */
export function groupOrFilter(group: FeedKindGroup): string {
  return group.kinds.map(kindOrFilter).join(",");
}

/**
 * Or-filter keeping every post the old client expiry rule kept.
 * Hiring jobs (tag hiring or post_kind hiring) must not be
 * expired: explicit expires_at in the future, else a deadline
 * today or later (end of that day), else created within 30 days.
 * Non-hiring posts always pass. Mirrors isJobAcceptingApplications
 * with is_public and hidden_from_feed already applied.
 */
export function expiryGuardOr(now: Date = new Date()): string {
  const nowIso = now.toISOString();
  const today = toIsoDate(now);
  const cutoff = addDays(now, -30).toISOString();
  const notExpired = [
    `expires_at.gt.${nowIso}`,
    `and(expires_at.is.null,deadline.gte.${today})`,
    `and(expires_at.is.null,deadline.is.null,created_at.gt.${cutoff})`,
  ].join(",");
  const notHiringJob = "and(tag.neq.hiring,or(post_kind.neq.hiring,post_kind.is.null))";
  return `${notHiringJob},${notExpired}`;
}

/**
 * Or-filter for one job type against the comma-joined job_type
 * column ("full-time,part-time"): exact token match at any
 * position, never a substring of another token.
 */
export function jobTypeOrFilter(jobType: string): string {
  const t = jobType.replace(/[%_"]/g, "");
  // Patterns contain commas, which separate or() conditions, so
  // each pattern is double-quoted for PostgREST.
  return [
    `job_type.eq.${t}`,
    `job_type.ilike."${t},%"`,
    `job_type.ilike."%,${t}"`,
    `job_type.ilike."%,${t},%"`,
  ].join(",");
}

/** Filters that cannot be expressed exactly in the posts query. */
export function usesClientOnlyFilters(filters: FeedFilters, search: string): boolean {
  return (
    tokeniseQuery(search).length > 0 ||
    filters.distanceKm > 0 ||
    filters.language !== "" ||
    filters.availability !== "" ||
    filters.hasVideo
  );
}

/** Cache key for one feed view; any change resets pagination. */
export function feedKeyOf(input: {
  isHiring: boolean;
  segment: FeedSegment;
  search: string;
  filters: FeedFilters;
  userId: string | null;
}): string {
  return JSON.stringify({
    hiring: input.isHiring,
    segment: input.segment,
    search: input.search.trim().toLowerCase(),
    filters: input.filters,
    userId: input.userId ?? "",
  });
}

// ----- Client pipeline (search mode + guards) -----

/** The old priority sort: primary kind first, then newest first. */
export function sortFeedPosts(posts: readonly VideoPost[], isHiring: boolean): VideoPost[] {
  const priority = (p: VideoPost) => {
    const k = postKindOf(p);
    if (isHiring) {
      if (k === "open_to_work") return 0;
      if (k === "hiring") return 1;
      return 2;
    }
    return k === "hiring" ? 0 : 1;
  };
  return [...posts].sort((a, b) => {
    const d = priority(a) - priority(b);
    if (d !== 0) return d;
    return (b.createdAtIso ?? "").localeCompare(a.createdAtIso ?? "");
  });
}

/** True when a post is a hiring job the expiry rule applies to. */
export function isExpiringJobPost(post: Pick<VideoPost, "tag" | "postKind">): boolean {
  return post.tag === "hiring" || post.postKind === "hiring";
}

/** Own posts are hidden, except your own job on the seeker side. */
export function isOwnPostHiddenFromFeed(
  post: Pick<VideoPost, "userId" | "tag" | "postKind">,
  userId: string | null,
  isHiring: boolean,
): boolean {
  if (!userId || post.userId !== userId) return false;
  // Same account, seeker side: show your employer job so the feed
  // is not confusingly empty. The card shows Manage Job, never
  // Apply, for your own job.
  if (!isHiring && postKindOf(post) === "hiring") return false;
  return true;
}

/**
 * The exact pre-pagination Feed pipeline over an in-memory list:
 * drop hidden and own posts, drop expired hiring jobs, apply the
 * segment, then structured filters plus tokenised search, then
 * the priority sort. Search mode runs this over scanned server
 * pages; browse mode relies on the query instead.
 */
export function filterFeedPostsClient(
  posts: readonly VideoPost[],
  input: {
    userId: string | null;
    isHiring: boolean;
    segment: FeedSegment;
    search: string;
    filters: FeedFilters;
    authorMeta: Record<string, AuthorMeta>;
    viewerCity: string;
  }
): VideoPost[] {
  const kinds = segmentKinds(input.isHiring, input.segment);
  const tokens = tokeniseQuery(input.search);
  const visible = dedupePostsById(
    posts.filter((p) => !p.hiddenFromFeed && !isOwnPostHiddenFromFeed(p, input.userId, input.isHiring))
  ).filter((p) => {
    if (!kinds.has(postKindOf(p))) return false;
    if (!isExpiringJobPost(p)) return true;
    return isJobAcceptingApplications({
      deadline: p.deadline ?? null,
      expires_at: p.expiresAt ?? null,
      created_at: p.createdAtIso ?? null,
      is_public: true,
      hidden_from_feed: p.hiddenFromFeed ?? false,
    });
  });
  const matched = visible.filter((p) => {
    const author = input.authorMeta[p.userId] ?? EMPTY_AUTHOR_META;
    return (
      postMatchesFilters(p, input.filters, author, input.viewerCity) &&
      matchesTokens(postSearchFields(p, author), tokens)
    );
  });
  return sortFeedPosts(matched, input.isHiring);
}
