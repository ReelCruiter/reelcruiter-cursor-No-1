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
 * True when a sampled RGBA frame is (nearly) all black — a fade-in or blank
 * frame that would make a useless poster. Pure: unit-tested.
 */
export function isFrameMostlyBlack(
  data: Uint8ClampedArray | number[],
  sampleEvery = 16
): boolean {
  if (!data.length) return true;
  let sum = 0;
  let count = 0;
  const step = Math.max(4, sampleEvery * 4);
  for (let i = 0; i + 2 < data.length; i += step) {
    // Rec. 601 luma
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    count++;
  }
  if (!count) return true;
  return sum / count < 12;
}

function frameIsBlack(video: HTMLVideoElement): boolean {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 36;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return isFrameMostlyBlack(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  } catch {
    return false;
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
 * Tries several seek points and keeps the first non-black frame; falls back
 * to the last frame tried so a genuinely dark video still gets a poster.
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

    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      URL.revokeObjectURL(objectUrl);
      resolve(blob);
    };
    const timeout = window.setTimeout(() => finish(null), 8000);

    const seekNext = () => {
      if (index >= times.length) {
        // Every candidate was black — use the final frame as the poster.
        void captureFrame(video).then(finish);
        return;
      }
      try {
        video.currentTime = times[index++];
      } catch {
        finish(null);
      }
    };

    video.onloadedmetadata = () => {
      times = pickThumbnailSeekTimes(video.duration || seekSeconds);
      seekNext();
    };

    video.onseeked = () => {
      if (!video.videoWidth || !video.videoHeight) {
        finish(null);
        return;
      }
      if (index < times.length && frameIsBlack(video)) {
        seekNext();
        return;
      }
      void captureFrame(video).then(finish);
    };

    video.onerror = () => finish(null);
    video.src = objectUrl;
  });
}
