import { describe, expect, it } from "vitest";
import {
  isBackToFeedTabRoot,
  isTabRootPath,
  isTabRootSentinel,
  shouldGoFeedOnPop,
} from "./tabBack";

describe("tab root paths", () => {
  it("covers the five tab destinations", () => {
    for (const path of ["/feed", "/upload", "/messages", "/notifications", "/profile"]) {
      expect(isTabRootPath(path)).toBe(true);
    }
  });

  it("excludes detail and utility pages", () => {
    for (const path of ["/post/123", "/user/abc", "/settings", "/my-jobs", "/terms", "/signin"]) {
      expect(isTabRootPath(path)).toBe(false);
    }
  });

  it("sends every non-Feed tab root back to Feed", () => {
    expect(isBackToFeedTabRoot("/feed")).toBe(false);
    expect(isBackToFeedTabRoot("/messages")).toBe(true);
    expect(isBackToFeedTabRoot("/profile")).toBe(true);
    expect(isBackToFeedTabRoot("/settings")).toBe(false);
  });
});

describe("popstate decision", () => {
  it("goes to Feed when back lands on a non-Feed tab root entry", () => {
    expect(shouldGoFeedOnPop(null, "/messages")).toBe(true);
    expect(shouldGoFeedOnPop(null, "/notifications")).toBe(true);
    expect(shouldGoFeedOnPop({ idx: 3 }, "/upload")).toBe(true);
  });

  it("stays put when back lands on the sentinel (arriving from a detail page)", () => {
    expect(shouldGoFeedOnPop({ rcTabRoot: "/messages" }, "/messages")).toBe(false);
  });

  it("never redirects from Feed, so back can exit naturally", () => {
    expect(shouldGoFeedOnPop(null, "/feed")).toBe(false);
  });

  it("never redirects from detail pages", () => {
    expect(shouldGoFeedOnPop(null, "/post/123")).toBe(false);
    expect(shouldGoFeedOnPop(null, "/settings")).toBe(false);
  });
});

describe("sentinel state", () => {
  it("recognises only the tab-root marker", () => {
    expect(isTabRootSentinel({ rcTabRoot: "/profile" })).toBe(true);
    expect(isTabRootSentinel(null)).toBe(false);
    expect(isTabRootSentinel({ idx: 1 })).toBe(false);
    expect(isTabRootSentinel("rcTabRoot")).toBe(false);
  });
});
