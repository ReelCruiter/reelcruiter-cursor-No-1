import { describe, expect, it, vi } from "vitest";
import {
  VIDEO_DURATION_HINT,
  VIDEO_TOO_LARGE_MESSAGE,
  VIDEO_TOO_LONG_MESSAGE,
  VIDEO_UNPLAYABLE_MESSAGE,
  asVideoFile,
  baseVideoMimeType,
  checkVideoDuration,
  decideCompression,
  inferVideoMimeType,
  isDurationOverLimit,
  isLikelyHevc,
  isVideoFile,
  prepareVideoAttachment,
  prepareVideoForUpload,
  probeVideoElement,
  usableDuration,
  videoStorageMeta,
  type ProbeVideoLike,
  type VideoProbeResult,
} from "@/lib/videoUpload";
import { COMPRESS_OVER_BYTES, MAX_VIDEO_BYTES } from "@/lib/videoCompress";
import type { UploadProgressReporter } from "@/lib/videoUploadProgress";

const MB = 1024 * 1024;

const makeFile = (sizeBytes: number, name = "clip.mp4", type = "video/mp4") =>
  new File([new Uint8Array(sizeBytes)], name, { type });

const probeOf = (result: Partial<VideoProbeResult>) => async (): Promise<VideoProbeResult> => ({
  durationSeconds: 30,
  playable: true,
  width: 1920,
  height: 1080,
  ...result,
});

const makeReporter = () => {
  const reporter: UploadProgressReporter = {
    setStage: vi.fn(),
    setStageProgress: vi.fn(),
    completeStage: vi.fn(),
    reportVideoSize: vi.fn(),
  };
  return reporter;
};

describe("decideCompression", () => {
  it("compresses files over 8MB", () => {
    expect(decideCompression({ sizeBytes: COMPRESS_OVER_BYTES + 1, playable: true })).toEqual({
      compress: true,
      reason: "size",
    });
    expect(decideCompression({ sizeBytes: 45 * MB, playable: true })).toEqual({
      compress: true,
      reason: "size",
    });
  });

  it("skips compression for small playable files", () => {
    expect(decideCompression({ sizeBytes: COMPRESS_OVER_BYTES, playable: true })).toEqual({
      compress: false,
      reason: "none",
    });
    expect(decideCompression({ sizeBytes: 2 * MB, playable: true })).toEqual({
      compress: false,
      reason: "none",
    });
  });

  it("compresses unplayable formats at any size (format conversion)", () => {
    expect(decideCompression({ sizeBytes: 2 * MB, playable: false })).toEqual({
      compress: true,
      reason: "format",
    });
    expect(decideCompression({ sizeBytes: 60 * MB, playable: false })).toEqual({
      compress: true,
      reason: "format",
    });
  });

  it("converts likely HEVC even when small and locally playable", () => {
    // Safari plays HEVC, so the probe passes, but Android viewers
    // may not. A small iPhone clip must still be converted.
    expect(
      decideCompression({ sizeBytes: 2 * MB, playable: true, likelyHevc: true }),
    ).toEqual({ compress: true, reason: "format" });
  });

  it("detects likely HEVC from type and extension", () => {
    expect(isLikelyHevc(makeFile(1, "clip.mov", "video/quicktime"))).toBe(true);
    expect(isLikelyHevc(makeFile(1, "CLIP.MOV", ""))).toBe(true);
    expect(isLikelyHevc(makeFile(1, "clip.mp4", "video/mp4"))).toBe(false);
    expect(isLikelyHevc(makeFile(1, "clip.webm", "video/webm"))).toBe(false);
  });
});

