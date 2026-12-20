import { describe, expect, it, vi } from "vitest";
import {
  VIDEO_DURATION_HINT,
  VIDEO_TOO_LARGE_MESSAGE,
  VIDEO_TOO_LONG_MESSAGE,
  VIDEO_UNPLAYABLE_MESSAGE,
  checkVideoDuration,
  decideCompression,
  isDurationOverLimit,
  isLikelyHevc,
  prepareVideoForUpload,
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
