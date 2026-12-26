import { describe, expect, it } from "vitest";
import { isUuidLike, resolveRouteAlias, ROUTE_ALIAS_PATHS } from "./routeAliases";

describe("resolveRouteAlias", () => {
  it("redirects the guessed tab addresses that used to 404", () => {
    expect(resolveRouteAlias("/candidates")).toBe("/feed?segment=open_to_work");
    expect(resolveRouteAlias("/jobs")).toBe("/feed?segment=jobs");
    expect(resolveRouteAlias("/alerts")).toBe("/notifications");
  });

  it("keeps ?mode= from email and push links", () => {
    expect(resolveRouteAlias("/candidates", "?mode=hiring")).toBe(
      "/feed?segment=open_to_work&mode=hiring",
    );
    expect(resolveRouteAlias("/alerts", "?mode=seeker")).toBe(
      "/notifications?mode=seeker",
    );
  });

  it("lets an explicit incoming parameter win over the alias default", () => {
    expect(resolveRouteAlias("/jobs", "?segment=community")).toBe(
      "/feed?segment=community",
    );
  });

  it("preserves the hash", () => {
    expect(resolveRouteAlias("/home", "", "#top")).toBe("/feed#top");
  });

  it("maps id aliases to the real detail routes", () => {
    const id = "bde8db6b-201f-471b-a1e6-bf1f735ba758";
    expect(resolveRouteAlias(`/profile/${id}`)).toBe(`/user/${id}`);
    expect(resolveRouteAlias(`/users/${id}`)).toBe(`/user/${id}`);
    expect(resolveRouteAlias(`/job/${id}`)).toBe(`/post/${id}`);
    expect(resolveRouteAlias(`/jobs/${id}`)).toBe(`/post/${id}`);
    expect(resolveRouteAlias(`/posts/${id}`, "?mode=seeker")).toBe(
      `/post/${id}?mode=seeker`,
    );
    expect(resolveRouteAlias(`/my-jobs/${id}`)).toBe(
      `/my-jobs/${id}/applications`,
    );
  });

  it("tolerates a trailing slash", () => {
    expect(resolveRouteAlias("/candidates/")).toBe("/feed?segment=open_to_work");
  });

  it("returns null for real routes and unknown paths", () => {
    expect(resolveRouteAlias("/feed")).toBeNull();
    expect(resolveRouteAlias("/user/abc")).toBeNull();
    expect(resolveRouteAlias("/totally-unknown")).toBeNull();
    expect(resolveRouteAlias("/")).toBeNull();
  });

  it("registers every static alias for the router", () => {
    expect(ROUTE_ALIAS_PATHS).toContain("/candidates");
    expect(ROUTE_ALIAS_PATHS.length).toBeGreaterThan(15);
    for (const path of ROUTE_ALIAS_PATHS) {
      expect(resolveRouteAlias(path)).not.toBeNull();
    }
  });
});

describe("isUuidLike", () => {
  it("accepts uuids and rejects names and junk", () => {
    expect(isUuidLike("bde8db6b-201f-471b-a1e6-bf1f735ba758")).toBe(true);
    expect(isUuidLike("Test Docx Seeker")).toBe(false);
    expect(isUuidLike("abc")).toBe(false);
    expect(isUuidLike(undefined)).toBe(false);
    expect(isUuidLike(null)).toBe(false);
  });
});
