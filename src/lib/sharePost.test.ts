import { describe, it, expect, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import {
  profileShareUrl,
  postShareUrl,
  copyLinkWithFeedback,
  shareProfile,
} from "./sharePost";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const success = vi.mocked(toast.success);
const error = vi.mocked(toast.error);

function setClipboard(writeText: unknown) {
  Object.defineProperty(navigator, "clipboard", {
    value: writeText === undefined ? undefined : { writeText },
    configurable: true,
  });
}

function setShare(share: unknown) {
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setShare(undefined);
});

describe("share urls", () => {
  it("builds the public profile link", () => {
    expect(profileShareUrl("abc-123")).toBe(`${window.location.origin}/user/abc-123`);
  });

  it("builds the post link", () => {
    expect(postShareUrl("xyz")).toBe(`${window.location.origin}/post/xyz`);
  });
});

describe("copyLinkWithFeedback", () => {
  it("shows the success toast when the Clipboard API works", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    const ok = await copyLinkWithFeedback("https://example.com/x", "Profile link copied");
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith("https://example.com/x");
    expect(success).toHaveBeenCalledWith("Profile link copied");
    expect(error).not.toHaveBeenCalled();
  });

  it("falls back to legacy copy when the Clipboard API rejects", async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    document.execCommand = vi.fn().mockReturnValue(true);
    const ok = await copyLinkWithFeedback("https://example.com/x", "Profile link copied");
    expect(ok).toBe(true);
    expect(success).toHaveBeenCalledWith("Profile link copied");
  });

  it("shows the link in an error toast when every copy path fails", async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    document.execCommand = vi.fn().mockReturnValue(false);
    const ok = await copyLinkWithFeedback("https://example.com/x", "Profile link copied");
    expect(ok).toBe(false);
    expect(error).toHaveBeenCalledWith("Could not copy the link", {
      description: "https://example.com/x",
    });
    expect(success).not.toHaveBeenCalled();
  });
});

describe("shareProfile", () => {
  it("copies the profile link with a confirmation toast when no share sheet exists", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    await shareProfile({ userId: "u1", name: "Emma" });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/user/u1`);
    expect(success).toHaveBeenCalledWith("Profile link copied");
  });

  it("uses the native share sheet when available and does not copy", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    await shareProfile({ userId: "u1", name: "Emma" });
    expect(share).toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  });

  it("falls back to copying when the share sheet fails for a real reason", async () => {
    setShare(vi.fn().mockRejectedValue(new DOMException("nope", "NotAllowedError")));
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    await shareProfile({ userId: "u1", name: "Emma" });
    expect(writeText).toHaveBeenCalled();
    expect(success).toHaveBeenCalledWith("Profile link copied");
  });

  it("does nothing when the user cancels the share sheet", async () => {
    setShare(vi.fn().mockRejectedValue(new DOMException("bye", "AbortError")));
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    await shareProfile({ userId: "u1", name: "Emma" });
    expect(writeText).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
