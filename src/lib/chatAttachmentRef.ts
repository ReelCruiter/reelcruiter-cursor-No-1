const CHAT_BUCKET = "chat-attachments";

/** Bucket + path for a stored attachment, including legacy buckets. */
export function extractChatAttachmentRef(
  urlOrPath: string,
): { bucket: string; path: string } | null {
  if (!urlOrPath) return null;
  if (!urlOrPath.includes("://")) {
    return { bucket: CHAT_BUCKET, path: urlOrPath.replace(/^\/+/, "") };
  }
  try {
    const u = new URL(urlOrPath);
    const m = u.pathname.match(
      /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/
    );
    if (!m) return null;
    return { bucket: m[1], path: decodeURIComponent(m[2]) };
  } catch {
    return null;
  }
}
