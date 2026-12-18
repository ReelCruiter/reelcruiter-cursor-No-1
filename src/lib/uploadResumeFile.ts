import { toast } from "sonner";
import { useProfileStore } from "@/lib/profileStore";
import { effectiveHidePhone } from "@/lib/resumeBlurSetting";
import type { ApplyResumeResult } from "@/lib/applyResumeToProfile";

const fileToDataUrl = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(f);
  });

export interface UploadResumeOptions {
  /** Per-upload override. When omitted, the stored profile preference
   * (Step 1.3, default ON) applies — every upload path honours it. */
  hidePhone?: boolean;
  /** When true, shows success/error toasts (Edit Profile). Off for onboarding step flow. */
  showToasts?: boolean;
}

export interface UploadResumeOutcome {
  filled: ApplyResumeResult;
  phoneBlurred: boolean;
  error?: string;
  /** True when an existing CV was replaced file-only (Update 10):
   * no analysis ran and no profile details changed. */
  replacedOnly?: boolean;
}

export async function uploadResumeFile(
  file: File,
  options: UploadResumeOptions = {}
): Promise<UploadResumeOutcome> {
  const { showToasts = true } = options;
  const hidePhone = effectiveHidePhone(
    options.hidePhone,
    useProfileStore.getState().profile.blurPhoneOnCv
  );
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

  const hadBioBefore = Boolean(useProfileStore.getState().profile.bio.trim());
  const { isCvReupload } = await import("@/lib/applyResumeToProfile");
  const reupload = isCvReupload(useProfileStore.getState().profile.resumeUrl);

  const processFile = async (): Promise<{ uploadFile: File; phoneBlurred: boolean }> => {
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
    return { uploadFile, phoneBlurred };
  };

  try {
    // Update 10 (Muhammad's decision): re-uploading a CV only
    // replaces the file. No AI analysis, no bio/skills/experiences
    // changes, no dialog — profile details stay exactly as they are.
    if (reupload) {
      const { uploadFile, phoneBlurred } = await processFile();
      const url = await fileToDataUrl(uploadFile);
      updateProfile({ resumeUrl: url, resumeName: uploadFile.name });
      const save = await saveProfileToDb();
      if (save.error) {
        await useProfileStore.getState().loadProfileFromDb();
        if (showToasts && toastId) toast.error(save.error, { id: toastId });
        return { filled: emptyResult, phoneBlurred, error: save.error, replacedOnly: true };
      }
      if (showToasts && toastId) {
        toast.success(phoneBlurred ? "CV replaced (phone blurred)." : "CV replaced.", {
          id: toastId,
        });
      }
      return { filled: emptyResult, phoneBlurred, replacedOnly: true };
    }

    const filled = await applyResumeFromFile(file);
    const { uploadFile, phoneBlurred } = await processFile();

    const url = await fileToDataUrl(uploadFile);
    updateProfile({ resumeUrl: url, resumeName: uploadFile.name });

    const save = await saveProfileToDb();
    if (save.error) {
      await useProfileStore.getState().loadProfileFromDb();
      if (showToasts && toastId) toast.error(save.error, { id: toastId });
      return { filled, phoneBlurred, error: save.error };
    }

    // Step 1.1: persist the extracted CV text next to the stored PDF for
    // any later stored-CV analysis. The stored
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
      const { buildProfilePatchFromResume } = await import(
        "@/lib/applyResumeToProfile"
      );
      const storedPath = resumePathFromUrl(
        useProfileStore.getState().profile.resumeUrl
      );
      const ai = await analyzeStoredResumeWithAi(storedPath);
      filled.aiSource = ai.source;
      filled.aiError = ai.errorCode;
      filled.bioSource = ai.bioSource;

      const emptyParsed = { skills: [], experiences: [] };
      const { profile } = useProfileStore.getState();
      const patch = buildProfilePatchFromResume(profile, emptyParsed, {
        aiBio: ai.bio || undefined,
      });
      if (ai.skills.length > 0) {
        patch.skills = ai.skills.map((name) => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name,
        }));
        filled.skills = patch.skills.length;
      }
      if (patch.bio) {
        filled.bio = true;
        filled.bioSource = ai.source === "ai" ? "ai" : "cv_summary";
      }
      if (Object.keys(patch).length > 0) {
        useProfileStore.getState().updateProfile(patch);
        const secondSave = await useProfileStore.getState().saveProfileToDb();
        if (secondSave.error) {
          return { filled, phoneBlurred, error: secondSave.error };
        }
      }
    }

    if (showToasts && toastId) {
      const { resumeBioMessage } = await import("@/lib/resumeAnalyze");

      const parts: string[] = [];
      if (filled.bio) parts.push("About");
      if (filled.skills) {
        parts.push(`${filled.skills} skill${filled.skills === 1 ? "" : "s"}`);
      }
      if (filled.name) parts.push("name");
      if (filled.location) parts.push("location");
      if (phoneBlurred) parts.push("phone blurred");

      {
        // Update 10: a filled bio is a success, never an
        // "unavailable" error. resumeBioMessage picks the honest
        // wording from bioSource; error tone is kept only for real
        // failures (auth / missing CV).
        const bioSource =
          filled.bioSource ??
          (filled.bio ? (filled.aiSource === "ai" ? "ai" : "cv_summary") : "none");
        const outcome = resumeBioMessage({
          bioSource,
          bioFilled: filled.bio,
          hadBioBefore,
          errorCode: filled.aiError,
          parts,
        });
        const message =
          !filled.bio && !hadBioBefore && !filled.aiError && parts.length === 0
            ? hidePhone
              ? "Resume uploaded (no phone number detected to blur)"
              : outcome.message
            : outcome.message;
        if (outcome.tone === "warning") {
          toast.warning(message, { id: toastId, duration: 10000 });
        } else {
          toast.success(message, { id: toastId });
        }
      }
    }

    return { filled, phoneBlurred };
  } catch {
    const message = "Resume added, but we could not read it. Try a text-based PDF.";
    if (showToasts && toastId) toast.error(message, { id: toastId });
    return { filled: emptyResult, phoneBlurred: false, error: message };
  }
}

