import { supabase } from "@/integrations/supabase/client";
import { MAX_VIDEO_BYTES } from "@/lib/videoCompress";
import {
  isVideoFile,
  prepareVideoAttachment,
  videoStorageMeta,
} from "@/lib/videoUpload";

export const SUPPORT_ATTACHMENT_ACCEPT =
  "image/*,application/pdf,.doc,.docx,.txt,video/mp4,video/webm,video/quicktime,.mov";

export const SUPPORT_MAX_ATTACHMENTS = 5;
export const SUPPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;

export type SupportAttachmentMeta = {
  path: string;
  name: string;
  contentType: string;
};

export function validateSupportAttachment(file: File): string | null {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  const isVideo = isVideoFile(file);
  // Videos are compressed before sending, so the pick-time limit is
  // the 50MB video backstop; the 10MB support cap is enforced on
  // the prepared file at upload time.
  if (isVideo && file.size > MAX_VIDEO_BYTES) {
    return `${file.name} is too large (max 50MB for videos)`;
  }
  if (!isVideo && file.size > SUPPORT_MAX_FILE_BYTES) {
    return `${file.name} is too large (max 10MB per file)`;
  }

  const allowed =
    type.startsWith("image/") ||
    isVideo ||
    type === "application/pdf" ||
    type === "application/msword" ||
    type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    type === "text/plain" ||
    name.endsWith(".pdf") ||
    name.endsWith(".doc") ||
    name.endsWith(".docx") ||
    name.endsWith(".txt") ||
    name.endsWith(".png") ||
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    name.endsWith(".webp") ||
    name.endsWith(".gif") ||
    name.endsWith(".mp4") ||
    name.endsWith(".webm") ||
    name.endsWith(".mov");

  if (!allowed) {
    return `${file.name} is not a supported file type`;
  }

  return null;
}

export async function uploadSupportAttachments(
  userId: string,
  files: File[],
): Promise<{ attachments: SupportAttachmentMeta[]; error: string | null }> {
  const attachments: SupportAttachmentMeta[] = [];

  for (const file of files) {
    const validationError = validateSupportAttachment(file);
    if (validationError) {
      return { attachments: [], error: validationError };
    }

    // Videos are prepared like everywhere else in the app (probe,
    // compress, convert, verify), then the 10MB support cap applies
    // to the prepared file.
    let uploadFile = file;
    let displayName = file.name;
    if (isVideoFile(file)) {
      const prepared = await prepareVideoAttachment(file, {
        maxBytes: SUPPORT_MAX_FILE_BYTES,
        tooLargeMessage: `${file.name} is still too large after compression (max 10MB per file). Try a shorter clip.`,
      });
      if (prepared.ok === false) {
        return { attachments: [], error: prepared.error };
      }
      uploadFile = prepared.file;
      if (prepared.compressed) displayName = prepared.file.name;
    }

    const isVideo = isVideoFile(uploadFile);
    const { ext, contentType } = isVideo
      ? videoStorageMeta(uploadFile)
      : {
          ext:
            uploadFile.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") ||
            "bin",
          contentType: uploadFile.type || "application/octet-stream",
        };
    const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

    const { error } = await supabase.storage
      .from("support-attachments")
      .upload(path, uploadFile, { contentType, upsert: false });

    if (error) {
      return { attachments: [], error: error.message || "Could not upload attachment" };
    }

    attachments.push({
      path,
      name: displayName,
      contentType,
    });
  }

  return { attachments, error: null };
}
