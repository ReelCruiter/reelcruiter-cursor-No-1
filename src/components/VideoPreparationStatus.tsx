import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import {
  VIDEO_PREPARING_MESSAGE,
  VIDEO_READY_MESSAGE,
  type VideoPreparationStatus,
} from "@/lib/videoPreparation";

interface VideoPreparationStatusProps {
  status: VideoPreparationStatus;
  error?: string | null;
  fraction?: number | null;
}

/**
 * Background-preparation status shown directly above the Save/Post
 * button, in the same spot the upload progress timeline occupies
 * after Save. Preparation progress lives there from the moment the
 * video is chosen, then hands over to the upload progress on Save.
 * Preparation errors surface here immediately, before Save.
 */
const VideoPreparationStatus = ({
  status,
  error,
  fraction,
}: VideoPreparationStatusProps) => {
  if (status === "idle") return null;

  if (status === "error") {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3"
      >
        <p className="flex items-start gap-1.5 text-xs font-medium text-destructive">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {error ??
              "This video could not be prepared. Choose another video."}
          </span>
        </p>
      </div>
    );
  }

  if (status === "ready") {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
        <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-600">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {VIDEO_READY_MESSAGE}
        </p>
      </div>
    );
  }

  const percent =
    fraction !== null && fraction !== undefined && fraction > 0
      ? Math.min(99, Math.round(fraction * 100))
      : null;
  return (
    <div className="rounded-xl border border-border/60 bg-card px-4 py-3 card-shadow">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        {VIDEO_PREPARING_MESSAGE}
        {percent !== null ? ` ${percent}%` : ""}
      </p>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-label={VIDEO_PREPARING_MESSAGE}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${percent ?? 8}%` }}
        />
      </div>
    </div>
  );
};

export default VideoPreparationStatus;
