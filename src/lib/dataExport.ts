import { supabase } from "@/integrations/supabase/client";
import { OWN_PROFILE_SELECT } from "@/lib/profileFields";
import { getSignedResumeUrlIfAllowed } from "@/lib/resumePreview";
import { getSignedVideoUrl } from "@/lib/videoUrl";
import { assembleExportData, type ExportFileLink } from "@/lib/dataExportShape";

/**
 * Step 1.4: "Download my data" export.
 *
 * Builds a JSON file with the signed-in user's own data only. Every query
 * is scoped to the user's own id and runs under normal row-level security,
 * so the export can never contain anyone else's private data. Uploaded
 * files (CV, videos) are listed as short-lived signed links rather than
 * embedded in the file.
 */

async function rows<T>(query: PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const { data } = await query;
  return data ?? [];
}

/** Fetch everything and trigger a JSON download. Throws on hard failure. */
export async function downloadMyData(): Promise<void> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error("Please sign in to download your data.");
  const userId = userData.user.id;

  const { data: profile } = await supabase
    .from("profiles")
    .select(`${OWN_PROFILE_SELECT}, created_at`)
    .eq("user_id", userId)
    .maybeSingle();

  const experiences = await rows(
    supabase.from("experiences").select("*").eq("user_id", userId).order("created_at")
  );
  const skills = await rows(
    supabase.from("user_skills").select("name, created_at").eq("user_id", userId).order("created_at")
  );
  const education = await rows(
    supabase.from("user_education").select("*").eq("user_id", userId).order("created_at")
  );
  const applicationsSent = await rows(
    supabase
      .from("job_applications")
      .select("id, post_id, cover_note, status, created_at")
      .eq("applicant_id", userId)
      .order("created_at")
  );
  const posts = await rows(
    supabase.from("posts").select("*").eq("user_id", userId).order("created_at")
  );

  const postIds = (posts as { id?: string }[]).map((p) => p.id).filter(Boolean) as string[];
  const applicationsReceived = postIds.length
    ? await rows(
        supabase
          .from("job_applications")
          .select("id, post_id, applicant_id, status, created_at")
          .in("post_id", postIds)
          .order("created_at")
      )
    : [];

  const conversations = await rows(
    supabase
      .from("conversations")
      .select("id, user1_id, user2_id, created_at, last_message_at")
      .or(`user1_id.eq.${userId},user2_id.eq.${userId}`)
      .order("created_at")
  );
  const conversationIds = (conversations as { id?: string }[]).map((c) => c.id).filter(Boolean) as string[];
  const messages = conversationIds.length
    ? await rows(
        supabase
          .from("messages")
          .select("id, conversation_id, sender_id, recipient_id, content, created_at")
          .in("conversation_id", conversationIds)
          .order("created_at")
      )
    : [];

  const files: ExportFileLink[] = [];
  const profileRecord = (profile ?? null) as Record<string, unknown> | null;
  const resumeUrl = typeof profileRecord?.resume_url === "string" ? profileRecord.resume_url : "";
  if (resumeUrl) {
    files.push({
      kind: "cv",
      label: "Your CV (PDF)",
      url: await getSignedResumeUrlIfAllowed(resumeUrl, true),
    });
  }
  const introVideoUrl = typeof profileRecord?.intro_video_url === "string" ? profileRecord.intro_video_url : "";
  if (introVideoUrl) {
    files.push({ kind: "intro_video", label: "Your intro video", url: await getSignedVideoUrl(introVideoUrl) });
  }
  for (const exp of experiences as { title?: string; video_url?: string }[]) {
    if (exp.video_url) {
      files.push({
        kind: "experience_video",
        label: `Experience video: ${exp.title ?? "untitled"}`,
        url: await getSignedVideoUrl(exp.video_url),
      });
    }
  }
  for (const post of posts as { title?: string; video_url?: string }[]) {
    if (post.video_url) {
      files.push({
        kind: "post_video",
        label: `Post video: ${post.title ?? "untitled"}`,
        url: await getSignedVideoUrl(post.video_url),
      });
    }
  }

  const exportData = assembleExportData({
    userId,
    email: userData.user.email ?? null,
    profile: profileRecord,
    experiences,
    skills,
    education,
    applicationsSent,
    posts,
    applicationsReceived,
    conversations,
    messages,
    files,
  });

  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `reelcruiter-my-data-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
