import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileText, Loader2, Trash2, Upload as UploadIcon } from "lucide-react";
import { toast } from "sonner";
import ResumePdfActions from "@/components/ResumePdfActions";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useProfileStore } from "@/lib/profileStore";
import { ensureBlurredCvCopy, uploadResumeFile } from "@/lib/uploadResumeFile";
import {
  cvContactHiddenCopy,
  cvHelperCopy,
  cvUploadIntroCopy,
  employerPreviewCopy,
} from "@/lib/resumeCopy";
import { PAYWALL_ENABLED } from "@/lib/entitlements";

interface JobSeekerResumeSectionProps {
  variant: "profile" | "edit" | "upload";
}

const JobSeekerResumeSection = ({ variant }: JobSeekerResumeSectionProps) => {
  const profile = useProfileStore((s) => s.profile);
  const updateProfile = useProfileStore((s) => s.updateProfile);
  const saveProfileToDb = useProfileStore((s) => s.saveProfileToDb);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [preparingPreview, setPreparingPreview] = useState(false);
  const [previewNeedsReupload, setPreviewNeedsReupload] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  // Candidates always see their own full CV by default. The employer
  // preview shows the blurred copy an employer sees before an
  // application (Muhammad, 2026-12-20).
  const [viewMode, setViewMode] = useState<"full" | "employer">("full");

  const hasResume = Boolean(profile.resumeUrl);
  const hasPreviewCopy = Boolean(profile.resumeBlurredUrl);
  const isPublishing = hasResume && profile.resumeUrl.startsWith("data:");
  const busy = uploading || deleting || preparingPreview;

  // CVs stored before the preview model have no blurred copy yet.
  // Build one quietly when the owner opens this section; if the stored
  // file cannot be read safely, say so and let a re-upload fix it.
  const preparePreview = async () => {
    setPreparingPreview(true);
    setPreviewFailed(false);
    const result = await ensureBlurredCvCopy();
    setPreparingPreview(false);
    if (result === "needs_reupload") setPreviewNeedsReupload(true);
    if (result === "failed") setPreviewFailed(true);
    if (result === "created") {
      toast.success("Preview copy ready. Your contact details stay hidden until you apply.");
    }
  };

  useEffect(() => {
    if (!hasResume || hasPreviewCopy || isPublishing) return;
    void preparePreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasResume, hasPreviewCopy, isPublishing]);

  const showEmployerPreview = () => {
    setViewMode("employer");
    // Build the preview copy on demand if it does not exist yet.
    if (!hasPreviewCopy && !isPublishing && !preparingPreview) {
      void preparePreview();
    }
  };

  const employerPreviewReady = viewMode === "employer" && hasPreviewCopy;
  const previewUrl = employerPreviewReady ? profile.resumeBlurredUrl : profile.resumeUrl;

  const onFile = async (f: File | null) => {
    if (!f) return;
    const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    if (!isPdf) {
      toast.error("Please choose a PDF file");
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      toast.error("Resume must be under 10MB");
      return;
    }

    setUploading(true);
    try {
      await uploadResumeFile(f, { showToasts: true });
    } finally {
      setUploading(false);
    }
  };

  const onDelete = async () => {
    setDeleting(true);
    try {
      updateProfile({ resumeUrl: "", resumeBlurredUrl: "", resumeName: "" });
      const save = await saveProfileToDb();
      if (save.error) {
        toast.error(save.error);
        return;
      }
      toast.success("CV removed from your profile");
    } finally {
      setDeleting(false);
    }
  };

  // Step 3.4b: honest copy per state — auto-fill is first-upload only;
  // replacing a CV swaps the file and leaves the profile untouched.
  const introCopy =
    variant === "upload"
      ? cvUploadIntroCopy(PAYWALL_ENABLED)
      : variant === "edit"
        ? cvHelperCopy(hasResume)
        : PAYWALL_ENABLED
          ? "This is your full CV. Employers see it with your contact details hidden until they unlock them."
          : "This is your full CV. Employers see it with contact details hidden until you apply to their job.";

  const body = (
    <>
      <p className="text-xs text-muted-foreground leading-relaxed">{introCopy}</p>

      <div className="rounded-lg border border-border bg-muted/30 px-3 py-3">
        <p className="text-sm font-medium leading-snug">Your contact details stay hidden</p>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          {cvContactHiddenCopy(PAYWALL_ENABLED)}
        </p>
        {preparingPreview && (
          <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            Preparing your preview copy…
          </p>
        )}
        {previewNeedsReupload && (
          <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
            We could not make a preview copy from your saved CV, so employers see
            it only after you apply. Replace the PDF to enable the preview.
          </p>
        )}
      </div>

      {hasResume ? (
        <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate">{profile.resumeName || "Resume.pdf"}</p>
              <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                {isPublishing ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    Publishing to your profile…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3 h-3 text-primary shrink-0" />
                    Live on your profile
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div
              className="grid grid-cols-2 rounded-full border border-border bg-muted/40 p-1"
              role="group"
              aria-label="Choose which CV to preview"
            >
              <Button
                type="button"
                variant={viewMode === "full" ? "default" : "ghost"}
                aria-pressed={viewMode === "full"}
                className="h-9 rounded-full text-xs sm:text-sm"
                onClick={() => setViewMode("full")}
              >
                My full CV
              </Button>
              <Button
                type="button"
                variant={viewMode === "employer" ? "default" : "ghost"}
                aria-pressed={viewMode === "employer"}
                className="h-9 rounded-full text-xs sm:text-sm"
                onClick={showEmployerPreview}
              >
                Employer preview
              </Button>
            </div>
            {viewMode === "employer" && (
              <p className="text-xs text-muted-foreground leading-relaxed">
                {employerPreviewCopy(PAYWALL_ENABLED)}
              </p>
            )}
            {viewMode === "employer" && !hasPreviewCopy && (
              <p className="text-xs text-muted-foreground leading-relaxed">
                {preparingPreview
                  ? "Preparing your preview copy…"
                  : previewNeedsReupload
                    ? "We could not make a preview copy from your saved CV, so employers see it only after you apply. Replace the PDF to enable the preview."
                    : previewFailed
                      ? "We could not prepare the preview just now. Switch back to My full CV and try again in a moment."
                      : "Your preview copy is not ready yet."}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {viewMode === "employer" && !hasPreviewCopy ? (
              <Button type="button" className="h-11 w-full" disabled>
                Preview unavailable
              </Button>
            ) : (
              <ResumePdfActions
                key={previewUrl}
                url={previewUrl}
                fileName={profile.resumeName || "Resume.pdf"}
                layout="prominent"
                previewOnly
              />
            )}
            <Button
              type="button"
              variant="secondary"
              className="h-11 w-full"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon className="w-4 h-4 mr-2" />
              {uploading ? "Uploading…" : variant === "upload" ? "Update your CV" : "Replace PDF"}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full text-destructive hover:text-destructive"
                  disabled={busy}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Remove PDF
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove your CV?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes the PDF from your profile. Recruiters will no longer see it until you upload a new one.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={onDelete}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    {deleting ? "Removing…" : "Remove PDF"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border-2 border-dashed border-border bg-muted/20 px-4 py-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">No PDF uploaded yet</p>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
              {cvHelperCopy(hasResume)}
            </p>
          </div>
          <Button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="min-w-[140px]"
          >
            <UploadIcon className="w-4 h-4 mr-2" />
            {uploading ? "Uploading…" : variant === "upload" ? "Upload your CV" : "Upload PDF"}
          </Button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          onFile(e.target.files?.[0] || null);
          e.target.value = "";
        }}
      />
    </>
  );

  if (variant === "profile" || variant === "upload") {
    return (
      <section className="mt-4 bg-background rounded-2xl px-5 py-5 card-shadow">
        <h2 className="font-heading font-extrabold text-foreground text-[15px] flex items-center gap-2 mb-3">
          <FileText className="w-4 h-4 text-primary" />
          {variant === "upload" ? "Your CV" : "Resume (PDF)"}
        </h2>
        <div className="space-y-3">{body}</div>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <Label>Resume (PDF)</Label>
      {body}
    </section>
  );
};

export default JobSeekerResumeSection;
