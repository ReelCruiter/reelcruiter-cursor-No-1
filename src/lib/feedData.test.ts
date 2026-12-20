import { describe, expect, it, vi } from "vitest";

// feedData pulls in applications/jobExpiry (pure) plus models;
// mock the Supabase client so module load never needs env vars.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({}) },
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      getSession: async () => ({ data: { session: null } }),
    },
  },
}));

import {
  buildPostStats,
  chunkIds,
  expiryGuardOr,
  feedKeyOf,
  filterFeedPostsClient,
  groupOrFilter,
  jobTypeOrFilter,
  kindOrFilter,
  mergeFeedPages,
  segmentGroups,
  sortFeedPosts,
  usesClientOnlyFilters,
} from "@/lib/feedData";
import { EMPTY_FILTERS } from "@/lib/searchFilters";
import type { VideoPost } from "@/lib/models";

const post = (patch: Partial<VideoPost>): VideoPost => ({
  id: "p1",
  userId: "u1",
  userName: "Member",
  userAvatar: "",
  userTitle: "",
  tag: "job-seeker",
  postKind: "community",
  description: "",
  category: "",
  jobTitle: "Title",
  location: { city: "Amsterdam", country: "Netherlands" },
  jobType: "full-time",
  videoUrl: "u1/v.mp4",
  thumbnail: "",
  likes: 0,
  comments: 0,
  saved: false,
  createdAt: "1d ago",
  daysAgo: 1,
  createdAtIso: "2026-12-19T10:00:00.000Z",
  ...patch,
});

describe("chunkIds", () => {
  it("chunks author ids at 100 per query and dedupes", () => {
    const ids = Array.from({ length: 250 }, (_, i) => `u${i}`);
    const chunks = chunkIds([...ids, "u0", ""]);
    expect(chunks.map((c) => c.length)).toEqual([100, 100, 50]);
    expect(chunks[0][0]).toBe("u0");
  });

  it("returns no chunks for an empty set", () => {
    expect(chunkIds([])).toEqual([]);
  });
});

