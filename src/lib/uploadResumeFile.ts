import { toast } from "sonner";
import { useProfileStore } from "@/lib/profileStore";
import { actualNewExperienceCount, type ApplyResumeResult } from "@/lib/applyResumeToProfile";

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
  /** True when the upload filled nothing new (every area was
   * already done), so only the CV file and preview copy changed. */
  replacedOnly?: boolean;
}

export async function uploadResumeFile(
  file: File,
  options: UploadResumeOptions = {}
): Promise<UploadResumeOutcome> {
  const { showToasts = true } = options;
  const { updateProfile, saveProfileToDb } = useProfileStore.getState();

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
      const { resumeFileKind, buildTextPreviewPdf, extractTextFromResumeFile } =
        await import("@/lib/resumeFormats");
      if (resumeFileKind(file) !== "pdf") {
        // Muhammad's rule (2026-12-25): signed-in viewers must see
        // the CV, only phone/email hidden. Extract from the file
        // itself (not only the cached parse text, which is empty
        // for short CVs) and build the preview from any readable
        // text, so a DOCX/text CV never ends up whole-locked.
        let text = useProfileStore.getState().resumeText;
        if (!text.trim()) {
          text = await extractTextFromResumeFile(file).catch(() => "");
        }
        if (text.trim().length > 0) {
          blurredFile = await buildTextPreviewPdf(text, file.name);
          phoneBlurred = true;
        }
        return { uploadFile: file, blurredFile, phoneBlurred };
      }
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
    // Muhammad's rule (2026-12-21): every CV upload runs the fill
    // pipeline, first upload or re-upload alike, but it only fills
    // the areas that are not already done. A real bio is never
    // overwritten, location fills only its empty parts, and
    // languages, skills and experiences only gain missing entries.
    // When everything is already done the upload simply replaces
    // the file and preview copy. This also recovers an interrupted
    // first upload: a saved CV with empty areas gets them filled
    // on the next upload.
    //
    // Sequencing (2026-12-21): parse first, then SAVE the file and
    // profile, then analyse. Analysis always runs with the stored
    // CV path available, so when the browser extracted too little
    // text the edge function reads the stored file instead of
    // failing with "No CV found" (cvSource "none"). The old order
    // analysed before the save and could strand a first upload
    // with no analysis at all.
    const store = useProfileStore.getState();
    const { text, parsed, needsStoredCvAnalysis } = await store.parseResumeFile(file);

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
      return { filled: emptyResult, phoneBlurred, error: save.error };
    }

    // Persist the extracted CV text next to the stored PDF for any
    // later stored-CV analysis. Best-effort: never fail the upload.
    const { uploadResumeTextSidecar } = await import("@/lib/resumeTextCache");
    await uploadResumeTextSidecar(
      useProfileStore.getState().userId,
      useProfileStore.getState().resumeText
    );

    const { resumePathFromUrl } = await import("@/lib/analyzeResumeContract");
    const storedPath = resumePathFromUrl(
      useProfileStore.getState().profile.resumeUrl
    );

    const { analyzeResumeWithAi, analyzeStoredResumeWithAi } = await import(
      "@/lib/resumeAnalyze"
    );
    await useProfileStore.getState().loadMyExperiencesFromDb();
    const experiencesBefore = useProfileStore.getState().experiences.length;
    const ai =
      needsStoredCvAnalysis || text.trim().length < 40
        ? await analyzeStoredResumeWithAi(storedPath)
        : await analyzeResumeWithAi(text, parsed, {
            resumePath: storedPath || undefined,
          });

    const filled = await useProfileStore.getState().applyAiResumeResult(ai, parsed);
    await useProfileStore.getState().loadMyExperiencesFromDb();
    filled.experiences = actualNewExperienceCount(
      experiencesBefore,
      useProfileStore.getState().experiences.length
    );

    const secondSave = await useProfileStore.getState().saveProfileToDb();
    if (secondSave.error) {
      return { filled, phoneBlurred, error: secondSave.error };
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
      if (filled.experiences) {
        parts.push(
          `${filled.experiences} experience${filled.experiences === 1 ? "" : "s"}`
        );
      }
      if (filled.languages) {
        parts.push(`${filled.languages} language${filled.languages === 1 ? "" : "s"}`);
      }
      if (phoneBlurred) parts.push("contact details hidden in preview");

      const filledAny =
        filled.bio ||
        filled.name ||
        filled.location ||
        filled.skills > 0 ||
        filled.experiences > 0 ||
        (filled.languages ?? 0) > 0;

      if (!filledAny && (!filled.aiError || reupload)) {
        // Everything was already done: the upload only replaced
        // the CV file and its preview copy. Say exactly that.
        toast.success(
          reupload
            ? phoneBlurred
              ? "CV replaced. Preview copy hides your contact details."
              : "CV replaced."
            : "CV saved to your profile.",
          { id: toastId }
        );
      } else {
        // A filled bio is a success, never an "unavailable" error.
        // resumeBioMessage picks the honest wording from
        // bioSource; error tone is kept only for real failures
        // (auth / missing CV).
        const bioSource =
          filled.bioSource ??
          (filled.bio ? (filled.aiSource === "ai" ? "ai" : "composed") : "none");
        const outcome = resumeBioMessage({
          bioSource,
          bioFilled: filled.bio,
          hadBioBefore,
          errorCode: filled.aiError,
          parts,
          detailsCouldNotFill: Boolean(
            filled.aiError &&
              !filled.experiences &&
              !filled.skills &&
              !filled.location &&
              !(filled.languages ?? 0)
          ),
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

    const filledAnything =
      filled.bio ||
      filled.name ||
      filled.location ||
      filled.skills > 0 ||
      filled.experiences > 0 ||
      (filled.languages ?? 0) > 0;
    return { filled, phoneBlurred, replacedOnly: !filledAnything };
  } catch {
    const message = "Resume added, but we could not read it. Try a PDF, Word or text CV, or add your details in Edit Profile.";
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
    const storedName = profile.resumeName || "Resume.pdf";
    const { resumeFileKind, buildTextPreviewPdf, extractTextFromResumeFile } =
      await import("@/lib/resumeFormats");

    // Non-PDF originals (DOCX/text/HTML) get a readable text
    // preview with only phone/email hidden, built from the
    // stored file or the cached CV text. Without this they
    // stayed whole-locked for signed-in viewers.
    if (resumeFileKind({ name: storedName, type: "" }) !== "pdf") {
      const stored = new File([bytes as BlobPart], storedName);
      let text = useProfileStore.getState().resumeText;
      if (!text?.trim()) {
        text = await extractTextFromResumeFile(stored).catch(() => "");
      }
      if (!text?.trim()) return "needs_reupload";
      const preview = await buildTextPreviewPdf(text, storedName);
      const url = await fileToDataUrl(preview);
      updateProfile({ resumeBlurredUrl: url });
      const save = await saveProfileToDb();
      if (save.error) {
        await useProfileStore.getState().loadProfileFromDb();
        return "failed";
      }
      return "created";
    }

    const stored = new File([bytes as BlobPart], storedName, {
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
