import { describe, expect, it } from "vitest";
import {
  classifyMediaErrorCode,
  classifyPlayRejection,
  mediaErrorCodeOf,
  nextVideoRetryStage,
} from "./videoPlaybackError";
import { videoAccessState } from "./videoAccess";

describe("classifyMediaErrorCode", () => {
  it("only decode errors are unsupported (codec)", () => {
    expect(classifyMediaErrorCode(3)).toBe("unsupported"); // MEDIA_ERR_DECODE
  });

  it("src-not-supported is retryable (expired/wrong signed URL also fires code 4)", () => {
    expect(classifyMediaErrorCode(4)).toBe("retryable"); // MEDIA_ERR_SRC_NOT_SUPPORTED
  });

  it("network errors are retryable", () => {
    expect(classifyMediaErrorCode(2)).toBe("retryable"); // MEDIA_ERR_NETWORK
  });

  it("aborts are ignored", () => {
    expect(classifyMediaErrorCode(1)).toBe("ignore"); // MEDIA_ERR_ABORTED
  });

  it("unknown or missing codes fall back to retryable", () => {
    expect(classifyMediaErrorCode(null)).toBe("retryable");
    expect(classifyMediaErrorCode(undefined)).toBe("retryable");
    expect(classifyMediaErrorCode(99)).toBe("retryable");
  });
});

describe("classifyPlayRejection", () => {
  it("NotSupportedError does not condemn the video (source may be expired)", () => {
    expect(classifyPlayRejection({ name: "NotSupportedError" })).toBe("ignore");
    expect(classifyPlayRejection(new DOMException("x", "NotSupportedError"))).toBe(
      "ignore",
    );
  });

  it("autoplay-policy and abort rejections are not failures", () => {
    expect(classifyPlayRejection({ name: "NotAllowedError" })).toBe("ignore");
    expect(classifyPlayRejection({ name: "AbortError" })).toBe("ignore");
  });

  it("unknown rejections do not condemn the video", () => {
    expect(classifyPlayRejection(new Error("boom"))).toBe("ignore");
    expect(classifyPlayRejection(null)).toBe("ignore");
    expect(classifyPlayRejection("nope")).toBe("ignore");
  });
});

describe("mediaErrorCodeOf", () => {
  it("reads the code when present", () => {
    expect(mediaErrorCodeOf({ error: { code: 4 } })).toBe(4);
  });

  it("returns null without an error", () => {
    expect(mediaErrorCodeOf({ error: null })).toBeNull();
    expect(mediaErrorCodeOf({})).toBeNull();
    expect(mediaErrorCodeOf(null)).toBeNull();
    expect(mediaErrorCodeOf(undefined)).toBeNull();
  });
});

describe("videoAccessState with unsupported videos", () => {
  it("unsupported outranks a generic playback error", () => {
    expect(
      videoAccessState({ accessBlocked: false, error: false, playbackFailed: true, unsupported: true }),
    ).toBe("unsupported");
  });

  it("signed-out viewers still get the sign-in lock first", () => {
    expect(
      videoAccessState({ accessBlocked: true, error: false, playbackFailed: false, unsupported: true }),
    ).toBe("locked");
  });

  it("existing states are unchanged without the unsupported flag", () => {
    expect(videoAccessState({ accessBlocked: true, error: false, playbackFailed: false })).toBe("locked");
    expect(videoAccessState({ accessBlocked: false, error: true, playbackFailed: false })).toBe("error");
    expect(videoAccessState({ accessBlocked: false, error: false, playbackFailed: false })).toBe("ready");
  });
});

describe("nextVideoRetryStage", () => {
  it("re-signs, then blob-fetches, then fails honestly", () => {
    expect(nextVideoRetryStage(0)).toBe("resign");
    expect(nextVideoRetryStage(1)).toBe("blob");
    expect(nextVideoRetryStage(2)).toBe("failed");
  });
});
