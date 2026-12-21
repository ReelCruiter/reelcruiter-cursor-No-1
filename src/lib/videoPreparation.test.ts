import { describe, expect, it, vi } from "vitest";
import {
  VIDEO_PREPARING_MESSAGE,
  VIDEO_READY_MESSAGE,
  VideoPreparation,
  resolvePreparedVideo,
} from "@/lib/videoPreparation";
import type { PrepareVideoResult } from "@/lib/videoUpload";
import type { UploadProgressReporter } from "@/lib/videoUploadProgress";

const makeFile = (name = "clip.mp4") =>
  new File([new Uint8Array(1024)], name, { type: "video/mp4" });

const makeReporter = () => {
  const reporter: UploadProgressReporter = {
    setStage: vi.fn(),
    setStageProgress: vi.fn(),
    completeStage: vi.fn(),
    reportVideoSize: vi.fn(),
  };
  return reporter;
};

/** A prepare function the test settles by hand. */
const deferredPrepare = () => {
  let settle!: (result: PrepareVideoResult) => void;
  let seenReporter: UploadProgressReporter | undefined;
  const prepare = vi.fn(
    (_file: File, reporter?: UploadProgressReporter) =>
      new Promise<PrepareVideoResult>((resolve) => {
        settle = resolve;
        seenReporter = reporter;
      }),
  );
  return {
    prepare,
    settle: (r: PrepareVideoResult) => settle(r),
    reporter: () => seenReporter,
  };
};

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("VideoPreparation", () => {
  it("starts preparing as soon as start is called, before any save", async () => {
    const { prepare, settle } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);

    expect(prep.snapshot.status).toBe("idle");
    void prep.start();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith(file, expect.anything());
    expect(prep.snapshot.status).toBe("preparing");

    settle({ ok: true, file, compressed: true });
    await tick();
    expect(prep.snapshot.status).toBe("ready");
  });

  it("runs the pipeline exactly once even when start is called again", async () => {
    const { prepare, settle } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);

    void prep.start();
    void prep.start();
    settle({ ok: true, file, compressed: false });
    await prep.awaitResult();
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("save awaits the same in-flight preparation without restarting", async () => {
    const { prepare, settle } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);
    void prep.start();

    const reporter = makeReporter();
    const saved = prep.awaitResult(reporter);
    expect(prepare).toHaveBeenCalledTimes(1);

    settle({ ok: true, file, compressed: true });
    await expect(saved).resolves.toEqual({
      ok: true,
      file,
      compressed: true,
    });
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("attaches the save reporter mid-flight with replayed progress", async () => {
    const { prepare, settle, reporter: internal } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);
    void prep.start();

    // Background compression reports progress before Save.
    internal()?.setStage("preparing", { expectedMs: 20_000 });
    internal()?.reportVideoSize({ originalBytes: 50_000_000 });
    internal()?.setStageProgress(0.4);

    const reporter = makeReporter();
    const saved = prep.awaitResult(reporter);
    // The staged progress picks up where background work left off.
    expect(reporter.setStage).toHaveBeenCalledWith("preparing", {
      expectedMs: 20_000,
    });
    expect(reporter.reportVideoSize).toHaveBeenCalledWith(
      expect.objectContaining({ originalBytes: 50_000_000 }),
    );
    expect(reporter.setStageProgress).toHaveBeenCalledWith(0.4);

    // Later updates keep flowing to the save reporter.
    internal()?.setStageProgress(0.8);
    expect(reporter.setStageProgress).toHaveBeenCalledWith(0.8);
    internal()?.reportVideoSize({ preparedBytes: 7_000_000, compressed: true });
    internal()?.completeStage();
    expect(reporter.completeStage).toHaveBeenCalledTimes(1);

    settle({ ok: true, file, compressed: true });
    await expect(saved).resolves.toMatchObject({ ok: true });
  });

  it("completes the preparing stage instantly when already ready at save", async () => {
    const { prepare, settle, reporter: internal } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);
    void prep.start();
    internal()?.reportVideoSize({ originalBytes: 50_000_000 });
    internal()?.reportVideoSize({ preparedBytes: 7_000_000, compressed: true });
    settle({ ok: true, file, compressed: true });
    await tick();
    expect(prep.snapshot.status).toBe("ready");

    const reporter = makeReporter();
    const result = await prep.awaitResult(reporter);
    expect(result).toEqual({ ok: true, file, compressed: true });
    expect(reporter.reportVideoSize).toHaveBeenCalledWith(
      expect.objectContaining({
        originalBytes: 50_000_000,
        preparedBytes: 7_000_000,
        compressed: true,
      }),
    );
    expect(reporter.completeStage).toHaveBeenCalledTimes(1);
    // No second compression run for the save.
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("surfaces preparation errors early, before save", async () => {
    const { prepare, settle } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);
    const seen: string[] = [];
    prep.subscribe((s) => seen.push(s.status));
    void prep.start();

    settle({
      ok: false,
      error: "Videos can be up to 60 seconds. Trim it and try again.",
    });
    await tick();
    expect(prep.snapshot.status).toBe("error");
    expect(prep.snapshot.error).toBe(
      "Videos can be up to 60 seconds. Trim it and try again.",
    );
    expect(seen).toContain("error");

    // Save still gets the same error without re-running the pipeline.
    const reporter = makeReporter();
    await expect(prep.awaitResult(reporter)).resolves.toMatchObject({
      ok: false,
    });
    expect(reporter.completeStage).not.toHaveBeenCalled();
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("never reports an uploading stage during background preparation", async () => {
    const { prepare, settle, reporter: internal } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);
    void prep.start();
    internal()?.setStage("preparing");
    internal()?.reportVideoSize({ originalBytes: 10_000_000 });
    settle({ ok: true, file, compressed: false });
    await tick();

    // Background work only prepares; uploading belongs to Save.
    expect(prep.snapshot.status).toBe("ready");
    expect(prep.snapshot.sizeInfo.originalBytes).toBe(10_000_000);
  });

  it("cancel discards a late result when the video is replaced", async () => {
    const { prepare, settle } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);
    void prep.start();

    prep.cancel();
    expect(prep.snapshot.status).toBe("idle");
    settle({ ok: true, file, compressed: true });
    await tick();
    // The replaced video's result never becomes ready.
    expect(prep.snapshot.status).toBe("idle");
  });

  it("a fresh preparation for the replacement video is independent", async () => {
    const first = deferredPrepare();
    const second = deferredPrepare();
    const oldFile = makeFile("old.mp4");
    const newFile = makeFile("new.mp4");
    const oldPrep = new VideoPreparation(oldFile, first.prepare);
    void oldPrep.start();
    oldPrep.cancel();

    const newPrep = new VideoPreparation(newFile, second.prepare);
    void newPrep.start();
    second.settle({ ok: true, file: newFile, compressed: false });
    first.settle({ ok: true, file: oldFile, compressed: true });
    await tick();

    expect(newPrep.snapshot.status).toBe("ready");
    expect(oldPrep.snapshot.status).toBe("idle");
    await expect(newPrep.awaitResult()).resolves.toMatchObject({
      ok: true,
      file: newFile,
    });
  });
});

