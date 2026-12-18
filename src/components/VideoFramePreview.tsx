import SecureVideo from "@/components/SecureVideo";
import { isRealThumbnail } from "@/lib/videoPoster";
import { useSignedPosterUrl } from "@/lib/videoUrl";

type Props = {
  videoUrl: string;
  posterUrl?: string | null;
  className?: string;
};

/**
 * Paused video that loads metadata and shows the first frame (Facebook-style)
 * instead of a generic stock thumbnail image.
 */
const VideoFramePreview = ({ videoUrl, posterUrl, className = "w-full h-full object-cover" }: Props) => {
  // Step 1.2: posters are private-bucket files — sign them like the video.
  const signedPoster = useSignedPosterUrl(
    isRealThumbnail(posterUrl) ? posterUrl : undefined
  );
  return (
    <SecureVideo
      src={videoUrl}
      streamDirectly
      className={className}
      muted
      playsInline
      preload="metadata"
      poster={signedPoster}
    />
  );
};

export default VideoFramePreview;
