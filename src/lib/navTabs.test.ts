import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FEED_FILTERS_TARGET,
  FEED_SEARCH_TARGET,
  bottomTabs,
  feedFiltersTarget,
  feedSearchTarget,
  feedSegmentTarget,
  isFeedTabActive,
  isPrimaryTabActive,
  nextTopBarHidden,
  primaryTab,
  searchPlaceholderForMode,
  segmentFromParam,
  topBarSearchMode,
} from "@/lib/navTabs";

describe("primaryTab", () => {
  it("gives employers a Candidates tab into the open to work segment", () => {
    expect(primaryTab(true)).toEqual({
      label: "Candidates",
      segment: "open_to_work",
      to: "/feed?segment=open_to_work",
    });
  });

  it("gives job seekers a Jobs tab into the jobs segment", () => {
    expect(primaryTab(false)).toEqual({
      label: "Jobs",
      segment: "jobs",
      to: "/feed?segment=jobs",
    });
  });
});

describe("segmentFromParam", () => {
  it("accepts each role's own segments", () => {
    expect(segmentFromParam("open_to_work", true)).toBe("open_to_work");
    expect(segmentFromParam("community", true)).toBe("community");
    expect(segmentFromParam("jobs", false)).toBe("jobs");
    expect(segmentFromParam("community", false)).toBe("community");
  });

  it("falls back to all for a segment the role cannot open", () => {
    expect(segmentFromParam("jobs", true)).toBe("all");
    expect(segmentFromParam("open_to_work", false)).toBe("all");
  });

  it("falls back to all for missing or unknown values", () => {
    expect(segmentFromParam(null, true)).toBe("all");
    expect(segmentFromParam(undefined, false)).toBe("all");
    expect(segmentFromParam("", false)).toBe("all");
    expect(segmentFromParam("everything", true)).toBe("all");
  });
});

describe("feedSegmentTarget", () => {
  it("keeps the clean feed URL for the all segment", () => {
    expect(feedSegmentTarget("all")).toBe("/feed");
  });

  it("deep-links other segments through the query parameter", () => {
    expect(feedSegmentTarget("jobs")).toBe("/feed?segment=jobs");
    expect(feedSegmentTarget("open_to_work")).toBe("/feed?segment=open_to_work");
    expect(feedSegmentTarget("community")).toBe("/feed?segment=community");
  });
});

describe("tab active state", () => {
  it("marks the Feed tab active on the plain feed", () => {
    expect(isFeedTabActive("/feed", null, false)).toBe(true);
    expect(isFeedTabActive("/feed", "all", true)).toBe(true);
  });

  it("marks the primary tab active on its segment and the Feed tab inactive", () => {
    expect(isPrimaryTabActive("/feed", "jobs", false)).toBe(true);
    expect(isFeedTabActive("/feed", "jobs", false)).toBe(false);
    expect(isPrimaryTabActive("/feed", "open_to_work", true)).toBe(true);
    expect(isFeedTabActive("/feed", "open_to_work", true)).toBe(false);
  });

  it("marks neither tab active off the feed or on a role-invalid segment", () => {
    expect(isFeedTabActive("/messages", null, false)).toBe(false);
    expect(isPrimaryTabActive("/messages", "jobs", false)).toBe(false);
    expect(isPrimaryTabActive("/feed", "jobs", true)).toBe(false);
    expect(isFeedTabActive("/feed", "jobs", true)).toBe(true);
  });
});

describe("top bar targets and wording", () => {
  it("points search and filters at the Feed", () => {
    expect(FEED_SEARCH_TARGET).toBe("/feed?focus=search");
    expect(FEED_FILTERS_TARGET).toBe("/feed?filters=1");
  });

  it("keeps the role-aware search placeholder wording", () => {
    expect(searchPlaceholderForMode(true)).toBe("Search candidates…");
    expect(searchPlaceholderForMode(false)).toBe("Search jobs…");
  });
});

describe("topBarSearchMode (search lives in the top bar)", () => {
  it("makes the top bar search the real, live input on the Feed", () => {
    expect(topBarSearchMode("/feed")).toBe("live");
  });

  it("keeps the top bar search as a jump button everywhere else", () => {
    expect(topBarSearchMode("/messages")).toBe("jump");
    expect(topBarSearchMode("/profile")).toBe("jump");
    expect(topBarSearchMode("/notifications")).toBe("jump");
    expect(topBarSearchMode("/upload")).toBe("jump");
    expect(topBarSearchMode("/")).toBe("jump");
  });
});

describe("bottomTabs (Step 4.2)", () => {
  it("has five tabs and no Profile tab for job seekers", () => {
    expect(bottomTabs(false).map((t) => t.label)).toEqual([
      "Feed",
      "Jobs",
      "Upload",
      "Messages",
      "Alerts",
    ]);
  });

  it("swaps Jobs for Candidates for employers", () => {
    expect(bottomTabs(true).map((t) => t.label)).toEqual([
      "Feed",
      "Candidates",
      "Upload",
      "Messages",
      "Alerts",
    ]);
    expect(bottomTabs(true)[1].to).toBe("/feed?segment=open_to_work");
  });
});

describe("segment-preserving top bar targets (Step 4.2)", () => {
  it("keeps the Jobs segment when opening filters", () => {
    expect(feedFiltersTarget("?segment=jobs")).toBe("/feed?segment=jobs&filters=1");
    expect(feedFiltersTarget("")).toBe(FEED_FILTERS_TARGET);
  });

  it("keeps the Candidates segment when jumping to search", () => {
    expect(feedSearchTarget("?segment=open_to_work")).toBe(
      "/feed?segment=open_to_work&focus=search"
    );
    expect(feedSearchTarget("")).toBe(FEED_SEARCH_TARGET);
  });
});

describe("nextTopBarHidden", () => {
  it("hides while scrolling down past the threshold", () => {
    expect(nextTopBarHidden(120, 200, false)).toBe(true);
  });

  it("shows again on any scroll up", () => {
    expect(nextTopBarHidden(200, 180, true)).toBe(false);
  });

  it("always shows near the top of the page", () => {
    expect(nextTopBarHidden(50, 4, true)).toBe(false);
    expect(nextTopBarHidden(0, 8, false)).toBe(false);
  });

  it("keeps the current state when the scroll position does not change", () => {
    expect(nextTopBarHidden(300, 300, true)).toBe(true);
    expect(nextTopBarHidden(300, 300, false)).toBe(false);
  });

  it("does not hide for small downward moves near the top", () => {
    expect(nextTopBarHidden(10, 60, false)).toBe(false);
  });
});

describe("Find a job button", () => {
  it("opens the Jobs segment, not the plain Feed", () => {
    const profile = readFileSync("src/pages/Profile.tsx", "utf8");
    expect(profile).toContain("primaryTab(false).to");
    expect(profile).not.toContain('isHiring ? "/upload?mode=hiring" : "/feed"');
    expect(primaryTab(false).to).toBe("/feed?segment=jobs");
  });
});
