import { describe, it, expect } from "vitest";
import { profileShareUrl, postShareUrl } from "./sharePost";

describe("share urls", () => {
  it("builds the public profile link", () => {
    expect(profileShareUrl("abc-123")).toBe(`${window.location.origin}/user/abc-123`);
  });

  it("builds the post link", () => {
    expect(postShareUrl("xyz")).toBe(`${window.location.origin}/post/xyz`);
  });
});
