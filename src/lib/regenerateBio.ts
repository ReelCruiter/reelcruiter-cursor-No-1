import type { ProfileData } from "@/lib/profileStore";

export type RegenerateBioOutcome =
  | { status: "applied"; bio: string }
  | { status: "needs_review"; suggestedBio: string }
  | { status: "no_resume" }
  | { status: "failed"; message: string };

/**
 * Step 1.1: a regenerated bio never replaces hand-edited text without
 * asking. Pure decision used by regenerateBioWithAi and covered by tests.
 */
export function regenerateBioDecision(
  profile: Pick<ProfileData, "bio" | "bioUserEdited">,
  newBio: string
): "apply" | "review" | "ignore" {
  const next = newBio.trim();
  if (!next) return "ignore";
  if (next === profile.bio.trim()) return "ignore";
  if (profile.bioUserEdited && profile.bio.trim()) return "review";
  return "apply";
}

/**
 * One-tap retry for users whose AI bio generation failed at sign-up:
 * re-reads the stored CV, asks the AI for a fresh bio, and either applies
 * it or routes it through the Accept / Edit / Discard review when the
 * current bio was edited by hand.
 */
export async function regenerateBioWithAi(): Promise<RegenerateBioOutcome> {
  const { useProfileStore } = await import("@/lib/profileStore");
  const { profile, userId, resumeText } = useProfileStore.getState();

  try {
    // Step 1.1 fix: analyse the CV text captured at upload time (session
    // cache → storage sidecar → authenticated PDF download), the same
    // source of truth the upload wrote. Re-extracting from the stored
    // PDF alone fails when that PDF is the phone-blurred, image-only
    // copy, and a plain fetch() cannot read private-bucket URLs.
    const { resolveResumeText } = await import("@/lib/resumeTextCache");
    const { text, source } = await resolveResumeText({
      userId,
      resumeUrl: profile.resumeUrl,
      cachedText: resumeText,
    });

    if (source === "none") {
      if (!profile.resumeUrl) return { status: "no_resume" };
      return {
        status: "failed",
        message:
          "Your saved CV is the phone-blurred copy, which AI cannot re-read. Upload your original PDF once more and AI will write your bio.",
      };
    }

    const { parseResumeText } = await import("@/lib/resumeParse");

    const parsed = parseResumeText(text);
    const { analyzeResumeWithAi, resumeAiErrorMessage } = await import("@/lib/resumeAnalyze");
    const ai = await analyzeResumeWithAi(text, parsed);

    if (!ai.bio) {
      return {
        status: "failed",
        message:
          resumeAiErrorMessage(ai.errorCode, false) ??
          "AI summary was unavailable. Please try again in a moment.",
      };
    }

    const decision = regenerateBioDecision(profile, ai.bio);
    if (decision === "ignore") return { status: "applied", bio: profile.bio };
    if (decision === "review") {
      useProfileStore.getState().setPendingBioReview({ suggestedBio: ai.bio });
      return { status: "needs_review", suggestedBio: ai.bio };
    }

    useProfileStore.getState().updateProfile({ bio: ai.bio, bioUserEdited: false });
    const save = await useProfileStore.getState().saveProfileToDb();
    if (save.error) return { status: "failed", message: save.error };
    return { status: "applied", bio: ai.bio };
  } catch (err) {
    console.error("[regenerate-bio] failed", err);
    return { status: "failed", message: "Something went wrong. Please try again." };
  }
}
