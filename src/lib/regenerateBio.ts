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
  const { profile } = useProfileStore.getState();
  if (!profile.resumeUrl) return { status: "no_resume" };

  try {
    const res = await fetch(profile.resumeUrl);
    if (!res.ok) throw new Error("Could not load your CV");
    const blob = await res.blob();
    const file = new File([blob], profile.resumeName || "cv.pdf", {
      type: blob.type || "application/pdf",
    });

    const { extractTextFromPdf, parseResumeText } = await import("@/lib/resumeParse");
    const text = await extractTextFromPdf(file);
    if (!text || text.length < 40) {
      return { status: "failed", message: "We could not read your CV. Try uploading it again." };
    }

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
  } catch {
    return { status: "failed", message: "Something went wrong. Please try again." };
  }
}
