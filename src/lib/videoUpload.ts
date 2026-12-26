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

/**
 * Base MIME type without codec parameters, e.g. "video/webm".
 * MediaRecorder outputs carry types like "video/webm;codecs=vp9,opus";
 * storage and players want the plain container type.
 */
export function baseVideoMimeType(type: string | undefined | null): string {
  const base = (type ?? "").split(";")[0].trim().toLowerCase();
  return base.startsWith("video/") ? base : "video/mp4";
}

const VIDEO_EXTENSION_MIME: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  hevc: "video/hevc",
  h265: "video/hevc",
};

/** Lowercase file extension without the dot, or "" when there is none. */
export function videoFileExtension(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}

/**
 * The video MIME type to trust for a picked file. Some Android
 * pickers hand over files with an empty type; the extension is the
 * fallback so a real MP4 is never rejected or mislabelled.
 */
export function inferVideoMimeType(
  name: string,
  type: string | undefined | null,
): string {
  const base = (type ?? "").split(";")[0].trim().toLowerCase();
  if (base.startsWith("video/")) return base;
  return VIDEO_EXTENSION_MIME[videoFileExtension(name)] ?? "";
}

/** True when the file looks like a video by type or by extension. */
export function isVideoFile(file: Pick<File, "name" | "type">): boolean {
  return inferVideoMimeType(file.name, file.type) !== "";
}

/**
 * Return the file with a trustworthy video MIME type. Files whose
 * type is missing or wrong get re-wrapped with the inferred type so
 * every later stage (probe, compression, storage content type) sees
 * the real container instead of "" or a guess.
 */
export function asVideoFile(file: File): File {
  const inferred = inferVideoMimeType(file.name, file.type);
  if (!inferred || file.type === inferred) return file;
  return new File([file], file.name, {
    type: inferred,
    lastModified: file.lastModified,
  });
}

/** File extension matching a prepared video file's real container. */
export function preparedVideoExtension(file: Pick<File, "name" | "type">): string {
  const fromName = videoFileExtension(file.name);
  if (VIDEO_EXTENSION_MIME[fromName]) return fromName;
  const subtype = baseVideoMimeType(file.type).split("/")[1];
  if (subtype === "quicktime") return "mov";
  if (subtype === "x-m4v") return "m4v";
  return subtype || "mp4";
}

/**
 * The storage extension and content type for a prepared video.
 * Every upload path uses this so the stored object always matches
 * the bytes: a WebM recording is never stored as .mp4, and codec
 * parameters never leak into the content type.
 */
export function videoStorageMeta(file: Pick<File, "name" | "type">): {
  ext: string;
  contentType: string;
} {
  return {
    ext: preparedVideoExtension(file),
    contentType: baseVideoMimeType(file.type),
  };
}

export function isDurationOverLimit(
  durationSeconds: number | null,
  maxSeconds: number = MAX_VIDEO_DURATION_SECONDS,
): boolean {
  if (durationSeconds === null || !Number.isFinite(durationSeconds)) return false;
  return durationSeconds > maxSeconds + DURATION_TOLERANCE_SECONDS;
}

/** A duration worth trusting: finite and positive, else null. */
export function usableDuration(raw: number): number | null {
  return Number.isFinite(raw) && raw > 0 ? raw : null;
}

/** The slice of HTMLVideoElement the probe drives (fakeable in tests). */
export interface ProbeVideoLike {
  muted: boolean;
  playsInline: boolean;
  preload: string;
  src: string;
  duration: number;
  videoWidth: number;
  videoHeight: number;
  readyState: number;
  currentTime: number;
  onloadedmetadata: (() => void) | null;
  onloadeddata: (() => void) | null;
  onseeked: (() => void) | null;
  onerror: (() => void) | null;
  ondurationchange: (() => void) | null;
  play: () => Promise<void>;
  pause: () => void;
  removeAttribute: (name: string) => void;
  load: () => void;
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: unknown) => void,
  ) => number;
}

export interface ProbeTimeouts {
  metadataMs?: number;
  durationResolveMs?: number;
  seekMs?: number;
  playMs?: number;
}

const waitFor = (
  register: (done: (ok: boolean) => void) => void,
  timeoutMs: number,
  onTimeout: () => boolean,
): Promise<boolean> =>
  new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    register(done);
    setTimeout(() => done(onTimeout()), timeoutMs);
  });

/**
 * Probe one video element: duration and dimensions from metadata,
 * plus a real decode test. Metadata alone is not proof of
 * playability (an HEVC file can report dimensions in a browser with
 * no HEVC decoder), so the probe requires decoded data.
 *
 * Recorder files (MediaRecorder WebM/MP4, including this app's own
 * compression output) need tolerant handling: they often report an
 * infinite duration until something seeks near the end, and a seek
 * to an early frame may never produce decoded data even though the
 * file plays perfectly from the start. The probe therefore resolves
 * the duration with an end-seek when needed, and falls back to a
 * short muted play() when the seek test is inconclusive, instead of
 * misjudging a playable recording as unplayable.
 */
