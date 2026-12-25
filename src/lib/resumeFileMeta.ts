/** Original filename survives reload via storage path suffix. */
export function resumeStorageFileName(originalName: string, ext: string, now = Date.now()): string {
  const safe = encodeURIComponent(originalName.trim().slice(0, 120) || `Resume.${ext}`);
  return `resume-${now}__${safe}`;
}
export function resumeFileNameFromPath(urlOrPath: string): string {
  const path = urlOrPath.split("?")[0];
  const base = path.split("/").pop() ?? "";
  const m = base.match(/^resume-\d+__(.+)$/);
  if (!m) return "";
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}
export type ResumePreviewKind = "pdf" | "image" | "other";
export function resumePreviewKind(fileName: string, url = ""): ResumePreviewKind {
  const s = `${fileName} ${url.split("?")[0]}`.toLowerCase();
  if (/\.(jpe?g|png|webp|heic)(\s|$)/.test(s) || url.startsWith("data:image/")) return "image";
  if (/\.pdf(\s|$)/.test(s) || url.startsWith("data:application/pdf")) return "pdf";
  return "other";
}

export async function loadResumeImagePreviewSrc(url: string): Promise<string> {
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  const signed = await getSignedResumeUrlIfAllowed(url, true);
  if (signed) return signed;
  if (resumeStoragePath(url)) throw new Error("Could not load image");
  return url;
}
