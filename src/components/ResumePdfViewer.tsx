import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPdfJs } from "@/lib/pdfJsLoader";
import { fetchResumePdfBytes } from "@/lib/resumePreview";

type ResumePdfViewerProps = {
  url: string;
  fileName: string;
};

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 10) / 10));
}

function PreviewError() {
  return (
    <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground min-h-[40vh]">
      Could not load preview. Try downloading the CV instead.
    </div>
  );
}

function PreviewLoading() {
  return (
    <div className="flex flex-1 items-center justify-center bg-muted/40 min-h-[40vh]">
      <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" aria-label="Loading preview" />
    </div>
  );
}

/**
 * PDF preview with +/− zoom and free scroll in every direction when zoomed in.
 * Pinch-to-zoom on touch devices updates the same zoom level.
 */
const ResumePdfViewer = ({ url, fileName }: ResumePdfViewerProps) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);

  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoomState] = useState(1);
  const [contentSize, setContentSize] = useState({ width: 0, height: 0 });

  const setZoom = useCallback((next: number | ((z: number) => number)) => {
    setZoomState((prev) => {
      const raw = typeof next === "function" ? next(prev) : next;
      const value = clampZoom(raw);
      zoomRef.current = value;
      return value;
    });
  }, []);

  useEffect(() => {
    const pagesEl = pagesRef.current;
    if (!pagesEl) return;

    let cancelled = false;

    const render = async () => {
      pagesEl.replaceChildren();
      setStatus("loading");
      setPageCount(0);
      setContentSize({ width: 0, height: 0 });
      setZoom(1);

      try {
        const viewportEl = viewportRef.current;
        const [pdfjs, data] = await Promise.all([getPdfJs(), fetchResumePdfBytes(url)]);
        if (cancelled) return;

        const pdf = await pdfjs.getDocument({ data, verbosity: 0 }).promise;
        if (cancelled) return;

        const containerWidth = Math.max(280, (viewportEl?.clientWidth || 320) - 32);
        const pixelRatio = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);

        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
          if (cancelled) return;

          const page = await pdf.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const displayScale = containerWidth / baseViewport.width;
          const renderScale = displayScale * pixelRatio;
          const viewport = page.getViewport({ scale: renderScale });

          const cssWidth = Math.floor(viewport.width / pixelRatio);
          const cssHeight = Math.floor(viewport.height / pixelRatio);

          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${cssWidth}px`;
          canvas.style.height = `${cssHeight}px`;
          canvas.className = "block bg-white shadow-md ring-1 ring-black/5";
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", `${fileName} — page ${pageNum} of ${pdf.numPages}`);

          const ctx = canvas.getContext("2d", { alpha: false });
          if (!ctx) continue;

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";

          await page.render({ canvasContext: ctx, viewport, canvas, intent: "display" }).promise;
          if (cancelled) return;

          const wrapper = document.createElement("div");
          wrapper.className = "mx-auto";
          wrapper.style.width = `${cssWidth}px`;
          wrapper.appendChild(canvas);
          pagesEl.appendChild(wrapper);

          if (pageNum < pdf.numPages) {
            const spacer = document.createElement("div");
            spacer.className = "h-5";
            pagesEl.appendChild(spacer);
          }
        }

        if (!cancelled) {
          setPageCount(pdf.numPages);
          setStatus("ready");
          requestAnimationFrame(() => {
            if (pagesEl) {
              setContentSize({
                width: pagesEl.offsetWidth,
                height: pagesEl.offsetHeight,
              });
            }
          });
        }
      } catch {
        if (!cancelled) {
          pagesEl.replaceChildren();
          setStatus("error");
        }
      }
    };

    void render();

    return () => {
      cancelled = true;
      pagesEl.replaceChildren();
    };
  }, [url, fileName, setZoom]);

  // Pinch-to-zoom (updates zoom level; pan is handled by native scroll).
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || status !== "ready") return;

    let pinching = false;
    let startDist = 0;
    let startZoom = 1;
    let lastTap = 0;

    const touchDistance = (touches: TouchList) => {
      if (touches.length < 2) return 0;
      const dx = touches[0].clientX - touches[1].clientX;
      const dy = touches[0].clientY - touches[1].clientY;
      return Math.hypot(dx, dy);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinching = true;
        startDist = touchDistance(e.touches);
        startZoom = zoomRef.current;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinching || e.touches.length !== 2 || startDist <= 0) return;
      e.preventDefault();
      const dist = touchDistance(e.touches);
      setZoom(startZoom * (dist / startDist));
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return;

      if (pinching) {
        pinching = false;
        startDist = 0;
        return;
      }

      const now = Date.now();
      if (now - lastTap < 300) {
        setZoom(1);
        viewport.scrollTo({ top: 0, left: 0, behavior: "smooth" });
        lastTap = 0;
      } else {
        lastTap = now;
      }
    };

    viewport.addEventListener("touchstart", onTouchStart, { passive: true });
    viewport.addEventListener("touchmove", onTouchMove, { passive: false });
    viewport.addEventListener("touchend", onTouchEnd, { passive: true });
    viewport.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      viewport.removeEventListener("touchstart", onTouchStart);
      viewport.removeEventListener("touchmove", onTouchMove);
      viewport.removeEventListener("touchend", onTouchEnd);
      viewport.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [status, setZoom]);

  const resetZoom = () => {
    setZoom(1);
    viewportRef.current?.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  };

  if (status === "error") return <PreviewError />;

  const scaledWidth = contentSize.width * zoom;
  const scaledHeight = contentSize.height * zoom;

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full bg-muted/40">
      {status === "loading" && <PreviewLoading />}

      {status === "ready" && (
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-border/50 bg-background/95">
          <p className="text-[11px] text-muted-foreground truncate">
            {pageCount} page{pageCount === 1 ? "" : "s"} · pinch or use +/− to zoom · drag to move
          </p>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label="Zoom out"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => setZoom((z) => z - ZOOM_STEP)}
            >
              <ZoomOut className="w-4 h-4" />
            </Button>
            <span className="text-xs font-medium tabular-nums w-10 text-center">{Math.round(zoom * 100)}%</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label="Zoom in"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => setZoom((z) => z + ZOOM_STEP)}
            >
              <ZoomIn className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label="Reset zoom"
              disabled={zoom <= MIN_ZOOM}
              onClick={resetZoom}
            >
              <RotateCcw className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      <div
        ref={viewportRef}
        className={`flex-1 min-h-0 overflow-auto overscroll-contain bg-muted/40 ${
          status === "loading" ? "invisible h-0" : ""
        }`}
        style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-x pan-y" }}
      >
        <div
          style={{
            width: scaledWidth || undefined,
            height: scaledHeight || undefined,
            minWidth: "100%",
            minHeight: "100%",
          }}
        >
          <div
            ref={pagesRef}
            className="mx-auto px-4 py-5 pb-8 origin-top-left"
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: "top left",
              width: contentSize.width || undefined,
            }}
          />
        </div>
      </div>
    </div>
  );
};

export default ResumePdfViewer;
