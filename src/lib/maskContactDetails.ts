/**
 * Step 4.3: hide contact details in public comments and, later, in
 * chat.
 *
 * Public post comments are for questions everyone can read. Phone
 * numbers and email addresses posted there are masked for everyone
 * except the comment author, who sees their own text as written.
 * When masking hides something, the comment shows a short neutral
 * note pointing people to direct messages. Masking happens only at
 * render time. The stored comment is never changed.
 *
 * The same masking is ready for chat messages, gated by the paywall
 * flag in entitlements.ts. While the flag is off, chat is untouched.
 */

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

// Candidate phone shapes: an optional + or 00 prefix, then digits mixed
// with spaces, dashes, dots or parentheses. Candidates are validated
// by digit count below so ordinary numbers stay untouched.
const PHONE_CANDIDATE = /(?:\+|00)?\(?\d[\d\s().-]{6,}\d/g;

const MASK = "•••";

function isLikelyPhone(candidate: string): boolean {
  const trimmed = candidate.trim();
  const digits = trimmed.replace(/\D/g, "");
  // Dutch numbers carry 10 digits, international ones 9 to 15 with
  // the country code. Fewer digits means a year, a price, a count.
  if (digits.length < 9 || digits.length > 15) return false;
  // Real phone numbers here start with 0, +, or 00. A bare long digit
  // string starting with another digit is more likely an order number
  // or similar, so leave it alone.
  return trimmed.startsWith("+") || digits.startsWith("0");
}

/** Replace email addresses and phone numbers in text with a mask. */
export function maskContactDetails(text: string): string {
  if (!text) return text;
  const withoutEmails = text.replace(EMAIL_PATTERN, MASK);
  return withoutEmails.replace(PHONE_CANDIDATE, (candidate) =>
    isLikelyPhone(candidate) ? MASK : candidate
  );
}

export interface ChatMessageDisplay {
  text: string;
  /** True only when contact details were actually hidden. */
  showUnlockNotice: boolean;
}

/**
 * Step 4.3 chat rule, built now but switched off with the paywall.
 *
 * Contact details inside a job seeker's chat messages are hidden
 * from the employer only while the paywall is on and the employer
 * has not unlocked contact access (see chatContactUnlocked in
 * entitlements.ts). The rest of the message stays visible. Job
 * seekers always see their own messages in full, and an employer's
 * own messages are never masked. While the paywall is off,
 * contactUnlocked is true and this returns the text unchanged.
 */
export function chatMessageDisplay(
  text: string,
  opts: {
    viewerIsEmployer: boolean;
    isOwnMessage: boolean;
    contactUnlocked: boolean;
  }
): ChatMessageDisplay {
  if (!opts.viewerIsEmployer || opts.isOwnMessage || opts.contactUnlocked) {
    return { text, showUnlockNotice: false };
  }
  const masked = maskContactDetails(text);
  return { text: masked, showUnlockNotice: masked !== text };
}
