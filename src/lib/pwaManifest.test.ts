import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the installability contract: a valid manifest, the
 * right tags in index.html, and a service worker that keeps
 * its update flow, cache guard rails and push handlers.
 */

const root = process.cwd();

function read(relative: string): string {
  return readFileSync(join(root, relative), "utf8");
}

describe("manifest.webmanifest", () => {
  const manifest = JSON.parse(read("public/manifest.webmanifest")) as {
    name?: string;
    short_name?: string;
    start_url?: string;
    display?: string;
    theme_color?: string;
    background_color?: string;
    icons?: Array<{ src: string; sizes: string; purpose?: string }>;
  };

  it("names the app and starts at the root in standalone mode", () => {
    expect(manifest.name).toBe("Reelcruiter");
    expect(manifest.short_name).toBe("Reelcruiter");
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
  });

  it("uses the brand theme colour and the app background", () => {
    expect(manifest.theme_color?.toUpperCase()).toBe("#1A2744");
    expect(manifest.background_color?.toUpperCase()).toBe("#FFFFFF");
  });

  it("ships 192 and 512 icons plus a maskable 512", () => {
    const icons = manifest.icons ?? [];
    expect(
      icons.some((i) => i.sizes === "192x192" && i.purpose?.includes("any")),
    ).toBe(true);
    expect(
      icons.some((i) => i.sizes === "512x512" && i.purpose?.includes("any")),
    ).toBe(true);
    expect(
      icons.some((i) => i.sizes === "512x512" && i.purpose?.includes("maskable")),
    ).toBe(true);
  });
});

describe("index.html PWA tags", () => {
  const html = read("index.html");

  it("links the manifest, apple touch icon and theme colour", () => {
    expect(html).toContain('rel="manifest"');
    expect(html).toContain("/manifest.webmanifest");
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="theme-color"');
    expect(html).toContain("viewport-fit=cover");
  });

  it("uses the Reelcruiter brand spelling and absolute social images", () => {
    expect(html).toContain("<title>Reelcruiter |");
    expect(html).not.toContain("ReelCruiter |");
    expect(html).toContain(
      'property="og:image" content="https://reelcruiter.com/reelcruiter-logo.png"',
    );
    expect(html).toContain(
      'name="twitter:image" content="https://reelcruiter.com/reelcruiter-logo.png"',
    );
    expect(html).toContain('property="og:url" content="https://reelcruiter.com/"');
  });
});

describe("service worker guard rails", () => {
  const sw = read("public/sw.js");

  it("takes over immediately on update", () => {
    expect(sw).toContain("skipWaiting");
    expect(sw).toContain("clients.claim");
  });

  it("precaches the shell and keeps Supabase off the cache", () => {
    expect(sw).toContain("PRECACHE_URLS");
    expect(sw).toContain(".supabase.co");
    expect(sw).toContain("network-first");
    expect(sw).toContain("cache-first");
  });

  it("keeps the push handlers working", () => {
    expect(sw).toContain('addEventListener("push"');
    expect(sw).toContain('addEventListener("notificationclick"');
    expect(sw).toContain("showNotification");
  });

  it("notification click navigates the open window to the target page", () => {
    const click = sw.slice(sw.indexOf('addEventListener("notificationclick"'));
    expect(click).toContain("client.navigate(absolute)");
    expect(click).toContain("openWindow(absolute)");
  });
});

describe("icon generation", () => {
  it("generates a dedicated maskable icon at build time", () => {
    const script = read("scripts/generate-icons.mjs");
    expect(script).toContain("icon-maskable-512.png");
  });
});
