import { supabase } from "@/integrations/supabase/client";
import { OWN_PROFILE_SELECT } from "@/lib/profileFields";
import { getSignedResumeUrlIfAllowed } from "@/lib/resumePreview";
import { getSignedVideoUrl } from "@/lib/videoUrl";
import { assembleExportData, type ExportFileLink } from "@/lib/dataExportShape";
import {
  buildReadableExportHtml,
  readablePay,
  type ReadableExportInput,
} from "@/lib/dataExportReadable";
import { resolveActorDisplayName } from "@/lib/notificationEmailCopy";

/**
 * "Download my data" export.
 *
 * Two formats from the same fetch:
 * - "readable" (default): a plain-English HTML file a non-technical
 *   person can open and read (src/lib/dataExportReadable.ts).
 * - "json": the machine-readable export for technical use.
 *
 * Every query is scoped to the signed-in user's own id and runs under
 * normal row-level security, so the export can never contain anyone
 * else's private data. Names of other people (employers, candidates,
 * chat partners) come from their public profile fields only. Uploaded
 * files (CV, videos) are listed as short-lived signed links rather
 * than embedded in the file.
 */

async function rows<T>(query: PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const { data } = await query;
  return data ?? [];
}

type Record_ = Record<string, unknown>;

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function strOrNull(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function locationText(record: Record_): string {
  return [str(record.city), str(record.country)].filter(Boolean).join(", ");
}

function personName(profile: Record_ | undefined, fallback: string): string {
  if (!profile) return fallback;
  return (
    resolveActorDisplayName({
      fullName: strOrNull(profile.full_name),
      companyName: strOrNull(profile.company_name),
      isHiring: profile.active_mode === "hiring" || profile.role === "recruiter",
    }) || fallback
  );
}

/** CV file name and upload date from the stored path, when derivable. */
function cvFileInfo(resumeUrl: string): { name: string | null; uploadedAt: string | null } {
  if (!resumeUrl) return { name: null, uploadedAt: null };
  const base = resumeUrl.split("/").pop() ?? "";
  const name = base || null;
  const match = base.match(/(\d{13})/);
  const uploadedAt = match ? new Date(Number(match[1])).toISOString() : null;
  return { name, uploadedAt };
}

function notificationText(
  notification: Record_,
  actorName: string,
  jobTitle: string
): string {
  const job = jobTitle || "a job";
  switch (str(notification.type)) {
    case "invite":
      return `${actorName} invited you to apply for ${job}.`;
    case "application":
      return `${actorName} applied to your job ${job}.`;
    case "application_shortlisted":
      return `You are on the short list for ${job}.`;
    case "application_rejected":
      return `The employer did not select you for ${job} this time.`;
    case "application_withdrawn":
      return `${actorName} withdrew their application for ${job}.`;
    case "message":
      return `${actorName} sent you a message.`;
    case "follow":
      return `${actorName} started following you.`;
    case "like":
      return `${actorName} liked your post.`;
    case "comment":
      return `${actorName} commented on your post.`;
    default:
      return str(notification.message) || "You have a notification.";
  }
}

async function fetchProfilesByUserId(
  userIds: string[]
): Promise<Map<string, Record_>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  const map = new Map<string, Record_>();
  if (!unique.length) return map;
  const profiles = await rows(
    supabase
      .from("public_profiles")
      .select("user_id, full_name, company_name, role, active_mode")
      .in("user_id", unique)
  );
  for (const profile of profiles as Record_[]) {
    map.set(str(profile.user_id), profile);
  }
  return map;
}

async function fetchPostsById(postIds: string[]): Promise<Map<string, Record_>> {
  const unique = [...new Set(postIds.filter(Boolean))];
  const map = new Map<string, Record_>();
  if (!unique.length) return map;
  const posts = await rows(
    supabase
      .from("posts")
      .select("id, user_id, job_title, city, country")
      .in("id", unique)
  );
  for (const post of posts as Record_[]) {
    map.set(str(post.id), post);
  }
  return map;
}

interface FetchedExport {
  json: ReturnType<typeof assembleExportData>;
  readable: ReadableExportInput;
}