export async function probeVideoElement(
  video: ProbeVideoLike,
  timeouts: ProbeTimeouts = {},
): Promise<VideoProbeResult> {
  const fallback: VideoProbeResult = {
    durationSeconds: null,
    playable: false,
    width: 0,
    height: 0,
  };
  const metadataMs = timeouts.metadataMs ?? 10_000;
  const durationResolveMs = timeouts.durationResolveMs ?? 1_500;
  const seekMs = timeouts.seekMs ?? 2_500;
  const playMs = timeouts.playMs ?? 1_500;

  const metadata = await waitFor(
    (done) => {
      video.onloadedmetadata = () => done(true);
      video.onerror = () => done(false);
    },
    metadataMs,
    () => false,
  );
  if (!metadata) return fallback;

  const width = video.videoWidth;
  const height = video.videoHeight;

  // Resolve the duration. Recorder containers report Infinity until
  // a seek towards the end forces the browser to scan the file.
  let durationSeconds = usableDuration(video.duration);
  if (durationSeconds === null) {
    const resolved = await waitFor(
      (done) => {
        video.ondurationchange = () =>
          done(usableDuration(video.duration) !== null);
        video.onerror = () => done(false);
        try {
          video.currentTime = 1e7;
        } catch {
          done(false);
        }
      },
      durationResolveMs,
      () => usableDuration(video.duration) !== null,
    );
    if (resolved) durationSeconds = usableDuration(video.duration);
  }

  if (!width || !height) {
    return { durationSeconds, playable: false, width, height };
  }

  // Decode test 1: seek to an early frame and wait for decoded data.
  let playable = video.readyState >= 2;
  if (!playable) {
    playable = await waitFor(
      (done) => {
        video.onseeked = () => done(video.readyState >= 2);
        video.onloadeddata = () => done(video.readyState >= 2);
        video.onerror = () => done(false);
        try {
          video.currentTime = Math.min(0.1, (durationSeconds ?? 1) / 2);
        } catch {
          done(video.readyState >= 2);
        }
      },
      seekMs,
      () => video.readyState >= 2,
    );
  }

  // Decode test 2: recorder files can fail the seek test while
  // playing fine. A short muted play that produces a frame (or
  // advances the clock) is real decode proof.
  if (!playable) {
    playable = await waitFor(
      (done) => {
        video.onloadeddata = () => done(video.readyState >= 2);
        video.onerror = () => done(false);
        try {
          video.currentTime = 0;
        } catch {
          /* keep going: play from wherever the clock is */
        }
        video.requestVideoFrameCallback?.(() => done(true));
        video
          .play()
          .then(() => {
            if (video.readyState >= 2 || video.currentTime > 0.05) {
              done(true);
            }
          })
          .catch(() => {
            /* blocked play() proves nothing either way */
          });
      },
      playMs,
      () => video.readyState >= 2 || video.currentTime > 0.05,
    );
    try {
      video.pause();
    } catch { /* best effort: ignore failure */ }
  }

  return { durationSeconds, playable, width, height };
}

/**
 * Probe a video file: duration and dimensions from metadata, plus a
 * real decode test (see probeVideoElement for the recorder-file
 * handling).
 */
export async function probeVideoFile(file: File): Promise<VideoProbeResult> {
  const fallback: VideoProbeResult = {
    durationSeconds: null,
    playable: false,
    width: 0,
    height: 0,
  };
  if (typeof document === "undefined") return fallback;

  let url = "";
  const video = document.createElement("video");
  try {
    url = URL.createObjectURL(file);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;

    return await probeVideoElement(video as unknown as ProbeVideoLike);
  } catch {
    return fallback;
  } finally {
    if (url) {
      try { URL.revokeObjectURL(url); } catch { /* best effort: ignore failure */ }
    }
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch { /* best effort: ignore failure */ }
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
  /**
   * Duration cap in seconds. Defaults to the 60 second Reelcruiter
   * cap; pass null for paths with no duration policy of their own
   * (chat and support attachments), where compression and format
   * conversion still apply.
   */
  maxDurationSeconds?: number | null;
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

  const maxDurationSeconds =
    deps.maxDurationSeconds === undefined
      ? MAX_VIDEO_DURATION_SECONDS
      : deps.maxDurationSeconds;
  if (
    maxDurationSeconds !== null &&
    isDurationOverLimit(probed.durationSeconds, maxDurationSeconds)
  ) {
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

export interface PrepareVideoAttachmentOptions {
  /** Cap applied to the prepared file, in bytes. */
  maxBytes: number;
  /** Exact error returned when the prepared file is still over the cap. */
  tooLargeMessage: string;
  deps?: PrepareVideoDeps;
}

/**
 * Prepare a video that travels as an attachment (chat messages,
 * support tickets). Attachments have no 60 second policy, but they
 * get the same treatment as every other video in the app: probe,
 * compress large files, convert formats this browser cannot decode,
 * verify the output, and only then apply the attachment size cap to
 * the prepared file. A 70MB phone clip becomes a small playable
 * video instead of a flat rejection, and an HEVC clip arrives
 * playable for the person on the other side.
 */
export async function prepareVideoAttachment(
  file: File,
  options: PrepareVideoAttachmentOptions,
): Promise<PrepareVideoResult> {
  const prepared = await prepareVideoForUpload(asVideoFile(file), undefined, {
    ...options.deps,
    maxDurationSeconds: null,
  });
  if (prepared.ok === false) return prepared;
  if (prepared.file.size > options.maxBytes) {
    return { ok: false, error: options.tooLargeMessage };
  }
  return prepared;
}
