import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

const BUCKET = "post-videos";
const SIGNED_TTL_SECONDS = 60 * 60; // 1 hour

/**
 * Inline sources (a just-recorded/uploaded video held as a data: URL in the
 * profile editor, or a blob: object URL preview) are already playable as-is.
 * They must never be treated as storage paths: signing a data: URL always
 * fails, which used to leave the own-profile player black ("Unable to play
 * media") while the same saved video played fine on the public profile.
 */
export const isInlineVideoUrl = (urlOrPath: string | null | undefined): boolean =>
  !!urlOrPath && (urlOrPath.startsWith("data:") || urlOrPath.startsWith("blob:"));

/**
 * Given either a public URL previously generated for the post-videos bucket,
 * a signed URL, or a bare storage path, return the storage path inside the bucket.
 */
export const extractStoragePath = (urlOrPath: string): string | null => {
  if (!urlOrPath) return null;
  if (isInlineVideoUrl(urlOrPath)) return null;
  // Already a storage path (no scheme)
  if (!urlOrPath.includes("://")) return urlOrPath.replace(/^\/+/, "");

  try {
    const u = new URL(urlOrPath);
    // Match both /object/public/<bucket>/... and /object/sign/<bucket>/...
    const m = u.pathname.match(
      /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/
    );
    if (!m) return null;
    if (m[1] !== BUCKET) return null;
    // Strip any query string already present in pathname capture (it isn't, but safe)
    return decodeURIComponent(m[2]);
  } catch {
    return null;
  }
};

/**
 * Produce a short-lived signed URL for a stored video.
 *
 * Step 1.2: fail closed. If the value points into our private post-videos
 * bucket but signing fails (signed out, expired access, storage error),
 * return "" so nothing plays — never fall back to the original stored URL.
 * Values that are not bucket files at all (external URLs, blob:/data:
 * previews) pass through unchanged.
 */
export async function getSignedVideoUrl(urlOrPath: string): Promise<string> {
  const path = extractStoragePath(urlOrPath);
  if (!path) return urlOrPath;
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, SIGNED_TTL_SECONDS);
  if (error || !data?.signedUrl) return "";
  return data.signedUrl;
}

/** One entry of a createSignedUrls batch response. */
export interface SignedUrlResult {
  path?: string | null;
  signedUrl?: string | null;
  error?: unknown;
}

/**
 * Fold a createSignedUrls batch response into a path-to-URL map.
 * Paths the batch could not sign are listed as missing so the
 * caller can fall back to signing them one by one.
 */
export function mapSignedPosterResults(
  paths: readonly string[],
  results: readonly SignedUrlResult[] | null | undefined
): { signed: Record<string, string>; missing: string[] } {
  const signed: Record<string, string> = {};
  const byPath = new Map<string, SignedUrlResult>();
  for (const r of results ?? []) {
    if (r?.path) byPath.set(r.path, r);
  }
  const missing: string[] = [];
  for (const path of paths) {
    const hit = byPath.get(path);
    if (hit?.signedUrl && !hit.error) signed[path] = hit.signedUrl;
    else missing.push(path);
  }
  return { signed, missing };
}

export interface PosterSigningDeps {
  batch: (paths: string[]) => Promise<SignedUrlResult[] | null>;
  single: (path: string) => Promise<string>;
}

/**
 * Sign many posters in one createSignedUrls call per chunk,
 * falling back to one-by-one signing for any path the batch
 * missed (or when the batch call itself fails). Returns a map
 * keyed by the original thumbnail value; values that are not
 * bucket files (external URLs, data: previews) pass through
 * unchanged, and bucket files that cannot be signed are left
 * out (fail closed, same as single signing).
 */
export async function signPosterUrls(
  thumbnails: readonly (string | null | undefined)[],
  deps?: PosterSigningDeps
): Promise<Record<string, string>> {
  const batch =
    deps?.batch ??
    (async (paths: string[]) => {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .createSignedUrls(paths, SIGNED_TTL_SECONDS);
      return error ? null : (data as SignedUrlResult[] | null);
    });
  const single = deps?.single ?? getSignedVideoUrl;

  const out: Record<string, string> = {};
  const pathByThumb = new Map<string, string>();
  for (const raw of thumbnails) {
    const thumb = raw?.trim();
    if (!thumb || thumb in out || pathByThumb.has(thumb)) continue;
    const path = extractStoragePath(thumb);
    if (!path) {
      out[thumb] = thumb;
    } else {
      pathByThumb.set(thumb, path);
    }
  }

  const paths = [...new Set(pathByThumb.values())];
  if (paths.length === 0) return out;

  let missing = paths;
  try {
    const results = await batch(paths);
    const mapped = mapSignedPosterResults(paths, results);
    for (const [thumb, path] of pathByThumb) {
      if (mapped.signed[path]) out[thumb] = mapped.signed[path];
    }
    missing = mapped.missing;
  } catch {
    missing = paths;
  }

  if (missing.length > 0) {
    const fallback = await Promise.all(
      missing.map(async (path) => ({ path, url: await single(path) }))
    );
    const byPath = new Map(fallback.map((f) => [f.path, f.url]));
    for (const [thumb, path] of pathByThumb) {
      if (!(thumb in out) && byPath.get(path)) out[thumb] = byPath.get(path)!;
    }
  }
  return out;
}

