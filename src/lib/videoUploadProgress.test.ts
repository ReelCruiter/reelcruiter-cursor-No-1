import { describe, expect, it } from "vitest";
import {
  POST_VIDEO_SUCCESS,
  SAVED_VIDEO_SUCCESS,
  UPLOAD_LEAVE_CONFIRM,
  advanceUploadProgress,
  estimateStageFraction,
  formatVideoSize,
  initialUploadProgress,
  stageDisplayFraction,
  uploadStageHeading,
  uploadStageLine,
  type UploadProgressState,
} from "@/lib/videoUploadProgress";

const MB = 1024 * 1024;

const running = (): UploadProgressState =>
  advanceUploadProgress(initialUploadProgress(), { type: "start" });

describe("formatVideoSize", () => {
  it("uses one decimal under 10 MB", () => {
    expect(formatVideoSize(7.4 * MB)).toBe("7.4 MB");
    expect(formatVideoSize(0.5 * MB)).toBe("0.5 MB");
    expect(formatVideoSize(9.9 * MB)).toBe("9.9 MB");
  });

  it("uses whole MB at and above 10 MB", () => {
    expect(formatVideoSize(10 * MB)).toBe("10 MB");
    expect(formatVideoSize(42.3 * MB)).toBe("42 MB");
    expect(formatVideoSize(65 * MB)).toBe("65 MB");
  });

  it("uses GB from 1024 MB", () => {
    expect(formatVideoSize(1024 * MB)).toBe("1.0 GB");
    expect(formatVideoSize(1536 * MB)).toBe("1.5 GB");
    expect(formatVideoSize(1023 * MB)).toBe("1023 MB");
  });
});

describe("stage copy", () => {
  it("headings match the agreed copy", () => {
    expect(uploadStageHeading("preparing")).toBe("Compressing your video");
    expect(uploadStageHeading("uploading")).toBe("Uploading your video");
    expect(uploadStageHeading("finishing")).toBe("Finishing up...");
  });

  it("compressing line names the original size", () => {
    const line = uploadStageLine("preparing", {
      originalBytes: 42 * MB,
      preparedBytes: null,
      compressed: false,
    });
    expect(line).toBe(
      "Your video is 42 MB. We are making it smaller while keeping it sharp, so it uploads faster and plays smoothly for everyone. This can take a minute for large videos.",
    );
  });

  it("upload line names the compressed size for large files", () => {
    const line = uploadStageLine("uploading", {
      originalBytes: 42 * MB,
      preparedBytes: 7.4 * MB,
      compressed: true,
    });
    expect(line).toBe(
      "Compressed to 7.4 MB. Uploading now, please keep this screen open.",
    );
  });

  it("upload line is plain for small files that skipped compression", () => {
    const line = uploadStageLine("uploading", {
      originalBytes: 3 * MB,
      preparedBytes: 3 * MB,
      compressed: false,
    });
    expect(line).toBe("Please keep this screen open.");
  });

  it("finishing line is plain", () => {
    const line = uploadStageLine("finishing", {
      originalBytes: 42 * MB,
      preparedBytes: 7 * MB,
      compressed: true,
    });
    expect(line).toBe("Please keep this screen open.");
  });

  it("stage copy contains no long dashes", () => {
    const infos = [
      { originalBytes: 42 * MB, preparedBytes: 7 * MB, compressed: true },
      { originalBytes: 3 * MB, preparedBytes: 3 * MB, compressed: false },
      { originalBytes: null, preparedBytes: null, compressed: false },
    ];
    const strings: string[] = [
      UPLOAD_LEAVE_CONFIRM,
      POST_VIDEO_SUCCESS,
      SAVED_VIDEO_SUCCESS,
    ];
    for (const info of infos) {
      for (const stage of ["preparing", "uploading", "finishing"] as const) {
        strings.push(uploadStageHeading(stage), uploadStageLine(stage, info));
      }
    }
    for (const s of strings) {
      expect(s).not.toContain("—");
      expect(s).not.toContain("–");
    }
  });
});

