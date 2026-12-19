/**
 * Step 3.4: company website validation.
 *
 * The audit found "not a url" saved as a company website. A website is
 * optional, but when given it must be a real web address. Bare domains
 * ("acme.com") are accepted and normalised to https://.
 */

export type WebsiteValidation =
  | { ok: true; url: string | null }
  | { ok: false; error: string };

export const WEBSITE_ERROR =
  "Company website must be a valid web address, for example https://acme.com";

export function normalizeWebsiteUrl(raw: string | null | undefined): WebsiteValidation {
  const text = (raw ?? "").trim();
  if (!text) return { ok: true, url: null };
  if (/\s/.test(text)) return { ok: false, error: WEBSITE_ERROR };

  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: WEBSITE_ERROR };
  }

  const host = parsed.hostname.toLowerCase();
  // A real public hostname: labels separated by dots, ending in a
  // letters-only TLD of at least two characters.
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) {
    return { ok: false, error: WEBSITE_ERROR };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: WEBSITE_ERROR };
  }
  return { ok: true, url: parsed.toString() };
}

export function isValidWebsiteUrl(raw: string | null | undefined): boolean {
  return normalizeWebsiteUrl(raw).ok;
}
