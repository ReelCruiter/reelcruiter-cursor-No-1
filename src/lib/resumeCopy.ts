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
