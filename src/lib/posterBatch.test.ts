import { describe, expect, it, vi } from "vitest";

// videoUrl imports the Supabase client; batch logic is injected.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({}) } },
}));

import { mapSignedPosterResults, signPosterUrls } from "@/lib/videoUrl";
import { POSTER_JPEG_QUALITY, POSTER_MAX_WIDTH, posterDimensions } from "@/lib/videoPoster";

describe("posterDimensions", () => {
  it("downscales full-res frames to 640px wide", () => {
    expect(posterDimensions(1920, 1080)).toEqual({ width: 640, height: 360 });
    expect(posterDimensions(1080, 1920)).toEqual({ width: 640, height: 1138 });
  });

  it("keeps small frames untouched", () => {
    expect(posterDimensions(640, 360)).toEqual({ width: 640, height: 360 });
    expect(posterDimensions(320, 180)).toEqual({ width: 320, height: 180 });
  });

  it("uses the smaller poster budget", () => {
    expect(POSTER_MAX_WIDTH).toBe(640);
    expect(POSTER_JPEG_QUALITY).toBe(0.75);
  });
});

describe("mapSignedPosterResults", () => {
  it("maps signed paths and lists the missing ones", () => {
    const { signed, missing } = mapSignedPosterResults(
      ["a.jpg", "b.jpg", "c.jpg"],
      [
        { path: "a.jpg", signedUrl: "https://signed/a" },
        { path: "b.jpg", signedUrl: null, error: "denied" },
      ]
    );
    expect(signed).toEqual({ "a.jpg": "https://signed/a" });
    expect(missing).toEqual(["b.jpg", "c.jpg"]);
  });

  it("treats a null batch response as all missing", () => {
    expect(mapSignedPosterResults(["a.jpg"], null).missing).toEqual(["a.jpg"]);
  });
});

describe("signPosterUrls", () => {
  it("signs a page of posters in one batch call", async () => {
    const batch = vi.fn(async (paths: string[]) =>
      paths.map((path) => ({ path, signedUrl: `https://signed/${path}` }))
    );
    const single = vi.fn(async () => "");
    const out = await signPosterUrls(["u/a.jpg", "u/b.jpg", "u/a.jpg"], { batch, single });
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch).toHaveBeenCalledWith(["u/a.jpg", "u/b.jpg"]);
    expect(single).not.toHaveBeenCalled();
    expect(out).toEqual({
      "u/a.jpg": "https://signed/u/a.jpg",
      "u/b.jpg": "https://signed/u/b.jpg",
    });
  });

  it("falls back to single signing for paths the batch missed", async () => {
    const batch = vi.fn(async () => [
      { path: "u/a.jpg", signedUrl: "https://signed/u/a.jpg" },
      { path: "u/b.jpg", signedUrl: null, error: "denied" },
    ]);
    const single = vi.fn(async (path: string) => `https://single/${path}`);
    const out = await signPosterUrls(["u/a.jpg", "u/b.jpg"], { batch, single });
    expect(single).toHaveBeenCalledTimes(1);
    expect(single).toHaveBeenCalledWith("u/b.jpg");
    expect(out["u/b.jpg"]).toBe("https://single/u/b.jpg");
  });

  it("falls back to single signing when the batch call fails", async () => {
    const batch = vi.fn(async () => null);
    const single = vi.fn(async (path: string) => `https://single/${path}`);
    const out = await signPosterUrls(["u/a.jpg"], { batch, single });
    expect(out).toEqual({ "u/a.jpg": "https://single/u/a.jpg" });
  });

  it("passes non-bucket values through and fails closed on unsignable paths", async () => {
    const batch = vi.fn(async () => null);
    const single = vi.fn(async () => "");
    const out = await signPosterUrls(
      ["https://images.example/poster.jpg", "u/private.jpg", "", null],
      { batch, single }
    );
    expect(out["https://images.example/poster.jpg"]).toBe("https://images.example/poster.jpg");
    expect(out["u/private.jpg"]).toBeUndefined();
  });
});
