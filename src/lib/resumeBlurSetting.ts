/**
 * Step 1.3: the "Blur phone number on CV" preference.
 *
 * The toggle used to be throwaway component state (`useState(false)` in two
 * upload components), so it reset on every reload and the Replace-CV path
 * ignored it entirely. The preference now lives on the profile
 * (`profiles.blur_phone_on_cv`) and every upload path reads it.
 *
 * Default is ON: a CV contains the candidate's phone number, and Step 1.2
 * already gates who can open the file — blurring is the second layer, so
 * privacy-safe-by-default wins. Only an explicit stored `false` turns it
 * off; a missing column (migration not applied yet) or a brand-new profile
 * resolves to ON.
 */

/** Resolve the stored preference. Only an explicit `false` means OFF. */
export function resolveBlurPhoneSetting(
  stored: boolean | null | undefined
): boolean {
  return stored !== false;
}

/**
 * The hidePhone value an upload should actually use: an explicit per-upload
 * override wins, otherwise the stored profile preference applies. This is
 * what stops the Replace-CV path from silently uploading unblurred CVs.
 */
export function effectiveHidePhone(
  override: boolean | undefined,
  storedSetting: boolean
): boolean {
  return override ?? storedSetting;
}

/**
 * Switching the toggle ON while a CV is already stored should re-process
 * that stored CV, not just affect future uploads — otherwise the user
 * believes their live CV is blurred when it is not.
 */
export function shouldReprocessStoredCv(
  nextSetting: boolean,
  hasStoredCv: boolean
): boolean {
  return nextSetting && hasStoredCv;
}

/** Toast shown after the toggle changes, honest about existing CVs. */
export function blurToggleMessage(
  nextSetting: boolean,
  hasStoredCv: boolean
): string {
  if (nextSetting) {
    return hasStoredCv
      ? "Phone blur on — updating your saved CV…"
      : "Phone blur on. Your next CV upload will hide phone numbers.";
  }
  return hasStoredCv
    ? "Phone blur off for future uploads. Re-upload your CV to replace the blurred copy."
    : "Phone blur off. Your next CV upload will keep phone numbers visible.";
}
