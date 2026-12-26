/**
 * Step 3.4: profile-save validation.
 *
 * The audit found two silent saves: an empty name said "Profile
 * saved!" and an invalid company website ("not a url") was stored.
 * Both are refused here with a clear message before anything is
 * written. The website is normalised (bare domains gain https://).
 */

import { normalizeWebsiteUrl } from "@/lib/websiteUrl";

export interface ProfileSaveFields {
  name: string;
  companyWebsite?: string | null;
}

export type ProfileValidation =
  | { ok: true; name: string; companyWebsite: string | null }
  | { ok: false; error: string };

export function validateProfileSave(fields: ProfileSaveFields): ProfileValidation {
  const name = fields.name.trim();
  if (!name) {
    return { ok: false, error: "Please add your name before saving." };
  }
  const website = normalizeWebsiteUrl(fields.companyWebsite);
  if (website.ok === false) {
    return { ok: false, error: website.error };
  }
  return { ok: true, name, companyWebsite: website.url };
}
