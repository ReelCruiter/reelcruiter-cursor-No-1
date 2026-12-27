import { VIDEO_LANGUAGE_GUIDANCE } from "@/lib/uploadVideoGuidance";

const VideoLanguageGuidance = ({ className = "" }: { className?: string }) => (
  <p className={`text-xs text-muted-foreground leading-relaxed ${className}`}>
    {VIDEO_LANGUAGE_GUIDANCE}
  </p>
);

export default VideoLanguageGuidance;
