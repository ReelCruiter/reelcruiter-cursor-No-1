import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmActionDialog from "@/components/ConfirmActionDialog";
import {
  UPLOAD_LEAVE_CONFIRM,
  uploadStageHeading,
  uploadStageLine,
  type UploadProgressState,
} from "@/lib/videoUploadProgress";

interface Props {
  progress: UploadProgressState;
  /** Shown in the success state, e.g. "Your video is live." */
  successMessage: string;
  onRetry: () => void;
  leavePromptOpen: boolean;
  onConfirmLeave: () => void;
  onCancelLeave: () => void;
}

/**
 * Staged upload progress card: stage label, percentage bar, and a
 * reassurance line while work runs; a plain error with Retry on
 * failure; a short success state when done. Also renders the
 * leave-confirm dialog driven by useVideoUpload's guard.
 */
const VideoUploadProgress = ({
  progress,
  successMessage,
  onRetry,
  leavePromptOpen,
  onConfirmLeave,
  onCancelLeave,
}: Props) => {
  const percent = Math.round(progress.percent);

  return (
    <>
      {progress.status === "running" && (
        <div
          className="rounded-2xl border border-border/60 bg-card p-4 card-shadow space-y-2.5"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-card-foreground flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-primary" aria-hidden />
              {uploadStageHeading(progress.stage)}
            </p>
            <span className="text-sm font-semibold text-card-foreground tabular-nums">
              {percent}%
            </span>
          </div>
          <div
            className="h-2 rounded-full bg-muted overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={uploadStageHeading(progress.stage)}
          >
            <div
              className="h-full bg-primary rounded-full transition-[width] duration-300 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {uploadStageLine(progress.stage, progress.sizeInfo)}
          </p>
        </div>
      )}

      {progress.status === "error" && (
        <div
          className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 space-y-3"
          role="alert"
        >
          <p className="text-sm text-foreground flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" aria-hidden />
            <span>{progress.error || "Something went wrong. Please try again."}</span>
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Retry
          </Button>
        </div>
      )}

      {progress.status === "done" && (
        <div
          className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4"
          role="status"
        >
          <p className="text-sm font-semibold text-foreground flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden />
            {successMessage}
          </p>
        </div>
      )}

      <ConfirmActionDialog
        open={leavePromptOpen}
        onOpenChange={(open) => {
          if (!open) onCancelLeave();
        }}
        copy={{
          title: "Leave this screen?",
          description: UPLOAD_LEAVE_CONFIRM,
          confirmLabel: "Leave",
          cancelLabel: "Stay",
          destructive: true,
        }}
        onConfirm={onConfirmLeave}
      />
    </>
  );
};

export default VideoUploadProgress;
