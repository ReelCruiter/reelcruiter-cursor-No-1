import { supabase } from "@/integrations/supabase/client";

/** Fields for viewing someone else's profile. */
export const PUBLIC_PROFILE_SELECT =
  "full_name, avatar_url, bio, location, role, active_mode, company_name, company_description, company_logo_url, company_linkedin, company_twitter, company_instagram, company_facebook, company_tiktok, company_youtube, company_whatsapp, intro_video_url, resume_url, last_active_at";

/** Fields when loading/saving your own profile. */
export const OWN_PROFILE_SELECT =
  `${PUBLIC_PROFILE_SELECT}, company_website, company_industry, company_size, bio_user_edited`;

function isMissingColumn(error: { message?: string; code?: string } | null, column: string): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    msg.includes(column) ||
    error.code === "PGRST204" ||
    error.code === "42703"
  );
}

export function isMissingCompanyLocationColumn(error: { message?: string; code?: string } | null): boolean {
  return isMissingColumn(error, "company_location");
}

/** Step 1.1: true while the bio_user_edited migration has not been applied yet. */
export function isMissingBioUserEditedColumn(error: { message?: string; code?: string } | null): boolean {
  return isMissingColumn(error, "bio_user_edited");
}

/**
 * Load a profile row, with fallback when `company_location` is not migrated yet.
 */
export async function fetchProfileRow(userId: string, fields: string) {
  const withCompanyLocation = `${fields}, company_location`;

  let result = await supabase
    .from("profiles")
    .select(withCompanyLocation)
    .eq("user_id", userId)
    .maybeSingle();

  if (
    result.error &&
    (isMissingCompanyLocationColumn(result.error) || isMissingBioUserEditedColumn(result.error))
  ) {
    // Retry without the not-yet-migrated columns so profile loading keeps
    // working before the migrations are applied.
    const legacyFields = fields
      .split(",")
      .map((f) => f.trim())
      .filter((f) => f !== "bio_user_edited")
      .join(", ");
    result = await supabase.from("profiles").select(legacyFields).eq("user_id", userId).maybeSingle();
  }

  return result;
}
