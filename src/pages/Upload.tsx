import FormSection from "@/components/FormSection";
import Layout from "@/components/Layout";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  MapPin,
  Camera,
  ImagePlus,
  Loader2,
  CheckCircle2,
  Hash,
  Send,
  Briefcase,
  Users,
  Sparkles,
  Building2,
  RotateCcw,
} from "lucide-react";
import { jobTypes, jobTypeLabels } from "@/lib/models";
import type { VideoPost } from "@/lib/models";
import { countries } from "@/lib/locations";
import { useCitiesForCountry } from "@/lib/useCitiesForCountry";
import { jobCategories } from "@/lib/categories";
import {
  CURRENCIES,
  currencyOptionLabel,
  currencySymbolFor,
  normalizeCurrencyCode,
} from "@/lib/currencies";
import CurrencyIcon from "@/components/CurrencyIcon";
import {
  PAY_PERIODS,
  PAY_PERIOD_LABEL,
  formatStructuredPay,
  isPayPeriod,
  parsePayAmount,
  validatePayFields,
} from "@/lib/jobPay";
import SearchableCombobox from "@/components/SearchableCombobox";
import OptionalDatePicker from "@/components/OptionalDatePicker";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createPost, createFeedPost, createWorkplaceVideo, fetchPostById, updatePost, updateFeedPost, parseJobTypesFromDb, type DbPostRow } from "@/lib/posts";
import {
  captionFieldsFromPost,
  editablePostKind,
  editPostHeading,
  openToWorkFieldsFromPost,
} from "@/lib/postEdit";
import { communityPostVisibilityCopy } from "@/lib/communityPostCopy";
import {
  OPEN_TO_WORK_INITIAL,
  type OpenToWorkFields,
} from "@/lib/openToWorkFields";
import { isUploadTabForMode, modeForUploadTab } from "@/lib/uploadTabLinks";
import CommunityPostInfoBanner from "@/components/CommunityPostInfoBanner";
import { toast } from "sonner";
import { useUserMode } from "@/lib/userMode";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import UploadStepIndicator from "@/components/UploadStepIndicator";
import VideoRecorderDialog from "@/components/VideoRecorderDialog";
import { clearStoredDraft, usePostDraft } from "@/lib/postDrafts";
import { getCurrentUserId } from "@/lib/authCache";
import { asVideoFile, checkVideoDuration, VIDEO_DURATION_HINT } from "@/lib/videoUpload";
import { POST_VIDEO_SUCCESS, type UploadProgressReporter } from "@/lib/videoUploadProgress";
import { useVideoUpload } from "@/lib/useVideoUpload";
import { useVideoPreparation } from "@/lib/useVideoPreparation";
import VideoPreparationStatus from "@/components/VideoPreparationStatus";
import VideoUploadProgress from "@/components/VideoUploadProgress";
import { getUploadVideoGuidance, type UploadVideoKind } from "@/lib/uploadVideoGuidance";
import {
  CAMERA_DID_NOT_OPEN_MESSAGE,
  CAMERA_UNSUPPORTED_MESSAGE,
  isRecorderSupported,
  pickRecordRoute,
} from "@/lib/videoCapture";

// ----------------------------- Shared video picker -----------------------------

interface VideoPickerProps {
  file: File | null;
  onChange: (file: File | null) => void;
  existingVideoUrl?: string | null;
  kind: UploadVideoKind;
  /** Locked while an upload is running. */
  disabled?: boolean;
}

