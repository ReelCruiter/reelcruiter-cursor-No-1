import { describe, expect, it } from "vitest";
import { decideCacheStrategy } from "@/lib/pwaCacheRules";
import { shouldReloadOnControllerChange } from "@/lib/registerServiceWorker";

const ORIGIN = "https://reelcruiter.com";

function decide(
  overrides: Partial<Parameters<typeof decideCacheStrategy>[0]> = {},
) {
  return decideCacheStrategy({
    method: "GET",
    url: `${ORIGIN}/assets/index-abc123.js`,
    origin: ORIGIN,
    ...overrides,
  });
}

describe("decideCacheStrategy", () => {
  it("never caches Supabase traffic", () => {
    expect(
      decide({ url: "https://qubhkwpuqkmezvvphsvw.supabase.co/rest/v1/posts" }),
    ).toBe("network-only");
    expect(
      decide({ url: "https://qubhkwpuqkmezvvphsvw.supabase.co/auth/v1/token" }),
    ).toBe("network-only");
    expect(
      decide({
        url: "https://qubhkwpuqkmezvvphsvw.supabase.co/storage/v1/object/public/videos/x.mp4",
        destination: "video",
      }),
    ).toBe("network-only");
  });

  it("never caches non-GET requests or range requests", () => {
    expect(decide({ method: "POST" })).toBe("network-only");
    expect(decide({ hasRangeHeader: true })).toBe("network-only");
  });

  it("serves navigations network-first so deploys win", () => {
    expect(decide({ url: `${ORIGIN}/feed`, mode: "navigate" })).toBe(
      "network-first",
    );
    expect(decide({ url: `${ORIGIN}/`, mode: "navigate" })).toBe("network-first");
  });

  it("keeps same-origin auth paths network-only", () => {
    expect(decide({ url: `${ORIGIN}/auth/callback`, mode: "navigate" })).toBe(
      "network-only",
    );
  });

  it("serves hashed build assets cache-first", () => {
    expect(decide({ url: `${ORIGIN}/assets/index-abc123.js` })).toBe("cache-first");
    expect(decide({ url: `${ORIGIN}/assets/index-def456.css` })).toBe("cache-first");
  });

  it("keeps videos on the network for playback and seeking", () => {
    expect(decide({ url: `${ORIGIN}/videos/intro.mp4`, destination: "video" })).toBe(
      "network-only",
    );
    expect(decide({ url: `${ORIGIN}/videos/intro.webm` })).toBe("network-only");
  });

  it("leaves other origins alone", () => {
    expect(decide({ url: "https://fonts.googleapis.com/css2?family=Inter" })).toBe(
      "network-only",
    );
  });

  it("refreshes icons and the manifest in the background", () => {
    expect(decide({ url: `${ORIGIN}/icon-192.png`, destination: "image" })).toBe(
      "stale-while-revalidate",
    );
    expect(decide({ url: `${ORIGIN}/manifest.webmanifest` })).toBe(
      "stale-while-revalidate",
    );
  });

  it("falls back to network-only for unparsable URLs", () => {
    expect(decide({ url: "not a url" })).toBe("network-only");
  });
});

describe("shouldReloadOnControllerChange", () => {
  it("reloads once when a new worker replaces an old one", () => {
    expect(
      shouldReloadOnControllerChange({ hadController: true, alreadyReloaded: false }),
    ).toBe(true);
  });

  it("does not reload on first install", () => {
    expect(
      shouldReloadOnControllerChange({ hadController: false, alreadyReloaded: false }),
    ).toBe(false);
  });

  it("never reloads twice", () => {
    expect(
      shouldReloadOnControllerChange({ hadController: true, alreadyReloaded: true }),
    ).toBe(false);
  });
});
