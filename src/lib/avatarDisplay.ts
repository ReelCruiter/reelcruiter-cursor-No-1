/**
 * Centralised rule for which image to display for a user.
 *
 * In Hiring mode the company logo replaces the personal avatar everywhere
 * (feed posts, job cards, messages, profile, etc.). In Job Seeker mode the
 * personal avatar is used.
 *
 * Always falls back to the personal avatar if the logo isn't set, so old
 * accounts keep showing their photo until they upload a logo.
 */
export interface AvatarSource {
  avatar_url?: string | null;
  company_logo_url?: string | null;
  active_mode?: string | null;
  role?: string | null;
}

export function isHiringProfile(src: AvatarSource | null | undefined): boolean {
  if (!src) return false;
  return (
    src.active_mode === "hiring" ||
    (!src.active_mode && (src.role === "hiring" || src.role === "employer"))
  );
}

export function pickDisplayAvatar(src: AvatarSource | null | undefined): string {
  if (!src) return "";
  const isHiring = isHiringProfile(src);
  if (isHiring && src.company_logo_url) return src.company_logo_url;
  return src.avatar_url || "";
}

/**
 * Variant where the caller has already resolved the post/context as a
 * hiring-side post (e.g. tag === "hiring" or post_kind in hiring/workplace).
 * Useful when displaying author avatars on hiring posts regardless of the
 * author's current mode.
 */
export function pickAvatarForHiringContext(src: AvatarSource | null | undefined): string {
  if (!src) return "";
  if (src.company_logo_url) return src.company_logo_url;
  return src.avatar_url || "";
}

/** Words that carry no identity and must never become initials. */
const IGNORED_NAME_WORDS = new Set([
  "test",
  "qa",
  "please",
  "delete",
  "the",
  "and",
  "of",
  "for",
  "&",
]);

const meaningfulWords = (name?: string | null): string[] => {
  if (!name) return [];
  return name
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((w) => w.length > 0 && !IGNORED_NAME_WORDS.has(w.toLowerCase()));
};

/**
 * First meaningful word of a display name, skipping placeholder
 * tokens: "TEST QA Emma - Please Delete" gives "Emma", a plain
 * "Emma Johnson" gives "Emma". Null when nothing meaningful
 * remains. Shares the placeholder list with initialsForName so
 * friendly copy and avatars agree.
 */
export const firstMeaningfulWord = (name?: string | null): string | null =>
  meaningfulWords(name)[0] ?? null;

/**
 * Avatar initials from the first two meaningful words:
 * "Emma Johnson" gives EJ, "Muhammad Abbas" gives MA, and
 * "TEST QA Emma - Please Delete" gives EM instead of the old
 * TD (first word TEST plus last word Delete). A single
 * meaningful word gives its first two letters.
 */
export const initialsForName = (name?: string | null): string => {
  const words = meaningfulWords(name);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
};

/**
 * Title-case a display name for rendering: "abbas ali" becomes
 * "Abbas Ali". Words that already carry capitals (McDonald,
 * MA'DAM) are left untouched.
 */
export const titleCaseName = (name?: string | null): string => {
  if (!name) return "";
  return name
    .trim()
    .split(/\s+/)
    .map((word) => {
      if (!word) return word;
      if (/[A-Z]/.test(word.slice(1))) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
};

/**
 * The one account display name: employers show their company
 * name when set, everyone else their personal name. Used by
 * the top bar, Profile and Settings so all three agree.
 */
export const accountDisplayName = (input: {
  name?: string | null;
  companyName?: string | null;
  isHiring: boolean;
  fallback?: string;
}): string => {
  const name = input.name?.trim() || "";
  const company = input.companyName?.trim() || "";
  const fallback = input.fallback?.trim() || "";
  if (input.isHiring) return company || name || fallback || "Your company";
  return name || fallback || "Your profile";
};

/**
 * Normalise a location label to "City, Country" with a space
 * after the comma, whatever spacing was stored.
 */
export const formatLocationLabel = (raw?: string | null): string => {
  if (!raw) return "";
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
};

/** Join city and country parts into one clean location label. */
export const joinLocation = (
  city?: string | null,
  country?: string | null,
): string =>
  formatLocationLabel([city?.trim(), country?.trim()].filter(Boolean).join(", "));
