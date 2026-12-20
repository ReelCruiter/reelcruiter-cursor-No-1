/**
 * Avatar and company-logo images (Performance PR A).
 *
 * Picks used to be stored as full-size base64 data URLs inside
 * the profiles row, so every feed payload carried whole photos
 * inline. New picks are resized to at most 256px, uploaded to
 * the public avatars storage bucket on save, and the storage
 * path is stored in avatar_url / company_logo_url. Rendering
 * resolves a stored path to its public URL; legacy data: URLs
 * and full http(s) URLs keep rendering exactly as before.
 *
 * When a signed-in user's stored avatar is still a legacy data:
 * URL, loading their profile quietly re-uploads a resized copy
 * and swaps the row to the storage path (best effort, once per
 * session, no user-facing errors).
 */

import { supabase } from "@/integrations/supabase/client";

export const AVATARS_BUCKET = "avatars";
export const AVATAR_MAX_PX = 256;
export const AVATAR_JPEG_QUALITY = 0.82;

/** True for legacy inline avatars stored as base64 data URLs. */
export function isLegacyAvatarDataUrl(value: string | null | undefined): boolean {
  return !!value && value.startsWith("data:image/");
}

/**
 * True when the value is an avatars-bucket storage path (the new
 * stored form), as opposed to a data:, blob: or http(s) URL.
 */
export function isAvatarStoragePath(value: string | null | undefined): boolean {
  if (!value) return false;
  if (value.startsWith("data:") || value.startsWith("blob:")) return false;
  if (value.includes("://")) return false;
  return true;
}

/**
 * Resolve a stored avatar value to a renderable URL. Storage
 * paths become public bucket URLs; legacy data: URLs and full
 * URLs pass through unchanged. `publicUrlFor` is injectable for
 * tests.
 */
export function resolveAvatarUrl(
  value: string | null | undefined,
  publicUrlFor: (path: string) => string = (path) =>
    supabase.storage.from(AVATARS_BUCKET).getPublicUrl(path).data.publicUrl
): string {
  if (!value) return "";
  if (!isAvatarStoragePath(value)) return value;
  return publicUrlFor(value.replace(/^\/+/, ""));
}

/** Fit dimensions inside a maxPx square, keeping aspect. Pure. */
export function fitWithin(
  width: number,
  height: number,
  maxPx = AVATAR_MAX_PX
): { width: number; height: number } {
  if (!width || !height) return { width, height };
  const scale = Math.min(1, maxPx / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that image"));
    img.src = source;
  });
}

/** Resize an image source (object URL or data URL) to a JPEG blob. */
export async function resizeImageToBlob(
  source: string,
  maxPx = AVATAR_MAX_PX
): Promise<Blob | null> {
  try {
    const img = await loadImage(source);
    const size = fitWithin(img.naturalWidth, img.naturalHeight, maxPx);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size.width, size.height);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", AVATAR_JPEG_QUALITY)
    );
  } catch {
    return null;
  }
}

/** Resize a picked file to a small data URL for instant preview. */
export async function resizeImageFileToDataUrl(
  file: File,
  maxPx = AVATAR_MAX_PX
): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const blob = await resizeImageToBlob(objectUrl, maxPx);
    if (!blob) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Upload a resized avatar blob; returns the storage path. */
export async function uploadAvatarImage(
  userId: string,
  blob: Blob
): Promise<{ path: string | null; error: string | null }> {
  const path = `${userId}/avatar-${Date.now()}.jpg`;
  const { error } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(path, blob, { contentType: "image/jpeg", upsert: true });
  if (error) return { path: null, error: error.message };
  return { path, error: null };
}

/**
 * If the value is a data: URL (fresh pick or legacy row), upload
 * a resized copy and return the storage path. Any failure keeps
 * the original value so saving still works before the avatars
 * bucket migration is applied.
 */
export async function ensureAvatarUploaded(
  value: string,
  userId: string
): Promise<string> {
  if (!value || !value.startsWith("data:")) return value;
  try {
    const blob = await resizeImageToBlob(value);
    if (!blob) return value;
    const { path } = await uploadAvatarImage(userId, blob);
    return path ?? value;
  } catch {
    return value;
  }
}

const migrationAttempted = new Set<string>();

/**
 * Best-effort silent self-migration: swap a legacy data: avatar
 * (and company logo) for an uploaded storage path. Runs once
 * per user per session, never throws, and reports the new paths
 * so the caller can refresh local state. Returns null when
 * there was nothing to migrate or anything failed.
 */
export async function migrateLegacyAvatars(input: {
  userId: string;
  avatarUrl: string;
  companyLogoUrl: string;
}): Promise<{ avatarUrl?: string; companyLogoUrl?: string } | null> {
  const { userId } = input;
  if (!userId || migrationAttempted.has(userId)) return null;
  const avatarLegacy = isLegacyAvatarDataUrl(input.avatarUrl);
  const logoLegacy = isLegacyAvatarDataUrl(input.companyLogoUrl);
  if (!avatarLegacy && !logoLegacy) return null;
  migrationAttempted.add(userId);
  try {
    const updates: { avatar_url?: string; company_logo_url?: string } = {};
    const result: { avatarUrl?: string; companyLogoUrl?: string } = {};
    if (avatarLegacy) {
      const path = await ensureAvatarUploaded(input.avatarUrl, userId);
      if (isAvatarStoragePath(path)) {
        updates.avatar_url = path;
        result.avatarUrl = path;
      }
    }
    if (logoLegacy) {
      const path = await ensureAvatarUploaded(input.companyLogoUrl, userId);
      if (isAvatarStoragePath(path)) {
        updates.company_logo_url = path;
        result.companyLogoUrl = path;
      }
    }
    if (Object.keys(updates).length === 0) return null;
    const { error } = await supabase
      .from("profiles")
      .update(updates)
      .eq("user_id", userId);
    if (error) return null;
    return result;
  } catch {
    return null;
  }
}
