import { describe, it, expect } from "vitest";
import {
  FEED_BAND_BG,
  postKindOf,
  postBadge,
  dedupePostsById,
  withoutPosts,
  countByKind,
  feedCountLabel,
  feedCountLabelFromCounts,
  feedLoadingLabel,
  isJobListingPost,
  postCardCtas,
  postCardText,
  cleanPostTitle,
} from "./feedCards";
import { withApplied, selectHasApplied } from "./appliedJobs";

describe("postKindOf", () => {
  it("prefers postKind and falls back to tag", () => {
    expect(postKindOf({ postKind: "workplace", tag: "hiring" })).toBe("workplace");
    expect(postKindOf({ postKind: null, tag: "hiring" })).toBe("hiring");
    expect(postKindOf({})).toBe("community");
    expect(postKindOf({ postKind: "experience" })).toBe("experience");
  });
});

describe("postBadge (Claude A colours)", () => {
  it("uses the exact badge colours with text labels", () => {
    expect(postBadge("hiring")).toEqual({ label: "JOB", backgroundColor: "#1A2744", color: "#FFFFFF" });
    expect(postBadge("open_to_work")).toEqual({ label: "OPEN TO WORK", backgroundColor: "#15803D", color: "#FFFFFF" });
    expect(postBadge("workplace")).toEqual({ label: "WORKPLACE", backgroundColor: "#0D9488", color: "#FFFFFF" });
    expect(postBadge("experience")).toEqual({ label: "EXPERIENCE", backgroundColor: "#2563EB", color: "#FFFFFF" });
    expect(postBadge("community")).toEqual({ label: "COMMUNITY", backgroundColor: "#64748B", color: "#FFFFFF" });
    expect(FEED_BAND_BG).toBe("#E8ECF2");
  });
});

