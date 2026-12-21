import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prepareMock = vi.fn();

vi.mock("@/lib/videoUpload", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/videoUpload")>();
  return {
    ...actual,
    prepareVideoForUpload: (...args: unknown[]) => prepareMock(...args),
  };
});

import { useVideoPreparation } from "@/lib/useVideoPreparation";
import type { PrepareVideoResult } from "@/lib/videoUpload";

const makeFile = (name = "clip.mp4") =>
  new File([new Uint8Array(1024)], name, { type: "video/mp4" });

const deferred = () => {
  let resolve!: (v: PrepareVideoResult) => void;
  const promise = new Promise<PrepareVideoResult>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

describe("useVideoPreparation", () => {
  beforeEach(() => {
    prepareMock.mockReset();
  });

  it("starts preparing as soon as a video is chosen", async () => {
    const gate = deferred();
    prepareMock.mockReturnValue(gate.promise);
    const file = makeFile();
    const { result, rerender } = renderHook(
      ({ f }: { f: File | null }) => useVideoPreparation(f),
      { initialProps: { f: null as File | null } },
    );
    expect(result.current.status).toBe("idle");
    expect(prepareMock).not.toHaveBeenCalled();

    rerender({ f: file });
    expect(prepareMock).toHaveBeenCalledTimes(1);
    expect(prepareMock).toHaveBeenCalledWith(file, expect.anything());
    expect(result.current.status).toBe("preparing");
    expect(result.current.preparation?.file).toBe(file);

    await act(async () => {
      gate.resolve({ ok: true, file, compressed: true });
    });
    expect(result.current.status).toBe("ready");
  });

  it("replacing the video cancels the old preparation and starts a new one", async () => {
    const first = deferred();
    const second = deferred();
    prepareMock
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const oldFile = makeFile("old.mp4");
    const newFile = makeFile("new.mp4");
    const { result, rerender } = renderHook(
      ({ f }: { f: File | null }) => useVideoPreparation(f),
      { initialProps: { f: oldFile as File | null } },
    );
    expect(result.current.status).toBe("preparing");

    rerender({ f: newFile });
    expect(prepareMock).toHaveBeenCalledTimes(2);
    expect(result.current.preparation?.file).toBe(newFile);

    // The replaced video finishing late must not mark the new one ready.
    await act(async () => {
      first.resolve({ ok: true, file: oldFile, compressed: true });
    });
    expect(result.current.status).toBe("preparing");

    await act(async () => {
      second.resolve({ ok: true, file: newFile, compressed: false });
    });
    expect(result.current.status).toBe("ready");
  });

  it("clearing the video returns to idle", async () => {
    const gate = deferred();
    prepareMock.mockReturnValue(gate.promise);
    const file = makeFile();
    const { result, rerender } = renderHook(
      ({ f }: { f: File | null }) => useVideoPreparation(f),
      { initialProps: { f: file as File | null } },
    );
    expect(result.current.status).toBe("preparing");

    rerender({ f: null });
    expect(result.current.status).toBe("idle");
    expect(result.current.preparation).toBeNull();

    await act(async () => {
      gate.resolve({ ok: true, file, compressed: true });
    });
    expect(result.current.status).toBe("idle");
  });

  it("surfaces a preparation error before save", async () => {
    const gate = deferred();
    prepareMock.mockReturnValue(gate.promise);
    const file = makeFile();
    const { result } = renderHook(() => useVideoPreparation(file));
    await act(async () => {
      gate.resolve({
        ok: false,
        error: "Videos can be up to 60 seconds. Trim it and try again.",
      });
    });
    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe(
      "Videos can be up to 60 seconds. Trim it and try again.",
    );
  });
});
