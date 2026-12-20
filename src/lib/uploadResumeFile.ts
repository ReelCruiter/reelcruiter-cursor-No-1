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
  /** When true, shows success/error toasts (Edit Profile). Off for onboarding step flow. */
  showToasts?: boolean;
}

export interface UploadResumeOutcome {
  filled: ApplyResumeResult;
  /** A blurred preview copy (contact line hidden) was stored. */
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
  const { applyResumeFromFile, updateProfile, saveProfileToDb } = useProfileStore.getState();

  const emptyResult: ApplyResumeResult = {
    bio: false,
    name: false,
    location: false,
    skills: 0,
    experiences: 0,
  };

  const toastId = showToasts
    ? toast.loading("Reading your CV and preparing your preview copy…")
    : undefined;

  const hadBioBefore = Boolean(useProfileStore.getState().profile.bio.trim());
  const { isCvReupload } = await import("@/lib/applyResumeToProfile");
  const reupload = isCvReupload(useProfileStore.getState().profile.resumeUrl);

  // CV preview model (Muhammad, 2026-12-20): store the original CV
  // plus a preview copy with the contact line blurred. Signed-in
  // viewers read the preview; employers see the original once the
  // candidate applies. An image-only PDF (no text layer) cannot be
  // checked or blurred safely, so it gets no preview copy and stays
  // locked until application instead of leaking contact details.
  const processFile = async (): Promise<{
    uploadFile: File;
    blurredFile: File | null;
    phoneBlurred: boolean;
  }> => {
    let blurredFile: File | null = null;
    let phoneBlurred = false;
    try {
      const { blurContactDetailsInPdf, pdfContactScan } = await import(
        "@/lib/resumePhoneRedact"
      );
      const scan = await pdfContactScan(file);
      if (!scan.hasText) {
        if (showToasts && toastId) {
          toast.warning(
            "We could not read this PDF, so no preview copy was made. Employers will see your CV after you apply.",
            { id: toastId, duration: 10000 }
          );
        }
      } else if (!scan.hasContact) {
        // Nothing to hide: the preview copy is the CV itself.
        blurredFile = file;
        phoneBlurred = true;
      } else {
        blurredFile = await blurContactDetailsInPdf(file);
        phoneBlurred = true;
      }
    } catch {
      if (showToasts && toastId) {
        toast.warning(
          "Could not prepare the preview copy. Employers will see your CV after you apply.",
          { id: toastId, duration: 10000 }
        );
      }
    }
    return { uploadFile: file, blurredFile, phoneBlurred };
  };

  try {
    // Update 10 (Muhammad's decision): re-uploading a CV only
    // replaces the file. No AI analysis, no bio/skills/experiences
    // changes, no dialog — profile details stay exactly as they are.
    if (reupload) {
      const { uploadFile, blurredFile, phoneBlurred } = await processFile();
      const url = await fileToDataUrl(uploadFile);
      const blurredUrl = blurredFile ? await fileToDataUrl(blurredFile) : "";
      updateProfile({
        resumeUrl: url,
        resumeBlurredUrl: blurredUrl,
        resumeName: uploadFile.name,
      });
      const save = await saveProfileToDb();
      if (save.error) {
        await useProfileStore.getState().loadProfileFromDb();
        if (showToasts && toastId) toast.error(save.error, { id: toastId });
        return { filled: emptyResult, phoneBlurred, error: save.error, replacedOnly: true };
      }
      if (showToasts && toastId) {
        toast.success(
          phoneBlurred
            ? "CV replaced. Preview copy hides your contact details."
            : "CV replaced.",
          { id: toastId }
        );
      }
      return { filled: emptyResult, phoneBlurred, replacedOnly: true };
    }

    const filled = await applyResumeFromFile(file);
    const { uploadFile, blurredFile, phoneBlurred } = await processFile();

    const url = await fileToDataUrl(uploadFile);
    const blurredUrl = blurredFile ? await fileToDataUrl(blurredFile) : "";
    updateProfile({
      resumeUrl: url,
      resumeBlurredUrl: blurredUrl,
      resumeName: uploadFile.name,
    });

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
      if (phoneBlurred) parts.push("contact details hidden in preview");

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
            ? "Resume uploaded"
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

export type EnsureBlurredCvResult =
  | "created"
  | "already_exists"
  | "needs_reupload"
  | "no_cv"
  | "failed";

/**
 * Backfill for CVs stored before the preview model: build the blurred
 * preview copy from the stored original and save it alongside. The
 * original file and profile details are untouched. A stored file with
 * no readable text layer (a scan, or a copy blurred by the old
 * phone-only flow) cannot be verified, so it reports needs_reupload
 * and the CV stays locked until application rather than risk showing
 * contact details in a preview.
 */
export async function ensureBlurredCvCopy(): Promise<EnsureBlurredCvResult> {
  const { profile, updateProfile, saveProfileToDb } = useProfileStore.getState();
  if (!profile.resumeUrl) return "no_cv";
  if (profile.resumeBlurredUrl) return "already_exists";

  try {
    const { fetchResumePdfBytes } = await import("@/lib/resumePreview");
    const bytes = await fetchResumePdfBytes(profile.resumeUrl);
    const stored = new File([bytes], profile.resumeName || "Resume.pdf", {
      type: "application/pdf",
    });

    const { blurContactDetailsInPdf, pdfContactScan } = await import(
      "@/lib/resumePhoneRedact"
    );
    const scan = await pdfContactScan(stored);
    if (!scan.hasText) return "needs_reupload";

    const blurred = scan.hasContact ? await blurContactDetailsInPdf(stored) : stored;
    const url = await fileToDataUrl(blurred);
    updateProfile({ resumeBlurredUrl: url });
    const save = await saveProfileToDb();
    if (save.error) {
      await useProfileStore.getState().loadProfileFromDb();
      return "failed";
    }
    return "created";
  } catch {
    return "failed";
  }
}
