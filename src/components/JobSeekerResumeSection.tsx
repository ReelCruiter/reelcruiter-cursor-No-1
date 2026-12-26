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
import { Label } from "@/components/ui/label";
import FormSection from "@/components/FormSection";
import {
  cvHelperCopy,
  cvIntroCopy,
  cvPreviewButtonLabel,
  fullCvPreviewCopy,
  publicCvPreviewCopy,
} from "@/lib/resumeCopy";
import { PAYWALL_ENABLED } from "@/lib/entitlements";

interface JobSeekerResumeSectionProps {
  variant: "profile" | "edit";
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
  // Candidates always see their own full CV by default. The public
  // view shows the blurred copy other signed-in people see
  // (Muhammad, 2026-12-21).
  const [viewMode, setViewMode] = useState<"full" | "public">("full");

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
      toast.success("Public preview ready. Your phone and email stay hidden.");
    }
  };

  useEffect(() => {
    if (!hasResume || hasPreviewCopy || isPublishing) return;
    void preparePreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasResume, hasPreviewCopy, isPublishing]);

  const showPublicPreview = () => {
    setViewMode("public");
    // Build the preview copy on demand if it does not exist yet.
    if (!hasPreviewCopy && !isPublishing && !preparingPreview) {
      void preparePreview();
    }
  };

  const publicPreviewReady = viewMode === "public" && hasPreviewCopy;
  const previewUrl = publicPreviewReady ? profile.resumeBlurredUrl : profile.resumeUrl;

  const onFile = async (f: File | null) => {
    if (!f) return;
    const isPdf = /\.(pdf|docx|txt|html?|jpe?g|png)$/i.test(f.name) || f.type === "application/pdf" || f.type.startsWith("image/");
    if (!isPdf) {
      toast.error("Choose a PDF, Word, text or photo CV.");
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      toast.error("Your CV must be smaller than 10 MB.");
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

  const introCopy = cvIntroCopy(PAYWALL_ENABLED);

  const body = (
    <>
      <p className="text-xs text-muted-foreground leading-relaxed">{introCopy}</p>

      {viewMode === "full" && preparingPreview && (
        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
          Preparing your public preview…
        </p>
      )}
      {viewMode === "full" && previewNeedsReupload && (
        <p className="text-xs text-muted-foreground leading-relaxed">
          We could not make a public preview from your saved CV. Replace the PDF to enable the preview.
        </p>
      )}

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
                    On your profile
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
                variant={viewMode === "public" ? "default" : "ghost"}
                aria-pressed={viewMode === "public"}
                className="h-9 rounded-full text-xs sm:text-sm"
                onClick={showPublicPreview}
              >
                Public view
              </Button>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {viewMode === "public"
                ? publicCvPreviewCopy(PAYWALL_ENABLED)
                : fullCvPreviewCopy(PAYWALL_ENABLED)}
            </p>
            {viewMode === "public" && !hasPreviewCopy && (
              <p className="text-xs text-muted-foreground leading-relaxed">
                {preparingPreview
                  ? "Preparing your public preview…"
                  : previewNeedsReupload
                    ? "We could not make a public preview from your saved CV. Replace the PDF to enable the preview."
                    : previewFailed
                      ? "We could not prepare the public preview just now. Switch back to My full CV and try again in a moment."
                      : /\.(jpe?g|png)$/i.test(profile.resumeName)
                        ? "Photo CVs have no public preview yet, so others cannot see this CV. Only an employer you apply to sees your full CV with contact details. You can download or remove it below."
                        : "Your public preview is not ready yet."}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 [&>*]:min-w-0">
            {viewMode === "public" && !hasPreviewCopy ? (
              <Button type="button" className="min-h-11 h-auto py-2 px-3 w-full min-w-0 whitespace-normal leading-tight" disabled>
                <span className="min-w-0">Preview unavailable</span>
              </Button>
            ) : (
              <ResumePdfActions
                key={previewUrl}
                url={previewUrl}
                fileName={profile.resumeName || "Resume.pdf"}
                layout="prominent"
                previewOnly={viewMode === "public"}
                previewLabel={cvPreviewButtonLabel(viewMode)}
              />
            )}
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 h-auto py-2 px-3 w-full min-w-0 whitespace-normal leading-tight"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon className="w-4 h-4 shrink-0" />
              <span className="min-w-0">{uploading ? "Uploading…" : "Replace CV"}</span>
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 h-auto py-2 px-3 w-full min-w-0 whitespace-normal leading-tight text-destructive hover:text-destructive"
                  disabled={busy}
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span className="min-w-0">Remove CV</span>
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
                    {deleting ? "Removing…" : "Remove CV"}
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
            {uploading ? "Uploading…" : "Upload CV"}
          </Button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf,.docx,.odt,.rtf,.txt,.html,.htm,image/jpeg,image/png,.jpg,.jpeg,.png"
        className="hidden"
        onChange={(e) => {
          onFile(e.target.files?.[0] || null);
          e.target.value = "";
        }}
      />
    </>
  );

  if (variant === "profile") {
    return (
      <section className="mt-4 bg-background rounded-2xl px-5 py-5 card-shadow">
        <h2 className="font-heading font-extrabold text-foreground text-[15px] flex items-center gap-2 mb-3">
          <FileText className="w-4 h-4 text-primary" />
          Your CV
        </h2>
        <div className="space-y-3">{body}</div>
      </section>
    );
  }

  return <FormSection title="Your CV">{body}</FormSection>;
};

export default JobSeekerResumeSection;
