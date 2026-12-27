/**
 * Legacy / guessed URL aliases (Muhammad, 2026-12-26).
 *
 * People and old links guess addresses like /candidates, /jobs
 * or /alerts. Those used to land on the 404 page ("The page
 * you're looking for doesn't exist"), which Muhammad saw again
 * and again during live tests. Every plausible alias now
 * redirects to the real page instead, keeping the query string
 * (especially ?mode=seeker|hiring from email/push links) and
 * the hash intact.
 */

const STATIC_ALIASES: Record<string, string> = {
  "/candidates": "/feed?segment=open_to_work",
  "/jobs": "/feed?segment=jobs",
  "/alerts": "/notifications",
  "/inbox": "/messages",
  "/chat": "/messages",
  "/home": "/feed",
  "/dashboard": "/feed",
  "/search": "/feed?focus=search",
  "/my-applications": "/applications",
  "/saved-jobs": "/saved",
  "/edit-profile": "/profile",
  "/login": "/signin",
  "/sign-in": "/signin",
  "/register": "/signup",
  "/sign-up": "/signup",
  "/forgot": "/forgot-password",
  "/reset": "/reset-password",
  "/upload-video": "/upload",
  "/post-job": "/upload?tab=hiring",
  "/open-to-work": "/feed?segment=open_to_work",
  "/community": "/feed?segment=community",
  "/confirm-email": "/verify-email",
  "/confirm": "/verify-email",
  "/email-confirmation": "/verify-email",
};

/** Alias patterns with one id segment, mapped to the real route. */
const PARAM_ALIASES: { pattern: RegExp; target: (id: string) => string }[] = [
  { pattern: /^\/profile\/([^/]+)$/, target: (id) => `/user/${id}` },
  { pattern: /^\/users\/([^/]+)$/, target: (id) => `/user/${id}` },
  { pattern: /^\/job\/([^/]+)$/, target: (id) => `/post/${id}` },
  { pattern: /^\/jobs\/([^/]+)$/, target: (id) => `/post/${id}` },
  { pattern: /^\/posts\/([^/]+)$/, target: (id) => `/post/${id}` },
  {
    pattern: /^\/my-jobs\/([^/]+)$/,
    target: (id) => `/my-jobs/${id}/applications`,
  },
];

/** Every alias path the router should register (static ones). */
export const ROUTE_ALIAS_PATHS = Object.keys(STATIC_ALIASES);

/**
 * Resolve an alias pathname to its real target, merging the
 * incoming query string and hash. Alias defaults (segment, tab,
 * focus) only fill gaps: an explicit incoming parameter wins,
 * and ?mode= always survives. Returns null when the pathname
 * is not an alias.
 */
export function resolveRouteAlias(
  pathname: string,
  search = "",
  hash = "",
): string | null {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let target = STATIC_ALIASES[clean];
  if (!target) {
    for (const { pattern, target: build } of PARAM_ALIASES) {
      const match = clean.match(pattern);
      if (match) {
        target = build(match[1]);
        break;
      }
    }
  }
  if (!target) return null;

  const [targetPath, targetQuery = ""] = target.split("?");
  const params = new URLSearchParams(targetQuery);
  const incoming = new URLSearchParams(search);
  incoming.forEach((value, key) => params.set(key, value));
  const query = params.toString();
  return `${targetPath}${query ? `?${query}` : ""}${hash}`;
}

/** UUID shape check for /user/:id and /post/:id parameters. */
export function isUuidLike(value: string | undefined | null): boolean {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
