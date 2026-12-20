import {
  COMPRESS_OVER_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_MB,
  compressVideoFile,
} from "@/lib/videoCompress";
import {
  expectedUploadMs,
  type UploadProgressReporter,
} from "@/lib/videoUploadProgress";

/**
 * Video upload pipeline: probe, decide, compress, verify.
 *
 * Every video upload path (feed posts, profile intro, experience
 * videos) runs through prepareVideoForUpload so a typical phone clip
 * always uploads and always plays:
 *  - Duration is probed from metadata; over 60 seconds is rejected
 *    before any upload starts.
 *  - Files over 8MB, or in a format this browser cannot decode (HEVC
 *    .mov on many Android browsers), are re-encoded to 720p MP4/WebM.
 *  - If re-encoding fails, the original is used when it is playable
 *    and within the 50MB storage limit; otherwise the user gets a
 *    plain error instead of a broken upload.
 */

export const MAX_VIDEO_DURATION_SECONDS = 60;

/** Container timestamps can round a 60s clip to 60.4s; allow a hair over. */
export const DURATION_TOLERANCE_SECONDS = 0.5;

export const VIDEO_TOO_LONG_MESSAGE =
  "Videos can be up to 60 seconds. Trim it and try again.";

export const VIDEO_DURATION_HINT = "Aim for 15 to 60 seconds";

export const VIDEO_TOO_LARGE_MESSAGE = `This video is too large, even after optimising. Try a shorter clip (up to ${MAX_VIDEO_MB}MB).`;

export const VIDEO_UNPLAYABLE_MESSAGE =
  "This video format can't be played in most browsers, and we could not convert it. Record a new video in the app, or try an MP4 video.";

/**
 * Files that are likely HEVC (the iPhone default). Safari plays HEVC,
 * so a local playability probe passes, but many Android browsers
 * cannot. These are always converted, even when small.
 */
export function isLikelyHevc(file: File): boolean {
  if (file.type === "video/quicktime") return true;
  return /\.(mov|hevc|h265)$/i.test(file.name);
}

export interface VideoProbeResult {
  /** Seconds, or null when the container does not report a duration. */
  durationSeconds: number | null;
  /** True when this browser decoded real frames from the file. */
  playable: boolean;
  width: number;
  height: number;
}

export function isDurationOverLimit(durationSeconds: number | null): boolean {
  if (durationSeconds === null || !Number.isFinite(durationSeconds)) return false;
  return durationSeconds > MAX_VIDEO_DURATION_SECONDS + DURATION_TOLERANCE_SECONDS;
}

/**
 * Probe a video file: duration and dimensions from metadata, plus a
 * real decode test. Metadata alone is not proof of playability (an
 * HEVC file can report dimensions in a browser with no HEVC decoder),
 * so the probe seeks to an early frame and requires decoded data.
 */
export async function probeVideoFile(file: File): Promise<VideoProbeResult> {
  const fallback: VideoProbeResult = {
    durationSeconds: null,
    playable: false,
    width: 0,
    height: 0,
  };
  if (typeof document === "undefined") return fallback;

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  const cleanup = () => {
    try { URL.revokeObjectURL(url); } catch {}
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch {}
  };

  try {
    const metadata = await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      video.onloadedmetadata = () => done(true);
      video.onerror = () => done(false);
      setTimeout(() => done(false), 10_000);
    });
    if (!metadata) return fallback;

    const rawDuration = video.duration;
    const durationSeconds =
      Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : null;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) {
      return { durationSeconds, playable: false, width, height };
    }

    // Decode test: seek to an early frame and wait for decoded data.
    const playable = await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      if (video.readyState >= 2) return done(true);
      video.onseeked = () => done(video.readyState >= 2);
      video.onloadeddata = () => done(video.readyState >= 2);
      video.onerror = () => done(false);
      setTimeout(() => done(video.readyState >= 2), 4_000);
      try {
        video.currentTime = Math.min(0.1, (durationSeconds ?? 1) / 2);
      } catch {
        done(video.readyState >= 2);
      }
    });

    return { durationSeconds, playable, width, height };
  } catch {
    return fallback;
  } finally {
    cleanup();
  }
}