async function fetchExport(): Promise<FetchedExport> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error("Please sign in to download your data.");
  const userId = userData.user.id;
  const exportedAt = new Date().toISOString();

  const firstProfile = await supabase
    .from("profiles")
    .select(`${OWN_PROFILE_SELECT}, created_at`)
    .eq("user_id", userId)
    .maybeSingle();
  let profile = firstProfile.data;
  const profileError = firstProfile.error;
  if (profileError) {
    // availability_date may not be migrated yet; retry without it.
    const legacySelect = `${OWN_PROFILE_SELECT}, created_at`
      .split(",")
      .map((f) => f.trim())
      .filter((f) => f !== "availability_date")
      .join(", ");
    ({ data: profile } = await supabase
      .from("profiles")
      .select(legacySelect)
      .eq("user_id", userId)
      .maybeSingle());
  }
  const profileRecord = (profile ?? null) as Record_ | null;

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

  const postIds = (posts as Record_[]).map((p) => str(p.id)).filter(Boolean);
  const applicationsReceived = postIds.length
    ? await rows(
        supabase
          .from("job_applications")
          .select("id, post_id, applicant_id, status, created_at")
          .in("post_id", postIds)
          .order("created_at")
      )
    : [];

  const invitesReceived = await rows(
    supabase
      .from("job_invites")
      .select("id, employer_id, job_id, status, created_at")
      .eq("candidate_id", userId)
      .order("created_at")
  );

  const conversations = await rows(
    supabase
      .from("conversations")
      .select("id, user1_id, user2_id, created_at, last_message_at")
      .or(`user1_id.eq.${userId},user2_id.eq.${userId}`)
      .order("created_at")
  );
  const conversationIds = (conversations as Record_[]).map((c) => str(c.id)).filter(Boolean);
  const messages = conversationIds.length
    ? await rows(
        supabase
          .from("messages")
          .select("id, conversation_id, sender_id, recipient_id, content, created_at")
          .in("conversation_id", conversationIds)
          .order("created_at")
      )
    : [];

  const notifications = await rows(
    supabase
      .from("notifications")
      .select("id, actor_id, type, post_id, message, created_at")
      .eq("recipient_id", userId)
      .order("created_at", { ascending: false })
  );

  const certificates = await rows(
    supabase.from("user_certificates").select("*").eq("user_id", userId).order("created_at")
  );
  const savedJobs = await rows(
    supabase.from("saved_jobs").select("post_id, created_at").eq("user_id", userId).order("created_at")
  );
  const follows = await rows(
    supabase
      .from("user_follows")
      .select("follower_id, following_id, created_at")
      .or(`follower_id.eq.${userId},following_id.eq.${userId}`)
      .order("created_at")
  );
  const supportMessages = await rows(
    supabase
      .from("support_messages")
      .select("subject, message, status, created_at")
      .eq("user_id", userId)
      .order("created_at")
  );

  // Names and job titles for the readable file, from public fields only.
  const sentPostIds = (applicationsSent as Record_[]).map((a) => str(a.post_id));
  const inviteJobIds = (invitesReceived as Record_[]).map((i) => str(i.job_id));
  const notificationPostIds = (notifications as Record_[]).map((n) => str(n.post_id));
  const relatedPosts = await fetchPostsById([
    ...(savedJobs as Record_[]).map((j) => str(j.post_id)),
    ...sentPostIds,
    ...inviteJobIds,
    ...notificationPostIds,
  ]);
  const ownPostsById = new Map<string, Record_>();
  for (const post of posts as Record_[]) ownPostsById.set(str(post.id), post);

  const counterpartIds = (conversations as Record_[]).map((c) =>
    str(c.user1_id) === userId ? str(c.user2_id) : str(c.user1_id)
  );
  const people = await fetchProfilesByUserId([
    ...(applicationsReceived as Record_[]).map((a) => str(a.applicant_id)),
    ...(invitesReceived as Record_[]).map((i) => str(i.employer_id)),
    ...(notifications as Record_[]).map((n) => str(n.actor_id)),
    ...counterpartIds,
    ...(follows as Record_[]).map((f) =>
      str(f.follower_id) === userId ? str(f.following_id) : str(f.follower_id)
    ),
    ...[...relatedPosts.values()].map((p) => str(p.user_id)),
  ]);

  const files: ExportFileLink[] = [];
  const resumeUrl = str(profileRecord?.resume_url);
  if (resumeUrl) {
    files.push({
      kind: "cv",
      label: "Your CV (PDF)",
      url: await getSignedResumeUrlIfAllowed(resumeUrl, true),
    });
  }
  const introVideoUrl = str(profileRecord?.intro_video_url);
  if (introVideoUrl) {
    files.push({ kind: "intro_video", label: "Your intro video", url: await getSignedVideoUrl(introVideoUrl) });
  }
  for (const exp of experiences as Record_[]) {
    if (str(exp.video_url)) {
      files.push({
        kind: "experience_video",
        label: `Experience video: ${str(exp.title) || "untitled"}`,
        url: await getSignedVideoUrl(str(exp.video_url)),
      });
    }
  }
  for (const post of posts as Record_[]) {
    if (str(post.video_url)) {
      files.push({
        kind: "post_video",
        label: `Post video: ${str(post.job_title) || "untitled"}`,
        url: await getSignedVideoUrl(str(post.video_url)),
      });
    }
  }

  const json = assembleExportData({
    userId,
    email: userData.user.email ?? null,
    profile: profileRecord,
    experiences,
    skills,
    education,
    applicationsSent,
    posts,
    applicationsReceived,
    invitesReceived,
    conversations,
    messages,
    notifications,
    certificates,
    savedJobs,
    follows,
    supportMessages,
    files,
    exportedAt,
  });

  const cv = cvFileInfo(resumeUrl);
  const now = new Date(exportedAt).getTime();
  const receivedByPost = new Map<string, Record_[]>();
  for (const app of applicationsReceived as Record_[]) {
    const list = receivedByPost.get(str(app.post_id)) ?? [];
    list.push(app);
    receivedByPost.set(str(app.post_id), list);
  }

  const readable: ReadableExportInput = {
    exportedAt,
    profile: {
      fullName: str(profileRecord?.full_name),
      email: userData.user.email ?? null,
      location: str(profileRecord?.location),
      about: str(profileRecord?.bio),
      languages: Array.isArray(profileRecord?.languages)
        ? (profileRecord.languages as unknown[]).map(str).filter(Boolean)
        : [],
      availability: strOrNull(profileRecord?.availability),
      availabilityDate: strOrNull(profileRecord?.availability_date),
      companyName: str(profileRecord?.company_name),
      memberSince: strOrNull(profileRecord?.created_at),
      cvFileName: cv.name,
      cvUploadedAt: cv.uploadedAt,
    },
    experiences: (experiences as Record_[]).map((exp) => ({
      title: str(exp.title),
      company: str(exp.company),
      startDate: strOrNull(exp.start_date),
      endDate: strOrNull(exp.end_date),
      isCurrent: exp.is_current === true,
    })),
    skills: (skills as Record_[]).map((s) => str(s.name)).filter(Boolean),
    education: (education as Record_[]).map((edu) => ({
      school: str(edu.school),
      degree: str(edu.degree),
      field: str(edu.field),
      startYear: str(edu.start_year),
      endYear: str(edu.end_year),
    })),
    jobsPosted: (posts as Record_[])
      .filter((p) => str(p.post_kind) === "hiring")
      .map((post) => {
        const received = receivedByPost.get(str(post.id)) ?? [];
        const active = received.filter(
          (a) => !["rejected", "withdrawn"].includes(str(a.status).toLowerCase())
        ).length;
        const expires = strOrNull(post.expires_at);
        return {
          title: str(post.job_title) || "Untitled job",
          location: locationText(post),
          pay: readablePay(post),
          postedAt: strOrNull(post.created_at),
          statusText:
            expires && new Date(expires).getTime() < now
              ? "Expired (no longer shown to job seekers)"
              : "Active (job seekers can apply)",
          applicantsText:
            received.length === 0
              ? "No applications yet"
              : `${active} active, ${received.length} in total`,
        };
      }),
    otherPosts: (posts as Record_[])
      .filter((p) => str(p.post_kind) !== "hiring")
      .map((post) => ({
        kindText:
          str(post.tag) === "open_to_work" ? "Open to work post" : "Community post",
        title: str(post.job_title),
        text: str(post.description),
        postedAt: strOrNull(post.created_at),
      })),
    applicationsSent: (applicationsSent as Record_[]).map((app) => {
      const post = relatedPosts.get(str(app.post_id));
      return {
        jobTitle: str(post?.job_title) || "A job that is no longer listed",
        company: personName(people.get(str(post?.user_id)), "The employer"),
        appliedAt: strOrNull(app.created_at),
        status: strOrNull(app.status),
        coverNote: str(app.cover_note),
      };
    }),
    applicationsReceived: (applicationsReceived as Record_[]).map((app) => ({
      jobTitle: str(ownPostsById.get(str(app.post_id))?.job_title) || "Your job",
      candidateName: personName(people.get(str(app.applicant_id)), "A candidate"),
      appliedAt: strOrNull(app.created_at),
      status: strOrNull(app.status),
    })),
    invites: (invitesReceived as Record_[]).map((invite) => {
      const post = relatedPosts.get(str(invite.job_id));
      return {
        jobTitle: str(post?.job_title) || "A job that is no longer listed",
        company: personName(people.get(str(invite.employer_id)), "The employer"),
        invitedAt: strOrNull(invite.created_at),
        status: strOrNull(invite.status),
      };
    }),
    conversations: (conversations as Record_[]).map((conv) => {
      const otherId = str(conv.user1_id) === userId ? str(conv.user2_id) : str(conv.user1_id);
      return {
        withName: personName(people.get(otherId), "Another user"),
        messages: (messages as Record_[])
          .filter((m) => str(m.conversation_id) === str(conv.id))
          .map((m) => ({
            fromMe: str(m.sender_id) === userId,
            text: str(m.content),
            at: strOrNull(m.created_at),
          })),
      };
    }),
    notifications: (notifications as Record_[]).map((n) => ({
      text: notificationText(
        n,
        personName(people.get(str(n.actor_id)), "Someone"),
        str(relatedPosts.get(str(n.post_id))?.job_title) ||
          str(ownPostsById.get(str(n.post_id))?.job_title)
      ),
      at: strOrNull(n.created_at),
    })),
    certificates: (certificates as Record_[]).map((c) => ({
      name: str(c.name),
      issuer: str(c.issuer),
      year: str(c.year),
    })),
    savedJobs: (savedJobs as Record_[]).map((j) => ({
      jobTitle: str(relatedPosts.get(str(j.post_id))?.job_title) || "A job that is no longer listed",
      savedAt: strOrNull(j.created_at),
    })),
    following: (follows as Record_[])
      .filter((f) => str(f.follower_id) === userId)
      .map((f) => personName(people.get(str(f.following_id)), "Another user")),
    supportMessages: (supportMessages as Record_[]).map((m) => ({
      text: str(m.message),
      at: strOrNull(m.created_at),
    })),
    files,
  };

  return { json, readable };
}

function triggerDownload(content: string, type: string, filename: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export type DataExportFormat = "readable" | "json";

/**
 * Fetch everything and trigger the download in the chosen format.
 * "readable" is the plain-English HTML file; "json" is for technical
 * use. Throws on hard failure.
 */
export async function downloadMyData(format: DataExportFormat = "readable"): Promise<void> {
  const { json, readable } = await fetchExport();
  const day = new Date().toISOString().slice(0, 10);
  if (format === "json") {
    triggerDownload(
      JSON.stringify(json, null, 2),
      "application/json",
      `reelcruiter-my-data-${day}.json`
    );
    return;
  }
  triggerDownload(
    buildReadableExportHtml(readable),
    "text/html",
    `reelcruiter-my-data-${day}.html`
  );
}
