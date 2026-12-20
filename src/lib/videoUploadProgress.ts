/**
 * Staged video upload progress (pure model).
 *
 * Compressing and uploading a phone video can take 20-40 seconds. The
 * progress card shows three stages with a percentage that always keeps
 * moving: real progress when a stage can report it (compression), a
 * smooth estimate otherwise (the storage client exposes no upload
 * progress). The bar never reaches 100% before the work is done, and
 * the percentage never goes backwards.
 */

export type UploadStage = "preparing" | "uploading" | "finishing";

export const UPLOAD_STAGE_ORDER: UploadStage[] = [
  "preparing",
  "uploading",
  "finishing",
];

/** Percent span each stage owns: [start, end]. Done is exactly 100. */
export const UPLOAD_STAGE_SPANS: Record<UploadStage, [number, number]> = {
  preparing: [0, 40],
  uploading: [40, 90],
  finishing: [90, 100],
};

/**
 * Upload progress copy is exact approved wording. Keep it plain and
 * free of long dashes (em-dashes and en-dashes signal AI writing);
 * use full stops and commas instead. Tests pin every string.
 */

/** Sizes the stage copy talks about, reported by the pipeline. */
export interface UploadVideoSizeInfo {
  originalBytes: number | null;
  preparedBytes: number | null;
  compressed: boolean;
}

/**
 * Human file size for upload copy: one decimal under 10 MB, whole
 * MB above that, GB from 1024 MB.
 */
export function formatVideoSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb < 10) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
}

export function uploadStageHeading(stage: UploadStage): string {
  switch (stage) {
    case "preparing":
      return "Compressing your video";
    case "uploading":
      return "Uploading your video";
    case "finishing":
      return "Finishing up...";
  }
}

/** The line under the heading; uses the real sizes when known. */
export function uploadStageLine(
  stage: UploadStage,
  info: UploadVideoSizeInfo,
): string {
  switch (stage) {
    case "preparing": {
      const sizePart =
        info.originalBytes !== null
          ? `Your video is ${formatVideoSize(info.originalBytes)}. `
          : "";
      return `${sizePart}We are making it smaller while keeping it sharp, so it uploads faster and plays smoothly for everyone. This can take a minute for large videos.`;
    }
    case "uploading":
      if (info.compressed && info.preparedBytes !== null) {
        return `Compressed to ${formatVideoSize(info.preparedBytes)}. Uploading now, please keep this screen open.`;
      }
      return "Please keep this screen open.";
    case "finishing":
      return "Please keep this screen open.";
  }
}

export const UPLOAD_LEAVE_CONFIRM = "Your video is still uploading. Leave anyway?";

export const POST_VIDEO_SUCCESS = "Your video is live.";
export const SAVED_VIDEO_SUCCESS = "Video saved.";

/** Implemented by the progress hook; upload code reports through it. */
export interface UploadProgressReporter {
  setStage(stage: UploadStage, opts?: { expectedMs?: number }): void;
  /** Real progress within the current stage, 0..1. */
  setStageProgress(fraction: number): void;
  completeStage(): void;
  /** Real file sizes for the stage copy (original, then prepared). */
  reportVideoSize(info: {
    originalBytes?: number;
    preparedBytes?: number;
    compressed?: boolean;
  }): void;
}

export type UploadProgressStatus = "idle" | "running" | "error" | "done";

export interface UploadProgressState {
  status: UploadProgressStatus;
  stage: UploadStage;
  /** Display percentage, 0..100. 100 only when status is done. */
  percent: number;
  /** Real fraction reported for the current stage (0..1), if any. */
  realFraction: number | null;
  /** Milliseconds spent in the current stage (drives the estimate). */
  stageElapsedMs: number;
  /** Expected stage duration used by the estimate curve. */
  stageExpectedMs: number;
  error: string | null;
  /** Sizes for the stage copy, filled in as the pipeline reports. */
  sizeInfo: UploadVideoSizeInfo;
}

export const initialUploadProgress = (): UploadProgressState => ({
  status: "idle",
  stage: "preparing",
  percent: 0,
  realFraction: null,
  stageElapsedMs: 0,
  stageExpectedMs: 8_000,
  error: null,
  sizeInfo: { originalBytes: null, preparedBytes: null, compressed: false },
});

/**
 * Estimated fraction for a stage after elapsedMs: approaches 1
 * asymptotically and is capped below 1, so an estimate alone can never
 * claim a stage (or the whole upload) is finished.
 */
export function estimateStageFraction(elapsedMs: number, expectedMs: number): number {
  const tau = Math.max(500, expectedMs * 0.65);
  const fraction = 1 - Math.exp(-Math.max(0, elapsedMs) / tau);
  return Math.min(0.92, fraction);
}