describe("duration cap", () => {
  it("rejects over 60 seconds and allows 60 and unknown durations", () => {
    expect(isDurationOverLimit(61)).toBe(true);
    expect(isDurationOverLimit(120)).toBe(true);
    expect(isDurationOverLimit(60)).toBe(false);
    expect(isDurationOverLimit(60.4)).toBe(false);
    expect(isDurationOverLimit(30)).toBe(false);
    expect(isDurationOverLimit(null)).toBe(false);
  });

  it("checkVideoDuration returns the exact user message", async () => {
    const result = await checkVideoDuration(makeFile(1 * MB), probeOf({ durationSeconds: 75 }));
    expect(result).toEqual({ ok: false, error: VIDEO_TOO_LONG_MESSAGE });
    expect(VIDEO_TOO_LONG_MESSAGE).toBe(
      "Videos can be up to 60 seconds. Trim it and try again.",
    );
  });

  it("checkVideoDuration accepts a 45s clip and unknown durations", async () => {
    expect(await checkVideoDuration(makeFile(1 * MB), probeOf({ durationSeconds: 45 }))).toEqual({ ok: true });
    expect(await checkVideoDuration(makeFile(1 * MB), probeOf({ durationSeconds: null }))).toEqual({ ok: true });
  });
});

describe("prepareVideoForUpload", () => {
  it("rejects an over-long video before any compression", async () => {
    const compress = vi.fn(async (f: File) => f);
    const result = await prepareVideoForUpload(makeFile(20 * MB), makeReporter(), {
      probe: probeOf({ durationSeconds: 90 }),
      compress,
    });
    expect(result).toEqual({ ok: false, error: VIDEO_TOO_LONG_MESSAGE });
    expect(compress).not.toHaveBeenCalled();
  });

  it("passes a small playable file through untouched", async () => {
    const file = makeFile(3 * MB);
    const compress = vi.fn(async (f: File) => f);
    const reporter = makeReporter();
    const result = await prepareVideoForUpload(file, reporter, {
      probe: probeOf({}),
      compress,
    });
    expect(result).toEqual({ ok: true, file, compressed: false });
    expect(compress).not.toHaveBeenCalled();
    expect(reporter.reportVideoSize).toHaveBeenCalledWith({
      preparedBytes: file.size,
      compressed: false,
    });
  });

  it("compresses a large file and reports real sizes for the copy", async () => {
    const file = makeFile(45 * MB);
    const smaller = makeFile(7 * MB, "clip-compressed.mp4");
    const reporter = makeReporter();
    const result = await prepareVideoForUpload(file, reporter, {
      probe: probeOf({}),
      compress: async () => smaller,
    });
    expect(result).toEqual({ ok: true, file: smaller, compressed: true });
    expect(reporter.reportVideoSize).toHaveBeenCalledWith({ originalBytes: file.size });
    expect(reporter.reportVideoSize).toHaveBeenCalledWith({
      preparedBytes: smaller.size,
      compressed: true,
    });
  });

  it("forces conversion for an unplayable format and forwards progress", async () => {
    const file = makeFile(5 * MB, "clip.mov", "video/quicktime");
    const converted = makeFile(6 * MB, "clip-compressed.mp4");
    const reporter = makeReporter();
    let seenForce: boolean | undefined;
    let probeCalls = 0;
    const result = await prepareVideoForUpload(file, reporter, {
      // Source is unplayable; the converted output probes playable.
      probe: async () => {
        probeCalls += 1;
        return {
          durationSeconds: 30,
          playable: probeCalls > 1,
          width: 1280,
          height: 720,
        };
      },
      compress: async (_f, opts) => {
        seenForce = opts?.force;
        opts?.onProgress?.(0.5);
        return converted;
      },
    });
    expect(result).toEqual({ ok: true, file: converted, compressed: true });
    expect(seenForce).toBe(true);
    expect(reporter.setStageProgress).toHaveBeenCalledWith(0.5);
  });

  it("converts a small HEVC clip that only plays locally", async () => {
    const file = makeFile(3 * MB, "clip.mov", "video/quicktime");
    const converted = makeFile(4 * MB, "clip-compressed.mp4");
    const compress = vi.fn(async () => converted);
    const result = await prepareVideoForUpload(file, makeReporter(), {
      probe: probeOf({ playable: true }),
      compress,
    });
    expect(compress).toHaveBeenCalled();
    expect(result).toEqual({ ok: true, file: converted, compressed: true });
  });

  it("rejects a re-encode that does not verify and falls back", async () => {
    const file = makeFile(20 * MB);
    const broken = makeFile(5 * MB, "clip-compressed.webm", "video/webm");
    let probeCalls = 0;
    const result = await prepareVideoForUpload(file, makeReporter(), {
      // Source probes fine; the re-encoded output does not decode.
      probe: async () => {
        probeCalls += 1;
        return {
          durationSeconds: 30,
          playable: probeCalls === 1,
          width: 1280,
          height: 720,
        };
      },
      compress: async () => broken,
    });
    expect(result).toEqual({ ok: true, file, compressed: false });
  });

  it("falls back to the original when compression fails but it plays and fits", async () => {
    const file = makeFile(20 * MB);
    const result = await prepareVideoForUpload(file, makeReporter(), {
      probe: probeOf({ playable: true }),
      compress: async (f) => f,
    });
    expect(result).toEqual({ ok: true, file, compressed: false });
  });

  it("errors plainly when an unplayable format cannot be converted", async () => {
    const file = makeFile(5 * MB, "clip.mov", "video/quicktime");
    const result = await prepareVideoForUpload(file, makeReporter(), {
      probe: probeOf({ playable: false }),
      compress: async (f) => f,
    });
    expect(result).toEqual({ ok: false, error: VIDEO_UNPLAYABLE_MESSAGE });
  });

  it("errors when compression fails and the original is over the 50MB backstop", async () => {
    const file = makeFile(MAX_VIDEO_BYTES + 10 * MB);
    const result = await prepareVideoForUpload(file, makeReporter(), {
      probe: probeOf({ playable: true }),
      compress: async (f) => f,
    });
    expect(result).toEqual({ ok: false, error: VIDEO_TOO_LARGE_MESSAGE });
  });

  it("errors when the compressed result is still over the 50MB backstop", async () => {
    const file = makeFile(80 * MB);
    const stillHuge = makeFile(MAX_VIDEO_BYTES + 1 * MB, "clip-compressed.mp4");
    const result = await prepareVideoForUpload(file, makeReporter(), {
      probe: probeOf({ playable: true }),
      compress: async () => stillHuge,
    });
    expect(result).toEqual({ ok: false, error: VIDEO_TOO_LARGE_MESSAGE });
  });

  it("accepts a large original once compression brings it under the cap", async () => {
    const file = makeFile(65 * MB);
    const smaller = makeFile(9 * MB, "clip-compressed.mp4");
    const result = await prepareVideoForUpload(file, makeReporter(), {
      probe: probeOf({ playable: true }),
      compress: async () => smaller,
    });
    expect(result).toEqual({ ok: true, file: smaller, compressed: true });
  });
});

