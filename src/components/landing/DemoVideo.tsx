import { useEffect, useRef, useState } from "react";
import { Play, Volume2, VolumeX } from "lucide-react";
import { EXAMPLE_VIDEO_LABEL, type LandingDemo } from "@/lib/landingContent";
import { cn } from "@/lib/utils";

interface DemoVideoProps {
  demo: LandingDemo;
  /** "metadata" for the hero (fast first paint), "none" below the fold. */
  preload: "metadata" | "none";
  className?: string;
}

/**
 * Step 3.5 — real playable demo clip inside a phone frame.
 * Plays muted on tap; sound toggle unmutes. Pauses when scrolled
 * mostly out of view so the page stays light on a phone.
 */
export default function DemoVideo({ demo, preload, className }: DemoVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);

  // Pause when the clip leaves the viewport (battery + data friendly).
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting && videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
      },
      { threshold: 0.3 },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  };

  const toggleSound = () => {
    const video = videoRef.current;
    if (!video) return;
    const next = !muted;
    setMuted(next);
    video.muted = next;
    if (video.paused) void video.play().catch(() => undefined);
  };

  return (
    <div ref={frameRef} className={cn("relative mx-auto w-full max-w-[300px]", className)}>
      {/* Phone frame */}
      <div className="rounded-[2rem] bg-primary p-1.5 shadow-2xl shadow-primary/30 ring-1 ring-primary/20">
        <div className="relative aspect-[9/16] overflow-hidden rounded-[1.7rem] bg-black">
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            src={demo.src}
            poster={demo.poster}
            preload={preload}
            muted={muted}
            loop
            playsInline
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onClick={togglePlay}
            aria-label={`${demo.audience} — ${EXAMPLE_VIDEO_LABEL}`}
          />

          {/* Example label — these clips are demonstrations, not real users */}
          <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
            {EXAMPLE_VIDEO_LABEL}
          </span>

          {/* Play overlay (tap target covers the video via the video onClick) */}
          {!playing && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Play example video"
              className="absolute inset-0 flex items-center justify-center bg-black/15"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-lg shadow-black/30 ring-4 ring-white/25">
                <Play className="ml-1 h-7 w-7 fill-current" aria-hidden />
              </span>
            </button>
          )}

          {/* Sound toggle */}
          <button
            type="button"
            onClick={toggleSound}
            aria-label={muted ? "Turn sound on" : "Mute video"}
            className="absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/70"
          >
            {muted ? (
              <VolumeX className="h-5 w-5" aria-hidden />
            ) : (
              <Volume2 className="h-5 w-5" aria-hidden />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
