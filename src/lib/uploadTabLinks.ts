export type UploadTab = "hiring" | "workplace" | "community" | "open_to_work";

export function uploadTabPath(tab: UploadTab): string {
  return `/upload?tab=${tab}`;
}

export const HIRING_UPLOAD_TABS = new Set<UploadTab>(["hiring", "workplace", "community"]);
export const SEEKER_UPLOAD_TABS = new Set<UploadTab>(["open_to_work", "community"]);

export function isUploadTabForMode(tab: string, isHiring: boolean): tab is UploadTab {
  return (isHiring ? HIRING_UPLOAD_TABS : SEEKER_UPLOAD_TABS).has(tab as UploadTab);
}

/** Mode a tab belongs to; community exists on both sides. */
export function modeForUploadTab(
  tab: string,
): "hiring" | "job_seeker" | null {
  if (tab === "hiring" || tab === "workplace") return "hiring";
  if (tab === "open_to_work") return "job_seeker";
  return null;
}

/**
 * Where onboarding lands when the user picks "create my first
 * video": employers on the Post a job (hiring) tab, job seekers
 * on Open to Work. Without the tab, an employer whose saved mode
 * is still job seeker landed on seeker tabs.
 */
export function onboardingUploadPath(role: "job_seeker" | "employer"): string {
  return uploadTabPath(role === "employer" ? "hiring" : "open_to_work");
}
