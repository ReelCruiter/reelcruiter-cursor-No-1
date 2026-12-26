import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

// videoUrl imports the Supabase client, which requires env vars at module
// load. These tests exercise pure logic only.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({}) },
  },
}));
import {
  extractStoragePath,
  frameSeekTime,
  isInlineVideoUrl,
} from "@/lib/videoUrl";
import {
  averageLuminance,
  isFrameMostlyBlack,
  pickBrightestFrameIndex,
  pickThumbnailSeekTimes,
} from "@/lib/videoPoster";
import {
  classifyCameraError,
  isRecorderSupported,
  pickRecordRoute,
} from "@/lib/videoCapture";

describe("Step 2.1 own-profile playback", () => {
  it("inline data:/blob: sources pass through instead of being signed", () => {
    // A just-recorded intro video sits in the editor as a data: URL until
    // Save uploads it. Signing it always failed -> black own-profile player.
    expect(isInlineVideoUrl("data:video/mp4;base64,AAAA")).toBe(true);
    expect(isInlineVideoUrl("blob:https://reelcruiter.com/1234")).toBe(true);
    expect(isInlineVideoUrl("user/intro/123.mp4")).toBe(false);
    expect(extractStoragePath("data:video/mp4;base64,AAAA")).toBeNull();
    expect(extractStoragePath("blob:https://reelcruiter.com/1234")).toBeNull();
  });

  it("bucket paths and legacy public URLs still resolve to storage paths", () => {
    expect(extractStoragePath("user/intro/123.mp4")).toBe("user/intro/123.mp4");
    expect(
      extractStoragePath(
        "https://x.supabase.co/storage/v1/object/public/post-videos/user/intro/123.mp4"
      )
    ).toBe("user/intro/123.mp4");
    expect(
      extractStoragePath(
        "https://x.supabase.co/storage/v1/object/public/resumes/user/cv.pdf"
      )
    ).toBeNull();
  });

  it("SecureVideo fails honestly (message + retry), never a silent black box", () => {
    const secure = readFileSync("src/components/SecureVideo.tsx", "utf8");
    expect(secure).toContain("can’t be played right now");
    expect(secure).toContain("Try again");
    expect(secure).toContain("playsInline");
    // Signing still fails closed: no fallback to the unsigned stored URL.
    const url = readFileSync("src/lib/videoUrl.ts", "utf8");
    expect(url).toContain("setError(true)");
    expect(url).not.toContain("setUrl(originalUrl)");
  });

  it("own-profile players match the public profile's playback settings", () => {
    const profile = readFileSync("src/pages/Profile.tsx", "utf8");
    expect(profile).toContain(
      'src={profile.introVideoUrl} streamDirectly controls playsInline preload="metadata"'
    );
    const experience = profile.slice(profile.indexOf("src={experience.videoUrl}"));
    expect(experience.slice(0, 220)).toContain("streamDirectly");
  });
});

