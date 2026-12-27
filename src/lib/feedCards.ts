/**
 * Step 3.1: feed card presentation + feed list logic (pure helpers).
 *
 * Claude's prompt A: full-width white cards on a #E8ECF2 band, coloured
 * type badges with text labels (never colour-only), orange reserved for
 * action buttons. Audit additions: a post must never appear twice in the
 * feed, and the "N jobs found" count must count jobs only.
 */

export const FEED_BAND_BG = "#E8ECF2";

export type FeedPostKind =
  | "hiring"
  | "open_to_work"
  | "workplace"
  | "experience"
  | "community";

interface KindFields {
  postKind?: string | null;
  post_kind?: string | null;
  tag?: string | null;
  is_workplace_video?: boolean | null;
}

/** Resolve a post's kind, falling back to the legacy tag. */
export function postKindOf(post: KindFields): FeedPostKind {
  const k = post.postKind ?? post.post_kind;
  if (
    k === "hiring" ||
    k === "open_to_work" ||
    k === "workplace" ||
    k === "experience" ||
    k === "community"
  ) {
    return k;
  }
  if (post.is_workplace_video === true) return "workplace";
  return post.tag === "hiring" ? "hiring" : "community";
}

/**
 * Only a real hiring post is a job listing. Workplace videos are
 * employer posts too, but nobody can apply to a workplace video:
 * showing Apply Now there was Muhammad's 2026-12-27 screenshot bug.
 */
export function isJobListingPost(post: KindFields): boolean {
  return postKindOf(post) === "hiring";
}

export type PostCardCtaKind =
  | "apply"
  | "manage_job"
  | "expired"
  | "view_profile"
  | "message";

export interface PostCardCta {
  kind: PostCardCtaKind;
  label: string;
}

/**
 * Card call-to-action rules for every post kind.
 * Jobs: Apply / Applied states / Manage Job / Expired.
 * Workplace, community, open-to-work and experience posts are not
 * jobs, so they offer View profile and Message instead of Apply.
 */
export function postCardCtas(
  post: KindFields,
  opts: {
    isOwnPost: boolean;
    isExpired?: boolean;
    applyAction?: "apply" | "withdraw" | "reapply";
    applyLabel?: string;
  },
): PostCardCta[] {
  if (isJobListingPost(post)) {
    if (opts.isOwnPost) return [{ kind: "manage_job", label: "Manage Job" }];
    if (opts.isExpired && opts.applyAction !== "withdraw") {
      return [{ kind: "expired", label: "Expired" }];
    }
    return [{ kind: "apply", label: opts.applyLabel || "Apply Now" }];
  }
  if (opts.isOwnPost) return [{ kind: "view_profile", label: "View your profile" }];
  return [
    { kind: "view_profile", label: "View profile" },
    { kind: "message", label: "Message" },
  ];
}

const cleanText = (value: string | null | undefined) =>
  (value ?? "").replace(/\s+/g, " ").trim();

const fallbackTitle = (kind: FeedPostKind) =>
  kind === "workplace"
    ? "Our workplace"
    : kind === "open_to_work"
      ? "Open to work"
      : kind === "experience"
        ? "Experience"
        : "Community post";

/** Short clean title from a caption, never a mid-word 80-char cut. */
export function cleanPostTitle(caption: string | null | undefined, kind: FeedPostKind): string {
  const text = cleanText(caption);
  if (!text) return fallbackTitle(kind);
  const clause = text.match(/^(.{3,60}?)(?::|\.|!|\?|\n)/)?.[1]?.trim();
  if (clause) return clause;
  if (text.length <= 60) return text;
  return fallbackTitle(kind);
}

export interface PostCardText {
  title: string;
  description: string;
}

/**
 * Title + caption for a card without repeating the same text twice.
 * Workplace/community/open-to-work rows store the caption in both
 * job_title (first 80 chars, often cut mid-word) and description.
 * The card shows a short title once and the rest of the caption once.
 */
export function postCardText(post: KindFields & {
  jobTitle?: string | null;
  description?: string | null;
}): PostCardText {
  const kind = postKindOf(post);
  const title = cleanText(post.jobTitle);
  const description = (post.description ?? "").trim();
  if (kind === "hiring") {
    return { title: title || "Job", description };
  }
  const caption = cleanText(description);
  if (!caption) return { title: title || fallbackTitle(kind), description: "" };
  const titleIsCaptionPrefix =
    title.length > 0 &&
    (caption.toLowerCase().startsWith(title.toLowerCase()) ||
      title.toLowerCase().startsWith(caption.slice(0, Math.min(40, caption.length)).toLowerCase()));
  if (!titleIsCaptionPrefix && title && title.length <= 60) {
    return { title, description };
  }
  const shortTitle = cleanPostTitle(caption, kind);
  let rest = caption;
  if (caption.toLowerCase().startsWith(shortTitle.toLowerCase())) {
    rest = caption.slice(shortTitle.length).replace(/^[\s:.\-–—]+/, "").trim();
  }
  return {
    title: shortTitle,
    description: rest && rest.toLowerCase() !== shortTitle.toLowerCase() ? rest : "",
  };
}

