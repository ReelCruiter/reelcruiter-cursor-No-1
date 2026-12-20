import Layout from "@/components/Layout";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Bookmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import VideoPostCard from "@/components/VideoPostCard";
import { useProfileStore } from "@/lib/profileStore";
import { useSavedJobs } from "@/lib/savedJobs";
import { fetchPostsByIds } from "@/lib/posts";
import { usePostCardData } from "@/lib/usePostCardData";
import type { VideoPost } from "@/lib/models";

const SavedJobs = () => {
  const navigate = useNavigate();
  const posts = useProfileStore((s) => s.posts);
  const { savedIds, loading } = useSavedJobs();
  // Saved posts may not be on a loaded feed page yet (the feed
  // is paginated now), so fetch any missing ones by id.
  const [fetchedPosts, setFetchedPosts] = useState<VideoPost[]>([]);

  const missingIds = useMemo(() => {
    const known = new Set(posts.map((p) => p.id));
    return [...savedIds].filter((id) => !known.has(id));
  }, [posts, savedIds]);

  useEffect(() => {
    if (missingIds.length === 0) return;
    let cancelled = false;
    void fetchPostsByIds(missingIds).then((rows) => {
      if (cancelled) return;
      setFetchedPosts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        rows.forEach((p) => byId.set(p.id, p));
        return [...byId.values()];
      });
    });
    return () => {
      cancelled = true;
    };
  }, [missingIds]);

  const savedPosts = useMemo(() => {
    const byId = new Map<string, VideoPost>();
    for (const p of posts) if (savedIds.has(p.id)) byId.set(p.id, p);
    for (const p of fetchedPosts) if (savedIds.has(p.id)) byId.set(p.id, p);
    return [...byId.values()].sort((a, b) =>
      (b.createdAtIso ?? "").localeCompare(a.createdAtIso ?? "")
    );
  }, [posts, fetchedPosts, savedIds]);

  const { statsById, posterById } = usePostCardData(savedPosts);
  const stillLoading = loading || (missingIds.length > 0 && savedPosts.length === 0);

  return (
    <Layout>
      <div className="container max-w-3xl py-6">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Back">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <h1 className="text-xl font-heading font-bold flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-primary" />
            Saved Jobs
          </h1>
        </div>

        {stillLoading ? (
          <p className="text-sm text-muted-foreground text-center py-12">Loading…</p>
        ) : savedPosts.length === 0 ? (
          <div className="text-center py-16 bg-card rounded-xl card-shadow">
            <Bookmark className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="font-heading font-bold text-card-foreground">No saved jobs yet</p>
            <p className="text-sm text-muted-foreground mt-1">
              Tap the bookmark on any job post to save it for later.
            </p>
            <Button className="mt-4" onClick={() => navigate("/feed", { replace: true })}>
              Browse jobs
            </Button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {savedPosts.map((post) => (
              <VideoPostCard
                key={post.id}
                post={post}
                stats={statsById[post.id]}
                signedPoster={posterById[post.id]}
              />
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
};

export default SavedJobs;
