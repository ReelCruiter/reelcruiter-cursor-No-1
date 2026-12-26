import { describe, expect, it } from "vitest";
import { resolvePostDetailView } from "@/lib/postDetailView";

describe("resolvePostDetailView", () => {
  it("shows loading while the fetch for this id is still in flight", () => {
    expect(
      resolvePostDetailView({ hasPost: false, fetchSettledForId: null, id: "job-1" }),
    ).toBe("loading");
  });

  it("shows loading when a different id settled (navigated post to post)", () => {
    expect(
      resolvePostDetailView({ hasPost: false, fetchSettledForId: "job-0", id: "job-1" }),
    ).toBe("loading");
  });

  it("shows missing only after this id's fetch settled with no post", () => {
    expect(
      resolvePostDetailView({ hasPost: false, fetchSettledForId: "job-1", id: "job-1" }),
    ).toBe("missing");
  });

  it("shows ready whenever a post is present, settled or not", () => {
    expect(
      resolvePostDetailView({ hasPost: true, fetchSettledForId: null, id: "job-1" }),
    ).toBe("ready");
    expect(
      resolvePostDetailView({ hasPost: true, fetchSettledForId: "job-1", id: "job-1" }),
    ).toBe("ready");
  });

  it("shows error, not missing, when this id's fetch failed", () => {
    expect(
      resolvePostDetailView({
        hasPost: false,
        fetchSettledForId: "job-1",
        fetchFailedForId: "job-1",
        id: "job-1",
      }),
    ).toBe("error");
    expect(
      resolvePostDetailView({
        hasPost: true,
        fetchSettledForId: "job-1",
        fetchFailedForId: "job-1",
        id: "job-1",
      }),
    ).toBe("ready");
  });

  it("treats a missing route id as loading, never missing", () => {
    expect(
      resolvePostDetailView({ hasPost: false, fetchSettledForId: null, id: undefined }),
    ).toBe("loading");
  });
});
