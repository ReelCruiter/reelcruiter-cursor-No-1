/** Supabase storage upload limit per file (hard backstop after compression). */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_VIDEO_MB = 50;

/** Compress uploads larger than this so phone clips stay fast to send. */
export const COMPRESS_OVER_BYTES = 8 * 1024 * 1024;

/** Compression target: 720p long edge at about 1.8 Mbps (30s is about 7MB). */
export const COMPRESS_MAX_EDGE_PX = 1280;
export const COMPRESS_BITS_PER_SECOND = 1_800_000;

/**
 * Client-side video compression using <canvas> + MediaRecorder.
 *
 * Why: phones produce 1080p/4K clips that are 40-65MB for 30 seconds and
 * often HEVC, which many browsers cannot play. Uploading those raw is
 * slow, frequently over the storage limit, and can produce videos nobody
 * can watch. We re-encode in the browser to 720p MP4/WebM before upload.
 *
 * Strategy:
 *  - Decode the file into a hidden <video> element.
 *  - Draw frames into a downscaled <canvas>, capture that canvas as a
 *    MediaStream, and pipe it through MediaRecorder.
 *  - Route the source audio through WebAudio into the recording without
 *    playing it out loud (a muted element would capture silence).
 *
 * The function fails safely: if anything goes wrong it returns the
 * original File untouched, and the caller decides whether the original
 * is acceptable (see prepareVideoForUpload in videoUpload.ts).
 */

export interface CompressOptions {
  /** Cap the longest side at this many pixels. Default 1280 (720p). */
  maxWidth?: number;
  /** Target video bitrate. Default 1.8 Mbps. */
  bitsPerSecond?: number;
  /** Real encode progress (0..1) from playback position. */
  onProgress?: (pct: number) => void;
  /**
   * The source format cannot play in this browser, so the re-encode is
   * a format conversion: accept the output even when it is not smaller
   * than the source (playable beats small).
   */
  force?: boolean;
  /** Probed source duration, used to size the safety timeout. */
  durationSeconds?: number | null;
}

const supportsRecorder = (): boolean => {
  if (typeof window === "undefined") return false;
  if (typeof MediaRecorder === "undefined") return false;
  if (!("captureStream" in HTMLCanvasElement.prototype)) return false;
  return true;
};

const pickMimeType = (): string => {
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  for (const m of candidates) {
    try {
      if ((MediaRecorder as any).isTypeSupported?.(m)) return m;
    } catch { /* best effort: ignore failure */ }
  }
  return "";
};

/**
 * Attach the source audio to the canvas stream without audible playback.
 * WebAudio reroutes the element's audio into a stream destination; since
 * it is never connected to the speakers, the user hears nothing while the
 * recording keeps full-volume audio. Falls back to captureStream.
 */
interface AttachedAudio {
  detach: () => void;
  /** True when the rerouted audio is actually flowing (not suspended). */
  audioRunning: () => boolean;
}

function attachAudioTrack(
  video: HTMLVideoElement,
  canvasStream: MediaStream,
): AttachedAudio {
  try {
    const Ctx =
      (window as any).AudioContext || (window as any).webkitAudioContext;
    if (Ctx) {
      const ctx: AudioContext = new Ctx();
      const source = ctx.createMediaElementSource(video);
      const dest = ctx.createMediaStreamDestination();
      source.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => canvasStream.addTrack(t));
      void ctx.resume().catch(() => {});
      return {
        detach: () => {
          try { source.disconnect(); } catch { /* best effort: ignore failure */ }
          void ctx.close().catch(() => {});
        },
        // A context created after the file-picker gesture can stay
        // suspended on mobile Safari, which would record silence.
        audioRunning: () => ctx.state === "running",
      };
    }
  } catch {
    /* fall through to captureStream */
  }
  try {
    const vAny = video as any;
    const capture =
      typeof vAny.captureStream === "function"
        ? vAny.captureStream.bind(vAny)
        : typeof vAny.mozCaptureStream === "function"
          ? vAny.mozCaptureStream.bind(vAny)
          : null;
    if (capture) {
      // No WebAudio reroute available: mute so compression never
      // plays the clip out loud (the captured track may be silent,
      // which beats surprising the user with sound).
      video.muted = true;
      const vStream: MediaStream = capture();
      vStream.getAudioTracks().forEach((t) => canvasStream.addTrack(t));
    }
  } catch {
    // Audio is optional: keep going video-only if the grab fails.
  }
  return { detach: () => {}, audioRunning: () => false };
}

/**
 * Best-effort check whether the source carries an audio track. Only a
 * positive answer is trusted: browsers without these signals report
 * false, and the caller then proceeds as before.
 */
function sourceHasAudio(video: HTMLVideoElement): boolean {
  const vAny = video as any;
  if (typeof vAny.mozHasAudio === "boolean") return vAny.mozHasAudio;
  if (vAny.audioTracks && typeof vAny.audioTracks.length === "number") {
    return vAny.audioTracks.length > 0;
  }
  if (typeof vAny.webkitAudioDecodedByteCount === "number") {
    return vAny.webkitAudioDecodedByteCount > 0;
  }
  return false;
}

