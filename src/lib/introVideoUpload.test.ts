import { beforeEach, describe, expect, it, vi } from "vitest";

// profileStore imports the Supabase client, which requires env vars
// at module load. These tests exercise the intro-video upload logic
// with storage and the preparation pipeline mocked.
const storageUpload = vi.fn(async () => ({ error: null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: null } }),
      getSession: async () => ({ data: { session: { user: { id: "user-1" } } } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
    rpc: async () => ({ data: null, error: null }),
    from: () => ({}),
    storage: {
      from: () => ({ upload: storageUpload }),
    },
  },
}));

const prepareVideoForUpload = vi.fn();
vi.mock("@/lib/videoUpload", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/videoUpload")>();
  return {
    ...actual,
    prepareVideoForUpload: (...args: unknown[]) =>
      prepareVideoForUpload(...args),
  };
});

import {
  baseVideoMimeType,
  ensureIntroVideoUploaded,
  preparedVideoExtension,
  uploadPreparedIntroVideo,
} from "@/lib/profileStore";
import { VIDEO_TOO_LARGE_MESSAGE } from "@/lib/videoUpload";
import { MAX_VIDEO_BYTES } from "@/lib/videoCompress";

const MB = 1024 * 1024;
const makeFile = (sizeBytes: number, name: string, type: string) =>
  new File([new Uint8Array(sizeBytes)], name, { type });

beforeEach(() => {
  storageUpload.mockClear();
  storageUpload.mockResolvedValue({ error: null });
  prepareVideoForUpload.mockReset();
});

describe("preparedVideoExtension / baseVideoMimeType", () => {
  it("keeps webm for a MediaRecorder webm output", () => {
    const f = makeFile(1024, "clip-compressed.webm", "video/webm;codecs=vp9,opus");
    expect(preparedVideoExtension(f)).toBe("webm");
    expect(baseVideoMimeType(f.type)).toBe("video/webm");
  });

  it("keeps mp4 for an mp4 output with codec parameters", () => {
    const f = makeFile(
      1024,
      "clip-compressed.mp4",
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    );
    expect(preparedVideoExtension(f)).toBe("mp4");
    expect(baseVideoMimeType(f.type)).toBe("video/mp4");
  });

  it("falls back to the MIME subtype when the name has no extension", () => {
    const f = makeFile(1024, "intro", "video/webm");
    expect(preparedVideoExtension(f)).toBe("webm");
  });
});

describe("uploadPreparedIntroVideo", () => {
  it("uploads the exact prepared file with matching extension and base MIME type", async () => {
    const file = makeFile(7 * MB, "clip-compressed.webm", "video/webm;codecs=vp9,opus");
    const res = await uploadPreparedIntroVideo(file, "user-1");
    expect(res.error).toBeNull();
    expect(res.url).toMatch(/^user-1\/intro\/\d+\.webm$/);
    expect(storageUpload).toHaveBeenCalledTimes(1);
    const [, uploadedFile, options] = storageUpload.mock.calls[0] as unknown as [
      string,
      File,
      { contentType: string },
    ];
    expect(uploadedFile).toBe(file);
    expect(options.contentType).toBe("video/webm");
  });

  it("rejects a prepared file over the storage limit without uploading", async () => {
    const file = makeFile(MAX_VIDEO_BYTES + 1, "clip.mp4", "video/mp4");
    const res = await uploadPreparedIntroVideo(file, "user-1");
    expect(res).toEqual({ url: "", error: VIDEO_TOO_LARGE_MESSAGE });
    expect(storageUpload).not.toHaveBeenCalled();
  });
});

describe("ensureIntroVideoUploaded", () => {
  it("with a pick-time prepared file, uploads it directly and never re-runs preparation", async () => {
    const prepared = makeFile(7 * MB, "clip-compressed.webm", "video/webm");
    // The legacy path fetches the data URL; make fetch fail loudly so
    // a pass proves the prepared-file path never touched it.
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("fetch must not run"));
    try {
      const res = await ensureIntroVideoUploaded(
        "data:video/webm;base64,AAAA",
        "user-1",
        undefined,
        prepared,
      );
      expect(res.error).toBeNull();
      expect(res.url).toMatch(/\.webm$/);
      expect(prepareVideoForUpload).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(storageUpload).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("without a prepared file, a legacy data URL still goes through the full pipeline", async () => {
    const preparedOut = makeFile(5 * MB, "intro-compressed.mp4", "video/mp4");
    prepareVideoForUpload.mockResolvedValue({
      ok: true,
      file: preparedOut,
      compressed: true,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      blob: async () => new Blob([new Uint8Array(9 * MB)], { type: "video/mp4" }),
    } as Response);
    try {
      const res = await ensureIntroVideoUploaded(
        "data:video/mp4;base64,AAAA",
        "user-1",
      );
      expect(res.error).toBeNull();
      expect(prepareVideoForUpload).toHaveBeenCalledTimes(1);
      const [, uploadedFile] = storageUpload.mock.calls[0] as unknown as [
        string,
        File,
        unknown,
      ];
      expect(uploadedFile).toBe(preparedOut);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("surfaces the pipeline error for a legacy data URL that cannot be prepared", async () => {
    prepareVideoForUpload.mockResolvedValue({
      ok: false,
      error: "This video format can't be played in most browsers",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      blob: async () => new Blob([new Uint8Array(1024)], { type: "video/quicktime" }),
    } as Response);
    try {
      const res = await ensureIntroVideoUploaded(
        "data:video/quicktime;base64,AAAA",
        "user-1",
      );
      expect(res.url).toBe("");
      expect(res.error).toContain("can't be played");
      expect(storageUpload).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("passes stored URLs and empty values through untouched", async () => {
    await expect(
      ensureIntroVideoUploaded("user-1/intro/123.mp4", "user-1"),
    ).resolves.toEqual({ url: "user-1/intro/123.mp4", error: null });
    await expect(ensureIntroVideoUploaded("", "user-1")).resolves.toEqual({
      url: "",
      error: null,
    });
    expect(storageUpload).not.toHaveBeenCalled();
    expect(prepareVideoForUpload).not.toHaveBeenCalled();
  });
});
