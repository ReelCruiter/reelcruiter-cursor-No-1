/**
 * Helper copy for the CV upload sections (Step 3.4b).
 *
 * Step 1.1 rule: auto-fill happens only on the FIRST CV upload. Replacing
 * a CV swaps the file only — About, skills and location never change. The
 * helper text must say so honestly in both states instead of promising an
 * auto-fill that a replace will not do.
 */
export function cvHelperCopy(hasResume: boolean): string {
  return hasResume
    ? "Replace your CV file. Your About, skills and location stay as they are."
    : "Upload your CV and we will do half the work for you. We write your About and fill in your experience, skills and location. Then you only need to add your video. You can edit everything after.";
}

/**
 * Encouragement at the sign-up CV step (Muhammad, 2026-12-21): a CV
 * upload does half the profile work, because the first-upload analysis
 * writes the About and fills experience, skills and location (verified
 * in applyResumeFromFile, buildProfilePatchFromResume and the
 * analyze-resume edge saves). The skip path stays explicit.
 */
export function cvSignupEncouragementCopy(): string {
  return "Upload your CV and we will do half the work for you. We write your About, fill in your experience, skills and location, and set up your profile. Then you only need to add your video. You can skip this and fill it in yourself.";
}

/**
 * CV visibility wording (Muhammad, 2026-12-21). Phone and email are
 * hidden from everyone signed in, including other job seekers. Pilot:
 * only an employer the candidate applies to can see them. Paid era
 * (PAYWALL_ENABLED on): an employer sees them after unlocking the
 * contact details. The wording follows the switch so the copy can
 * never promise the wrong model.
 */
export function cvIntroCopy(paywallEnabled: boolean): string {
  return paywallEnabled
    ? "People can read your CV. Your phone and email stay hidden until an employer unlocks them."
    : "People can read your CV. Your phone and email stay hidden.";
}

/** Explainer shown while the candidate previews the public CV view. */
export function publicCvPreviewCopy(paywallEnabled: boolean): string {
  return paywallEnabled
    ? "This is how others see your CV. Your phone and email are hidden. An employer can see them after unlocking your contact details."
    : "This is how others see your CV. Your phone and email are hidden. Only an employer you apply to can see them.";
}

/** Explainer shown while the candidate previews their full CV. */
export function fullCvPreviewCopy(paywallEnabled: boolean): string {
  return paywallEnabled
    ? "This is your full CV. An employer sees it like this only after unlocking your contact details."
    : "This is your full CV. Only you see it like this.";
}

/** Preview button label follows the selected CV view. */
export function cvPreviewButtonLabel(viewMode: "full" | "public"): string {
  return viewMode === "public" ? "Preview public view" : "Preview my full CV";
}
