/**
 * Batched card data (stats + signed posters) for post lists
 * outside the Feed (Profile, Saved Jobs, public profiles).
 * Fetches two stats queries plus one poster-signing batch per
 * new set of post ids, so cards never query on their own.
 */

import { useEffect, useRef, useState } from "react";
import type { VideoPost } from "@/lib/models";
import { fetchPostStats } from "@/lib/interactions";
import { signPosterUrls } from "@/lib/videoUrl";
import { isRealThumbnail } from "@/lib/videoPoster";
import type { PostStats } from "@/lib/feedData";

export function usePostCardData(posts: readonly VideoPost[]): {
  statsById: Record<string, PostStats>;
  posterById: Record<string, string>;
} {
  const [statsById, setStatsById] = useState<Record<string, PostStats>>({});
  const [posterById, setPosterById] = useState<Record<string, string>>({});
  const fetchedRef = useRef<Set<string>>(new Set());

  const idsKey = posts.map((p) => p.id).join(",");
  useEffect(() => {
    const fresh = posts.filter((p) => p.id && !fetchedRef.current.has(p.id));
    if (fresh.length === 0) return;
    fresh.forEach((p) => fetchedRef.current.add(p.id));
    let cancelled = false;
    (async () => {
      const thumbs = fresh
        .map((p) => (isRealThumbnail(p.thumbnail) ? p.thumbnail : null))
        .filter(Boolean) as string[];
      const [stats, signed] = await Promise.all([
        fetchPostStats(fresh.map((p) => p.id)),
        signPosterUrls(thumbs),
      ]);
      if (cancelled) return;
      setStatsById((prev) => ({ ...prev, ...stats }));
      setPosterById((prev) => {
        const next = { ...prev };
        for (const p of fresh) {
          const url = signed[p.thumbnail?.trim() ?? ""];
          if (url) next[p.id] = url;
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // idsKey captures the post set; posts identity changes often.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  return { statsById, posterById };
}