describe("upload copy", () => {
  it("user-facing upload messages contain no long dashes", () => {
    for (const s of [
      VIDEO_TOO_LONG_MESSAGE,
      VIDEO_TOO_LARGE_MESSAGE,
      VIDEO_UNPLAYABLE_MESSAGE,
      VIDEO_DURATION_HINT,
    ]) {
      expect(s).not.toContain("—");
      expect(s).not.toContain("–");
    }
  });
});

describe("video type inference and storage meta", () => {
  it("infers the type from the extension when the picker reports none", () => {
    expect(inferVideoMimeType("clip.mp4", "")).toBe("video/mp4");
    expect(inferVideoMimeType("clip.MOV", "")).toBe("video/quicktime");
    expect(inferVideoMimeType("clip.webm", undefined)).toBe("video/webm");
    expect(inferVideoMimeType("clip.mp4", "video/mp4")).toBe("video/mp4");
    expect(inferVideoMimeType("notes.txt", "text/plain")).toBe("");
  });

  it("recognises video files by extension alone", () => {
    expect(isVideoFile(makeFile(1, "clip.mp4", ""))).toBe(true);
    expect(isVideoFile(makeFile(1, "clip.mov", ""))).toBe(true);
    expect(isVideoFile(makeFile(1, "photo.jpg", "image/jpeg"))).toBe(false);
  });

  it("asVideoFile re-wraps empty-type files with the inferred type", () => {
    const raw = makeFile(10, "phone-clip.mp4", "");
    const fixed = asVideoFile(raw);
    expect(fixed.type).toBe("video/mp4");
    expect(fixed.name).toBe("phone-clip.mp4");
    const typed = makeFile(10, "clip.webm", "video/webm");
    expect(asVideoFile(typed)).toBe(typed);
  });

  it("storage meta strips codec parameters and matches the container", () => {
    const webm = makeFile(10, "recording-1.webm", "video/webm;codecs=vp9,opus");
    expect(videoStorageMeta(webm)).toEqual({ ext: "webm", contentType: "video/webm" });
    const mp4 = makeFile(10, "clip-compressed.mp4", "video/mp4;codecs=avc1.42E01E,mp4a.40.2");
    expect(videoStorageMeta(mp4)).toEqual({ ext: "mp4", contentType: "video/mp4" });
    expect(baseVideoMimeType("video/quicktime")).toBe("video/quicktime");
    expect(baseVideoMimeType("")).toBe("video/mp4");
  });

  it("storage meta never trusts a mismatched extension over the type", () => {
    // A WebM recording named .mp4 (draft restore, odd pickers) must
    // still store as WebM when the name extension is unusable.
    const odd = makeFile(10, "recording", "video/webm");
    expect(videoStorageMeta(odd)).toEqual({ ext: "webm", contentType: "video/webm" });
  });
});

