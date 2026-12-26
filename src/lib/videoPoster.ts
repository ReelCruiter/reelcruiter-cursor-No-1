/** Legacy stock image used before real video frames were stored. */
const LEGACY_PLACEHOLDER =
  "images.unsplash.com/photo-1498050108023-c5249f4df085";

export function isRealThumbnail(thumbnail: string | null | undefined): boolean {
  if (!thumbnail?.trim()) return false;
  if (thumbnail.includes(LEGACY_PLACEHOLDER)) return false;
  return true;
}

/** Only pass a poster URL to <video> when it is a real stored frame, not a stock placeholder. */
export function videoPosterAttr(thumbnail: string | null | undefined): string | undefined {
  return isRealThumbnail(thumbnail) ? thumbnail!.trim() : undefined;
}

/**
 * Seek points (seconds) to try when capturing a poster, earliest first.
 * Step 2.3: the old capture took ~0.25s, which is a black fade-in frame on
 * many phone recordings — the reason existing cards looked black. We now
 * try progressively later points and keep the first non-black frame.
 */
export function pickThumbnailSeekTimes(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [0];
  const candidates = [0.5, 1, 2, duration * 0.25, duration * 0.5];
  const times = candidates
    .map((t) => Math.min(t, Math.max(0, duration - 0.05)))
    .filter((t, i, arr) => arr.findIndex((x) => Math.abs(x - t) < 0.05) === i)
    .sort((a, b) => a - b);
  return times.length ? times : [0];
}

/**
 * Average luminance (Rec. 601 luma, 0-255) of a sampled RGBA
 * frame. Pure: unit-tested. Empty input reads as 0 (black).
 */
export function averageLuminance(
  data: Uint8ClampedArray | number[],
  sampleEvery = 16
): number {
  if (!data.length) return 0;
  let sum = 0;
  let count = 0;
  const step = Math.max(4, sampleEvery * 4);
  for (let i = 0; i + 2 < data.length; i += step) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    count++;
  }
  if (!count) return 0;
  return sum / count;
}

/**
 * True when a sampled RGBA frame is (nearly) all black — a fade-in or blank
 * frame that would make a useless poster. Pure: unit-tested.
 */
export function isFrameMostlyBlack(
  data: Uint8ClampedArray | number[],
  sampleEvery = 16
): boolean {
  if (!data.length) return true;
  return averageLuminance(data, sampleEvery) < 12;
}

/**
 * Index of the brightest sampled frame, so a video filmed in a
 * dark room still gets the most usable thumbnail available.
 * Ties keep the earliest frame. Empty input returns -1.
 * Pure: unit-tested.
 */
export function pickBrightestFrameIndex(luminances: readonly number[]): number {
  let best = -1;
  let bestValue = -Infinity;
  luminances.forEach((value, i) => {
    if (Number.isFinite(value) && value > bestValue) {
      bestValue = value;
      best = i;
    }
  });
  return best;
}

function frameLuminance(video: HTMLVideoElement): number {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 36;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return 0;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return averageLuminance(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  } catch {
    return 0;
  }
}

/** Posters render in cards at most about 640px wide; full-res frames waste bandwidth. */
export const POSTER_MAX_WIDTH = 640;
export const POSTER_JPEG_QUALITY = 0.75;

/** Downscale dimensions to at most maxWidth wide, keeping aspect. Pure: unit-tested. */
export function posterDimensions(
  width: number,
  height: number,
  maxWidth = POSTER_MAX_WIDTH
): { width: number; height: number } {
  if (!width || !height || width <= maxWidth) return { width, height };
  const scale = maxWidth / width;
  return { width: maxWidth, height: Math.max(1, Math.round(height * scale)) };
}

function captureFrame(video: HTMLVideoElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return resolve(null);
    const size = posterDimensions(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return resolve(null);
    ctx.drawImage(video, 0, 0, size.width, size.height);
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", POSTER_JPEG_QUALITY);
  });
}

/**
 * Capture a JPEG still from a local video file (used when publishing).
 * Samples frames at several seek points (0.5s, 1s, 2s, 25%, 50%
 * of the duration), measures each frame's average luminance on a
 * small downscaled canvas, and uses the brightest frame as the
 * poster, so a video filmed in a dark room still gets the most
 * usable thumbnail available. Falls back to the 0.5s frame when
 * sampling fails. Output stays 640px wide, JPEG 0.75.
 */
export function captureVideoThumbnailFrame(
  file: File,
  seekSeconds = 0.5,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";

    const objectUrl = URL.createObjectURL(file);
    let settled = false;
    let times: number[] = [seekSeconds];
    let index = 0;
    const luminances: number[] = [];
    let capturingBest = false;

    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      URL.revokeObjectURL(objectUrl);
      resolve(blob);
    };
    const timeout = window.setTimeout(() => finish(null), 12000);

    const captureBest = () => {
      const best = pickBrightestFrameIndex(luminances);
      if (best < 0 || best === index - 1) {
        // Brightest is the frame already on screen (or sampling
        // produced nothing): capture it directly.
        void captureFrame(video).then(finish);
        return;
      }
      capturingBest = true;
      try {
        video.currentTime = times[best];
      } catch {
        void captureFrame(video).then(finish);
      }
    };

    const seekNext = () => {
      if (index >= times.length) {
        captureBest();
        return;
      }
      const seekIndex = index;
      try {
        video.currentTime = times[index++];
      } catch {
        // Sampling failed: fall back to the current frame.
        void captureFrame(video).then(finish);
        return;
      }
      // Watchdog: some recorder files never fire seeked. If decoded
      // data is present, sample the frame we have and move on
      // instead of hanging until the overall timeout.
      window.setTimeout(() => {
        if (settled || capturingBest) return;
        if (index !== seekIndex + 1) return;
        if (video.readyState >= 2 && video.videoWidth) {
          luminances.push(frameLuminance(video));
          seekNext();
        }
      }, 1200);
    };

    // Recorder containers report an infinite duration until a seek
    // towards the end forces a scan. Resolve it first so the seek
    // points below are real; without this, posters for recorded
    // videos silently timed out and cards fell back to no poster.
    let durationResolved = false;
    const beginSampling = () => {
      if (durationResolved) return;
      durationResolved = true;
      times = pickThumbnailSeekTimes(video.duration || seekSeconds);
      seekNext();
    };

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        beginSampling();
        return;
      }
      video.ondurationchange = () => beginSampling();
      try {
        video.currentTime = 1e7;
      } catch {
        beginSampling();
      }
      // If the scan never resolves, sample from the start anyway.
      window.setTimeout(() => {
        if (!durationResolved) {
          try {
            video.currentTime = 0;
          } catch { /* best effort: ignore failure */ }
          beginSampling();
        }
      }, 1500);
    };

    video.onseeked = () => {
      if (!video.videoWidth || !video.videoHeight) {
        finish(null);
        return;
      }
      if (capturingBest) {
        void captureFrame(video).then(finish);
        return;
      }
      // The watchdog may already have sampled this seek point.
      if (luminances.length >= index) return;
      luminances.push(frameLuminance(video));
      seekNext();
    };

    video.onerror = () => finish(null);
    video.src = objectUrl;
  });
}