const VideoPicker = ({ file, onChange, existingVideoUrl, kind, disabled = false }: VideoPickerProps) => {
  const mobileCaptureRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [replacingExisting, setReplacingExisting] = useState(false);

  // Mobile/tablet → native camera capture; desktop → in-browser webcam recorder.
  const isMobile =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(pointer: coarse)")?.matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ""));

  const pick = async (f: File | null) => {
    if (!f) return;
    // Some pickers hand over an empty MIME type; normalise from the
    // extension so the pipeline sees the real container.
    const file = asVideoFile(f);
    // Duration is probed from metadata up front so an over-long clip
    // is refused now, not after a long upload. Large files are fine:
    // they are compressed before uploading.
    setChecking(true);
    const check = await checkVideoDuration(file);
    setChecking(false);
    if (check.ok === false) {
      toast.error(check.error);
      return;
    }
    onChange(file);
  };

  // Step 2.2: never let Record fail silently. Prefer the in-browser
  // recorder (it explains permission/no-camera errors and offers Upload);
  // the native capture input is only a fallback, and if the OS picker is
  // cancelled or never opens we say so instead of doing nothing.
  const handleRecordClick = () => {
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
      const input = mobileCaptureRef.current;
      if (!input) {
        toast.error(CAMERA_DID_NOT_OPEN_MESSAGE);
        return;
      }
      const onCancel = () => toast.error(CAMERA_DID_NOT_OPEN_MESSAGE);
      input.addEventListener("cancel", onCancel, { once: true });
      input.click();
    } catch (err) {
      console.error("[VideoPicker] record click failed", err);
      toast.error("Could not open the camera. Try Upload Video instead.");
    }
  };

  const handleUploadClick = () => {
    try {
      const input = galleryRef.current;
      if (!input) {
        toast.error("File picker is not ready. Please try again.");
        return;
      }
      input.click();
    } catch (err) {
      console.error("[VideoPicker] upload click failed", err);
      toast.error("Could not open the file picker.");
    }
  };

  const guidance = getUploadVideoGuidance(kind);

  return (
    <FormSection title="Add a video" titleClassName="font-heading font-bold text-base">
      <div className="rounded-xl border border-border/70 bg-muted/40 px-4 py-3">
        <p className="text-sm font-semibold text-foreground">{guidance.title}</p>
        <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground leading-relaxed list-disc pl-4">
          {guidance.tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
        <p className="mt-2.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{VIDEO_DURATION_HINT}</span>. Speak clearly and look at the camera.
        </p>
      </div>
      {file ? (
        <div className="bg-card border border-border/60 rounded-2xl p-4 card-shadow flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-card-foreground truncate">{file.name}</p>
            <p className="text-xs text-muted-foreground">
              {(file.size / (1024 * 1024)).toFixed(1)} MB · saved to draft
            </p>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(null)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            Replace
          </button>
        </div>
      ) : existingVideoUrl && !replacingExisting ? (
        <div className="bg-card border border-border/60 rounded-2xl p-4 card-shadow flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-card-foreground truncate">Existing video</p>
            <p className="text-xs text-muted-foreground">Will be kept unless you replace it</p>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setReplacingExisting(true)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            Replace
          </button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={disabled || checking}
            onClick={handleRecordClick}
            className="flex items-start gap-3 p-4 bg-primary text-primary-foreground rounded-2xl text-left hover:opacity-95 transition-opacity disabled:opacity-60"
          >
            <div className="w-10 h-10 rounded-xl bg-primary-foreground/20 flex items-center justify-center flex-shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <p className="font-semibold text-sm">Record Video</p>
              <p className="text-xs opacity-90 mt-0.5">
                {isMobile ? "Use your phone camera" : "Use your webcam"}
              </p>
            </div>
          </button>
          <button
            type="button"
            disabled={disabled || checking}
            onClick={handleUploadClick}
            className="flex items-start gap-3 p-4 bg-card border-2 border-border/60 rounded-2xl text-left hover:border-foreground/30 transition-colors disabled:opacity-60"
          >
            <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center flex-shrink-0">
              <ImagePlus className="w-5 h-5 text-foreground" />
            </div>
            <div>
              <p className="font-semibold text-sm text-card-foreground">Upload Video</p>
              <p className="text-xs text-muted-foreground mt-0.5">MP4, MOV or WebM.</p>
            </div>
          </button>
        </div>
      )}
      <input
        ref={mobileCaptureRef}
        type="file"
        accept="video/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] || null;
          if (!f) {
            console.info("[VideoPicker] camera capture cancelled");
          }
          pick(f);
          e.target.value = "";
        }}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] || null;
          if (!f) {
            console.info("[VideoPicker] file selection cancelled");
          }
          pick(f);
          e.target.value = "";
        }}
      />
      <VideoRecorderDialog
        open={recorderOpen}
        onOpenChange={setRecorderOpen}
        onRecorded={(f) => pick(f)}
        onUploadInstead={handleUploadClick}
      />
    </FormSection>
  );
};

// ----------------------------- Draft restored banner -----------------------------

const DraftRestoredBanner = ({ onClear }: { onClear: () => void }) => (
  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
    <span className="text-foreground">
      <span className="font-semibold">Draft restored.</span> We saved your last entries.
    </span>
    <button
      type="button"
      onClick={onClear}
      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground font-medium"
    >
      <RotateCcw className="w-3 h-3" /> Start over
    </button>
  </div>
);

// ----------------------------- Open To Work form -----------------------------



const formatSalaryRange = (f: OpenToWorkFields): string => {
  const min = f.salaryMin.trim();
  const max = f.salaryMax.trim();
  if (!min && !max) return "";
  const cur = currencySymbolFor(f.salaryCurrency);
  const periodSuffix =
    f.salaryPeriod === "year" ? "/yr" : f.salaryPeriod === "month" ? "/mo" : "/hr";
  const part = (v: string) => (v ? `${cur}${v}` : "");
  const range = min && max ? `${part(min)} to ${part(max)}` : part(min || max);
  return `${range}${periodSuffix}`;
};

