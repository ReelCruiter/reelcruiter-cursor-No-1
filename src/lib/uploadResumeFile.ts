import { toast } from "sonner";
import { useProfileStore } from "@/lib/profileStore";
import type { ApplyResumeResult } from "@/lib/applyResumeToProfile";

const fileToDataUrl = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(f);
  });

export interface UploadResumeOptions {
  hidePhone?: boolean;
  /** When true, shows success/error toasts (Edit Profile). Off for onboarding step flow. */
  showToasts?: boolean;
}

export interface UploadResumeOutcome {
  filled: ApplyResumeResult;
  phoneBlurred: boolean;
  error?: string;
}

export async function uploadResumeFile(
  file: File,
  options: UploadResumeOptions = {}
): Promise<UploadResumeOutcome> {
  const { hidePhone = false, showToasts = true } = options;
  const { applyResumeFromFile, updateProfile, saveProfileToDb } = useProfileStore.getState();

  const emptyResult: ApplyResumeResult = {
    bio: false,
    name: false,
    location: false,
    skills: 0,
    experiences: 0,
  };

  const toastId = showToasts
    ? toast.loading(hidePhone ? "Reading your CV and blurring phone number…" : "Reading your CV…")
    : undefined;

  try {
    const filled = await applyResumeFromFile(file);

    let uploadFile = file;
    let phoneBlurred = false;
    if (hidePhone) {
      try {
        const { blurPhoneNumbersInPdf, pdfContainsPhoneNumber } = await import(
          "@/lib/resumePhoneRedact"
        );
        if (await pdfContainsPhoneNumber(file)) {
          uploadFile = await blurPhoneNumbersInPdf(file);
          phoneBlurred = true;
        }
      } catch {
        if (showToasts && toastId) {
          toast.warning("Could not blur your phone number. Saved the original CV instead.", {
            id: toastId,
          });
        }
      }
    }

    const url = await fileToDataUrl(uploadFile);
    updateProfile({ resumeUrl: url, resumeName: uploadFile.name });

    const save = await saveProfileToDb();
    if (save.error) {
      await useProfileStore.getState().loadProfileFromDb();
      if (showToasts && toastId) toast.error(save.error, { id: toastId });
      return { filled, phoneBlurred, error: save.error };
    }

    // Step 1.1: persist the extracted CV text next to the stored PDF so
    // Regenerate with AI can re-analyse it in later sessions. The stored
    // PDF itself may be the phone-blurred, image-only copy, which has no
    // text layer. Best-effort: never fail the upload over this.
    const { uploadResumeTextSidecar } = await import("@/lib/resumeTextCache");
    await uploadResumeTextSidecar(
      useProfileStore.getState().userId,
      useProfileStore.getState().resumeText
    );

    // Step 1.1 404 fix: when the browser could not extract usable text
    // (image-only PDF), the file + profile are now saved, so analyse the
    // stored CV: the edge function downloads it from the "resumes" bucket
    // and extracts text server-side. This ordering (upload → save →
    // analyse with resumePath) replaces the old analyse-before-save flow
    // that 404'd with "No CV found".
    if (filled.needsStoredCvAnalysis) {
      const { analyzeStoredResumeWithAi } = await import("@/lib/resumeAnalyze");
      const { resumePathFromUrl } = await import("@/lib/analyzeResumeContract");
      const { buildProfilePatchFromResume, bioReviewSuggestion } = await import(
        "@/lib/applyResumeToProfile"
      );
      const storedPath = resumePathFromUrl(
        useProfileStore.getState().profile.resumeUrl
      );
      const ai = await analyzeStoredResumeWithAi(storedPath);
      filled.aiSource = ai.source;
      filled.aiError = ai.errorCode;

      const emptyParsed = { skills: [], experiences: [] };
      const { profile } = useProfileStore.getState();
      const patch = buildProfilePatchFromResume(profile, emptyParsed, {
        aiBio: ai.bio || undefined,
        replaceBioOnUpload: Boolean(ai.bio?.trim()),
      });
      const suggestion = bioReviewSuggestion(profile, emptyParsed, ai.bio || undefined);
      if (suggestion) {
        filled.bioNeedsReview = true;
        filled.suggestedBio = suggestion;
      }
      if (ai.skills.length > 0) {
        patch.skills = ai.skills.map((name) => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name,
        }));
        filled.skills = patch.skills.length;
      }
      if (patch.bio) filled.bio = true;
      if (Object.keys(patch).length > 0) {
        useProfileStore.getState().updateProfile(patch);
        const secondSave = await useProfileStore.getState().saveProfileToDb();
        if (secondSave.error) {
          return { filled, phoneBlurred, error: secondSave.error };
        }
      }
    }

    // Step 1.1: a hand-edited About was kept; ask Accept / Edit / Discard.
    if (filled.bioNeedsReview && filled.suggestedBio) {
      useProfileStore.getState().setPendingBioReview({ suggestedBio: filled.suggestedBio });
    }

    if (showToasts && toastId) {
      const { resumeAiErrorMessage } = await import("@/lib/resumeAnalyze");
      const aiWarning = resumeAiErrorMessage(filled.aiError, filled.bio);

      const parts: string[] = [];
      if (filled.bio) parts.push("About");
      if (filled.skills) {
        parts.push(`${filled.skills} skill${filled.skills === 1 ? "" : "s"}`);
      }
      if (filled.name) parts.push("name");
      if (filled.location) parts.push("location");
      if (phoneBlurred) parts.push("phone blurred");

      if (filled.bioNeedsReview) {
        toast.info(
          parts.length
            ? `CV saved (${parts.join(", ")}). Your About was kept — review the new suggestion.`
            : "Your About was kept — review the new suggestion from your CV.",
          { id: toastId, duration: 10000 }
        );
      } else if (aiWarning) {
        toast.warning(
          parts.length
            ? `CV saved (${parts.join(", ")}). ${aiWarning}`
            : aiWarning,
          { id: toastId, duration: 10000 }
        );
      } else {
        toast.success(
          parts.length
            ? `Profile updated from your CV (${parts.join(", ")})`
            : hidePhone
              ? "Resume uploaded (no phone number detected to blur)"
              : "Resume uploaded to your profile",
          { id: toastId }
        );
      }
    }

    return { filled, phoneBlurred };
  } catch {
    const message = "Resume added, but we could not read it. Try a text-based PDF.";
    if (showToasts && toastId) toast.error(message, { id: toastId });
    return { filled: emptyResult, phoneBlurred: false, error: message };
  }
}