export type ReprocessStoredCvResult =
  | "blurred"
  | "no_phone_found"
  | "no_cv"
  | "failed";

/**
 * Step 1.3: apply the phone blur to the CV that is already stored, used
 * when the user switches the toggle ON with a CV on their profile.
 * Downloads the stored PDF (owner signed URL, Step 1.2), blurs any
 * readable phone numbers, and replaces the stored file. Profile details
 * (bio/skills/experiences) are untouched — same replace-only rule as a
 * CV re-upload. An already-blurred CV is image-only, so no readable
 * phone number is found and nothing changes.
 */
export async function reprocessStoredCvBlur(): Promise<ReprocessStoredCvResult> {
  const { profile, updateProfile, saveProfileToDb } = useProfileStore.getState();
  if (!profile.resumeUrl) return "no_cv";

  try {
    const { fetchResumePdfBytes } = await import("@/lib/resumePreview");
    const bytes = await fetchResumePdfBytes(profile.resumeUrl);
    const stored = new File([bytes], profile.resumeName || "Resume.pdf", {
      type: "application/pdf",
    });

    const { blurPhoneNumbersInPdf, pdfContainsPhoneNumber } = await import(
      "@/lib/resumePhoneRedact"
    );
    if (!(await pdfContainsPhoneNumber(stored))) return "no_phone_found";

    const blurred = await blurPhoneNumbersInPdf(stored);
    const url = await fileToDataUrl(blurred);
    updateProfile({ resumeUrl: url, resumeName: blurred.name });
    const save = await saveProfileToDb();
    if (save.error) {
      await useProfileStore.getState().loadProfileFromDb();
      return "failed";
    }
    return "blurred";
  } catch {
    return "failed";
  }
}