describe("Step 2.3 posters and first frames", () => {
  it("frame seek lands past fade-ins but inside short clips", () => {
    expect(frameSeekTime(30)).toBe(0.5);
    expect(frameSeekTime(0.8)).toBe(0.4);
    expect(frameSeekTime(0)).toBe(0);
    expect(frameSeekTime(Number.NaN)).toBe(0);
  });

  it("thumbnail capture tries later frames, all inside the video", () => {
    const times = pickThumbnailSeekTimes(20);
    expect(times[0]).toBe(0.5);
    expect(times).toContain(5);
    expect(times.every((t) => t < 20)).toBe(true);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(pickThumbnailSeekTimes(0)).toEqual([0]);
    expect(pickThumbnailSeekTimes(1).every((t) => t < 1)).toBe(true);
  });

  it("black fade-in frames are detected; real frames are not", () => {
    const black = new Uint8ClampedArray(64 * 36 * 4).fill(0);
    const bright = new Uint8ClampedArray(64 * 36 * 4).fill(200);
    const darkScene = new Uint8ClampedArray(64 * 36 * 4).fill(40);
    expect(isFrameMostlyBlack(black)).toBe(true);
    expect(isFrameMostlyBlack(bright)).toBe(false);
    expect(isFrameMostlyBlack(darkScene)).toBe(false);
    expect(isFrameMostlyBlack(new Uint8ClampedArray(0))).toBe(true);
  });

  it("average luminance measures sampled frames", () => {
    expect(averageLuminance(new Uint8ClampedArray(64 * 36 * 4).fill(0))).toBe(0);
    expect(averageLuminance(new Uint8ClampedArray(64 * 36 * 4).fill(255))).toBeCloseTo(255);
    expect(averageLuminance(new Uint8ClampedArray(0))).toBe(0);
    const darkRoom = new Uint8ClampedArray(64 * 36 * 4).fill(18);
    const lampOn = new Uint8ClampedArray(64 * 36 * 4).fill(90);
    expect(averageLuminance(lampOn)).toBeGreaterThan(averageLuminance(darkRoom));
  });

  it("brightest sampled frame wins, so dark videos still get a usable poster", () => {
    expect(pickBrightestFrameIndex([4, 18, 90, 40])).toBe(2);
    expect(pickBrightestFrameIndex([120, 30, 30])).toBe(0);
    expect(pickBrightestFrameIndex([50, 50])).toBe(0);
    expect(pickBrightestFrameIndex([7])).toBe(0);
    expect(pickBrightestFrameIndex([])).toBe(-1);
    expect(pickBrightestFrameIndex([Number.NaN, 12])).toBe(1);
  });

  it("chat video bubbles seek to a real frame instead of black", () => {
    const chat = readFileSync("src/components/ChatAttachment.tsx", "utf8");
    expect(chat).toContain("seekToFirstFrame(e.currentTarget)");
  });

  it("feed cards show the poster while the video mounts", () => {
    const card = readFileSync("src/components/VideoPostCard.tsx", "utf8");
    expect(card).toContain("signedPoster ? (");
    expect(card).toContain("<img src={signedPoster}");
  });
});

describe("Step 2.2 record fallback", () => {
  it("recorder support needs getUserMedia and MediaRecorder", () => {
    expect(
      isRecorderSupported({
        mediaDevices: { getUserMedia: () => {} },
        MediaRecorder: function () {},
      })
    ).toBe(true);
    expect(isRecorderSupported({ mediaDevices: {}, MediaRecorder: function () {} })).toBe(false);
    expect(isRecorderSupported({ mediaDevices: null, MediaRecorder: undefined })).toBe(false);
  });

  it("record route prefers the recorder, then capture input, then honest failure", () => {
    expect(pickRecordRoute({ recorderSupported: true, isMobile: true })).toBe("recorder");
    expect(pickRecordRoute({ recorderSupported: true, isMobile: false })).toBe("recorder");
    expect(pickRecordRoute({ recorderSupported: false, isMobile: true })).toBe("capture-input");
    expect(pickRecordRoute({ recorderSupported: false, isMobile: false })).toBe("unsupported");
  });

  it("camera errors map to honest messages with an Upload fallback", () => {
    expect(classifyCameraError("NotAllowedError").kind).toBe("permission");
    expect(classifyCameraError("NotFoundError").kind).toBe("no-camera");
    expect(classifyCameraError("NotReadableError").kind).toBe("busy");
    expect(classifyCameraError("NotSupportedError").kind).toBe("unsupported");
    expect(classifyCameraError("WhateverError").kind).toBe("unknown");
    for (const name of ["NotAllowedError", "NotFoundError", "NotReadableError", "X"]) {
      expect(classifyCameraError(name).message).toContain("Upload Video");
    }
  });

  it("every Record button uses the shared routing and Upload fallback", () => {
    for (const file of [
      "src/pages/Upload.tsx",
      "src/components/EditProfileSheet.tsx",
      "src/components/ExperienceDialog.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src, file).toContain("pickRecordRoute");
      expect(src, file).toContain("onUploadInstead");
    }
    const dialog = readFileSync("src/components/VideoRecorderDialog.tsx", "utf8");
    expect(dialog).toContain("classifyCameraError");
    expect(dialog).toContain("Upload Video instead");
  });
});