describe("resolvePreparedVideo", () => {
  it("awaits a matching background preparation", async () => {
    const { prepare, settle } = deferredPrepare();
    const file = makeFile();
    const prep = new VideoPreparation(file, prepare);
    void prep.start();
    settle({ ok: true, file, compressed: true });
    await tick();

    const reporter = makeReporter();
    await expect(resolvePreparedVideo(file, reporter, prep)).resolves.toEqual(
      { ok: true, file, compressed: true },
    );
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("ignores a preparation for a different file", async () => {
    const { prepare, settle } = deferredPrepare();
    const other = makeFile("other.mp4");
    const prep = new VideoPreparation(other, prepare);
    void prep.start();
    settle({ ok: true, file: other, compressed: false });
    await tick();

    const file = makeFile("chosen.mp4");
    const probe = vi.fn(async () => ({
      durationSeconds: 20,
      playable: true,
      width: 1280,
      height: 720,
    }));
    const result = await resolvePreparedVideo(file, undefined, prep, {
      probe,
    });
    // The chosen file runs through the pipeline itself; the other
    // file's preparation is never reused for it.
    expect(probe).toHaveBeenCalledWith(file);
    expect(result).toEqual({ ok: true, file, compressed: false });
  });
});

describe("preparation copy", () => {
  it("uses calm dash-free wording", () => {
    expect(VIDEO_PREPARING_MESSAGE).toBe("Preparing your video...");
    expect(VIDEO_READY_MESSAGE).toBe("Video ready");
    expect(VIDEO_PREPARING_MESSAGE).not.toMatch(/[—–]/);
    expect(VIDEO_READY_MESSAGE).not.toMatch(/[—–]/);
  });
});