/** Display fraction for a stage: real progress wins, estimate fills gaps. */
export function stageDisplayFraction(
  realFraction: number | null,
  elapsedMs: number,
  expectedMs: number,
): number {
  const estimate = estimateStageFraction(elapsedMs, expectedMs);
  if (realFraction === null || !Number.isFinite(realFraction)) return estimate;
  // Real progress is capped below 1 until the stage completes, so the
  // bar never sits at a stage end while work is still running.
  return Math.max(estimate, Math.min(0.99, Math.max(0, realFraction)));
}

function percentFor(stage: UploadStage, fraction: number): number {
  const [start, end] = UPLOAD_STAGE_SPANS[stage];
  return start + (end - start) * fraction;
}

export type UploadProgressEvent =
  | { type: "start" }
  | { type: "setStage"; stage: UploadStage; expectedMs?: number }
  | { type: "stageProgress"; fraction: number }
  | {
      type: "videoSize";
      originalBytes?: number;
      preparedBytes?: number;
      compressed?: boolean;
    }
  | { type: "tick"; elapsedMs: number }
  | { type: "completeStage" }
  | { type: "fail"; error: string }
  | { type: "succeed" }
  | { type: "reset" };

const DEFAULT_STAGE_EXPECTED_MS: Record<UploadStage, number> = {
  preparing: 10_000,
  uploading: 12_000,
  finishing: 2_500,
};

export function advanceUploadProgress(
  state: UploadProgressState,
  event: UploadProgressEvent,
): UploadProgressState {
  switch (event.type) {
    case "reset":
      return initialUploadProgress();
    case "start":
      return {
        ...initialUploadProgress(),
        status: "running",
        stageExpectedMs: DEFAULT_STAGE_EXPECTED_MS.preparing,
      };
    case "setStage": {
      if (state.status !== "running") return state;
      const targetIndex = UPLOAD_STAGE_ORDER.indexOf(event.stage);
      const currentIndex = UPLOAD_STAGE_ORDER.indexOf(state.stage);
      if (targetIndex < currentIndex) return state;
      if (targetIndex === currentIndex) {
        // Same stage: only refine the estimate's expected duration.
        return event.expectedMs
          ? { ...state, stageExpectedMs: event.expectedMs }
          : state;
      }
      // Moving forward completes every earlier stage.
      const [spanStart] = UPLOAD_STAGE_SPANS[event.stage];
      return {
        ...state,
        stage: event.stage,
        percent: Math.max(state.percent, spanStart),
        realFraction: null,
        stageElapsedMs: 0,
        stageExpectedMs: event.expectedMs ?? DEFAULT_STAGE_EXPECTED_MS[event.stage],
      };
    }
    case "videoSize": {
      if (state.status !== "running") return state;
      return {
        ...state,
        sizeInfo: {
          originalBytes: event.originalBytes ?? state.sizeInfo.originalBytes,
          preparedBytes: event.preparedBytes ?? state.sizeInfo.preparedBytes,
          compressed: event.compressed ?? state.sizeInfo.compressed,
        },
      };
    }
    case "stageProgress": {
      if (state.status !== "running") return state;
      const realFraction = Math.min(1, Math.max(0, event.fraction));
      const fraction = stageDisplayFraction(
        realFraction,
        state.stageElapsedMs,
        state.stageExpectedMs,
      );
      return {
        ...state,
        realFraction,
        percent: Math.max(state.percent, percentFor(state.stage, fraction)),
      };
    }
    case "tick": {
      if (state.status !== "running") return state;
      const stageElapsedMs = state.stageElapsedMs + Math.max(0, event.elapsedMs);
      const fraction = stageDisplayFraction(
        state.realFraction,
        stageElapsedMs,
        state.stageExpectedMs,
      );
      return {
        ...state,
        stageElapsedMs,
        percent: Math.max(state.percent, percentFor(state.stage, fraction)),
      };
    }
    case "completeStage": {
      if (state.status !== "running") return state;
      const [, spanEnd] = UPLOAD_STAGE_SPANS[state.stage];
      const nextIndex = UPLOAD_STAGE_ORDER.indexOf(state.stage) + 1;
      const next = UPLOAD_STAGE_ORDER[nextIndex];
      if (!next) {
        // Completing the last stage finishes the upload.
        return { ...state, status: "done", percent: 100, realFraction: 1 };
      }
      return {
        ...state,
        stage: next,
        percent: Math.max(state.percent, spanEnd),
        realFraction: null,
        stageElapsedMs: 0,
        stageExpectedMs: DEFAULT_STAGE_EXPECTED_MS[next],
      };
    }
    case "fail":
      return { ...state, status: "error", error: event.error };
    case "succeed":
      return { ...state, status: "done", percent: 100, realFraction: 1 };
    default:
      return state;
  }
}

/** Rough expected upload time from size, for the estimate curve. */
export function expectedUploadMs(sizeBytes: number): number {
  // About 400 KB/s is a cautious mobile uplink; the estimate curve
  // only needs the right order of magnitude.
  return Math.min(90_000, Math.max(2_000, (sizeBytes / (400 * 1024)) * 1000));
}
