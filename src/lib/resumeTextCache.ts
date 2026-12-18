import { supabase } from "@/integrations/supabase/client";
import { RESUME_BUCKET } from "@/lib/analyzeResumeContract";

export { RESUME_BUCKET };

/**
 * Step 1.1 fix: later stored-CV analysis must re-read the CV text that
 * the upload originally extracted — not re-extract text from the stored PDF.
 *
 * Why: when the user enables "Blur phone number on CV", the stored PDF is
 * a rasterized (image-only) copy with no text layer, so extracting text
 * from it yields nothing and a later analysis would wrongly report the CV missing.
 * The stored file also lives behind a storage URL that a plain fetch()
 * cannot always read (private bucket), while supabase.storage.download
 * can.
 *
 * Source of truth, in order:
 *  1. Text cached in this browser session at upload time.
 *  2. A plain-text sidecar saved next to the PDF in the resumes bucket
 *     (`<userId>/resume-text.txt`), written at upload time.
 *  3. Text extracted from the stored PDF via an authenticated storage
 *     download (works when the PDF still has a text layer).
 */

const SESSION_KEY = "hr_resume_text";

export function resumeTextSidecarPath(userId: string): string {
  return `${userId}/resume-text.txt`;
}

export function cacheResumeText(userId: string | null, text: string): void {
  if (!userId || !text || text.length < 40) return;
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ userId, text }));
  } catch {
    /* storage unavailable — sidecar/PDF fallbacks still apply */
  }
}

export function loadCachedResumeText(userId: string | null): string {
  if (!userId) return "";
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as { userId?: string; text?: string };
    if (parsed.userId !== userId || typeof parsed.text !== "string") return "";
    return parsed.text.length >= 40 ? parsed.text : "";
  } catch {
    return "";
  }
}

/** Best-effort: persist the extracted CV text next to the stored PDF. */
export async function uploadResumeTextSidecar(
  userId: string | null,
  text: string
): Promise<void> {
  if (!userId || !text || text.length < 40) return;
  try {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    await supabase.storage
      .from(RESUME_BUCKET)
      .upload(resumeTextSidecarPath(userId), blob, {
        contentType: "text/plain;charset=utf-8",
        upsert: true,
      });
  } catch {
    /* best-effort only; session cache still covers the onboarding flow */
  }
}

export async function downloadResumeTextSidecar(userId: string | null): Promise<string> {
  if (!userId) return "";
  try {
    const { data, error } = await supabase.storage
      .from(RESUME_BUCKET)
      .download(resumeTextSidecarPath(userId));
    if (error || !data) return "";
    const text = await data.text();
    return text.length >= 40 ? text : "";
  } catch {
    return "";
  }
}

export type ResumeTextSource = "cache" | "sidecar" | "pdf" | "none";

export interface ResumeTextDeps {
  loadCached: (userId: string | null) => string;
  downloadSidecar: (userId: string | null) => Promise<string>;
  extractFromStoredPdf: (resumeUrl: string) => Promise<string>;
}

async function extractFromStoredPdf(resumeUrl: string): Promise<string> {
  const { fetchResumePdfBytes } = await import("@/lib/resumePreview");
  const { extractTextFromPdf } = await import("@/lib/resumeParse");
  const bytes = await fetchResumePdfBytes(resumeUrl);
  const file = new File([bytes as BlobPart], "cv.pdf", { type: "application/pdf" });
  return extractTextFromPdf(file);
}

const defaultDeps: ResumeTextDeps = {
  loadCached: loadCachedResumeText,
  downloadSidecar: downloadResumeTextSidecar,
  extractFromStoredPdf,
};

/**
 * Resolve the CV text for a later stored-CV analysis, using the same source
 * of truth the upload wrote. `resumeUrl` is the profile's stored CV reference
 * (profiles.resume_url / store profile.resumeUrl).
 */
export async function resolveResumeText(
  input: { userId: string | null; resumeUrl: string; cachedText?: string },
  deps: ResumeTextDeps = defaultDeps
): Promise<{ text: string; source: ResumeTextSource }> {
  const inMemory = (input.cachedText ?? "").trim();
  if (inMemory.length >= 40) return { text: inMemory, source: "cache" };

  const cached = deps.loadCached(input.userId).trim();
  if (cached.length >= 40) return { text: cached, source: "cache" };

  const sidecar = (await deps.downloadSidecar(input.userId)).trim();
  if (sidecar.length >= 40) return { text: sidecar, source: "sidecar" };

  if (input.resumeUrl) {
    const extracted = (await deps.extractFromStoredPdf(input.resumeUrl)).trim();
    if (extracted.length >= 40) return { text: extracted, source: "pdf" };
  }

  return { text: "", source: "none" };
}