const OpenToWorkForm = ({ editPost }: { editPost?: DbPostRow }) => {
  const navigate = useNavigate();
  const isEditing = !!editPost;
  const { fields, setField, video, setVideo, clear, restoredFromDraft } =
    usePostDraft<OpenToWorkFields>(
      isEditing ? `open_to_work::edit::${editPost.id}` : "open_to_work",
      editPost ? openToWorkFieldsFromPost(editPost) : OPEN_TO_WORK_INITIAL,
    );
  const upload = useVideoUpload<string>();
  const submitting = upload.isRunning;
  // Compression starts at pick time, while the form is filled in.
  const prep = useVideoPreparation(video);

  const cities = useCitiesForCountry(fields.country);

  const performPost = async (reporter: UploadProgressReporter) => {
    if (!video && !editPost?.video_url) return { ok: false as const, error: "Please add a video." };
    const preferredLocation = [fields.city, fields.country].filter(Boolean).join(", ");
    if (editPost) {
      const { error } = await updateFeedPost(editPost.id, {
        kind: "open_to_work",
        caption: fields.caption.trim(),
        hashtags: fields.hashtags.trim(),
        desiredRole: fields.desiredRole.trim(),
        city: fields.city,
        country: fields.country,
        // Keep an originally stored preferred location when the
        // optional city/country fields were never filled in.
        preferredLocation: preferredLocation || editPost.preferred_location || "",
        jobTypes: fields.jobTypes,
        immediateStart: fields.immediate,
        salaryExpectation: formatSalaryRange(fields),
        videoFile: video,
        onUploadProgress: reporter,
        videoPreparation: prep.preparation,
      });
      if (error) return { ok: false as const, error };
      return { ok: true as const, value: editPost.id };
    }
    const { id, error } = await createFeedPost({
      caption: fields.caption.trim(),
      hashtags: fields.hashtags.trim(),
      city: fields.city || undefined,
      country: fields.country || undefined,
      videoFile: video!,
      tag: "job-seeker",
      postKind: "open_to_work",
      desiredRole: fields.desiredRole.trim() || undefined,
      preferredLocation: preferredLocation || undefined,
      jobType: fields.jobTypes.length ? fields.jobTypes : undefined,
      immediateStart: fields.immediate,
      salaryExpectation: formatSalaryRange(fields) || undefined,
      onUploadProgress: reporter,
      videoPreparation: prep.preparation,
    });
    if (error || !id) return { ok: false as const, error: error || "Could not publish post." };
    return { ok: true as const, value: id };
  };
  const performRef = useRef(performPost);
  performRef.current = performPost;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!video && !editPost?.video_url) return toast.error("Please add a video.");
    if (!fields.caption.trim()) return toast.error("Add a short caption.");
    if (prep.status === "error") {
      return toast.error(
        prep.error ?? "This video could not be prepared. Choose another video.",
      );
    }

    await upload.run((reporter) => performRef.current(reporter), {
      onSuccess: () => {
        clear();
        toast.success(video ? POST_VIDEO_SUCCESS : "Changes saved");
        navigate(editPost ? `/post/${editPost.id}` : "/feed", { replace: true });
      },
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 flex items-center gap-2">
        <span className="text-[10px] tracking-wide font-bold bg-emerald-500 text-white px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
          Open to work
        </span>
        <p className="text-xs text-muted-foreground">Tell employers what you're looking for.</p>
      </div>

      {restoredFromDraft && <DraftRestoredBanner onClear={clear} />}

      <VideoPicker file={video} onChange={setVideo} existingVideoUrl={editPost?.video_url} kind="open_to_work" disabled={submitting} />

      <FormSection title="Caption">
        <Textarea
          rows={3}
          value={fields.caption}
          onChange={(e) => setField("caption", e.target.value)}
          placeholder="e.g. Open to cafe and restaurant work in Amsterdam"
        />
      </FormSection>

      <FormSection title="Hashtags" optional optionalLabel="(optional)" icon={<Hash className="w-4 h-4" />}>
        <Input
          value={fields.hashtags}
          onChange={(e) => setField("hashtags", e.target.value)}
          placeholder="barista hospitality amsterdam"
        />
      </FormSection>

      <FormSection
        title="Optional details (recommended)"
        icon={<Sparkles className="w-3.5 h-3.5 text-emerald-500" />}
        titleClassName="text-xs"
        contentClassName="space-y-4"
      >

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1.5">Desired role</label>
          <Input
            value={fields.desiredRole}
            onChange={(e) => setField("desiredRole", e.target.value)}
            placeholder="e.g. Senior Product Designer"
          />
        </div>

        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
            <MapPin className="w-3 h-3" /> Preferred location
          </label>
          <div className="grid grid-cols-2 gap-2">
            <SearchableCombobox
              value={fields.country}
              onChange={(v) => { setField("country", v); setField("city", ""); }}
              options={countries}
              placeholder="Country"
              searchPlaceholder="Search countries…"
              emptyText="No country found."
            />
            <SearchableCombobox
              value={fields.city}
              onChange={(v) => setField("city", v)}
              options={cities}
              placeholder={fields.country ? (cities.length ? "City" : "Type city") : "Pick country"}
              searchPlaceholder="Search cities…"
              emptyText="No city found."
              disabled={!fields.country || cities.length === 0}
            />
          </div>
          {fields.country && cities.length === 0 && (
            <Input
              className="mt-2"
              placeholder="Enter your city"
              value={fields.city}
              onChange={(e) => setField("city", e.target.value)}
            />
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1.5">
            Availability <span className="font-normal text-muted-foreground/70">(select all that apply)</span>
          </label>
          <div className="flex flex-wrap gap-2">
            {jobTypes.map((t) => {
              const active = fields.jobTypes.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() =>
                    setField(
                      "jobTypes",
                      active
                        ? fields.jobTypes.filter((x) => x !== t)
                        : [...fields.jobTypes, t]
                    )
                  }
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-input hover:bg-muted"
                  }`}
                >
                  {jobTypeLabels[t]}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
            <CurrencyIcon currency={fields.salaryCurrency} className="w-3 h-3" /> Salary expectation <span className="font-normal text-muted-foreground/70">(range)</span>
          </label>
          <div className="grid grid-cols-[110px_1fr_1fr_90px] gap-2">
            <select
              value={normalizeCurrencyCode(fields.salaryCurrency)}
              onChange={(e) => setField("salaryCurrency", e.target.value)}
              className="bg-background border border-input rounded-lg px-2 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
              aria-label="Currency"
            >
              {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{currencyOptionLabel(c.code)}</option>)}
            </select>
            <Input
              inputMode="numeric"
              value={fields.salaryMin}
              onChange={(e) => setField("salaryMin", e.target.value)}
              placeholder="Min e.g. 60k"
            />
            <Input
              inputMode="numeric"
              value={fields.salaryMax}
              onChange={(e) => setField("salaryMax", e.target.value)}
              placeholder="Max e.g. 90k"
            />
            <select
              value={fields.salaryPeriod}
              onChange={(e) => setField("salaryPeriod", e.target.value as OpenToWorkFields["salaryPeriod"])}
              className="bg-background border border-input rounded-lg px-2 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
              aria-label="Period"
            >
              <option value="year">/ year</option>
              <option value="month">/ month</option>
              <option value="hour">/ hour</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={fields.immediate}
            onChange={(e) => setField("immediate", e.target.checked)}
            className="w-4 h-4 rounded border-input text-primary focus:ring-ring"
          />
          Available to start immediately
        </label>
      </FormSection>

      {upload.progress.status === "idle" && (
        <VideoPreparationStatus
          status={prep.status}
          error={prep.error}
          fraction={prep.fraction}
        />
      )}

      <VideoUploadProgress
        progress={upload.progress}
        successMessage={POST_VIDEO_SUCCESS}
        onRetry={upload.retry}
        leavePromptOpen={upload.leavePromptOpen}
        onConfirmLeave={upload.confirmLeave}
        onCancelLeave={upload.cancelLeave}
      />

      <button
        type="submit"
        disabled={submitting}
        className="w-full py-3 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:opacity-90 transition-opacity disabled:opacity-60 flex items-center justify-center gap-2"
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        {submitting ? (isEditing ? "Saving..." : "Posting...") : isEditing ? "Save changes" : "Post Open to Work"}
      </button>
    </form>
  );
};

// ----------------------------- Community form -----------------------------

interface CommunityFields {
  caption: string;
  hashtags: string;
}
const COMMUNITY_INITIAL: CommunityFields = { caption: "", hashtags: "" };

const CommunityForm = ({
  tag,
  editPost,
}: {
  tag: "job-seeker" | "hiring";
  editPost?: DbPostRow;
}) => {
  const navigate = useNavigate();
  const isEditing = !!editPost;
  const profileVisibilityNote = communityPostVisibilityCopy(tag === "hiring" ? "hiring" : "job_seeker");
  // Scope draft to tag so seeker/employer drafts don't collide on the same device.
  const { fields, setField, video, setVideo, clear, restoredFromDraft } =
    usePostDraft<CommunityFields>(
      isEditing ? `community::edit::${editPost.id}` : `community::${tag}`,
      editPost ? captionFieldsFromPost(editPost) : COMMUNITY_INITIAL,
    );
  const upload = useVideoUpload<string>();
  const submitting = upload.isRunning;
  // Compression starts at pick time, while the form is filled in.
  const prep = useVideoPreparation(video);

  const performPost = async (reporter: UploadProgressReporter) => {
    if (!video && !editPost?.video_url) return { ok: false as const, error: "Please add a video." };
    if (editPost) {
      const { error } = await updateFeedPost(editPost.id, {
        kind: "community",
        caption: fields.caption.trim(),
        hashtags: fields.hashtags.trim(),
        videoFile: video,
        onUploadProgress: reporter,
        videoPreparation: prep.preparation,
      });
      if (error) return { ok: false as const, error };
      return { ok: true as const, value: editPost.id };
    }
    const { id, error } = await createFeedPost({
      caption: fields.caption.trim(),
      hashtags: fields.hashtags.trim(),
      videoFile: video!,
      tag,
      postKind: "community",
      onUploadProgress: reporter,
      videoPreparation: prep.preparation,
    });
    if (error || !id) return { ok: false as const, error: error || "Could not publish post." };
    return { ok: true as const, value: id };
  };
  const performRef = useRef(performPost);
  performRef.current = performPost;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!video && !editPost?.video_url) return toast.error("Please add a video.");
    if (!fields.caption.trim()) return toast.error("Add a short caption.");
    if (prep.status === "error") {
      return toast.error(
        prep.error ?? "This video could not be prepared. Choose another video.",
      );
    }

    await upload.run((reporter) => performRef.current(reporter), {
      onSuccess: () => {
        clear();
        toast.success(video ? POST_VIDEO_SUCCESS : "Changes saved");
        navigate(editPost ? `/post/${editPost.id}` : "/feed", { replace: true });
      },
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <CommunityPostInfoBanner text={profileVisibilityNote} />

      {restoredFromDraft && <DraftRestoredBanner onClear={clear} />}

      <VideoPicker
        file={video}
        onChange={setVideo}
        existingVideoUrl={editPost?.video_url}
        kind={tag === "hiring" ? "community_employer" : "community_job_seeker"}
        disabled={submitting}
      />

      <FormSection title="Caption">
        <Textarea
          rows={4}
          value={fields.caption}
          onChange={(e) => setField("caption", e.target.value)}
          placeholder="What's on your mind?"
        />
      </FormSection>

      <FormSection title="Hashtags" optional optionalLabel="(optional)" icon={<Hash className="w-4 h-4" />}>
        <Input
          value={fields.hashtags}
          onChange={(e) => setField("hashtags", e.target.value)}
          placeholder="career advice motivation"
        />
      </FormSection>

      {upload.progress.status === "idle" && (
        <VideoPreparationStatus
          status={prep.status}
          error={prep.error}
          fraction={prep.fraction}
        />
      )}

      <VideoUploadProgress
        progress={upload.progress}
        successMessage={POST_VIDEO_SUCCESS}
        onRetry={upload.retry}
        leavePromptOpen={upload.leavePromptOpen}
        onConfirmLeave={upload.confirmLeave}
        onCancelLeave={upload.cancelLeave}
      />

      <button
        type="submit"
        disabled={submitting}
        className="w-full py-3 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:opacity-90 transition-opacity disabled:opacity-60 flex items-center justify-center gap-2"
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        {submitting ? (isEditing ? "Saving..." : "Posting...") : isEditing ? "Save changes" : "Post to Community"}
      </button>
    </form>
  );
};

// ----------------------------- Hiring form -----------------------------

interface HiringFields {
  jobTitle: string;
  description: string;
  category: string;
  otherCategory: string;
  country: string;
  city: string;
  jobTypes: VideoPost["jobType"][];
  /** Legacy free-text salary (older posts); kept when pay fields stay empty. */
  salary: string;
  /** Step 3.4 structured pay. */
  payAmount: string;
  payAmountMax: string;
  payCurrency: string;
  payPeriod: "hour" | "month" | "year";
  workArrangement: "" | "remote" | "hybrid" | "onsite";
  openings: string;
  deadline: string;
  fullAddress: string;
}
const HIRING_INITIAL: HiringFields = {
  jobTitle: "", description: "", category: "", otherCategory: "",
  country: "", city: "", jobTypes: [], salary: "",
  payAmount: "", payAmountMax: "", payCurrency: "EUR", payPeriod: "month",
  workArrangement: "", openings: "",
  deadline: "", fullAddress: "",
};

const HiringForm = ({ editId }: { editId?: string }) => {
  const navigate = useNavigate();
  const isEditing = !!editId;
  const draftId = isEditing ? `hiring::edit::${editId}` : "hiring";
  const { fields, setField, setFields, video, setVideo, clear, restoredFromDraft } =
    usePostDraft<HiringFields>(draftId, HIRING_INITIAL);
  const upload = useVideoUpload<string>();
  const submitting = upload.isRunning;
  // Compression starts at pick time, while the form is filled in.
  const prep = useVideoPreparation(video);
  const [existingVideoUrl, setExistingVideoUrl] = useState<string | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [editLoaded, setEditLoaded] = useState(false);

  // Load existing post data when editing
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    (async () => {
      setLoadingEdit(true);
      const post = await fetchPostById(editId);
      if (cancelled) return;
      setLoadingEdit(false);
      if (!post) {
        toast.error("Job post not found.");
        return;
      }
      setFields({
        jobTitle: post.job_title || "",
        description: post.description || "",
        category: post.category || "",
        otherCategory: "",
        country: post.country || "",
        city: post.city || "",
        jobTypes: parseJobTypesFromDb(post.job_type),
        // With structured pay the text column is derived — don't treat
        // it as legacy text, so clearing the amount clears the pay.
        salary: post.pay_amount != null ? "" : post.salary || "",
        payAmount: post.pay_amount != null ? String(post.pay_amount) : "",
        payAmountMax: post.pay_amount_max != null ? String(post.pay_amount_max) : "",
        payCurrency: normalizeCurrencyCode(post.pay_currency),
        payPeriod: isPayPeriod(post.pay_period) ? post.pay_period : "month",
        workArrangement: (post.work_arrangement as HiringFields["workArrangement"]) || "",
        openings: post.openings ? String(post.openings) : "",
        deadline: post.deadline || "",
        fullAddress: post.full_address || "",
      });
      setExistingVideoUrl(post.video_url || null);
      setEditLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [editId, setFields]);

  const cities = useCitiesForCountry(fields.country);

  const validateForm = (): { ok: true } | { ok: false; error: string } => {
    if (isEditing && !editLoaded)
      return { ok: false, error: "Your job is still loading. Wait a moment, then save." };
    if (!isEditing && !video) return { ok: false, error: "Please add a video." };
    if (!fields.jobTitle.trim()) return { ok: false, error: "Please add a job title." };
    if (!fields.country || !fields.city) return { ok: false, error: "Please add a location." };
    if (!fields.category) return { ok: false, error: "Please pick a category." };
    if (!fields.jobTypes.length) return { ok: false, error: "Please pick at least one job type." };
    // Step 3.4: structured pay is optional but must be valid when given.
    const payCheck = validatePayFields({
      amount: fields.payAmount,
      amountMax: fields.payAmountMax,
      currency: fields.payCurrency,
      period: fields.payPeriod,
    });
    if (payCheck.ok === false) return { ok: false, error: payCheck.error };
    return { ok: true };
  };

  const performSave = async (reporter: UploadProgressReporter) => {
    const validation = validateForm();
    if (validation.ok === false) return { ok: false as const, error: validation.error };
    const payCheck = validatePayFields({
      amount: fields.payAmount,
      amountMax: fields.payAmountMax,
      currency: fields.payCurrency,
      period: fields.payPeriod,
    });
    if (payCheck.ok === false) return { ok: false as const, error: payCheck.error };
    const hasStructuredPay = payCheck.pay.amount != null;
    const baseInput = {
      jobTitle: fields.jobTitle.trim(),
      description: fields.description.trim(),
      category: fields.category === "Other"
        ? fields.otherCategory.trim() || "Other"
        : fields.category,
      jobType: fields.jobTypes,
      // Legacy text stays only when no structured pay replaces it.
      salary: hasStructuredPay ? undefined : fields.salary.trim() || undefined,
      // On edit, always send pay so clearing the amount clears stored pay.
      pay: isEditing || hasStructuredPay ? payCheck.pay : undefined,
      city: fields.city,
      country: fields.country,
      workArrangement: fields.workArrangement || undefined,
      openings: fields.openings ? Math.max(1, parseInt(fields.openings, 10)) : undefined,
      deadline: fields.deadline || undefined,
      fullAddress: fields.fullAddress.trim() || undefined,
    };
    if (isEditing && editId) {
      const { error } = await updatePost(editId, {
        ...baseInput,
        videoFile: video,
        onUploadProgress: reporter,
        videoPreparation: prep.preparation,
      });
      if (error) return { ok: false as const, error };
      return { ok: true as const, value: editId };
    }
    const { id, error } = await createPost({
      tag: "hiring",
      ...baseInput,
      isPublic: true,
      hiddenFromFeed: false,
      addressVisibility: "full" as const,
      videoFile: video!,
      onUploadProgress: reporter,
      videoPreparation: prep.preparation,
    });
    if (error || !id) return { ok: false as const, error: error || "Could not publish post." };
    return { ok: true as const, value: id };
  };
  const performRef = useRef(performSave);
  performRef.current = performSave;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateForm();
    if (validation.ok === false) return toast.error(validation.error);
    if (video && prep.status === "error") {
      return toast.error(
        prep.error ?? "This video could not be prepared. Choose another video.",
      );
    }

    await upload.run((reporter) => performRef.current(reporter), {
      onSuccess: () => {
        clear();
        // Editing must never seed a duplicate create draft: if a
        // stored create draft is this same job, remove it too.
        if (isEditing) {
          try {
            const raw = localStorage.getItem(
              `hr_draft_v1::${getCurrentUserId() ?? "anon"}::hiring`,
            ) || localStorage.getItem("hr_draft_v1::anon::hiring");
            const stored = raw ? JSON.parse(raw) : null;
            if (stored?.jobTitle?.trim() === fields.jobTitle.trim()) {
              clearStoredDraft("hiring");
            }
          } catch { /* best effort */ }
        }
        toast.success(video ? POST_VIDEO_SUCCESS : "Changes saved");
        navigate("/my-jobs");
      },
    });
  };

  if (loadingEdit) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-xl bg-hiring/10 border border-hiring/30 px-4 py-3">
        <p className="text-xs text-muted-foreground">Post a vacancy and reach the right candidates.</p>
      </div>

      {restoredFromDraft && <DraftRestoredBanner onClear={clear} />}

      <VideoPicker file={video} onChange={setVideo} existingVideoUrl={existingVideoUrl} kind="hiring" disabled={submitting} />

      <FormSection title="Job title">
          <Input
            value={fields.jobTitle}
            onChange={(e) => setField("jobTitle", e.target.value)}
            placeholder="e.g. Senior Frontend Developer"
          />
      </FormSection>

      <FormSection
        title="Description"
        optional
        optionalLabel="(optional)"
        description="Your video explains the job. Add text only if you want."
      >
          <Textarea
            value={fields.description}
            onChange={(e) => setField("description", e.target.value)}
            rows={3}
            placeholder="Extra details, perks, or requirements not covered in your video…"
          />
      </FormSection>

      <FormSection title="Location" icon={<MapPin className="w-4 h-4" />}>
          <div className="grid grid-cols-2 gap-2">
            <SearchableCombobox
              value={fields.country}
              onChange={(v) => { setField("country", v); setField("city", ""); }}
              options={countries}
              placeholder="Country"
              searchPlaceholder="Search countries…"
              emptyText="No country found."
            />
            <SearchableCombobox
              value={fields.city}
              onChange={(v) => setField("city", v)}
              options={cities}
              placeholder={fields.country ? (cities.length ? "City" : "Type city") : "Pick country"}
              searchPlaceholder="Search cities…"
              emptyText="No city found."
              disabled={!fields.country || cities.length === 0}
            />
          </div>
          {fields.country && cities.length === 0 && (
            <Input
              className="mt-2"
              placeholder="Enter your city"
              value={fields.city}
              onChange={(e) => setField("city", e.target.value)}
            />
          )}
          <div className="mt-3 space-y-2">
            <label className="block text-xs font-medium text-muted-foreground">
              Full address <span className="text-muted-foreground/70">(optional)</span>
            </label>
            <Input
              placeholder="e.g. Keizersgracht 241, 1016 EA"
              value={fields.fullAddress}
              maxLength={200}
              onChange={(e) => setField("fullAddress", e.target.value)}
            />
          </div>
      </FormSection>

      <FormSection title="Work arrangement">
          <select
            value={fields.workArrangement}
            onChange={(e) => setField("workArrangement", e.target.value as HiringFields["workArrangement"])}
            className="w-full bg-card border border-input rounded-xl px-3 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
          >
            <option value="">Select</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">On site</option>
          </select>
      </FormSection>

      <FormSection title={<>Job type <span className="text-xs text-muted-foreground font-normal">(select all that apply)</span></>}>
          <div className="flex flex-wrap gap-2">
            {jobTypes.map((t) => {
              const active = fields.jobTypes.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() =>
                    setField(
                      "jobTypes",
                      active
                        ? fields.jobTypes.filter((x) => x !== t)
                        : [...fields.jobTypes, t]
                    )
                  }
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-input hover:bg-muted"
                  }`}
                >
                  {jobTypeLabels[t]}
                </button>
              );
            })}
          </div>
      </FormSection>

      <FormSection title="Category">
          <SearchableCombobox
            value={fields.category}
            onChange={(v) => { setField("category", v); if (v !== "Other") setField("otherCategory", ""); }}
            options={jobCategories}
            placeholder="Select"
            searchPlaceholder="Search…"
            emptyText="No category found."
          />
          {fields.category === "Other" && (
            <Input
              className="mt-2"
              placeholder="Specify category"
              value={fields.otherCategory}
              onChange={(e) => setField("otherCategory", e.target.value)}
            />
          )}
      </FormSection>

      <FormSection title="Pay" optional optionalLabel="(optional)" icon={<CurrencyIcon currency={fields.payCurrency} className="w-4 h-4" />}>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input
              inputMode="decimal"
              value={fields.payAmount}
              onChange={(e) => setField("payAmount", e.target.value)}
              placeholder="Amount, e.g. 14.50 or 3000"
              aria-label="Pay amount"
            />
            <select
              value={normalizeCurrencyCode(fields.payCurrency)}
              onChange={(e) => setField("payCurrency", e.target.value)}
              aria-label="Pay currency"
              className="bg-card border border-input rounded-xl px-3 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>{currencyOptionLabel(c.code)}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <Input
              inputMode="decimal"
              value={fields.payAmountMax}
              onChange={(e) => setField("payAmountMax", e.target.value)}
              placeholder="Up to (optional)"
              aria-label="Pay maximum"
            />
            <select
              value={fields.payPeriod}
              onChange={(e) => setField("payPeriod", e.target.value as HiringFields["payPeriod"])}
              aria-label="Pay period"
              className="w-full bg-card border border-input rounded-xl px-3 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
            >
              {PAY_PERIODS.map((p) => (
                <option key={p} value={p}>{PAY_PERIOD_LABEL[p]}</option>
              ))}
            </select>
          </div>
          {fields.payAmount.trim() && (
            <p className="text-xs text-muted-foreground mt-1.5">
              Shown as: {formatStructuredPay({
                amount: parsePayAmount(fields.payAmount) === "invalid" ? null : (parsePayAmount(fields.payAmount) as number | null),
                amountMax: parsePayAmount(fields.payAmountMax) === "invalid" ? null : (parsePayAmount(fields.payAmountMax) as number | null),
                currency: fields.payCurrency,
                period: fields.payPeriod,
              }) || "check the amount"}
            </p>
          )}
          {isEditing && fields.salary.trim() && !fields.payAmount.trim() && (
            <p className="text-xs text-muted-foreground mt-1.5">
              Current pay text: “{fields.salary.trim()}”. Add an amount above to replace it.
            </p>
          )}
      </FormSection>

      <FormSection title="Openings">
          <Input
            type="number"
            min={1}
            value={fields.openings}
            onChange={(e) => setField("openings", e.target.value)}
            placeholder="1"
          />
      </FormSection>

      <FormSection>
        <OptionalDatePicker
          id="job-deadline"
          label="Last day to apply (optional). If empty, the job ends after 30 days."
          value={fields.deadline}
          onChange={(deadline) => setField("deadline", deadline)}
          minToday
        />
      </FormSection>

      {upload.progress.status === "idle" && (
        <VideoPreparationStatus
          status={prep.status}
          error={prep.error}
          fraction={prep.fraction}
        />
      )}

      <VideoUploadProgress
        progress={upload.progress}
        successMessage={video ? POST_VIDEO_SUCCESS : "Changes saved."}
        onRetry={upload.retry}
        leavePromptOpen={upload.leavePromptOpen}
        onConfirmLeave={upload.confirmLeave}
        onCancelLeave={upload.cancelLeave}
      />

      <button
        type="submit"
        disabled={submitting}
        className="w-full py-3 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:opacity-90 transition-opacity disabled:opacity-60 flex items-center justify-center gap-2"
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Briefcase className="w-4 h-4" />}
        {submitting ? (isEditing ? "Saving..." : "Publishing...") : (isEditing ? "Save changes" : "Publish job")}
      </button>
    </form>
  );
};