export interface PostBadge {
  label: string;
  backgroundColor: string;
  color: string;
}

/** Exact Claude A badge colours; labels stay as text for accessibility. */
export function postBadge(kind: FeedPostKind): PostBadge {
  switch (kind) {
    case "hiring":
      return { label: "JOB", backgroundColor: "#1A2744", color: "#FFFFFF" };
    case "open_to_work":
      return { label: "OPEN TO WORK", backgroundColor: "#15803D", color: "#FFFFFF" };
    case "workplace":
      return { label: "WORKPLACE", backgroundColor: "#0D9488", color: "#FFFFFF" };
    case "experience":
      return { label: "EXPERIENCE", backgroundColor: "#2563EB", color: "#FFFFFF" };
    default:
      return { label: "COMMUNITY", backgroundColor: "#64748B", color: "#FFFFFF" };
  }
}

/**
 * Remove duplicate posts by id (first occurrence wins, order preserved).
 * Guards against duplicated rows/merges ever rendering the same card twice.
 */
export function dedupePostsById<T extends { id: string }>(posts: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const p of posts) {
    if (!p.id) {
      out.push(p);
      continue;
    }
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

/** Posts with the given ids removed (e.g. recommended posts shown above). */
export function withoutPosts<T extends { id: string }>(
  posts: T[],
  excludeIds: ReadonlySet<string>
): T[] {
  if (excludeIds.size === 0) return posts;
  return posts.filter((p) => !excludeIds.has(p.id));
}

export interface FeedCounts {
  jobs: number;
  openToWork: number;
  workplace: number;
  community: number;
  total: number;
}

export function countByKind(posts: KindFields[]): FeedCounts {
  const counts: FeedCounts = { jobs: 0, openToWork: 0, workplace: 0, community: 0, total: 0 };
  for (const p of posts) {
    counts.total += 1;
    switch (postKindOf(p)) {
      case "hiring":
        counts.jobs += 1;
        break;
      case "open_to_work":
        counts.openToWork += 1;
        break;
      case "workplace":
        counts.workplace += 1;
        break;
      default:
        counts.community += 1;
    }
  }
  return counts;
}

const plural = (n: number, one: string, many: string, more = false) =>
  `${n}${more ? "+" : ""} ${n === 1 && !more ? one : many}`;

export type FeedSegment = "all" | "jobs" | "open_to_work" | "community";

/**
 * Honest feed count label from kind counts. "Jobs found" counts
 * job posts only: community and workplace posts are named
 * separately instead of inflating the number. With paginated
 * data the counts come from exact server head counts; in search
 * mode they count the matches found, and `truncated` adds a "+"
 * when the scan cap stopped early so the label never pretends
 * to be a global total.
 */
export function feedCountLabelFromCounts(
  c: FeedCounts,
  opts: { segment: FeedSegment; isHiring: boolean; truncated?: boolean }
): string {
  const more = opts.truncated === true;
  if (opts.isHiring) {
    const parts: string[] = [];
    if (c.openToWork > 0) parts.push(`${c.openToWork}${more ? "+" : ""} open to work`);
    if (c.community > 0)
      parts.push(plural(c.community, "community post", "community posts", more));
    return parts.length ? parts.join(" · ") : "0 posts";
  }
  if (opts.segment === "jobs") return `${plural(c.jobs, "job", "jobs", more)} found`;
  if (opts.segment === "community")
    return plural(c.community, "community post", "community posts", more);
  const parts: string[] = [];
  if (c.jobs > 0) parts.push(plural(c.jobs, "job", "jobs", more));
  if (c.workplace > 0) parts.push(plural(c.workplace, "workplace post", "workplace posts", more));
  if (c.community > 0) parts.push(plural(c.community, "community post", "community posts", more));
  return parts.length ? parts.join(" · ") : "0 jobs found";
}

/**
 * Neutral label while the first feed load is still in flight.
 * Counts must never claim "0 jobs found" before the fetch has
 * completed: an empty result and a pending result look the
 * same in the totals, so the label says loading instead.
 */
export function feedLoadingLabel(opts: { segment: FeedSegment; isHiring: boolean }): string {
  if (!opts.isHiring && opts.segment === "jobs") return "Loading jobs…";
  if (!opts.isHiring && opts.segment === "community") return "Loading posts…";
  return "Loading posts…";
}

/** Count label from an in-memory post list (pre-pagination callers). */
export function feedCountLabel(
  posts: KindFields[],
  opts: { segment: FeedSegment; isHiring: boolean }
): string {
  return feedCountLabelFromCounts(countByKind(posts), opts);
}