describe("prepareVideoAttachment", () => {
  it("compresses a large chat video instead of rejecting it", async () => {
    const file = makeFile(70 * MB);
    const smaller = makeFile(9 * MB, "clip-compressed.mp4");
    const result = await prepareVideoAttachment(file, {
      maxBytes: 20 * MB,
      tooLargeMessage: "Max file size is 20MB",
      deps: { probe: probeOf({}), compress: async () => smaller },
    });
    expect(result).toEqual({ ok: true, file: smaller, compressed: true });
  });

  it("applies the attachment cap to the prepared file", async () => {
    const file = makeFile(70 * MB);
    const stillBig = makeFile(25 * MB, "clip-compressed.mp4");
    const result = await prepareVideoAttachment(file, {
      maxBytes: 20 * MB,
      tooLargeMessage: "Max file size is 20MB",
      deps: { probe: probeOf({}), compress: async () => stillBig },
    });
    expect(result).toEqual({ ok: false, error: "Max file size is 20MB" });
  });

  it("does not enforce the 60 second cap on attachments", async () => {
    const file = makeFile(3 * MB);
    const result = await prepareVideoAttachment(file, {
      maxBytes: 20 * MB,
      tooLargeMessage: "Max file size is 20MB",
      deps: {
        probe: probeOf({ durationSeconds: 180 }),
        compress: async (f) => f,
      },
    });
    expect(result).toEqual({ ok: true, file, compressed: false });
  });

  it("still rejects an unplayable attachment format honestly", async () => {
    const file = makeFile(3 * MB, "clip.mov", "video/quicktime");
    const result = await prepareVideoAttachment(file, {
      maxBytes: 20 * MB,
      tooLargeMessage: "Max file size is 20MB",
      deps: { probe: probeOf({ playable: false }), compress: async (f) => f },
    });
    expect(result).toEqual({ ok: false, error: VIDEO_UNPLAYABLE_MESSAGE });
  });
});

