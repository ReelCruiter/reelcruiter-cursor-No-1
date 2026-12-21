import { beforeEach, describe, expect, it, vi } from "vitest";

const { uploadMock, mockPrepare } = vi.hoisted(() => ({
  uploadMock: vi.fn(async () => ({ error: null })),
  mockPrepare: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({ upload: uploadMock }),
    },
  },
}));

vi.mock("@/lib/videoUpload", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/videoUpload")>();
  return {
    ...actual,
    prepareVideoAttachment: (...args: unknown[]) => mockPrepare(...args),
  };
});

import {
  SUPPORT_MAX_FILE_BYTES,
  uploadSupportAttachments,
  validateSupportAttachment,
} from "@/lib/supportAttachments";

const MB = 1024 * 1024;
const makeFile = (sizeBytes: number, name = "clip.mp4", type = "video/mp4") =>
  new File([new Uint8Array(sizeBytes)], name, { type });

beforeEach(() => {
  uploadMock.mockClear();
  mockPrepare.mockReset();
});

describe("validateSupportAttachment", () => {
  it("allows a large video at pick time because it will be compressed", () => {
    expect(validateSupportAttachment(makeFile(30 * MB))).toBeNull();
  });

  it("rejects a video over the 50MB backstop at pick time", () => {
    expect(validateSupportAttachment(makeFile(60 * MB))).toContain("too large");
  });

  it("keeps the 10MB pick-time cap for non-video files", () => {
    expect(
      validateSupportAttachment(makeFile(11 * MB, "doc.pdf", "application/pdf")),
    ).toContain("too large");
    expect(
      validateSupportAttachment(makeFile(5 * MB, "doc.pdf", "application/pdf")),
    ).toBeNull();
  });

  it("accepts a .mov video by extension", () => {
    expect(validateSupportAttachment(makeFile(2 * MB, "bug.mov", ""))).toBeNull();
  });
});

describe("uploadSupportAttachments video preparation", () => {
  it("prepares a video and stores it with its real container type", async () => {
    const original = makeFile(30 * MB);
    const preparedFile = makeFile(6 * MB, "clip-compressed.webm", "video/webm;codecs=vp9,opus");
    mockPrepare.mockResolvedValue({ ok: true, file: preparedFile, compressed: true });

    const result = await uploadSupportAttachments("user-1", [original]);

    expect(result.error).toBeNull();
    expect(mockPrepare).toHaveBeenCalledTimes(1);
    const prepareArgs = mockPrepare.mock.calls[0] as unknown as [
      File,
      { maxBytes: number },
    ];
    expect(prepareArgs[0]).toBe(original);
    expect(prepareArgs[1].maxBytes).toBe(SUPPORT_MAX_FILE_BYTES);
    expect(uploadMock).toHaveBeenCalledTimes(1);
    const [path, uploaded, opts] = uploadMock.mock.calls[0] as unknown as [
      string,
      File,
      { contentType: string },
    ];
    expect(path.endsWith(".webm")).toBe(true);
    expect(uploaded).toBe(preparedFile);
    expect(opts.contentType).toBe("video/webm");
    expect(result.attachments[0]).toEqual(
      expect.objectContaining({ name: "clip-compressed.webm", contentType: "video/webm" }),
    );
  });

  it("surfaces the preparation error and uploads nothing", async () => {
    mockPrepare.mockResolvedValue({
      ok: false,
      error: "clip.mp4 is still too large after compression (max 10MB per file). Try a shorter clip.",
    });
    const result = await uploadSupportAttachments("user-1", [makeFile(30 * MB)]);
    expect(result.attachments).toEqual([]);
    expect(result.error).toContain("still too large");
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("uploads non-video files untouched", async () => {
    const pdf = makeFile(2 * MB, "cv.pdf", "application/pdf");
    const result = await uploadSupportAttachments("user-1", [pdf]);
    expect(result.error).toBeNull();
    expect(mockPrepare).not.toHaveBeenCalled();
    expect(uploadMock).toHaveBeenCalledTimes(1);
  });
});
