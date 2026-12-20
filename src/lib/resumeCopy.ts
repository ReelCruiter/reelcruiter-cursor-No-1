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
    : "Upload a PDF and we'll fill in your About, skills and location from it. You can edit everything after.";
}

/**
 * CV visibility wording (Muhammad, 2026-12-20). Pilot: applying
 * unlocks the full CV. Paid era (PAYWALL_ENABLED on): contact
 * details stay hidden until an employer unlocks them, so first
 * contact stays in the app. The wording follows the switch so the
 * copy can never promise the wrong model.
 */
export function cvContactHiddenCopy(paywallEnabled: boolean): string {
  return paywallEnabled
    ? "Signed-in employers can read your CV with your phone and email hidden. Your contact details stay hidden until an employer unlocks them, so first contact stays in the app."
    : "Signed-in employers can read your CV with your phone and email hidden. When you apply to their job, they can see the full CV including your contact details. Nobody needs to ask you for your number in chat.";
}

/** Short intro line for the Upload CV card, same switch rule. */
export function cvUploadIntroCopy(paywallEnabled: boolean): string {
  return paywallEnabled
    ? "Signed-in employers can read your CV with your phone and email hidden."
    : "Signed-in employers can read your CV with your phone and email hidden. When you apply, they see the full CV.";
}

/**
 * Explainer shown while the candidate previews their CV the way an
 * employer sees it before an application (Muhammad, 2026-12-20).
 */
export function employerPreviewCopy(paywallEnabled: boolean): string {
  return paywallEnabled
    ? "This is how an employer sees your CV. Your phone number and email stay hidden until an employer unlocks them, so first contact stays in the app."
    : "This is how an employer sees your CV before you apply. Your phone number and email are hidden. After you apply, they see your full CV.";
}
