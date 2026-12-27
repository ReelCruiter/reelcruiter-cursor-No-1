import { beforeEach, describe, expect, it, vi } from "vitest";

const uploadMock = vi.fn(async () => ({ error: null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({ upload: uploadMock }),
    },
    from: () => ({}),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "user-1" } } } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

import { uploadPostVideo } from "@/lib/posts";
import { uploadExperienceVideo } from "@/lib/experiences";

const MB = 1024 * 1024;
const makeFile = (sizeBytes: number, name: string, type: string) =>
  new File([new Uint8Array(sizeBytes)], name, { type });

beforeEach(() => {
  uploadMock.mockClear();
});

describe("prepared video storage metadata", () => {
  it("post videos store a WebM recording as .webm with a plain content type", async () => {
    const file = makeFile(7 * MB, "recording-1-compressed.webm", "video/webm;codecs=vp9,opus");
    const result = await uploadPostVideo(file, "user-1");
    expect(result.error).toBeNull();
    expect(result.url?.endsWith(".webm")).toBe(true);
    const [, , opts] = uploadMock.mock.calls[0] as unknown as [
      string,
      File,
      { contentType: string },
    ];
    expect(opts.contentType).toBe("video/webm");
  });

  it("post videos store an MP4 with codec parameters as plain video/mp4", async () => {
    const file = makeFile(7 * MB, "clip-compressed.mp4", "video/mp4;codecs=avc1.42E01E,mp4a.40.2");
    const result = await uploadPostVideo(file, "user-1");
    expect(result.url?.endsWith(".mp4")).toBe(true);
    const [, , opts] = uploadMock.mock.calls[0] as unknown as [
      string,
      File,
      { contentType: string },
    ];
    expect(opts.contentType).toBe("video/mp4");
  });

  it("uses the live session owner folder, not a stale caller id", async () => {
    // Regression 2026-12-27: after switching accounts in one browser,
    // a stale cached id built the storage path while the token belonged
    // to the new account, so RLS rejected every video upload.
    const file = makeFile(1024, "clip.mp4", "video/mp4");
    const result = await uploadPostVideo(file, "stale-other-user");
    expect(result.error).toBeNull();
    expect(result.url?.startsWith("user-1/")).toBe(true);
    const [path] = uploadMock.mock.calls[0] as unknown as [string];
    expect(path.startsWith("user-1/")).toBe(true);
  });

  it("experience videos use the same storage metadata", async () => {
    // A small playable file passes preparation untouched; jsdom has
    // no real decoder, so preparation falls back honestly. The
    // storage call must still carry the file's real container.
    const file = makeFile(7 * MB, "role.webm", "video/webm;codecs=vp8,opus");
    const result = await uploadExperienceVideo(file, "user-1");
    if (result.url) {
      expect(result.url.endsWith(".webm")).toBe(true);
      const [, , opts] = uploadMock.mock.calls[0] as unknown as [
        string,
        File,
        { contentType: string },
      ];
      expect(opts.contentType).toBe("video/webm");
    } else {
      // jsdom cannot decode video, so preparation may refuse the
      // file. Either way it must never upload with wrong metadata.
      expect(result.error).toBeTruthy();
      expect(uploadMock).not.toHaveBeenCalled();
    }
  });
});
