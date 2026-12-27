import { useEffect, useRef, useState } from "react";
import { awaitCurrentUserId } from "@/lib/authCache";
import { Plus, Trash2, Save, Video, Camera, ImagePlus, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { jobCategories } from "@/lib/categories";
import SearchableCombobox from "@/components/SearchableCombobox";
import type { Experience } from "@/lib/models";
import { useProfileStore } from "@/lib/profileStore";
import { toast } from "sonner";
import { uploadExperienceVideo } from "@/lib/experiences";
import { asVideoFile, checkVideoDuration, isVideoFile, VIDEO_DURATION_HINT } from "@/lib/videoUpload";
import { SAVED_VIDEO_SUCCESS, type UploadProgressReporter } from "@/lib/videoUploadProgress";
import { useVideoUpload } from "@/lib/useVideoUpload";
import { useVideoPreparation } from "@/lib/useVideoPreparation";
import VideoPreparationStatus from "@/components/VideoPreparationStatus";
import VideoUploadProgress from "@/components/VideoUploadProgress";
import MonthYearPicker from "@/components/MonthYearPicker";
import { normalizeYearMonth } from "@/lib/experienceDates";
import SecureVideo from "@/components/SecureVideo";
import VideoRecorderDialog from "@/components/VideoRecorderDialog";
import VideoLanguageGuidance from "@/components/VideoLanguageGuidance";
import { useModalHistory } from "@/lib/useModalHistory";
import {
  CAMERA_DID_NOT_OPEN_MESSAGE,
  CAMERA_UNSUPPORTED_MESSAGE,
  isRecorderSupported,
  pickRecordRoute,
} from "@/lib/videoCapture";

interface Props {
  trigger: React.ReactNode;
  initial?: Experience;
}

const empty = (): Omit<Experience, "id"> => ({
  title: "",
  company: "",
  startDate: "",
  endDate: "",
  isCurrent: false,
  videoUrl: "",
  category: "Engineering",
});

const formFromInitial = (initial?: Experience): Omit<Experience, "id"> =>
  initial
    ? {
        ...initial,
        // Step 3.4: normalise stored dates (full dates, other shapes)
        // to YYYY-MM so the dropdowns show the saved values.
        startDate: normalizeYearMonth(initial.startDate),
        endDate: normalizeYearMonth(initial.endDate ?? ""),
      }
    : empty();

const ExperienceDialog = ({ trigger, initial }: Props) => {
  const addExperience = useProfileStore((s) => s.addExperience);
  const updateExperience = useProfileStore((s) => s.updateExperience);
  const [open, setOpen] = useState(false);
  const upload = useVideoUpload<void>();
  const closeDialog = useModalHistory(open, () => setOpen(false), "experience-dialog");
  const handleOpenChange = (next: boolean) => {
    if (next) {
      setOpen(true);
      return;
    }
    // Closing mid-upload asks first; the upload keeps running.
    if (upload.guardClose(closeDialog)) return;
    closeDialog();
  };
  const [form, setForm] = useState<Omit<Experience, "id">>(() => formFromInitial(initial));
  const [videoFile, setVideoFile] = useState<File | null>(null);
  // Compression starts at pick time, while the form is filled in.
  const prep = useVideoPreparation(videoFile);
  const [localPreview, setLocalPreview] = useState<string>("");

  // Re-seed the form every time the dialog opens, so editing always
  // starts from the saved experience (not a stale previous edit).
  useEffect(() => {
    if (open) {
      setForm(formFromInitial(initial));
      setVideoFile(null);
      setLocalPreview("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const saving = upload.isRunning;
  const [checkingVideo, setCheckingVideo] = useState(false);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const recordRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const isMobile =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(pointer: coarse)")?.matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ""));

  // Step 2.2: Record must never fail silently — recorder first (it explains
  // camera errors), native capture only as a fallback with a message.
  const handleRecord = () => {
    try {
      const route = pickRecordRoute({
        recorderSupported: isRecorderSupported(),
        isMobile,
      });
      if (route === "recorder") {
        setRecorderOpen(true);
        return;
      }
      if (route === "unsupported") {
        toast.error(CAMERA_UNSUPPORTED_MESSAGE);
        return;
      }
      const input = recordRef.current;
      if (!input) {
        toast.error(CAMERA_DID_NOT_OPEN_MESSAGE);
        return;
      }
      input.addEventListener(
        "cancel",
        () => toast.error(CAMERA_DID_NOT_OPEN_MESSAGE),
        { once: true }
      );
      input.click();
    } catch {
      toast.error("Could not open the camera. Use Upload from Gallery instead.");
    }
  };

  const onVideo = async (f: File | null) => {
    if (!f) return;
    // Accept by extension too: some pickers report an empty type.
    if (!isVideoFile(f)) return toast.error("Please choose a video file");
    const file = asVideoFile(f);
    // Duration is probed up front; large files are compressed at save.
    setCheckingVideo(true);
    const check = await checkVideoDuration(file);
    setCheckingVideo(false);
    if (check.ok === false) return toast.error(check.error);
    setVideoFile(file);
    const preview = URL.createObjectURL(file);
    setLocalPreview(preview);
    // Mark videoUrl non-empty so the preview UI shows; real URL is set on save
    setForm((p) => ({ ...p, videoUrl: preview }));
  };

  const validateForm = (): { ok: true } | { ok: false; error: string } => {
    if (!form.title.trim() || !form.company.trim() || !form.startDate.trim()) {
      return { ok: false, error: "Title, company and start date are required" };
    }
    if (!form.isCurrent && !form.endDate.trim()) {
      return { ok: false, error: "Add an end date or mark as current" };
    }
    if (
      !form.isCurrent &&
      form.startDate &&
      form.endDate &&
      form.endDate < form.startDate
    ) {
      return { ok: false, error: "End date must be after start date" };
    }
    return { ok: true };
  };

  const performSave = async (reporter: UploadProgressReporter) => {
    const validation = validateForm();
    if (validation.ok === false) return { ok: false as const, error: validation.error };

    let videoUrl = form.videoUrl;
    // If a new file was picked, upload it to storage
    if (videoFile) {
      const userId = await awaitCurrentUserId();
      if (!userId) {
        return { ok: false as const, error: "Please sign in to add experiences" };
      }
      const uploaded = await uploadExperienceVideo(videoFile, userId, reporter, prep.preparation);
      if (uploaded.error || !uploaded.url) {
        return { ok: false as const, error: uploaded.error || "Video upload failed" };
      }
      videoUrl = uploaded.url;
    } else if (videoUrl.startsWith("blob:") || videoUrl.startsWith("data:")) {
      // Avoid persisting non-URL values that won't be playable for others
      videoUrl = "";
    }

    reporter.setStage("finishing");
    const payload: Omit<Experience, "id"> = {
      ...form,
      endDate: form.isCurrent ? null : form.endDate,
      videoUrl,
    };

    if (initial) {
      const { error } = await updateExperience(initial.id, payload);
      if (error) return { ok: false as const, error };
    } else {
      const { error } = await addExperience(payload);
      if (error) return { ok: false as const, error };
    }
    reporter.completeStage();
    return { ok: true as const, value: undefined };
  };
  const performRef = useRef(performSave);
  performRef.current = performSave;

  const handleSave = async () => {
    const validation = validateForm();
    if (validation.ok === false) return toast.error(validation.error);
    if (videoFile && prep.status === "error") {
      return toast.error(
        prep.error ?? "This video could not be prepared. Choose another video.",
      );
    }
    const hadVideo = !!videoFile;
    await upload.run((reporter) => performRef.current(reporter), {
      onSuccess: () => {
        toast.success(
          hadVideo ? SAVED_VIDEO_SUCCESS : initial ? "Experience updated" : "Experience added",
        );
        if (!initial) {
          setForm(empty());
          setVideoFile(null);
          if (localPreview) URL.revokeObjectURL(localPreview);
          setLocalPreview("");
        }
        setOpen(false);
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit experience" : "Add experience"}</DialogTitle>
          <DialogDescription>Showcase a role with a short video.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="bg-muted/40 border border-border/60 rounded-xl p-4">
            <p className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
              <Video className="w-3.5 h-3.5 text-primary" /> What to include in your video
            </p>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {[
                "Your role and company",
                "What you do day to day, or what you did if it's a past job",
                "Key achievements",
                "Tools or skills you use (or used)",
              ].map((g) => (
                <li key={g} className="flex items-start gap-2">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-muted-foreground flex-shrink-0" />
                  <span>{g}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground mt-2 italic">
              No need to be perfect. Just be clear and honest. {VIDEO_DURATION_HINT}.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Job title</Label>
            <Input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} placeholder="e.g. Barista" />
          </div>
          <div className="space-y-2">
            <Label>Company</Label>
            <Input value={form.company} onChange={(e) => setForm((p) => ({ ...p, company: e.target.value }))} placeholder="e.g. Cafe Amsterdam" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MonthYearPicker
              id="experience-start-date"
              label="Start date"
              value={form.startDate}
              onChange={(startDate) => setForm((p) => ({ ...p, startDate }))}
            />
            <MonthYearPicker
              id="experience-end-date"
              label="End date"
              value={form.endDate ?? ""}
              onChange={(endDate) => setForm((p) => ({ ...p, endDate }))}
              disabled={form.isCurrent}
              min={form.startDate || undefined}
            />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              className="rounded border-border"
              checked={form.isCurrent}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  isCurrent: e.target.checked,
                  endDate: e.target.checked ? "" : p.endDate,
                }))
              }
            />
            I currently work here
          </label>
          <div className="space-y-2">
            <Label>Category</Label>
            <SearchableCombobox
              value={form.category}
              onChange={(v) => setForm((p) => ({ ...p, category: v }))}
              options={jobCategories}
              placeholder="Select category"
              searchPlaceholder="Search categories…"
              emptyText="No category found."
            />
          </div>
          <div className="space-y-2">
            <Label>Video</Label>
            <VideoLanguageGuidance />
            {form.videoUrl ? (
              <div className="space-y-2">
                <SecureVideo src={form.videoUrl} streamDirectly controls playsInline preload="metadata" className="w-full rounded-lg aspect-video bg-muted" />
                <div className="flex gap-2">
                  <label className={`flex-1 ${saving ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
                    <input type="file" accept="video/*" className="hidden" disabled={saving} onChange={(e) => onVideo(e.target.files?.[0] || null)} />
                    <span className="flex items-center justify-center gap-2 w-full px-4 py-2 rounded-lg bg-muted hover:bg-muted/70 text-sm font-medium">
                      <Video className="w-4 h-4" /> Replace
                    </span>
                  </label>
                  <Button type="button" variant="outline" disabled={saving} onClick={() => {
                    setForm((p) => ({ ...p, videoUrl: "" }));
                    setVideoFile(null);
                    if (localPreview) URL.revokeObjectURL(localPreview);
                    setLocalPreview("");
                  }}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={saving || checkingVideo}
                    onClick={handleRecord}
                    className="flex items-start gap-3 p-4 bg-primary text-primary-foreground rounded-2xl text-left hover:opacity-95 transition-opacity disabled:opacity-60"
                  >
                    <div className="w-10 h-10 rounded-xl bg-primary-foreground/20 flex items-center justify-center flex-shrink-0">
                      <Camera className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-semibold text-sm">Record Experience Video</p>
                      <p className="text-xs opacity-90 mt-0.5">Explain your role, responsibilities, and achievements</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={saving || checkingVideo}
                    onClick={() => galleryRef.current?.click()}
                    className="flex items-start gap-3 p-4 bg-card border-2 border-border/60 rounded-2xl text-left hover:border-foreground/30 transition-colors disabled:opacity-60"
                  >
                    <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center flex-shrink-0">
                      <ImagePlus className="w-5 h-5 text-foreground" />
                    </div>
                    <div>
                      <p className="font-semibold text-sm text-card-foreground">Upload from Gallery</p>
                      <p className="text-xs text-muted-foreground mt-0.5">MP4, MOV or WebM.</p>
                    </div>
                  </button>
                </div>
                <input
                  ref={recordRef}
                  type="file"
                  accept="video/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => onVideo(e.target.files?.[0] || null)}
                />
                <input
                  ref={galleryRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,video/*"
                  className="hidden"
                  onChange={(e) => onVideo(e.target.files?.[0] || null)}
                />
              </div>
            )}
          </div>
        </div>

        {upload.progress.status === "idle" && (
          <VideoPreparationStatus
            status={prep.status}
            error={prep.error}
            fraction={prep.fraction}
          />
        )}

        <VideoUploadProgress
          progress={upload.progress}
          successMessage={SAVED_VIDEO_SUCCESS}
          onRetry={upload.retry}
          leavePromptOpen={upload.leavePromptOpen}
          onConfirmLeave={upload.confirmLeave}
          onCancelLeave={upload.cancelLeave}
        />

        <DialogFooter>
          <Button onClick={handleSave} className="w-full" disabled={saving || checkingVideo}>
            <Save className="w-4 h-4 mr-2" /> {saving ? "Saving…" : initial ? "Save changes" : "Add experience"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <VideoRecorderDialog
        open={recorderOpen}
        onOpenChange={setRecorderOpen}
        onRecorded={(f) => onVideo(f)}
        onUploadInstead={() => galleryRef.current?.click()}
      />
    </Dialog>
  );
};

export default ExperienceDialog;

export const AddExperienceButton = () => (
  <ExperienceDialog
    trigger={
      <Button size="sm" variant="outline">
        <Plus className="w-4 h-4 mr-1" /> Add experience
      </Button>
    }
  />
);