/** Pick-time duration check with the exact user-facing message. */
export async function checkVideoDuration(
  file: File,
  probe: (f: File) => Promise<VideoProbeResult> = probeVideoFile,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await probe(file);
  if (isDurationOverLimit(result.durationSeconds)) {
    return { ok: false, error: VIDEO_TOO_LONG_MESSAGE };
  }
  return { ok: true };
}

export type CompressionDecision =
  | { compress: true; reason: "size" | "format" }
  | { compress: false; reason: "none" };

/**
 * Compress when the file is large (slow to upload, often over the
 * storage limit) or when this browser cannot decode the format
 * (the re-encode doubles as a format conversion to MP4/WebM).
 */
export function decideCompression(input: {
  sizeBytes: number;
  playable: boolean;
  likelyHevc?: boolean;
}): CompressionDecision {
  if (!input.playable || input.likelyHevc) {
    return { compress: true, reason: "format" };
  }
  if (input.sizeBytes > COMPRESS_OVER_BYTES) {
    return { compress: true, reason: "size" };
  }
  return { compress: false, reason: "none" };
}

export type PrepareVideoResult =
  | { ok: true; file: File; compressed: boolean }
  | { ok: false; error: string };

export interface PrepareVideoDeps {
  probe?: (file: File) => Promise<VideoProbeResult>;
  compress?: typeof compressVideoFile;
}

/**
 * Probe, enforce the duration cap, compress when needed, and apply
 * the fallback rules. Reports the "preparing" stage through the
 * reporter; the caller owns the uploading/finishing stages.
 */
export async function prepareVideoForUpload(
  file: File,
  reporter?: UploadProgressReporter,
  deps: PrepareVideoDeps = {},
): Promise<PrepareVideoResult> {
  const probe = deps.probe ?? probeVideoFile;
  const compress = deps.compress ?? compressVideoFile;

  reporter?.setStage("preparing");
  reporter?.reportVideoSize({ originalBytes: file.size });
  const probed = await probe(file);

  if (isDurationOverLimit(probed.durationSeconds)) {
    return { ok: false, error: VIDEO_TOO_LONG_MESSAGE };
  }

  const decision = decideCompression({
    sizeBytes: file.size,
    playable: probed.playable,
    likelyHevc: isLikelyHevc(file),
  });

  if (!decision.compress) {
    reporter?.reportVideoSize({ preparedBytes: file.size, compressed: false });
    reporter?.completeStage();
    return { ok: true, file, compressed: false };
  }

  // Encoding runs in real time, so the clip length is the estimate.
  if (probed.durationSeconds) {
    reporter?.setStage("preparing", {
      expectedMs: Math.max(3_000, probed.durationSeconds * 1000),
    });
  }

  const compressed = await compress(file, {
    force: decision.reason === "format",
    durationSeconds: probed.durationSeconds,
    onProgress: (fraction) => reporter?.setStageProgress(fraction),
  });

  if (compressed !== file) {
    if (compressed.size > MAX_VIDEO_BYTES) {
      return { ok: false, error: VIDEO_TOO_LARGE_MESSAGE };
    }
    // Verify the re-encode before trusting it: it must decode in
    // this browser and keep the clip's length. A failed check
    // falls through to the original-file rules below.
    const outProbe = await probe(compressed);
    const lengthKept =
      outProbe.durationSeconds === null ||
      probed.durationSeconds === null ||
      outProbe.durationSeconds >= probed.durationSeconds * 0.8;
    if (outProbe.playable && lengthKept) {
      reporter?.reportVideoSize({ preparedBytes: compressed.size, compressed: true });
      reporter?.completeStage();
      return { ok: true, file: compressed, compressed: true };
    }
  }

  // Compression failed or made no difference: the original is fine
  // when it plays and fits. Anything else is a plain, honest error.
  if (probed.playable && file.size <= MAX_VIDEO_BYTES) {
    reporter?.reportVideoSize({ preparedBytes: file.size, compressed: false });
    reporter?.completeStage();
    return { ok: true, file, compressed: false };
  }
  if (!probed.playable) {
    return { ok: false, error: VIDEO_UNPLAYABLE_MESSAGE };
  }
  return { ok: false, error: VIDEO_TOO_LARGE_MESSAGE };
}

/** Report the uploading stage with a size-based estimate. */
export function reportUploadStage(
  reporter: UploadProgressReporter | undefined,
  sizeBytes: number,
): void {
  reporter?.setStage("uploading", { expectedMs: expectedUploadMs(sizeBytes) });
}