describe("estimated progress", () => {
  it("never reaches the end of a stage on estimate alone", () => {
    expect(estimateStageFraction(10 * 60_000, 5_000)).toBeLessThan(1);
    expect(stageDisplayFraction(null, 10 * 60_000, 5_000)).toBeLessThan(1);
  });

  it("caps real progress below 1 until the stage completes", () => {
    expect(stageDisplayFraction(1, 0, 5_000)).toBeLessThan(1);
    expect(stageDisplayFraction(0.5, 0, 5_000)).toBe(0.5);
  });

  it("keeps moving as time passes", () => {
    const early = estimateStageFraction(1_000, 10_000);
    const later = estimateStageFraction(5_000, 10_000);
    expect(later).toBeGreaterThan(early);
  });
});

describe("progress state machine", () => {
  it("moves through stages and only hits 100 when done", () => {
    let s = running();
    expect(s.stage).toBe("preparing");
    expect(s.percent).toBe(0);

    s = advanceUploadProgress(s, { type: "tick", elapsedMs: 5_000 });
    expect(s.percent).toBeGreaterThan(0);
    expect(s.percent).toBeLessThan(40);

    s = advanceUploadProgress(s, { type: "completeStage" });
    expect(s.stage).toBe("uploading");
    expect(s.percent).toBe(40);

    s = advanceUploadProgress(s, { type: "tick", elapsedMs: 120_000 });
    expect(s.percent).toBeGreaterThan(40);
    expect(s.percent).toBeLessThan(90);

    s = advanceUploadProgress(s, { type: "completeStage" });
    expect(s.stage).toBe("finishing");
    expect(s.percent).toBe(90);

    s = advanceUploadProgress(s, { type: "tick", elapsedMs: 120_000 });
    expect(s.percent).toBeLessThan(100);

    s = advanceUploadProgress(s, { type: "completeStage" });
    expect(s.status).toBe("done");
    expect(s.percent).toBe(100);
  });

  it("never lets the percentage go backwards", () => {
    let s = running();
    s = advanceUploadProgress(s, { type: "stageProgress", fraction: 0.9 });
    const high = s.percent;
    s = advanceUploadProgress(s, { type: "stageProgress", fraction: 0.1 });
    expect(s.percent).toBeGreaterThanOrEqual(high);
    s = advanceUploadProgress(s, { type: "tick", elapsedMs: 100 });
    expect(s.percent).toBeGreaterThanOrEqual(high);
  });

  it("setStage forward completes earlier stages; backward is ignored", () => {
    let s = running();
    s = advanceUploadProgress(s, { type: "setStage", stage: "finishing" });
    expect(s.stage).toBe("finishing");
    expect(s.percent).toBe(90);
    s = advanceUploadProgress(s, { type: "setStage", stage: "uploading" });
    expect(s.stage).toBe("finishing");
  });

  it("records sizes for the stage copy", () => {
    let s = running();
    s = advanceUploadProgress(s, { type: "videoSize", originalBytes: 42 * MB });
    expect(s.sizeInfo.originalBytes).toBe(42 * MB);
    s = advanceUploadProgress(s, {
      type: "videoSize",
      preparedBytes: 7 * MB,
      compressed: true,
    });
    expect(s.sizeInfo).toEqual({
      originalBytes: 42 * MB,
      preparedBytes: 7 * MB,
      compressed: true,
    });
    expect(uploadStageLine("uploading", s.sizeInfo)).toContain("Compressed to 7.0 MB.");
  });

  it("failure keeps the percentage and records the error", () => {
    let s = running();
    s = advanceUploadProgress(s, { type: "completeStage" });
    s = advanceUploadProgress(s, { type: "fail", error: "No connection." });
    expect(s.status).toBe("error");
    expect(s.error).toBe("No connection.");
    expect(s.percent).toBe(40);
  });

  it("succeed sets exactly 100", () => {
    let s = running();
    s = advanceUploadProgress(s, { type: "tick", elapsedMs: 1_000 });
    s = advanceUploadProgress(s, { type: "succeed" });
    expect(s.status).toBe("done");
    expect(s.percent).toBe(100);
  });
});
