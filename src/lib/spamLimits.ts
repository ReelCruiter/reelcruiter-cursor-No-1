// Spam limits live in the database (migration 20261226080000):
// generous caps on messages, new conversations, applications, posts
// and uploads so normal users never see them. When a limit is hit
// the database raises a plain-English message; this mapper makes
// sure that clear wording reaches the user even when a storage or
// API layer wraps the error.

const SPAM_PHRASES = [
  "many messages in a short time",
  "many conversations in a short time",
  "many jobs in a short time",
  "posted many times in a short time",
  "many files in a short time",
];

export function isSpamLimitError(error: unknown): boolean {
  const message =
    typeof error === "string"
      ? error
      : (error as { message?: string } | null)?.message ?? "";
  const lower = message.toLowerCase();
  return SPAM_PHRASES.some((phrase) => lower.includes(phrase));
}

/** Clear user wording for a spam-limit error, else the fallback. */
export function friendlySpamError(
  error: { message?: string } | null | undefined,
  fallback: string,
): string {
  if (error && isSpamLimitError(error)) {
    // The database message is already plain English; keep it, but
    // strip any wrapper text before the clear sentence.
    const message = error.message ?? "";
    const start = message.indexOf("You have ");
    return start > 0 ? message.slice(start) : message;
  }
  return error?.message || fallback;
}
