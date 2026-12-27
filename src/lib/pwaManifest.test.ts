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

  it("uses the final sign-in logo paths in favicon.svg and Logo.tsx", () => {
    // Muhammad finalised the sign-in page mark on 2026-12-27: navy
    // rounded square, white R, orange play triangle inside the R
    // bowl ending at the bowl edge. The older raster logo had the
    // triangle sticking out past the R; these exact paths are the
    // guard against it coming back.
    const rPath =
      "M14 34V14h9.5c4.2 0 7 2.8 7 6.8 0 3.2-1.8 5.4-4.6 6.2L31 34h-4.2l-4.8-6.4H18.2V34H14zm4.2-10.2h5c2 0 3.2-1.1 3.2-2.8 0-1.8-1.2-2.8-3.2-2.8h-5v5.6z";
    const playPath = "M23.5 17l7 4-7 4v-8z";
    const favicon = read("public/favicon.svg");
    const logo = read("src/components/Logo.tsx");
    for (const source of [favicon, logo]) {
      expect(source).toContain(rPath);
      expect(source).toContain(playPath);
    }
    expect(favicon).toContain('fill="#1a2744"');
    expect(favicon).toContain('fill="#f5a623"');
  });

  it("ships raster icons at the sizes the manifest and pages promise", () => {
    const pngSize = (relative: string) => {
      const buf = readFileSync(join(root, relative));
      // PNG IHDR: width and height are big-endian uint32 at 16/20.
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    };
    expect(pngSize("public/favicon-32.png")).toEqual({ width: 32, height: 32 });
    expect(pngSize("public/favicon-48.png")).toEqual({ width: 48, height: 48 });
    expect(pngSize("public/apple-touch-icon.png")).toEqual({
      width: 180,
      height: 180,
    });
    expect(pngSize("public/icon-192.png")).toEqual({ width: 192, height: 192 });
    expect(pngSize("public/icon-512.png")).toEqual({ width: 512, height: 512 });
    expect(pngSize("public/reelcruiter-logo.png")).toEqual({
      width: 512,
      height: 512,
    });
    expect(pngSize("src/assets/reelcruiter-logo.png")).toEqual({
      width: 1254,
      height: 1254,
    });
  });

  it("regenerates every raster logo from favicon.svg at build time", () => {
    const script = read("scripts/generate-icons.mjs");
    expect(script).toContain('"favicon.svg"');
    for (const name of [
      "favicon-32.png",
      "favicon-48.png",
      "apple-touch-icon.png",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
      "reelcruiter-logo.png",
      "favicon.ico",
    ]) {
      expect(script).toContain(name);
    }
    // Apple touch icon stays opaque for the iOS home screen.
    expect(script).toContain("flatten");
  });

  it("bumps the service worker caches so installed apps refresh icons", () => {
    const sw = read("public/sw.js");
    expect(sw).toContain('const SHELL_CACHE = "reelcruiter-shell-v3"');
    expect(sw).toContain('const ASSET_CACHE = "reelcruiter-assets-v3"');
  });
});