describe("dedupePostsById", () => {
  it("keeps the first occurrence and preserves order", () => {
    const posts = [{ id: "a" }, { id: "b" }, { id: "a" }, { id: "c" }, { id: "b" }];
    expect(dedupePostsById(posts).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });
  it("leaves unique lists untouched", () => {
    const posts = [{ id: "x" }, { id: "y" }];
    expect(dedupePostsById(posts)).toEqual(posts);
  });
});

describe("withoutPosts", () => {
  it("removes recommended ids from the main list", () => {
    const posts = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(withoutPosts(posts, new Set(["b"])).map((p) => p.id)).toEqual(["a", "c"]);
    expect(withoutPosts(posts, new Set())).toBe(posts);
  });
});

describe("feed counts", () => {
  const mixed = [
    { postKind: "hiring" },
    { postKind: "hiring" },
    { postKind: "hiring" },
    { postKind: "community" },
    { postKind: "community" },
    { postKind: "workplace" },
  ];
  it("counts jobs separately from other posts", () => {
    expect(countByKind(mixed)).toEqual({
      jobs: 3,
      openToWork: 0,
      workplace: 1,
      community: 2,
      total: 6,
    });
  });
  it("'jobs found' counts jobs only (audit: 6 shown, 3 real jobs)", () => {
    expect(feedCountLabel(mixed, { segment: "jobs", isHiring: false })).toBe("3 jobs found");
  });
  it("all-posts label names each kind instead of inflating the job count", () => {
    expect(feedCountLabel(mixed, { segment: "all", isHiring: false })).toBe(
      "3 jobs · 1 workplace post · 2 community posts"
    );
  });
  it("community segment counts community posts", () => {
    expect(feedCountLabel(mixed, { segment: "community", isHiring: false })).toBe(
      "2 community posts"
    );
  });
  it("employer label breaks down open-to-work and community", () => {
    const employerFeed = [{ postKind: "open_to_work" }, { postKind: "open_to_work" }, { postKind: "community" }];
    expect(feedCountLabel(employerFeed, { segment: "all", isHiring: true })).toBe(
      "2 open to work · 1 community post"
    );
    expect(feedCountLabel([], { segment: "all", isHiring: true })).toBe("0 posts");
    expect(feedCountLabel([], { segment: "all", isHiring: false })).toBe("0 jobs found");
  });
});

describe("feedCountLabelFromCounts (paginated totals)", () => {
  const counts = { jobs: 45, openToWork: 12, workplace: 3, community: 7, total: 67 };

  it("labels exact server totals like the in-memory label", () => {
    expect(feedCountLabelFromCounts(counts, { segment: "jobs", isHiring: false })).toBe(
      "45 jobs found"
    );
    expect(feedCountLabelFromCounts(counts, { segment: "all", isHiring: true })).toBe(
      "12 open to work · 7 community posts"
    );
  });

  it("marks capped search counts with a plus instead of faking a total", () => {
    expect(
      feedCountLabelFromCounts(counts, { segment: "jobs", isHiring: false, truncated: true })
    ).toBe("45+ jobs found");
    expect(
      feedCountLabelFromCounts(
        { ...counts, jobs: 1 },
        { segment: "jobs", isHiring: false, truncated: true }
      )
    ).toBe("1+ jobs found");
  });
});

describe("feedLoadingLabel", () => {
  it("never claims zero results while the first load is pending", () => {
    expect(feedLoadingLabel({ segment: "jobs", isHiring: false })).toBe("Loading jobs…");
    expect(feedLoadingLabel({ segment: "all", isHiring: false })).toBe("Loading posts…");
    expect(feedLoadingLabel({ segment: "community", isHiring: false })).toBe("Loading posts…");
    expect(feedLoadingLabel({ segment: "all", isHiring: true })).toBe("Loading posts…");
  });
});

describe("applied-state store helpers", () => {
  it("withApplied adds and removes without mutating the original", () => {
    const start = new Set(["job-1"]);
    const added = withApplied(start, "job-2", true);
    expect([...added].sort()).toEqual(["job-1", "job-2"]);
    expect([...start]).toEqual(["job-1"]);
    expect([...withApplied(added, "job-1", false)]).toEqual(["job-2"]);
  });
  it("selectHasApplied reads the shared set", () => {
    const state = { appliedIds: new Set(["job-9"]) };
    expect(selectHasApplied(state, "job-9")).toBe(true);
    expect(selectHasApplied(state, "job-1")).toBe(false);
  });
});


describe("workplace card CTA and text (Muhammad screenshot 2026-12-27)", () => {
  const workplace = {
    postKind: "workplace",
    tag: "hiring",
    jobTitle:
      "Example workplace video: Show candidates your team and workplace before the firs",
    description:
      "Example workplace video: Show candidates your team and workplace before the first interview. Create a free account on Reelcruiter and add at least one short video.",
  };

  it("workplace is not a job listing and never offers Apply", () => {
    expect(isJobListingPost(workplace)).toBe(false);
    expect(postKindOf({ tag: "hiring", is_workplace_video: true })).toBe("workplace");
    const ctas = postCardCtas(workplace, { isOwnPost: false });
    expect(ctas.map((c) => c.label)).toEqual(["View profile", "Message"]);
    expect(ctas.map((c) => c.label)).not.toContain("Apply Now");
    expect(postCardCtas(workplace, { isOwnPost: true }).map((c) => c.label)).toEqual([
      "View your profile",
    ]);
  });

  it("community and open-to-work offer profile/message, jobs keep apply states", () => {
    for (const postKind of ["community", "open_to_work", "experience"]) {
      expect(postCardCtas({ postKind }, { isOwnPost: false }).map((c) => c.kind)).toEqual([
        "view_profile",
        "message",
      ]);
    }
    const job = { postKind: "hiring", tag: "hiring" };
    expect(isJobListingPost(job)).toBe(true);
    expect(postCardCtas(job, { isOwnPost: false, applyLabel: "Applied · Withdraw" })).toEqual([
      { kind: "apply", label: "Applied · Withdraw" },
    ]);
    expect(postCardCtas(job, { isOwnPost: true })).toEqual([
      { kind: "manage_job", label: "Manage Job" },
    ]);
    expect(
      postCardCtas(job, { isOwnPost: false, isExpired: true, applyAction: "apply" }),
    ).toEqual([{ kind: "expired", label: "Expired" }]);
    expect(
      postCardCtas(job, {
        isOwnPost: false,
        isExpired: true,
        applyAction: "withdraw",
        applyLabel: "Shortlisted · Withdraw",
      }),
    ).toEqual([{ kind: "apply", label: "Shortlisted · Withdraw" }]);
  });

  it("title and caption are not duplicated or cut mid-word", () => {
    const text = postCardText(workplace);
    expect(text.title).toBe("Example workplace video");
    expect(text.description).toBe(
      "Show candidates your team and workplace before the first interview. Create a free account on Reelcruiter and add at least one short video.",
    );
    expect(text.title).not.toContain("firs");
    expect(cleanPostTitle(workplace.description, "workplace")).toBe("Example workplace video");
    expect(postCardText({ postKind: "hiring", jobTitle: "Barista", description: "Barista wanted" })).toEqual({
      title: "Barista",
      description: "Barista wanted",
    });
  });
});