describe("mergeFeedPages", () => {
  it("appends a page without duplicating overlapping posts", () => {
    const page1 = [post({ id: "a" }), post({ id: "b" })];
    const page2 = [post({ id: "b" }), post({ id: "c" })];
    expect(mergeFeedPages(page1, page2).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps existing order when a page is refetched", () => {
    const existing = [post({ id: "a" }), post({ id: "b" })];
    expect(mergeFeedPages(existing, existing).map((p) => p.id)).toEqual(["a", "b"]);
  });
});

describe("buildPostStats", () => {
  it("maps batched like and comment rows to counts and my-likes", () => {
    const stats = buildPostStats(
      ["p1", "p2", "p3"],
      [
        { post_id: "p1", user_id: "me" },
        { post_id: "p1", user_id: "other" },
        { post_id: "p2", user_id: "other" },
        { post_id: "unknown", user_id: "me" },
      ],
      [{ post_id: "p1" }, { post_id: "p1" }, { post_id: "p3" }],
      "me"
    );
    expect(stats.p1).toEqual({ likes: 2, comments: 2, likedByMe: true });
    expect(stats.p2).toEqual({ likes: 1, comments: 0, likedByMe: false });
    expect(stats.p3).toEqual({ likes: 0, comments: 1, likedByMe: false });
  });

  it("signed-out viewers never get likedByMe", () => {
    const stats = buildPostStats(["p1"], [{ post_id: "p1", user_id: "x" }], [], null);
    expect(stats.p1.likedByMe).toBe(false);
  });
});

describe("segmentGroups", () => {
  it("orders employer All Posts as open-to-work, then community", () => {
    expect(segmentGroups(true, "all")).toEqual([
      { kinds: ["open_to_work"] },
      { kinds: ["community"] },
    ]);
  });

  it("orders seeker All Posts as jobs, then workplace and community", () => {
    expect(segmentGroups(false, "all")).toEqual([
      { kinds: ["hiring"] },
      { kinds: ["workplace", "community"] },
    ]);
  });

  it("single-kind segments stay single", () => {
    expect(segmentGroups(false, "jobs")).toEqual([{ kinds: ["hiring"] }]);
    expect(segmentGroups(true, "open_to_work")).toEqual([{ kinds: ["open_to_work"] }]);
    expect(segmentGroups(false, "community")).toEqual([{ kinds: ["community"] }]);
  });
});

describe("server filter strings", () => {
  it("kind filters replicate the legacy post_kind fallback", () => {
    expect(kindOrFilter("hiring")).toContain("post_kind.eq.hiring");
    expect(kindOrFilter("hiring")).toContain("tag.eq.hiring");
    expect(kindOrFilter("workplace")).toContain("is_workplace_video.eq.true");
    expect(kindOrFilter("community")).toContain("tag.neq.hiring");
    expect(groupOrFilter({ kinds: ["workplace", "community"] })).toContain(",");
  });

  it("job type filter matches whole tokens only", () => {
    const f = jobTypeOrFilter("part-time");
    expect(f).toContain("job_type.eq.part-time");
    // Commas inside patterns are quoted so PostgREST does not
    // read them as condition separators.
    expect(f).toContain('job_type.ilike."part-time,%"');
    expect(f).toContain('job_type.ilike."%,part-time"');
    expect(f).toContain('job_type.ilike."%,part-time,%"');
  });

  it("expiry guard keeps non-hiring posts and unexpired jobs", () => {
    const guard = expiryGuardOr(new Date("2026-12-20T12:00:00.000Z"));
    expect(guard).toContain("tag.neq.hiring");
    expect(guard).toContain("expires_at.gt.2026-12-20T12:00:00.000Z");
    expect(guard).toContain("deadline.gte.2026-12-20");
    expect(guard).toContain("created_at.gt.2026-11-20");
  });
});

describe("usesClientOnlyFilters", () => {
  it("browse mode when nothing client-only is active", () => {
    expect(usesClientOnlyFilters(EMPTY_FILTERS, "")).toBe(false);
    expect(usesClientOnlyFilters({ ...EMPTY_FILTERS, city: "Amsterdam" }, "")).toBe(false);
  });

  it("search mode for text, distance, language, availability, has-video", () => {
    expect(usesClientOnlyFilters(EMPTY_FILTERS, "waiter")).toBe(true);
    expect(usesClientOnlyFilters({ ...EMPTY_FILTERS, distanceKm: 25 }, "")).toBe(true);
    expect(usesClientOnlyFilters({ ...EMPTY_FILTERS, language: "Dutch" }, "")).toBe(true);
    expect(usesClientOnlyFilters({ ...EMPTY_FILTERS, availability: "immediate" }, "")).toBe(true);
    expect(usesClientOnlyFilters({ ...EMPTY_FILTERS, hasVideo: true }, "")).toBe(true);
  });
});

describe("feedKeyOf", () => {
  it("changes with segment, search, filters and viewer", () => {
    const base = {
      isHiring: false,
      segment: "all" as const,
      search: "",
      filters: EMPTY_FILTERS,
      userId: "me",
    };
    expect(feedKeyOf(base)).toBe(feedKeyOf({ ...base }));
    expect(feedKeyOf(base)).not.toBe(feedKeyOf({ ...base, segment: "jobs" }));
    expect(feedKeyOf(base)).not.toBe(feedKeyOf({ ...base, search: "waiter" }));
    expect(feedKeyOf(base)).not.toBe(feedKeyOf({ ...base, userId: null }));
  });
});

describe("sortFeedPosts", () => {
  it("puts the primary kind first, then newest first", () => {
    const olderJob = post({
      id: "job-old",
      tag: "hiring",
      postKind: "hiring",
      createdAtIso: "2026-12-10T10:00:00.000Z",
      daysAgo: 10,
    });
    const newerCommunity = post({
      id: "com-new",
      createdAtIso: "2026-12-20T10:00:00.000Z",
      daysAgo: 0,
    });
    const newerJob = post({
      id: "job-new",
      tag: "hiring",
      postKind: "hiring",
      createdAtIso: "2026-12-19T10:00:00.000Z",
      daysAgo: 1,
    });
    const sorted = sortFeedPosts([newerCommunity, olderJob, newerJob], false);
    expect(sorted.map((p) => p.id)).toEqual(["job-new", "job-old", "com-new"]);
  });

  it("employers see open-to-work before community", () => {
    const community = post({ id: "c", createdAtIso: "2026-12-20T10:00:00.000Z" });
    const open = post({
      id: "o",
      postKind: "open_to_work",
      createdAtIso: "2026-12-01T10:00:00.000Z",
    });
    expect(sortFeedPosts([community, open], true).map((p) => p.id)).toEqual(["o", "c"]);
  });
});

describe("filterFeedPostsClient (search mode pipeline)", () => {
  const waiter = post({
    id: "w",
    postKind: "open_to_work",
    jobTitle: "Waiter looking for work",
    location: { city: "Zaandam", country: "Netherlands" },
    userId: "seeker1",
  });
  const cook = post({
    id: "k",
    postKind: "open_to_work",
    jobTitle: "Cook",
    location: { city: "Amsterdam", country: "Netherlands" },
    userId: "seeker2",
  });
  const expiredJob = post({
    id: "x",
    tag: "hiring",
    postKind: "hiring",
    jobTitle: "Old job",
    createdAtIso: "2026-01-01T10:00:00.000Z",
    userId: "emp1",
  });

  it("tokenised search matches across fields, like before", () => {
    const out = filterFeedPostsClient([waiter, cook], {
      userId: "emp",
      isHiring: true,
      segment: "all",
      search: "waiter Zaandam",
      filters: EMPTY_FILTERS,
      authorMeta: {},
      viewerCity: "",
    });
    expect(out.map((p) => p.id)).toEqual(["w"]);
  });

  it("drops expired hiring jobs and own posts", () => {
    const out = filterFeedPostsClient([expiredJob, waiter], {
      userId: "seeker1",
      isHiring: false,
      segment: "all",
      search: "",
      filters: EMPTY_FILTERS,
      authorMeta: {},
      viewerCity: "",
    });
    expect(out).toEqual([]);
  });

  it("language filter uses author meta", () => {
    const out = filterFeedPostsClient([waiter, cook], {
      userId: "emp",
      isHiring: true,
      segment: "all",
      search: "",
      filters: { ...EMPTY_FILTERS, language: "Dutch" },
      authorMeta: {
        seeker1: { languages: ["Dutch"], availability: "", hasIntroVideo: false },
        seeker2: { languages: ["English"], availability: "", hasIntroVideo: false },
      },
      viewerCity: "",
    });
    expect(out.map((p) => p.id)).toEqual(["w"]);
  });
});
