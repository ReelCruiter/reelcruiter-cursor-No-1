import { useEffect, useState } from "react";
import { Download, Eye, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ResumePdfViewer from "@/components/ResumePdfViewer";
import { downloadResumePdf, loadResumeImagePreviewSrc } from "@/lib/resumePreview";
import { resumePreviewKind } from "@/lib/resumeFileMeta";
import { loadResumeText } from "@/lib/resumeContact";
import { usePreviewViewportLock } from "@/lib/usePreviewViewportLock";
import { toast } from "sonner";

interface ResumePdfActionsProps {
  url: string;
  fileName?: string;
  size?: "sm" | "default";
  layout?: "inline" | "prominent";
  /** Hide download; preview button and dialog only */
  previewOnly?: boolean;
  /** Optional preview button label for views with more than one CV copy */
  previewLabel?: string;
}

const ResumePdfActions = ({
  url,
  fileName = "Resume.pdf",
  size = "default",
  layout = "inline",
  previewOnly = false,
  previewLabel,
}: ResumePdfActionsProps) => {
  const [previewOpen, setPreviewOpen] = useState(false);
  const kind = resumePreviewKind(fileName, url);
  const [imageSrc, setImageSrc] = useState("");
  const [imageError, setImageError] = useState(false);
  const [textPreview, setTextPreview] = useState("");
  const [textError, setTextError] = useState(false);
  useEffect(() => {
    if (!previewOpen || kind !== "image") return;
    let live = true;
    setImageError(false);
    loadResumeImagePreviewSrc(url)
      .then((src) => { if (live) setImageSrc(src); })
      .catch(() => { if (live) setImageError(true); });
    return () => { live = false; };
  }, [previewOpen, kind, url]);

  // DOCX/TXT/HTML originals: pdf.js cannot parse them, so the
  // preview renders the extracted text instead (audit
  // 2026-12-25). The blurred public copy is a generated PDF
  // and never reaches this branch.
  useEffect(() => {
    if (!previewOpen || kind !== "text") return;
    let live = true;
    setTextError(false);
    setTextPreview("");
    loadResumeText(url, fileName)
      .then((text) => { if (live) setTextPreview(text); })
      .catch(() => { if (live) setTextError(true); });
    return () => { live = false; };
  }, [previewOpen, kind, url, fileName]);

  usePreviewViewportLock(previewOpen);

  const download = async () => {
    try {
      if (url.startsWith("data:")) {
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
        return;
      }
      await downloadResumePdf(url, fileName);
    } catch {
      // Step 1.2: no fallback to opening the stored URL directly — CVs are
      // served only via short-lived signed URLs after the access check.
      toast.error("Could not download this CV right now.");
    }
  };

  const btnSize = layout === "prominent" ? "default" : size === "sm" ? "sm" : "default";
  const prominent = layout === "prominent";

  return (
    <>
      <div
        className={
          prominent
            ? "flex flex-col sm:flex-row gap-2.5 sm:gap-3 min-w-0 w-full"
            : "flex flex-wrap items-center gap-2"
        }
      >
        <Button
          type="button"
          variant={prominent ? "default" : "secondary"}
          size={btnSize}
          onClick={() => setPreviewOpen(true)}
          className={prominent ? "w-full sm:flex-1 min-w-0 min-h-11 h-auto py-2 px-3 whitespace-normal leading-tight font-semibold shadow-md shadow-primary/20" : undefined}
        >
          <Eye className="w-4 h-4 shrink-0" />
          <span className="min-w-0">{previewLabel ?? (prominent ? (previewOnly ? "Preview your CV" : "Preview CV now") : "Preview")}</span>
        </Button>
        {!previewOnly && (
          <Button
            type="button"
            variant={prominent ? "secondary" : "default"}
            size={btnSize}
            onClick={download}
            className={prominent ? "w-full sm:w-auto min-w-0 min-h-11 h-auto py-2 px-3 whitespace-normal leading-tight" : undefined}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span className="min-w-0">Download</span>
          </Button>
        )}
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="!flex max-w-4xl w-[100vw] sm:w-[min(56rem,95vw)] h-[100dvh] sm:h-[min(90vh,52rem)] max-h-[100dvh] flex-col p-0 gap-0 rounded-none sm:rounded-lg touch-manipulation overflow-hidden">
          <DialogHeader className="px-4 sm:px-6 py-3 sm:py-4 border-b shrink-0 bg-background">
            <DialogTitle className="flex items-center gap-2 text-base pr-8">
              <FileText className="w-4 h-4 shrink-0" />
              <span className="truncate">{fileName}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-muted/30">
            {previewOpen && kind === "image" ? (
              imageError ? (
                <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground min-h-[40vh]">
                  Could not load preview. Try downloading the CV instead.
                </div>
              ) : imageSrc ? (
                <div className="flex-1 min-h-0 overflow-auto bg-muted/40 p-4">
                  <img src={imageSrc} alt={fileName} className="mx-auto max-w-full h-auto bg-white shadow-md" />
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground min-h-[40vh]">Loading preview…</div>
              )
            ) : previewOpen && kind === "text" ? (
              textError ? (
                <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground min-h-[40vh]">
                  Could not load preview. Try downloading the CV instead.
                </div>
              ) : textPreview ? (
                <div className="flex-1 min-h-0 overflow-auto bg-muted/40 p-4">
                  <pre className="mx-auto max-w-3xl whitespace-pre-wrap break-words bg-white text-neutral-900 shadow-md p-6 sm:p-10 font-sans text-sm leading-relaxed">
                    {textPreview}
                  </pre>
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground min-h-[40vh]">Loading preview…</div>
              )
            ) : previewOpen ? <ResumePdfViewer url={url} fileName={fileName} /> : null}
          </div>
          <div className="px-4 sm:px-6 py-3 border-t flex justify-end gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button variant="secondary" onClick={() => setPreviewOpen(false)}>
              Close
            </Button>
            {!previewOnly && (
              <Button onClick={download}>
                <Download className="w-4 h-4 mr-2" />
                Download
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ResumePdfActions;