// ----------------------------- Workplace Video form -----------------------------

interface WorkplaceFields { caption: string; hashtags: string; }
const WORKPLACE_INITIAL: WorkplaceFields = { caption: "", hashtags: "" };

const WorkplaceVideoForm = ({ editPost }: { editPost?: DbPostRow }) => {
  const navigate = useNavigate();
  const isEditing = !!editPost;
  const { fields, setField, video, setVideo, clear, restoredFromDraft } =
    usePostDraft<WorkplaceFields>(
      isEditing ? `workplace::edit::${editPost.id}` : "workplace",
      editPost ? captionFieldsFromPost(editPost) : WORKPLACE_INITIAL,
    );
  const upload = useVideoUpload<string>();
  const submitting = upload.isRunning;
  // Compression starts at pick time, while the form is filled in.
  const prep = useVideoPreparation(video);

  const performPost = async (reporter: UploadProgressReporter) => {
    if (!video && !editPost?.video_url) return { ok: false as const, error: "Please add a video." };
    if (editPost) {
      const { error } = await updateFeedPost(editPost.id, {
        kind: "workplace",
        caption: fields.caption.trim(),
        hashtags: fields.hashtags.trim(),
        videoFile: video,
        onUploadProgress: reporter,
        videoPreparation: prep.preparation,
      });
      if (error) return { ok: false as const, error };
      return { ok: true as const, value: editPost.id };
    }
    const { id, error } = await createWorkplaceVideo({
      caption: fields.caption.trim(),
      hashtags: fields.hashtags.trim(),
      videoFile: video!,
      onUploadProgress: reporter,
      videoPreparation: prep.preparation,
    });
    if (error || !id) return { ok: false as const, error: error || "Could not publish video." };
    return { ok: true as const, value: id };
  };
  const performRef = useRef(performPost);
  performRef.current = performPost;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!video && !editPost?.video_url) return toast.error("Please add a video.");
    if (!fields.caption.trim()) return toast.error("Add a short caption.");
    if (prep.status === "error") {
      return toast.error(
        prep.error ?? "This video could not be prepared. Choose another video.",
      );
    }

    await upload.run((reporter) => performRef.current(reporter), {
      onSuccess: () => {
        clear();
        toast.success(video ? POST_VIDEO_SUCCESS : "Changes saved");
        navigate(editPost ? `/post/${editPost.id}` : "/profile");
      },
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-xl bg-primary/10 border border-primary/30 px-4 py-3 flex items-center gap-2">
        <span className="text-[10px] tracking-wide font-bold bg-primary text-primary-foreground px-2 py-0.5 rounded-full">
          WORKPLACE
        </span>
        <p className="text-xs text-muted-foreground">Show your culture, office, and team to attract the right talent.</p>
      </div>

      {restoredFromDraft && <DraftRestoredBanner onClear={clear} />}

      <VideoPicker file={video} onChange={setVideo} existingVideoUrl={editPost?.video_url} kind="workplace" disabled={submitting} />

      <FormSection title="Caption">
        <Textarea
          rows={3}
          value={fields.caption}
          onChange={(e) => setField("caption", e.target.value)}
          placeholder="e.g. A look inside our design studio in Berlin"
        />
      </FormSection>

      <FormSection title="Hashtags" optional optionalLabel="(optional)" icon={<Hash className="w-4 h-4" />}>
        <Input
          value={fields.hashtags}
          onChange={(e) => setField("hashtags", e.target.value)}
          placeholder="culture team office"
        />
      </FormSection>

      {upload.progress.status === "idle" && (
        <VideoPreparationStatus
          status={prep.status}
          error={prep.error}
          fraction={prep.fraction}
        />
      )}

      <VideoUploadProgress
        progress={upload.progress}
        successMessage={POST_VIDEO_SUCCESS}
        onRetry={upload.retry}
        leavePromptOpen={upload.leavePromptOpen}
        onConfirmLeave={upload.confirmLeave}
        onCancelLeave={upload.cancelLeave}
      />

      <button
        type="submit"
        disabled={submitting}
        className="w-full py-3 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:opacity-90 transition-opacity disabled:opacity-60 flex items-center justify-center gap-2"
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Building2 className="w-4 h-4" />}
        {submitting ? (isEditing ? "Saving..." : "Posting...") : isEditing ? "Save changes" : "Post Workplace Video"}
      </button>
    </form>
  );
};

