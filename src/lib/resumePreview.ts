import { supabase } from "@/integrations/supabase/client";

function parseSupabaseStorageUrl(url: string): { bucket: string; path: string } | null {
  try {
    const u = new URL(url);
    for (const marker of ["/storage/v1/object/public/", "/storage/v1/object/sign/"]) {
      const idx = u.pathname.indexOf(marker);
      if (idx === -1) continue;
      const rest = u.pathname.slice(idx + marker.length);
      const slash = rest.indexOf("/");
      if (slash === -1) continue;
      const bucket = rest.slice(0, slash);
      const path = decodeURIComponent(rest.slice(slash + 1));
      if (bucket && path) return { bucket, path };
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Step 1.2: CV links are short-lived signed URLs (5 minutes). */
export const RESUME_SIGNED_TTL_SECONDS = 300;

const RESUME_BUCKET = "resumes";

/**
 * Resolve a stored CV reference to a storage path. Accepts a bare path
 * (new uploads), a legacy public URL, or a signed URL. Returns null for
 * anything that is not a file in the resumes bucket (data:/blob:/external).
 */
export function resumeStoragePath(urlOrPath: string): string | null {
  if (!urlOrPath) return null;
  if (urlOrPath.startsWith("data:") || urlOrPath.startsWith("blob:")) return null;
  if (!urlOrPath.includes("://")) return urlOrPath.replace(/^\/+/, "");
  const parsed = parseSupabaseStorageUrl(urlOrPath);
  if (!parsed || parsed.bucket !== RESUME_BUCKET) return null;
  return parsed.path;
}

type ResumeSigner = (path: string, ttlSeconds: number) => Promise<string | null>;

const defaultResumeSigner: ResumeSigner = async (path, ttlSeconds) => {
  const { data, error } = await supabase.storage
    .from(RESUME_BUCKET)
    .createSignedUrl(path, ttlSeconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
};

/**
 * Step 1.2: mint a 5-minute signed CV URL — but only when the caller has
 * already confirmed access (candidate themself, or employer with an active
 * application). When `allowed` is false this refuses without touching
 * storage, so a locked profile can never produce a working CV link.
 * The storage policy enforces the same rule server-side.
 */
export async function getSignedResumeUrlIfAllowed(
  urlOrPath: string,
  allowed: boolean,
  signer: ResumeSigner = defaultResumeSigner
): Promise<string | null> {
  if (!allowed) return null;
  const path = resumeStoragePath(urlOrPath);
  if (!path) return null;
  return signer(path, RESUME_SIGNED_TTL_SECONDS);
}

/** Desktop browsers: crisp native PDF plugin in an iframe. */
export function prefersNativePdfIframe(): boolean {
  if (typeof navigator === "undefined") return true;
  const ua = navigator.userAgent;
  const ios =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  return !ios && !android;
}

/** Load resume PDF bytes (Supabase storage, data URLs, or remote fetch). */
export async function fetchResumePdfBytes(url: string): Promise<Uint8Array> {
  if (!url) throw new Error("No resume URL");

  if (url.startsWith("data:")) {
    const res = await fetch(url);
    return new Uint8Array(await res.arrayBuffer());
  }

  const storagePath = resumeStoragePath(url);
  if (storagePath) {
    // Step 1.2: go through a short-lived signed URL. The resumes bucket is
    // private; storage policy only signs for the owner or an employer with
    // an active application from this candidate.
    const signed = await getSignedResumeUrlIfAllowed(url, true);
    if (!signed) throw new Error("Could not load PDF");
    const res = await fetch(signed);
    if (!res.ok) throw new Error("Could not load PDF");
    return new Uint8Array(await res.arrayBuffer());
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error("Could not load PDF");
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Desktop iframe preview — browser PDF viewer at full quality.
 * Do not use on phones: mobile OS often downloads the file instead of inline view.
 */
export async function loadResumePdfPreviewSrc(url: string): Promise<string> {
  if (!url) throw new Error("No resume URL");

  const bare = url.split("#")[0];

  if (url.startsWith("data:") || url.startsWith("blob:")) {
    return bare;
  }

  if (bare.startsWith("http://") || bare.startsWith("https://")) {
    // Step 1.2: never hand the bare stored URL to the iframe. Stored CVs
    // live in the private resumes bucket, so preview via a 5-minute signed
    // URL (storage policy refuses anyone without access). External URLs
    // (not our bucket) pass through unchanged.
    const signed = await getSignedResumeUrlIfAllowed(bare, true);
    if (signed) return `${signed}#view=FitH&toolbar=1`;
    if (resumeStoragePath(bare)) throw new Error("Could not load PDF");
    return `${bare}#view=FitH&toolbar=1`;
  }

  const bytes = await fetchResumePdfBytes(url);
  const blob = new Blob([bytes], { type: "application/pdf" });
  return URL.createObjectURL(blob);
}

export function isRevocablePreviewSrc(src: string): boolean {
  return src.startsWith("blob:");
}

export async function downloadResumePdf(url: string, fileName: string): Promise<void> {
  const bytes = await fetchResumePdfBytes(url);
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "png" ? "image/png" : ext === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : ext === "txt" ? "text/plain" : "application/pdf";
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(blobUrl);
}

export { resumeStorageFileName, resumeFileNameFromPath, resumePreviewKind, type ResumePreviewKind } from "@/lib/resumeFileMeta";

/** Owner image CV preview via signed URL (PR #95 put this in
 * resumeFileMeta where the signer was not in scope, breaking the
 * production build and leaving PR #94 live). */
export async function loadResumeImagePreviewSrc(url: string): Promise<string> {
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  const signed = await getSignedResumeUrlIfAllowed(url, true);
  if (signed) return signed;
  if (resumeStoragePath(url)) throw new Error("Could not load image");
  return url;
}
