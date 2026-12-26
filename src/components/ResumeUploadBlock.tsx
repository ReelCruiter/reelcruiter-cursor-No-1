import { useRef, useState } from "react";
import { FileText, Upload as UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  uploadResumeFile,
  type UploadResumeOutcome,
} from "@/lib/uploadResumeFile";
import { useProfileStore } from "@/lib/profileStore";
import { cvHelperCopy } from "@/lib/resumeCopy";
import { RESUME_ACCEPT, resumeFileError } from "@/lib/resumeFormats";

interface ResumeUploadBlockProps {
  compact?: boolean;
  onUploaded?: (outcome: UploadResumeOutcome) => void;
  onUploadStart?: () => void;
  showToasts?: boolean;
}

const ResumeUploadBlock = ({
  compact = false,
  onUploaded,
  onUploadStart,
  showToasts = true,
}: ResumeUploadBlockProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const hasResume = useProfileStore((s) => Boolean(s.profile.resumeUrl));

  const onFile = async (f: File | null) => {
    if (!f) return;
    const fileError = resumeFileError(f);
    if (fileError) {
      toast.error(fileError);
      return;
    }

    onUploadStart?.();
    setUploading(true);
    try {
      const outcome = await uploadResumeFile(f, { showToasts });
      onUploaded?.(outcome);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      {!compact && (
        <p className="text-xs text-muted-foreground">{cvHelperCopy(hasResume)}</p>
      )}

      <Button
        type="button"
        variant="secondary"
        className="w-full"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          "Uploading CV…"
        ) : (
          <>
            <UploadIcon className="w-4 h-4 mr-2" />
            {compact ? "Choose CV" : "Upload CV"}
          </>
        )}
      </Button>

      <input
        ref={inputRef}
        type="file"
        accept={RESUME_ACCEPT}
        className="hidden"
        onChange={(e) => {
          onFile(e.target.files?.[0] || null);
          e.target.value = "";
        }}
      />

      {!compact && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <FileText className="w-4 h-4 shrink-0" />
          <span>PDF, Word, text or photo CV. We fill your profile from it.</span>
        </div>
      )}
    </div>
  );
};

export default ResumeUploadBlock;
