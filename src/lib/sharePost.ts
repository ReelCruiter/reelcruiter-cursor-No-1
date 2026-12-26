import { toast } from "sonner";
import type { VideoPost } from "@/lib/models";

const APP_NAME = "Reelcruiter";

export function postShareUrl(postId: string): string {
  return `${window.location.origin}/post/${postId}`;
}

/** Step 3.4: public profile link shared by the Share profile button. */
export function profileShareUrl(userId: string): string {
  return `${window.location.origin}/user/${userId}`;
}

/**
 * Copy a link and always tell the user what happened.
 * Tries the Clipboard API first, then a legacy textarea copy for
 * browsers or contexts where the Clipboard API is unavailable.
 * On total failure the toast shows the link so it can be copied by hand.
 */
export async function copyLinkWithFeedback(
  url: string,
  successMessage: string,
): Promise<boolean> {
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch {
    copied = legacyCopy(url);
  }
  if (copied) {
    toast.success(successMessage);
  } else {
    toast.error("Could not copy the link", { description: url });
  }
  return copied;
}

function legacyCopy(text: string): boolean {
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

async function shareLink(
  shareData: ShareData,
  copyUrl: string,
  successMessage: string,
) {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(shareData);
      return;
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === "AbortError" || name === "CanceledError") return;
      console.warn("[share] navigator.share failed, falling back to clipboard", err);
    }
  }
  await copyLinkWithFeedback(copyUrl, successMessage);
}

/**
 * Share a public profile: native share sheet when available,
 * copy-link fallback otherwise (same behaviour as sharePost).
 */
export async function shareProfile(profile: { userId: string; name: string }) {
  const url = profileShareUrl(profile.userId);
  const title = profile.name
    ? `${profile.name} on ${APP_NAME}`
    : `Profile on ${APP_NAME}`;
  await shareLink({ title, text: title, url }, url, "Profile link copied");
}

/**
 * Opens the native device share sheet (Web Share API) when available.
 * Only falls back to copying the link if the Web Share API is unsupported
 * or the browser rejects the share for non-user-cancel reasons.
 */
export async function sharePost(
  post: Pick<VideoPost, "id" | "jobTitle" | "description" | "userName">,
) {
  const url = postShareUrl(post.id);
  const title = post.jobTitle || `Check out this post on ${APP_NAME}`;
  const text = post.description
    ? `${title} on ${APP_NAME}\n${post.description.slice(0, 140)}`
    : `${title} on ${APP_NAME}`;
  const shareData: ShareData = { title, text, url };

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(shareData);
      return;
    } catch (err) {
      const name = (err as DOMException)?.name;
      // User dismissed the native sheet — do nothing, do NOT copy.
      if (name === "AbortError" || name === "CanceledError") return;
      // Real failure (NotAllowed in iframes, SecurityError, etc.) → fall through to clipboard.
      console.warn("[sharePost] navigator.share failed, falling back to clipboard", err);
    }
  }

  await copyPostLink(post.id);
}

export async function copyPostLink(postId: string) {
  await copyLinkWithFeedback(postShareUrl(postId), "Link copied to clipboard");
}
