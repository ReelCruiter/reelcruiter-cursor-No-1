import { supabase } from "@/integrations/supabase/client";

/** Fields for viewing someone else's profile. */
export const PUBLIC_PROFILE_SELECT =
  "full_name, avatar_url, bio, location, role, active_mode, company_name, company_description, company_logo_url, company_linkedin, company_twitter, company_instagram, company_facebook, company_tiktok, company_youtube, company_whatsapp, intro_video_url, resume_url, last_active_at";

/** Fields when loading/saving your own profile. */
export const OWN_PROFILE_SELECT =
  `${PUBLIC_PROFILE_SELECT}, company_website, company_industry, company_size`;

export function isMissingCompanyLocationColumn(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    msg.includes("company_location") ||
    error.code === "PGRST204" ||
    error.code === "42703"
  );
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

  if (result.error && isMissingCompanyLocationColumn(result.error)) {
    result = await supabase.from("profiles").select(fields).eq("user_id", userId).maybeSingle();
  }

  return result;
}
