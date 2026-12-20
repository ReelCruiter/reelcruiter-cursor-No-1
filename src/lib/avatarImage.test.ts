import { describe, expect, it, vi } from "vitest";

// avatarImage imports the Supabase client; pure helpers only here.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://cdn.example/avatars/${path}` },
        }),
      }),
    },
  },
}));

import {
  fitWithin,
  isAvatarStoragePath,
  isLegacyAvatarDataUrl,
  resolveAvatarUrl,
} from "@/lib/avatarImage";

const publicUrlFor = (path: string) => `https://cdn.example/avatars/${path}`;

describe("legacy avatar detection", () => {
  it("detects base64 data URLs as legacy", () => {
    expect(isLegacyAvatarDataUrl("data:image/png;base64,iVBOR")).toBe(true);
    expect(isLegacyAvatarDataUrl("data:image/jpeg;base64,/9j/")).toBe(true);
    expect(isLegacyAvatarDataUrl("user-1/avatar-123.jpg")).toBe(false);
    expect(isLegacyAvatarDataUrl("https://x.example/a.jpg")).toBe(false);
    expect(isLegacyAvatarDataUrl("")).toBe(false);
    expect(isLegacyAvatarDataUrl(null)).toBe(false);
  });

  it("treats bare bucket paths as storage paths", () => {
    expect(isAvatarStoragePath("user-1/avatar-123.jpg")).toBe(true);
    expect(isAvatarStoragePath("data:image/png;base64,x")).toBe(false);
    expect(isAvatarStoragePath("blob:https://app/1")).toBe(false);
    expect(isAvatarStoragePath("https://x.supabase.co/storage/v1/object/public/avatars/u/a.jpg")).toBe(false);
    expect(isAvatarStoragePath(null)).toBe(false);
  });
});

describe("resolveAvatarUrl", () => {
  it("renders legacy data URLs as-is", () => {
    const legacy = "data:image/jpeg;base64,/9j/4AAQ";
    expect(resolveAvatarUrl(legacy, publicUrlFor)).toBe(legacy);
  });

  it("renders full URLs as-is", () => {
    const url = "https://x.supabase.co/storage/v1/object/public/avatars/u/a.jpg";
    expect(resolveAvatarUrl(url, publicUrlFor)).toBe(url);
  });

  it("resolves new storage paths to public bucket URLs", () => {
    expect(resolveAvatarUrl("user-1/avatar-123.jpg", publicUrlFor)).toBe(
      "https://cdn.example/avatars/user-1/avatar-123.jpg"
    );
    expect(resolveAvatarUrl("/user-1/avatar-123.jpg", publicUrlFor)).toBe(
      "https://cdn.example/avatars/user-1/avatar-123.jpg"
    );
  });

  it("empty values stay empty so initials render", () => {
    expect(resolveAvatarUrl("", publicUrlFor)).toBe("");
    expect(resolveAvatarUrl(null, publicUrlFor)).toBe("");
    expect(resolveAvatarUrl(undefined, publicUrlFor)).toBe("");
  });
});

describe("fitWithin", () => {
  it("downscales a large photo to 256px keeping aspect", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 256, height: 192 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 192, height: 256 });
  });

  it("never upscales a small image", () => {
    expect(fitWithin(100, 80)).toEqual({ width: 100, height: 80 });
  });
});