async function compressVideoFileInternal(
  file: File,
  opts: CompressOptions = {},
): Promise<File> {
  const maxWidth = opts.maxWidth ?? COMPRESS_MAX_EDGE_PX;
  const bitsPerSecond = opts.bitsPerSecond ?? COMPRESS_BITS_PER_SECOND;

  if (!file.type.startsWith("video/")) return file;
  if (!supportsRecorder()) return file;

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  // Not muted: WebAudio reroutes the audio so nothing is heard, and a
  // muted element would capture a silent track.
  video.muted = false;
  video.volume = 1;
  video.playsInline = true;
  video.preload = "auto";
  (video as any).crossOrigin = "anonymous";

  let attachedAudio: AttachedAudio = {
    detach: () => {},
    audioRunning: () => false,
  };
  const cleanup = () => {
    attachedAudio.detach();
    try { URL.revokeObjectURL(url); } catch { /* best effort: ignore failure */ }
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch { /* best effort: ignore failure */ }
  };

  try {
    await new Promise<void>((res, rej) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        res();
      };
      const fail = (msg: string) => {
        if (settled) return;
        settled = true;
        rej(new Error(msg));
      };
      video.onloadedmetadata = done;
      video.onloadeddata = done;
      video.onerror = () => fail("Could not read video metadata");
      setTimeout(() => fail("Video metadata timeout"), 15_000);
    });

    const rawDuration = video.duration;
    const duration =
      Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    if (!srcW || !srcH) {
      // The browser cannot decode this file at all, so the canvas
      // pipeline cannot convert it either. Caller reports honestly.
      cleanup();
      return file;
    }

    const scale = Math.min(1, maxWidth / Math.max(srcW, srcH));
    const w = Math.max(2, Math.round((srcW * scale) / 2) * 2);
    const h = Math.max(2, Math.round((srcH * scale) / 2) * 2);

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      cleanup();
      return file;
    }

    const canvasStream = (canvas as any).captureStream(30) as MediaStream;
    attachedAudio = attachAudioTrack(video, canvasStream);

    const mimeType = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(
        canvasStream,
        mimeType
          ? { mimeType, videoBitsPerSecond: bitsPerSecond }
          : { videoBitsPerSecond: bitsPerSecond },
      );
    } catch {
      cleanup();
      return file;
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((res) => { recorder.onstop = () => res(); });

    let rafId = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      try { video.pause(); } catch { /* best effort: ignore failure */ }
      if (recorder.state !== "inactive") {
        try { recorder.stop(); } catch { /* best effort: ignore failure */ }
      }
    };

    const startedAt = Date.now();
    let maxCurrentTime = 0;
    const draw = () => {
      try { ctx.drawImage(video, 0, 0, w, h); } catch { /* best effort: ignore failure */ }
      if (video.currentTime > maxCurrentTime) {
        maxCurrentTime = video.currentTime;
      }
      if (opts.onProgress) {
        if (duration > 0) {
          opts.onProgress(Math.min(1, video.currentTime / duration));
        } else {
          // Unknown duration (some recorder WebMs): estimate from
          // elapsed time against a 65s ceiling, never claiming done.
          const elapsed = (Date.now() - startedAt) / 1000;
          opts.onProgress(Math.min(0.95, elapsed / 65));
        }
      }
      if (!finished) rafId = requestAnimationFrame(draw);
    };

    recorder.start(500);
    try {
      await video.play();
    } catch {
      // Playback was blocked (mobile autoplay rules can reject an
      // unmuted play() once the file-picker gesture has expired).
      // Recording a paused video would produce a frozen clip, so
      // fail safe and let the caller fall back honestly.
      finish();
      await stopped;
      cleanup();
      return file;
    }
    // Give the audio reroute a moment, then refuse to produce a
    // silent video when the source clearly has sound.
    await new Promise((res) => setTimeout(res, 300));
    if (sourceHasAudio(video) && !attachedAudio.audioRunning()) {
      finish();
      await stopped;
      cleanup();
      return file;
    }
    draw();

    await new Promise<void>((res) => {
      const done = () => {
        finish();
        res();
      };
      video.addEventListener("ended", done, { once: true });
      const cap =
        duration > 0
          ? Math.min(150_000, Math.max(15_000, duration * 1000 + 8_000))
          : 90_000;
      setTimeout(done, cap);
    });

    await stopped;
    cleanup();

    // The encode plays the source in real time. If playback never
    // really advanced (blocked, stalled or backgrounded), the output
    // is a frozen clip and must not replace the original.
    if (duration > 0 && maxCurrentTime < duration * 0.85) return file;

    const outBlob = new Blob(chunks, { type: mimeType || "video/webm" });
    if (!outBlob.size) return file;
    // A size-triggered re-encode that did not shrink the file is not
    // worth swapping in; a format conversion is, even if larger.
    if (!opts.force && outBlob.size >= file.size) return file;

    const ext = mimeType.includes("mp4") ? "mp4" : "webm";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "video";
    return new File([outBlob], `${baseName}-compressed.${ext}`, {
      type: outBlob.type,
      lastModified: Date.now(),
    });
  } catch (err) {
    console.warn("[compressVideoFile] failed, using original", err);
    cleanup();
    return file;
  }
}

/**
 * Re-encode a video to 720p MP4/WebM. The caller decides whether
 * compression is needed (see decideCompression in videoUpload.ts);
 * this function always attempts it and returns the original file
 * unchanged when the attempt fails.
 */
export async function compressVideoFile(
  file: File,
  opts: CompressOptions = {},
): Promise<File> {
  // Encoding runs in real time, so the safety timeout scales with the
  // clip length: a 60s video legitimately needs over a minute.
  const duration = opts.durationSeconds ?? 0;
  const timeoutMs = Math.min(
    180_000,
    Math.max(75_000, duration * 1500 + 25_000),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      compressVideoFileInternal(file, opts),
      new Promise<File>((resolve) => {
        timer = setTimeout(() => {
          console.warn("[compressVideoFile] timed out, using original");
          resolve(file);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