/**
 * Step 1.2: thumbnails/posters live in the same private bucket as the
 * videos, so they must be signed the same way (1 hour). Returns undefined
 * when there is no usable poster (including signing failure — fail closed).
 */
export function useSignedPosterUrl(
  thumbnail: string | null | undefined
): string | undefined {
  const [poster, setPoster] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    if (!thumbnail?.trim()) {
      setPoster(undefined);
      return;
    }
    (async () => {
      const signed = await getSignedVideoUrl(thumbnail.trim());
      if (!cancelled) setPoster(signed || undefined);
    })();
    return () => {
      cancelled = true;
    };
  }, [thumbnail]);

  return poster;
}

/**
 * Where to seek a paused video so it paints a real frame instead of a black
 * box (Step 2.3). Half a second in is past most fade-ins; very short clips
 * seek to their middle.
 */
export function frameSeekTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return duration > 1 ? 0.5 : duration / 2;
}

/** Seek a paused, unstarted video to its first real frame (no-op otherwise). */
export function seekToFirstFrame(video: HTMLVideoElement | null | undefined): void {
  if (!video || !video.paused || video.currentTime !== 0) return;
  const t = frameSeekTime(video.duration);
  if (t <= 0) return;
  try {
    video.currentTime = t;
  } catch {
    /* metadata not ready yet — the poster/preload still applies */
  }
}

/**
 * React hook that resolves a video src into a `blob:` URL streamed from a
 * short-lived signed URL. Using a blob source means the native player has no
 * downloadable file URL to expose in its share/download menu.
 *
 * Falls back to a plain signed URL (then to the original) if blob fetching
 * fails (e.g. CORS, range requests not supported).
 *
 * Step 2.1: reports `error` when a bucket file cannot be signed (instead of
 * an endless spinner/black box) and exposes `retry` to re-sign — used by
 * SecureVideo to recover from an expired signed URL or a playback error.
 */
export function useSecureVideoUrl(
  originalUrl: string | undefined | null,
  options?: { streamDirectly?: boolean },
): {
  url: string;
  loading: boolean;
  error: boolean;
  /** Signing failed because there is no signed-in session (Step 1.2). */
  accessBlocked: boolean;
  retry: () => void;
  retryAsBlob: () => void;
} {
  const streamDirectly = options?.streamDirectly ?? false;
  const [url, setUrl] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(!!originalUrl);
  const [error, setError] = useState<boolean>(false);
  const [accessBlocked, setAccessBlocked] = useState<boolean>(false);
  const [nonce, setNonce] = useState(0);
  const [forceBlob, setForceBlob] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let createdBlob: string | null = null;

    if (!originalUrl) {
      setUrl("");
      setLoading(false);
      setError(false);
      setAccessBlocked(false);
      return;
    }

    setLoading(true);
    setError(false);
    setAccessBlocked(false);

    (async () => {
      const signed = await getSignedVideoUrl(originalUrl);
      if (cancelled) return;

      if (!signed) {
        // Fail closed (Step 1.2): bucket file we could not sign — play
        // nothing, but say so (Step 2.1) instead of spinning forever.
        // Step 2.4: if there is no auth session, this is an access block
        // ("Sign in to watch"), not a playback error.
        const { data: sessionData } = await supabase.auth.getSession();
        if (cancelled) return;
        setUrl("");
        setLoading(false);
        setError(true);
        setAccessBlocked(!sessionData.session);
        return;
      }

      if (streamDirectly && !forceBlob) {
        setUrl(signed);
        setLoading(false);
        return;
      }

      // Try to stream as blob so the player has no downloadable source URL.
      try {
        const res = await fetch(signed);
        if (!res.ok) throw new Error(`status ${res.status}`);
        const blob = await res.blob();
        if (cancelled) return;
        createdBlob = URL.createObjectURL(blob);
        setUrl(createdBlob);
      } catch {
        // Fallback to the signed URL directly
        if (!cancelled) setUrl(signed);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (createdBlob) URL.revokeObjectURL(createdBlob);
    };
  }, [originalUrl, streamDirectly, nonce, forceBlob]);

  return { url, loading, error, accessBlocked, retry: () => { setForceBlob(false); setNonce((n) => n + 1); }, retryAsBlob: () => { setForceBlob(true); setNonce((n) => n + 1); } };
}