/** Minimal fake video element driving probeVideoElement in tests. */
class FakeProbeVideo implements ProbeVideoLike {
  muted = true;
  playsInline = true;
  preload = "auto";
  src = "";
  duration = 30;
  videoWidth = 1280;
  videoHeight = 720;
  readyState = 0;
  currentTime = 0;
  onloadedmetadata: (() => void) | null = null;
  onloadeddata: (() => void) | null = null;
  onseeked: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ondurationchange: (() => void) | null = null;
  /** Behaviour knobs for each scenario. */
  seekDecodes = true;
  playDecodes = true;
  resolvesDurationOnEndSeek: number | null = null;
  metadataOk = true;
  playCalls = 0;

  constructor() {
    queueMicrotask(() => {
      if (this.metadataOk) this.onloadedmetadata?.();
      else this.onerror?.();
    });
  }

  set currentTimeValue(v: number) {
    this.currentTime = v;
  }

  play = async (): Promise<void> => {
    this.playCalls += 1;
    if (this.playDecodes) {
      this.readyState = 3;
      this.currentTime = 0.2;
      this.onloadeddata?.();
    }
  };

  pause = (): void => {};
  removeAttribute = (): void => {};
  load = (): void => {};
}

// currentTime needs seek side effects, so drive it through a setter.
const makeFakeVideo = (init: Partial<FakeProbeVideo> = {}): FakeProbeVideo => {
  const video = new FakeProbeVideo();
  Object.assign(video, init);
  let time = 0;
  Object.defineProperty(video, "currentTime", {
    get: () => time,
    set: (v: number) => {
      time = v;
      queueMicrotask(() => {
        if (v > 1e6 && video.resolvesDurationOnEndSeek !== null) {
          video.duration = video.resolvesDurationOnEndSeek;
          video.ondurationchange?.();
          return;
        }
        if (video.seekDecodes) {
          video.readyState = 3;
          video.onseeked?.();
        }
      });
    },
  });
  return video;
};

const FAST = { metadataMs: 200, durationResolveMs: 50, seekMs: 50, playMs: 50 };

describe("probeVideoElement recorder tolerance", () => {
  it("usableDuration rejects Infinity, NaN and zero", () => {
    expect(usableDuration(Infinity)).toBeNull();
    expect(usableDuration(NaN)).toBeNull();
    expect(usableDuration(0)).toBeNull();
    expect(usableDuration(42.5)).toBe(42.5);
  });

  it("probes a normal file playable via the seek test", async () => {
    const video = makeFakeVideo();
    const result = await probeVideoElement(video, FAST);
    expect(result).toEqual({
      durationSeconds: 30,
      playable: true,
      width: 1280,
      height: 720,
    });
    expect(video.playCalls).toBe(0);
  });

  it("resolves an infinite recorder duration with an end seek", async () => {
    const video = makeFakeVideo({
      duration: Infinity,
      resolvesDurationOnEndSeek: 47,
    });
    const result = await probeVideoElement(video, FAST);
    expect(result.durationSeconds).toBe(47);
    expect(result.playable).toBe(true);
  });

  it("falls back to muted play when the seek test is inconclusive", async () => {
    const video = makeFakeVideo({ seekDecodes: false, playDecodes: true });
    const result = await probeVideoElement(video, FAST);
    expect(result.playable).toBe(true);
    expect(video.playCalls).toBe(1);
  });

  it("still reports unplayable when no decode path works", async () => {
    const video = makeFakeVideo({ seekDecodes: false, playDecodes: false });
    const result = await probeVideoElement(video, FAST);
    expect(result.playable).toBe(false);
    expect(result.durationSeconds).toBe(30);
  });

  it("reports unplayable when metadata fails", async () => {
    const video = makeFakeVideo({ metadataOk: false });
    const result = await probeVideoElement(video, FAST);
    expect(result.playable).toBe(false);
    expect(result.durationSeconds).toBeNull();
  });

  it("keeps the resolved duration even when dimensions are missing", async () => {
    const video = makeFakeVideo({ videoWidth: 0, videoHeight: 0 });
    const result = await probeVideoElement(video, FAST);
    expect(result).toEqual({
      durationSeconds: 30,
      playable: false,
      width: 0,
      height: 0,
    });
  });
});
