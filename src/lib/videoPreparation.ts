import {
  prepareVideoForUpload,
  type PrepareVideoDeps,
  type PrepareVideoResult,
} from "@/lib/videoUpload";
import type {
  UploadProgressReporter,
  UploadVideoSizeInfo,
} from "@/lib/videoUploadProgress";

/**
 * Background video preparation.
 *
 * Compression used to start only when the user pressed Save or Post,
 * so the whole compression time landed after the form was finished.
 * A VideoPreparation starts the same pipeline (probe, 60s cap,
 * compression with every existing guard) the moment a video is
 * picked, while the user keeps filling in the form. Nothing uploads
 * before Save: preparation only produces the file to upload.
 *
 * At Save time the upload flow calls awaitResult with the staged
 * progress reporter. If preparation already finished, the recorded
 * sizes are replayed and the preparing stage completes instantly, so
 * uploading starts right away. If it is still running, the reporter
 * is attached to the same in-flight work (current progress replayed,
 * later updates forwarded), so compression continues seamlessly
 * instead of restarting. Replacing the video cancels the old
 * preparation and its result is ignored.
 */

export type VideoPreparationStatus = "idle" | "preparing" | "ready" | "error";

/** Calm status copy shown near the video preview while preparing. */
export const VIDEO_PREPARING_MESSAGE = "Preparing your video...";
export const VIDEO_READY_MESSAGE = "Video ready";

export interface VideoPreparationSnapshot {
  status: VideoPreparationStatus;
  /** User-facing error when status is "error". */
  error: string | null;
  /** Real compression progress 0..1, when known. */
  fraction: number | null;
  sizeInfo: UploadVideoSizeInfo;
}

/** What upload code needs: the file identity plus the awaited result. */
export interface VideoPreparationHandle {
  readonly file: File;
  awaitResult(
    reporter?: UploadProgressReporter,
  ): Promise<PrepareVideoResult>;
}

type PrepareFn = (
  file: File,
  reporter?: UploadProgressReporter,
) => Promise<PrepareVideoResult>;

const emptySizeInfo = (): UploadVideoSizeInfo => ({
  originalBytes: null,
  preparedBytes: null,
  compressed: false,
});

export class VideoPreparation implements VideoPreparationHandle {
  readonly file: File;
  private readonly prepareFn: PrepareFn;
  private status: VideoPreparationStatus = "idle";
  private error: string | null = null;
  private fraction: number | null = null;
  private sizeInfo: UploadVideoSizeInfo = emptySizeInfo();
  private expectedMs: number | undefined;
  private result: PrepareVideoResult | null = null;
  private promise: Promise<PrepareVideoResult> | null = null;
  private cancelled = false;
  private attachedReporter: UploadProgressReporter | null = null;
  private listeners = new Set<(snapshot: VideoPreparationSnapshot) => void>();

  constructor(file: File, prepareFn: PrepareFn = prepareVideoForUpload) {
    this.file = file;
    this.prepareFn = prepareFn;
  }

  get snapshot(): VideoPreparationSnapshot {
    return {
      status: this.status,
      error: this.error,
      fraction: this.fraction,
      sizeInfo: { ...this.sizeInfo },
    };
  }