// ----------------------------- Page -----------------------------

const UploadPage = () => {
  const [searchParams] = useSearchParams();
  const editId = searchParams.get("edit") || undefined;
  const tabParam = searchParams.get("tab") || undefined;
  const { mode, loading: modeLoading, switchMode } = useUserMode();
  // While mode is loading, default to seeker tabs but don't gate the whole
  // page on a spinner — that previously caused the form tree to mount AFTER
  // the user might have already started typing, throwing away their input.
  const isHiring = mode === "hiring";
  const [tab, setTab] = useState<string>(isHiring ? "hiring" : "open_to_work");
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(2);
  const [editPost, setEditPost] = useState<DbPostRow | null>(null);
  const [editLoading, setEditLoading] = useState(!!editId);
  const [editError, setEditError] = useState<string | null>(null);
  const editKind = editPost ? editablePostKind(editPost) : null;
  const editHeading = editKind ? editPostHeading(editKind) : null;

  // An edit link must open the form for the post's real kind.
  // Workplace/community/open-to-work posts used to fall into the
  // job form, which then blocked saving on job-only location.
  useEffect(() => {
    if (!editId) {
      setEditPost(null);
      setEditLoading(false);
      setEditError(null);
      return;
    }
    let cancelled = false;
    setEditLoading(true);
    setEditError(null);
    void fetchPostById(editId).then((post) => {
      if (cancelled) return;
      setEditLoading(false);
      if (!post) {
        setEditError("Post not found. It may have been deleted.");
        return;
      }
      setEditPost(post);
    });
    return () => {
      cancelled = true;
    };
  }, [editId]);

  const handleTabChange = (value: string) => {
    setTab(value);
    setWizardStep(2);
  };

  useEffect(() => {
    if (modeLoading) return;
    if (editId) return;
    if (tabParam && isUploadTabForMode(tabParam, isHiring)) {
      setTab(tabParam);
      return;
    }
    // A link to a tab from the other side (employer onboarding
    // sends ?tab=hiring) switches mode to match instead of
    // silently showing the wrong side's tabs.
    const tabMode = tabParam ? modeForUploadTab(tabParam) : null;
    if (tabParam && tabMode && tabMode !== mode) {
      setTab(tabParam);
      void switchMode(tabMode);
      return;
    }
    setTab(isHiring ? "hiring" : "open_to_work");
  }, [modeLoading, isHiring, editId, tabParam, mode, switchMode]);

  return (
    <Layout>
      <div className="container pt-8 pb-28 lg:pb-8 max-w-2xl">
        <h1 className="text-3xl font-heading font-bold text-foreground">
          {editId ? editHeading?.title ?? "Edit post" : "Create a post"}
        </h1>
        <p className="text-muted-foreground mt-1 mb-6">
          {editId
            ? editHeading?.subtitle ?? "Loading your post..."
            : isHiring
            ? "Post a job, share workplace videos, or connect with the community."
            : "Tell employers you're open to work, or share with the community."}
        </p>

        <UploadStepIndicator currentStep={wizardStep} />

        {editId ? (
          editLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : editError || !editPost || !editKind ? (
            <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
              {editError ?? "Post not found. It may have been deleted."}
            </div>
          ) : editKind === "hiring" ? (
            <HiringForm editId={editId} />
          ) : editKind === "workplace" ? (
            <WorkplaceVideoForm editPost={editPost} />
          ) : editKind === "open_to_work" ? (
            <OpenToWorkForm editPost={editPost} />
          ) : (
            <CommunityForm
              tag={editPost.tag === "hiring" ? "hiring" : "job-seeker"}
              editPost={editPost}
            />
          )
        ) : (
        <Tabs value={tab} onValueChange={handleTabChange} className="w-full">
          <TabsList className={`grid ${isHiring ? "grid-cols-3" : "grid-cols-2"} w-full mb-6 bg-muted p-1 gap-1`}>
            {isHiring ? (
              <>
                <TabsTrigger value="hiring" className="flex items-center gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md data-[state=active]:font-semibold">
                  <Briefcase className="w-3.5 h-3.5" /> Post a job
                </TabsTrigger>
                <TabsTrigger value="workplace" className="flex items-center gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md data-[state=active]:font-semibold">
                  <Building2 className="w-3.5 h-3.5" /> Workplace
                </TabsTrigger>
                <TabsTrigger value="community" className="flex items-center gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md data-[state=active]:font-semibold">
                  <Users className="w-3.5 h-3.5" /> Community Posts
                </TabsTrigger>
              </>
            ) : (
              <>
                <TabsTrigger value="open_to_work" className="flex items-center gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md data-[state=active]:font-semibold">
                  <Sparkles className="w-3.5 h-3.5" /> Open to Work
                </TabsTrigger>
                <TabsTrigger value="community" className="flex items-center gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md data-[state=active]:font-semibold">
                  <Users className="w-3.5 h-3.5" /> Community Posts
                </TabsTrigger>
              </>
            )}
          </TabsList>

          {/*
            forceMount keeps each form's React tree alive when the user switches
            tabs, so typing in Hiring -> peeking at Workplace -> coming back
            preserves state in-memory (the localStorage draft would also restore
            it, but mounting once is faster and avoids any transient flicker).
          */}
          {isHiring ? (
            <>
              <TabsContent value="hiring" forceMount className="mt-0 data-[state=inactive]:hidden">
                <HiringForm editId={editId} />
              </TabsContent>
              <TabsContent value="workplace" forceMount className="mt-0 data-[state=inactive]:hidden">
                <WorkplaceVideoForm />
              </TabsContent>
              <TabsContent value="community" forceMount className="mt-0 data-[state=inactive]:hidden">
                <CommunityForm tag="hiring" />
              </TabsContent>
            </>
          ) : (
            <>
              <TabsContent value="open_to_work" forceMount className="mt-0 data-[state=inactive]:hidden">
                <OpenToWorkForm />
              </TabsContent>
              <TabsContent value="community" forceMount className="mt-0 data-[state=inactive]:hidden">
                <CommunityForm tag="job-seeker" />
              </TabsContent>
            </>
          )}
        </Tabs>
        )}
      </div>
    </Layout>
  );
};

export default UploadPage;