  subscribe(
    listener: (snapshot: VideoPreparationSnapshot) => void,
  ): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const snapshot = this.snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }

  /**
   * Begin preparing now. Safe to call more than once: the pipeline
   * runs exactly once per preparation.
   */
  start(): Promise<PrepareVideoResult> {
    if (this.promise) return this.promise;
    this.cancelled = false;
    this.status = "preparing";
    this.notify();
    this.promise = this.run();
    return this.promise;
  }

  /**
   * Ignore this preparation (the user replaced the video or left the
   * form). The underlying encode cannot be interrupted, but its
   * result is discarded and nothing is forwarded or uploaded.
   */
  cancel(): void {
    this.cancelled = true;
    this.attachedReporter = null;
    if (this.status === "preparing") {
      this.status = "idle";
      this.notify();
    }
  }

  get isCancelled(): boolean {
    return this.cancelled;
  }

  private internalReporter: UploadProgressReporter = {
    setStage: (stage, opts) => {
      if (stage === "preparing" && opts?.expectedMs) {
        this.expectedMs = opts.expectedMs;
      }
      this.attachedReporter?.setStage(stage, opts);
    },
    setStageProgress: (fraction) => {
      this.fraction = Math.min(1, Math.max(0, fraction));
      this.attachedReporter?.setStageProgress(fraction);
      this.notify();
    },
    completeStage: () => {
      this.attachedReporter?.completeStage();
    },
    reportVideoSize: (info) => {
      this.sizeInfo = {
        originalBytes: info.originalBytes ?? this.sizeInfo.originalBytes,
        preparedBytes: info.preparedBytes ?? this.sizeInfo.preparedBytes,
        compressed: info.compressed ?? this.sizeInfo.compressed,
      };
      this.attachedReporter?.reportVideoSize(info);
      this.notify();
    },
  };

  private async run(): Promise<PrepareVideoResult> {
    let result: PrepareVideoResult;
    try {
      result = await this.prepareFn(this.file, this.internalReporter);
    } catch (err) {
      result = {
        ok: false,
        error:
          err instanceof Error && err.message
            ? err.message
            : "Something went wrong. Please try again.",
      };
    }
    if (this.cancelled) return result;
    this.result = result;
    if (result.ok === true) {
      this.status = "ready";
      this.error = null;
      this.fraction = 1;
    } else {
      this.status = "error";
      this.error = result.error;
    }
    this.notify();
    return result;
  }

  /** Replay what preparation already knows onto a fresh reporter. */
  private replayTo(reporter: UploadProgressReporter) {
    reporter.setStage(
      "preparing",
      this.expectedMs ? { expectedMs: this.expectedMs } : undefined,
    );
    reporter.reportVideoSize({
      originalBytes: this.sizeInfo.originalBytes ?? this.file.size,
      preparedBytes: this.sizeInfo.preparedBytes ?? undefined,
      compressed: this.sizeInfo.compressed,
    });
    if (this.fraction !== null) {
      reporter.setStageProgress(this.fraction);
    }
  }

  /**
   * Save-time entry point. Awaits the same in-flight preparation (no
   * restart), wiring the staged progress reporter so the preparing
   * stage continues seamlessly, or completes instantly when the
   * video was already prepared while the form was being filled in.
   */
  async awaitResult(
    reporter?: UploadProgressReporter,
  ): Promise<PrepareVideoResult> {
    if (this.cancelled) {
      // Replaced or abandoned preparation: run the pipeline fresh
      // rather than trusting a discarded result.
      return this.prepareFn(this.file, reporter);
    }
    if (!this.promise) this.start();

    if (this.result) {
      if (reporter) {
        this.replayTo(reporter);
        if (this.result.ok) reporter.completeStage();
      }
      return this.result;
    }

    if (reporter) {
      this.replayTo(reporter);
      this.attachedReporter = reporter;
    }
    try {
      return await this.promise!;
    } finally {
      if (this.attachedReporter === reporter) {
        this.attachedReporter = null;
      }
    }
  }
}

/**
 * Upload flows call this instead of prepareVideoForUpload directly:
 * a matching background preparation is awaited, anything else runs
 * the pipeline now, exactly as before.
 */
export async function resolvePreparedVideo(
  file: File,
  reporter?: UploadProgressReporter,
  preparation?: VideoPreparationHandle | null,
  deps: PrepareVideoDeps = {},
): Promise<PrepareVideoResult> {
  if (preparation && preparation.file === file) {
    return preparation.awaitResult(reporter);
  }
  return prepareVideoForUpload(file, reporter, deps);
}
