import { supabase } from "@/integrations/supabase/client";
import type { VideoPost } from "@/lib/models";
import { jobTypeLabels } from "@/lib/models";
import { resolveFreshUserId } from "@/lib/authCache";
import { captureVideoThumbnailFrame } from "@/lib/videoPoster";
import { expiryForNewJob } from "@/lib/jobExpiry";
import { formatStructuredPay, type StructuredPay } from "@/lib/jobPay";
import { recordEmployerUsage } from "@/lib/employerUsage";
import { friendlySpamError } from "@/lib/spamLimits";
import {
  FEED_PAGE_SIZE,
  SEARCH_MATCH_CAP,
  SEARCH_SCAN_CAP,
  SEARCH_SCAN_PAGE,
  chunkIds,
  expiryGuardOr,
  filterFeedPostsClient,
  groupOrFilter,
  isExpiringJobPost,
  jobTypeOrFilter,
  segmentGroups,
  type FeedKindGroup,
} from "@/lib/feedData";
import { isJobAcceptingApplications } from "@/lib/applications";
import { cleanPostTitle, postKindOf, type FeedCounts, type FeedSegment } from "@/lib/feedCards";
import type { AuthorMeta, FeedFilters, SeekerPostMeta } from "@/lib/searchFilters";
import { reportUploadStage, videoStorageMeta } from "@/lib/videoUpload";
import {
  resolvePreparedVideo,
  type VideoPreparationHandle,
} from "@/lib/videoPreparation";
import type { UploadProgressReporter } from "@/lib/videoUploadProgress";
import { buildFeedPostUpdate, type FeedPostUpdateInput } from "@/lib/postEdit";

export interface CreatePostInput {
  tag: "job-seeker" | "hiring";
  jobTitle: string;
  description: string;
  category: string;
  jobType: VideoPost["jobType"] | VideoPost["jobType"][];
  salary?: string;
  /** Step 3.4 structured pay; `salary` text is derived from it. */
  pay?: StructuredPay;
  city: string;
  country: string;
  isPublic: boolean;
  hiddenFromFeed: boolean;
  videoFile: File;
  /** Staged upload progress (preparing/uploading/finishing). */
  onUploadProgress?: UploadProgressReporter;
  /**
   * Background preparation started when the video was picked. When
   * it matches videoFile, Save awaits it instead of compressing then.
   */
  videoPreparation?: VideoPreparationHandle | null;
  // New optional fields for hiring posts
  workArrangement?: "remote" | "hybrid" | "onsite";
  experienceLevel?: string;
  openings?: number;
  applyUrl?: string;
  deadline?: string; // ISO date "YYYY-MM-DD"
  // Hiring address (optional)
  fullAddress?: string;
  /** "full" → show address, "area" → show area only, "hidden" → reveal at interview */
  addressVisibility?: "full" | "area" | "hidden";
}

export interface DbPostRow {
  id: string;
  user_id: string;
  tag: "job-seeker" | "hiring";
  job_title: string;
  description: string | null;
  category: string | null;
  job_type: VideoPost["jobType"] | null;
  salary: string | null;
  pay_amount?: number | null;
  pay_amount_max?: number | null;
  pay_currency?: string | null;
  pay_period?: string | null;
  expires_at?: string | null;
  city: string | null;
  country: string | null;
  video_url: string | null;
  thumbnail_url: string | null;
  is_public: boolean;
  hidden_from_feed: boolean;
  created_at: string;
  post_kind?: "open_to_work" | "community" | "hiring" | "workplace" | null;
  is_workplace_video?: boolean | null;
  work_arrangement?: "remote" | "hybrid" | "onsite" | null;
  experience_level?: string | null;
  openings?: number | null;
  apply_url?: string | null;
  deadline?: string | null;
  immediate_start?: boolean | null;
  desired_role?: string | null;
  preferred_location?: string | null;
  full_address?: string | null;
  address_visibility?: "full" | "area" | "hidden" | null;
}

export interface AuthorProfile {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  role: string | null;
  company_name?: string | null;
  company_logo_url?: string | null;
  active_mode?: string | null;
}

const JOB_TYPES = new Set<VideoPost["jobType"]>([
  "full-time",
  "part-time",
  "contract",
  "freelance",
  "internship",
]);

/** Normalize one or many job types for the posts.job_type column. */
export function normalizeJobTypesForDb(
  input?: string | VideoPost["jobType"] | VideoPost["jobType"][] | null,
): string | null {
  if (!input) return null;
  const parts = Array.isArray(input)
    ? input
    : String(input)
        .split(",")
        .map((s) => s.trim());
  const valid = parts.filter((p): p is VideoPost["jobType"] => JOB_TYPES.has(p as VideoPost["jobType"]));
  return valid.length ? valid.join(",") : null;
}

export function parseJobTypesFromDb(raw?: string | null): VideoPost["jobType"][] {
  if (!raw) return [];
  const valid = raw
    .split(",")
    .map((s) => s.trim())
    .filter((p): p is VideoPost["jobType"] => JOB_TYPES.has(p as VideoPost["jobType"]));
  // Stored values can repeat a type ("full-time,full-time");
  // a label must never print twice on a card.
  return Array.from(new Set(valid));
}

export function formatJobTypeLabels(
  raw?: string | VideoPost["jobType"] | VideoPost["jobType"][] | null,
): string {
  const parts = Array.isArray(raw)
    ? Array.from(new Set(raw.filter((p): p is VideoPost["jobType"] => JOB_TYPES.has(p))))
    : parseJobTypesFromDb(typeof raw === "string" ? raw : null);
  if (parts.length) return parts.map((t) => jobTypeLabels[t]).join(", ");
  return typeof raw === "string" ? raw : "";
}

const daysAgo = (iso: string): number => {
  const ms = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
};

const relativeTime = (iso: string): string => {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
};

export function isEmployerPost(
  post: {
    tag?: string | null;
    postKind?: string | null;
    post_kind?: string | null;
    is_workplace_video?: boolean | null;
  },
): boolean {
  const kind = post.postKind ?? post.post_kind;
  return (
    post.tag === "hiring" ||
    kind === "hiring" ||
    kind === "workplace" ||
    post.is_workplace_video === true
  );
}

export function employerRepresentativeLine(representativeName?: string | null): string {
  const person = representativeName?.trim();
  return person || "Recruiting team";
}

/**
 * Profile header byline when hiring: the person behind the
 * company, shown under the company name. Returns null when
 * there is no distinct company name, because the header title
 * already falls back to the person name and repeating it as a
 * subtitle looks broken (Muhammad, 2026-12-20).
 */
export function employerProfileByline(
  representativeName?: string | null,
  companyName?: string | null,
): string | null {
  const person = representativeName?.trim();
  if (!person) return null;
  const company = companyName?.trim();
  if (!company) return null;
  if (company.toLowerCase() === person.toLowerCase()) return null;
  return `${person} · Recruiting`;
}

export function postAuthorSubtitle(
  employerPost: boolean,
  postKind?: VideoPost["postKind"],
  representativeName?: string | null,
): string {
  if (employerPost) return employerRepresentativeLine(representativeName);
  if (postKind === "open_to_work") return "Open to work";
  return "Job seeker profile";
}

export function resolvePostAuthorDisplay(
  row: DbPostRow,
  author?: AuthorProfile | null,
): Pick<VideoPost, "userName" | "userAvatar" | "userTitle"> {
  const employerPost = isEmployerPost(row);
  const postKind =
    (row.post_kind as VideoPost["postKind"]) ||
    (row.is_workplace_video ? "workplace" : row.tag === "hiring" ? "hiring" : undefined);

  if (employerPost) {
    return {
      userName: author?.company_name?.trim() || author?.full_name?.trim() || "Company",
      userAvatar: author?.company_logo_url || author?.avatar_url || "",
      userTitle: postAuthorSubtitle(true, postKind, author?.full_name),
    };
  }

  return {
    userName: author?.full_name?.trim() || "Member",
    userAvatar: author?.avatar_url || "",
    userTitle:
      postKind === "open_to_work" && row.desired_role?.trim()
        ? row.desired_role.trim()
        : postAuthorSubtitle(false, postKind),
  };
}

/** Apply saved company branding to an employer job post (e.g. on your own profile). */
export function brandPostForEmployer(
  post: VideoPost,
  company: { name?: string; logoUrl?: string; representativeName?: string },
): VideoPost {
  if (!isEmployerPost(post)) return post;
  const name = company.name?.trim();
  const logo = company.logoUrl?.trim();
  return {
    ...post,
    userName: name || post.userName,
    userAvatar: logo || post.userAvatar,
    userTitle: company.representativeName?.trim()
      ? employerRepresentativeLine(company.representativeName)
      : post.userTitle,
  };
}

export const dbRowToVideoPost = (
  row: DbPostRow,
  author?: AuthorProfile | null
): VideoPost => {
  const authorDisplay = resolvePostAuthorDisplay(row, author);
  return ({
  id: row.id,
  userId: row.user_id,
  userName: authorDisplay.userName,
  userAvatar: authorDisplay.userAvatar,
  userTitle: authorDisplay.userTitle,
  tag: row.tag,
  postKind:
    (row.post_kind as VideoPost["postKind"]) ||
    (row.is_workplace_video ? "workplace" : row.tag === "hiring" ? "hiring" : "community"),
  jobTitle: row.job_title,
  description: row.description || "",
  category: row.category || "",
  location: { city: row.city || "", country: row.country || "" },
  jobType: (row.job_type || "full-time") as VideoPost["jobType"],
  salary: row.salary || undefined,
  payAmount: row.pay_amount ?? undefined,
  payAmountMax: row.pay_amount_max ?? undefined,
  payCurrency: row.pay_currency || undefined,
  payPeriod: row.pay_period || undefined,
  expiresAt: row.expires_at || undefined,
  videoUrl: row.video_url || "",
  thumbnail: row.thumbnail_url || "",
  likes: 0,
  comments: 0,
  saved: false,
  createdAt: relativeTime(row.created_at),
  daysAgo: daysAgo(row.created_at),
  createdAtIso: row.created_at,
  isPublic: row.is_public,
  hiddenFromFeed: row.hidden_from_feed,
  workArrangement: row.work_arrangement || undefined,
  experienceLevel: row.experience_level || undefined,
  openings: row.openings ?? undefined,
  applyUrl: row.apply_url || undefined,
  deadline: row.deadline || undefined,
  desiredRole: row.desired_role || undefined,
  preferredLocation: row.preferred_location || undefined,
  immediateStart: row.immediate_start ?? undefined,
  fullAddress: row.full_address || undefined,
  addressVisibility: (row.address_visibility as VideoPost["addressVisibility"]) || undefined,
  });
};

export async function uploadPostVideo(file: File, userId: string): Promise<{ url: string | null; error: string | null }> {
  // Storage RLS requires the first path folder to equal auth.uid()
  // from the live token. A stale caller/cached id after switching
  // accounts makes every upload fail RLS, so resolve fresh here.
  const ownerId = await resolveFreshUserId();
  void userId; // caller id is advisory only; live session owns the path
  if (!ownerId) return { url: null, error: "You must be signed in to upload a video." };
  // Extension and content type come from the prepared file's real
  // container, never from a raw name split or a codec-laden type.
  const { ext, contentType } = videoStorageMeta(file);
  const path = `${ownerId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage
    .from("post-videos")
    .upload(path, file, { contentType, upsert: false });
  if (error) return { url: null, error: friendlySpamError(error, "Video upload failed") };
  // Step 1.2: store the storage path; playback signs it on demand.
  return { url: path, error: null };
}

async function uploadPostVideoWithThumbnail(
  file: File,
  userId: string,
  reporter?: UploadProgressReporter,
  preparation?: VideoPreparationHandle | null,
): Promise<{ videoUrl: string | null; thumbnailUrl: string | null; error: string | null }> {
  // Probe, enforce the 60s cap, and compress/convert so the upload
  // succeeds and the result plays in every browser. When the form
  // started this in the background at pick time, the same work is
  // awaited here instead of running again.
  const prepared = await resolvePreparedVideo(file, reporter, preparation);
  if (prepared.ok === false) {
    return { videoUrl: null, thumbnailUrl: null, error: prepared.error };
  }

  reportUploadStage(reporter, prepared.file.size);
  const upload = await uploadPostVideo(prepared.file, userId);
  if (upload.error || !upload.url) {
    return { videoUrl: null, thumbnailUrl: null, error: upload.error || "Video upload failed" };
  }

  reporter?.setStage("finishing");
  let thumbnailUrl: string | null = null;
  try {
    const blob = await captureVideoThumbnailFrame(prepared.file);
    if (blob) {
      const thumbPath = `${upload.url.split("/")[0]}/${Date.now()}-thumb.jpg`;
      const { error: thumbErr } = await supabase.storage
        .from("post-videos")
        .upload(thumbPath, blob, { contentType: "image/jpeg", upsert: false });
      if (!thumbErr) {
        // Step 1.2: store the storage path; posters are signed on display.
        thumbnailUrl = thumbPath;
      }
    }
  } catch {
    /* Thumbnail is optional; playback still uses the video first frame. */
  }

  return { videoUrl: upload.url, thumbnailUrl, error: null };
}

export async function createPost(input: CreatePostInput): Promise<{ id: string | null; error: string | null }> {
  const userId = await resolveFreshUserId();
  if (!userId) return { id: null, error: "You must be signed in to post." };

  const upload = await uploadPostVideoWithThumbnail(input.videoFile, userId, input.onUploadProgress, input.videoPreparation);
  if (upload.error || !upload.videoUrl) return { id: null, error: upload.error || "Video upload failed" };

  const payText = input.pay ? formatStructuredPay(input.pay) : "";
  const payload: Record<string, unknown> = {
    user_id: userId,
    tag: input.tag,
    post_kind: "hiring",
    job_title: input.jobTitle,
    description: input.description,
    category: input.category,
    job_type: normalizeJobTypesForDb(input.jobType),
    // Structured pay also fills the legacy text column so older
    // displays keep working.
    salary: payText || input.salary || null,
    pay_amount: input.pay?.amount ?? null,
    pay_amount_max: input.pay?.amountMax ?? null,
    pay_currency: input.pay?.currency ?? null,
    pay_period: input.pay?.period ?? null,
    city: input.city,
    country: input.country,
    video_url: upload.videoUrl,
    thumbnail_url: upload.thumbnailUrl,
    is_public: input.isPublic,
    hidden_from_feed: input.hiddenFromFeed,
    work_arrangement: input.workArrangement || null,
    experience_level: input.experienceLevel || null,
    openings: input.openings ?? null,
    apply_url: input.applyUrl || null,
    deadline: input.deadline || null,
    expires_at: expiryForNewJob(input.deadline),
    full_address: input.fullAddress?.trim() || null,
    address_visibility: input.addressVisibility || "full",
  };
  let { data, error } = await supabase
    .from("posts")
    .insert(payload as any)
    .select("id")
    .single();
  if (error && isMissingStep34Column(error)) {
    // Step 3.4 migration not applied yet: save without the new columns.
    delete payload.pay_amount;
    delete payload.pay_amount_max;
    delete payload.pay_currency;
    delete payload.pay_period;
    delete payload.expires_at;
    ({ data, error } = await supabase
      .from("posts")
      .insert(payload as any)
      .select("id")
      .single());
  }
  if (error) return { id: null, error: friendlySpamError(error, "Could not post") };
  input.onUploadProgress?.completeStage();
  // Step 4.3 (silent): count the job for future plan limits. The
  // count is fire-and-forget and never blocks posting.
  recordEmployerUsage("jobs_posted");
  return { id: data.id, error: null };
}

/** True when the Step 3.4 columns are not migrated yet (PGRST204). */
function isMissingStep34Column(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = error.message ?? "";
  return (
    error.code === "PGRST204" ||
    /expires_at|pay_amount|pay_currency|pay_period/.test(msg)
  );
}

// ----- Lightweight social feed posts (for Job Seekers / Recruiter updates) -----

export interface CreateFeedPostInput {
  caption: string;
  hashtags?: string;
  city?: string;
  country?: string;
  videoFile: File;
  tag?: "job-seeker" | "hiring";
  /** "open_to_work" or "community" — drives the badge shown in the feed. */
  postKind?: "open_to_work" | "community";
  // Optional open-to-work fields
  desiredRole?: string;
  preferredLocation?: string;
  jobType?: VideoPost["jobType"] | VideoPost["jobType"][] | string;
  immediateStart?: boolean;
  salaryExpectation?: string;
  /** Staged upload progress (preparing/uploading/finishing). */
  onUploadProgress?: UploadProgressReporter;
  /** Background preparation started when the video was picked. */
  videoPreparation?: VideoPreparationHandle | null;
}

export async function createFeedPost(
  input: CreateFeedPostInput
): Promise<{ id: string | null; error: string | null }> {
  const userId = await resolveFreshUserId();
  if (!userId) return { id: null, error: "You must be signed in to post." };

  const upload = await uploadPostVideoWithThumbnail(input.videoFile, userId, input.onUploadProgress, input.videoPreparation);
  if (upload.error || !upload.videoUrl)
    return { id: null, error: upload.error || "Video upload failed" };

  // Combine caption + hashtags into description; first line of caption -> job_title (required column)
  const caption = input.caption.trim();
  const hashtags = (input.hashtags || "")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.startsWith("#") ? t : `#${t}`))
    .join(" ");
  const description = [caption, hashtags].filter(Boolean).join("\n\n");
  const kind = input.postKind || "community";
  const jobTitle = cleanPostTitle(caption, kind);
  const { data, error } = await supabase
    .from("posts")
    .insert({
      user_id: userId,
      tag: input.tag || "job-seeker",
      post_kind: kind,
      job_title: jobTitle,
      description,
      category: null,
      job_type: normalizeJobTypesForDb(input.jobType),
      salary: input.salaryExpectation || null,
      city: input.city || null,
      country: input.country || null,
      video_url: upload.videoUrl,
      thumbnail_url: upload.thumbnailUrl,
      is_public: true,
      hidden_from_feed: false,
      desired_role: input.desiredRole || null,
      preferred_location: input.preferredLocation || null,
      immediate_start: input.immediateStart ?? false,
    })
    .select("id")
    .single();
  if (error) return { id: null, error: friendlySpamError(error, "Could not post") };
  input.onUploadProgress?.completeStage();
  return { id: data.id, error: null };
}

// ----- Workplace videos (Hiring accounts: branding/culture content) -----

export interface CreateWorkplaceVideoInput {
  caption: string;
  hashtags?: string;
  videoFile: File;
  /** Staged upload progress (preparing/uploading/finishing). */
  onUploadProgress?: UploadProgressReporter;
  /** Background preparation started when the video was picked. */
  videoPreparation?: VideoPreparationHandle | null;
}

export async function createWorkplaceVideo(
  input: CreateWorkplaceVideoInput
): Promise<{ id: string | null; error: string | null }> {
  const userId = await resolveFreshUserId();
  if (!userId) return { id: null, error: "You must be signed in to post." };

  const upload = await uploadPostVideoWithThumbnail(input.videoFile, userId, input.onUploadProgress, input.videoPreparation);
  if (upload.error || !upload.videoUrl)
    return { id: null, error: upload.error || "Video upload failed" };

  const caption = input.caption.trim();
  const hashtags = (input.hashtags || "")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.startsWith("#") ? t : `#${t}`))
    .join(" ");
  const description = [caption, hashtags].filter(Boolean).join("\n\n");
  const jobTitle = cleanPostTitle(caption, "workplace");

  const { data, error } = await supabase
    .from("posts")
    .insert({
      user_id: userId,
      tag: "hiring",
      post_kind: "workplace",
      is_workplace_video: true,
      job_title: jobTitle,
      description,
      category: null,
      video_url: upload.videoUrl,
      thumbnail_url: upload.thumbnailUrl,
      is_public: true,
      hidden_from_feed: false,
    })
    .select("id")
    .single();
  if (error) return { id: null, error: friendlySpamError(error, "Could not post") };
  input.onUploadProgress?.completeStage();
  return { id: data.id, error: null };
}

/**
 * Columns a feed card needs. Explicit instead of select("*") so
 * feed pages never haul columns no card reads.
 */
export const FEED_POST_SELECT =
  "id, user_id, tag, job_title, description, category, job_type, salary, " +
  "pay_amount, pay_amount_max, pay_currency, pay_period, expires_at, " +
  "city, country, video_url, thumbnail_url, is_public, hidden_from_feed, " +
  "created_at, post_kind, is_workplace_video, work_arrangement, " +
  "experience_level, openings, apply_url, deadline, immediate_start, " +
  "desired_role, preferred_location, full_address, address_visibility";

const AUTHOR_SELECT =
  "user_id, full_name, avatar_url, role, company_name, company_logo_url, active_mode";

/** Author profiles for a set of user ids, chunked to 100 per query. */
export async function fetchAuthorProfiles(
  userIds: readonly string[]
): Promise<Record<string, AuthorProfile>> {
  const authors: Record<string, AuthorProfile> = {};
  for (const chunk of chunkIds(userIds)) {
    const { data: profs } = await supabase
      .from("public_profiles")
      .select(AUTHOR_SELECT)
      .in("user_id", chunk);
    (profs || []).forEach((p) => {
      authors[p.user_id] = p as AuthorProfile;
    });
  }
  return authors;
}

/**
 * Author filter facts (languages, availability, intro video) for
 * the given authors only, chunked. Falls back to the pre-4.2
 * columns while that migration is not applied yet.
 */
export async function fetchAuthorMeta(
  userIds: readonly string[]
): Promise<Record<string, AuthorMeta>> {
  const map: Record<string, AuthorMeta> = {};
  interface MetaRow {
    user_id: string;
    languages?: string[] | null;
    availability?: string | null;
    availability_date?: string | null;
    intro_video_url?: string | null;
  }
  for (const chunk of chunkIds(userIds)) {
    const first = await supabase
      .from("public_profiles")
      .select("user_id, languages, availability, availability_date, intro_video_url")
      .in("user_id", chunk);
    let data = first.data as MetaRow[] | null;
    if (first.error) {
      const fallback = await supabase
        .from("public_profiles")
        .select("user_id, intro_video_url")
        .in("user_id", chunk);
      data = fallback.data as MetaRow[] | null;
    }
    for (const row of data ?? []) {
      map[row.user_id] = {
        languages: Array.isArray(row.languages) ? row.languages : [],
        availability: row.availability || "",
        availabilityDate: row.availability_date || null,
        hasIntroVideo: Boolean(row.intro_video_url),
      };
    }
  }
  return map;
}

/**
 * Open-to-work post facts for the candidate directory, fetched
 * for the listed seekers directly (chunked) instead of derived
 * from every loaded feed post.
 */
export async function fetchSeekerPostMeta(
  seekerIds: readonly string[]
): Promise<Record<string, SeekerPostMeta>> {
  const map: Record<string, SeekerPostMeta> = {};
  for (const chunk of chunkIds(seekerIds)) {
    const { data } = await supabase
      .from("posts")
      .select("user_id, category, job_type, video_url, created_at")
      .eq("post_kind", "open_to_work")
      .in("user_id", chunk)
      .order("created_at", { ascending: false });
    interface MetaPostRow {
      user_id: string;
      category: string | null;
      job_type: string | null;
      video_url: string | null;
    }
    for (const row of (data ?? []) as MetaPostRow[]) {
      if (!map[row.user_id]) {
        map[row.user_id] = {
          category: row.category || "",
          jobType: String(row.job_type || ""),
          hasVideo: Boolean(row.video_url),
        };
      }
    }
  }
  return map;
}

export interface FeedQuery {
  isHiring: boolean;
  segment: FeedSegment;
  filters: FeedFilters;
  userId: string | null;
}

/** Pagination cursor across the segment's priority groups. */
export interface FeedCursor {
  groupIndex: number;
  offset: number;
}

export const INITIAL_FEED_CURSOR: FeedCursor = { groupIndex: 0, offset: 0 };

interface GroupPageResult {
  rows: DbPostRow[];
  total: number;
}

/** Shared feed filters: visibility, segment kinds, expiry, structured filters. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFeedFilters(q: any, query: FeedQuery, group: FeedKindGroup): any {
  let out = q
    .eq("is_public", true)
    .eq("hidden_from_feed", false)
    .or(groupOrFilter(group))
    .or(expiryGuardOr());
  if (query.userId) {
    // Seeker side keeps your own employer job visible (card shows
    // Manage Job, never Apply); every other own post stays hidden.
    out = query.isHiring
      ? out.neq("user_id", query.userId)
      : out.or(
          `user_id.neq.${query.userId},post_kind.eq.hiring,` +
          `and(post_kind.is.null,tag.eq.hiring,is_workplace_video.eq.false)`,
        );
  }
  const f = query.filters;
  if (f.country) out = out.eq("country", f.country);
  if (f.city) out = out.eq("city", f.city);
  if (f.category) out = out.eq("category", f.category);
  if (f.jobType) out = out.or(jobTypeOrFilter(f.jobType));
  return out;
}

/**
 * One server page inside one priority group. Segment kinds,
 * structured filters (country, city, category, job type) and
 * the job-expiry rule are applied in the query; the exact total
 * rides along for honest counts.
 */
async function fetchGroupPage(
  query: FeedQuery,
  group: FeedKindGroup,
  offset: number,
  limit: number
): Promise<GroupPageResult> {
  const q = applyFeedFilters(
    supabase.from("posts").select(FEED_POST_SELECT, { count: "exact" }),
    query,
    group
  );
  const { data, count, error } = await q
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error || !data) return { rows: [], total: 0 };
  return { rows: data as unknown as DbPostRow[], total: count ?? data.length };
}

/** Exact head count for one kind under the feed filters. */
async function fetchKindTotal(query: FeedQuery, kind: FeedKindGroup["kinds"][number]): Promise<number> {
  const q = applyFeedFilters(
    supabase.from("posts").select("id", { count: "exact", head: true }),
    query,
    { kinds: [kind] }
  );
  const { count, error } = await q;
  return error ? 0 : count ?? 0;
}

/** Client-side re-check of one server row (defence in depth). */
function rowPassesFeedGuards(row: DbPostRow, query: FeedQuery, group: FeedKindGroup): boolean {
  if (row.hidden_from_feed) return false;
  if (query.userId && row.user_id === query.userId) return false;
  const post = dbRowToVideoPost(row);
  if (!group.kinds.includes(postKindOf(post))) return false;
  if (isExpiringJobPost(post)) {
    return isJobAcceptingApplications({
      deadline: row.deadline ?? null,
      expires_at: row.expires_at ?? null,
      created_at: row.created_at ?? null,
      is_public: true,
      hidden_from_feed: false,
    });
  }
  return true;
}

export interface FeedPageResult {
  rows: DbPostRow[];
  cursor: FeedCursor;
  hasMore: boolean;
  /** Exact per-kind totals across all groups (server head counts). */
  totals: FeedCounts;
}

/**
 * Fetch the next feed page (20 posts) in priority order, topping
 * up across priority groups so a page is full whenever more
 * posts exist. Rows are returned raw; the caller batches author
 * profiles, stats and posters for the page. Exact per-kind
 * totals are counted on the first page only (withTotals) and
 * reused by the caller afterwards.
 */
export async function fetchFeedPage(
  query: FeedQuery,
  cursor: FeedCursor,
  options?: { pageSize?: number; withTotals?: boolean }
): Promise<FeedPageResult> {
  const pageSize = options?.pageSize ?? FEED_PAGE_SIZE;
  const groups = segmentGroups(query.isHiring, query.segment);
  const totals: FeedCounts = { jobs: 0, openToWork: 0, workplace: 0, community: 0, total: 0 };
  const rows: DbPostRow[] = [];
  let { groupIndex, offset } = cursor;
  const groupTotals: number[] = [];

  while (rows.length < pageSize && groupIndex < groups.length) {
    const group = groups[groupIndex];
    const wanted = pageSize - rows.length;
    const page = await fetchGroupPage(query, group, offset, wanted);
    groupTotals[groupIndex] = page.total;
    offset += page.rows.length;
    for (const row of page.rows) {
      if (rowPassesFeedGuards(row, query, group)) rows.push(row);
    }
    if (page.rows.length < wanted || offset >= page.total) {
      groupIndex += 1;
      offset = 0;
    }
    // The offset advances by raw rows, so the loop always makes
    // progress even if the client re-check drops a row.
  }

  if (options?.withTotals) {
    const kinds = [...new Set(groups.flatMap((g) => g.kinds))];
    const counts = await Promise.all(kinds.map((kind) => fetchKindTotal(query, kind)));
    kinds.forEach((kind, i) => {
      if (kind === "hiring") totals.jobs = counts[i];
      else if (kind === "open_to_work") totals.openToWork = counts[i];
      else if (kind === "workplace") totals.workplace = counts[i];
      else totals.community = counts[i];
      totals.total += counts[i];
    });
  }

  const hasMore =
    groupIndex < groups.length &&
    (groupIndex < groups.length - 1 ||
      offset < (groupTotals[groupIndex] ?? Number.POSITIVE_INFINITY));

  return {
    rows,
    cursor: { groupIndex, offset },
    hasMore,
    totals,
  };
}

export interface FeedSearchResult {
  posts: VideoPost[];
  authorMeta: Record<string, AuthorMeta>;
  /** True when a cap stopped the scan before the server ran out. */
  truncated: boolean;
}

/**
 * Search mode: scan server pages newest-first (segment and
 * structured filters in the query), then apply the exact old
 * client pipeline (expiry, author filters, tokenised search,
 * priority sort). Stops at 200 matches or 1000 scanned posts.
 * Author profiles and meta are fetched chunked for scanned
 * authors only.
 */
export async function fetchFeedSearch(
  query: FeedQuery & { search: string; viewerCity: string }
): Promise<FeedSearchResult> {
  const groups = segmentGroups(query.isHiring, query.segment);
  const scanned: DbPostRow[] = [];
  let truncated = false;

  outer: for (const group of groups) {
    let offset = 0;
    for (;;) {
      const page = await fetchGroupPage(query, group, offset, SEARCH_SCAN_PAGE);
      offset += page.rows.length;
      for (const row of page.rows) {
        if (rowPassesFeedGuards(row, query, group)) scanned.push(row);
      }
      if (scanned.length >= SEARCH_SCAN_CAP) {
        truncated = offset < page.total;
        break outer;
      }
      if (page.rows.length < SEARCH_SCAN_PAGE || offset >= page.total) break;
    }
  }

  const authorIds = scanned.map((r) => r.user_id);
  const [authors, authorMeta] = await Promise.all([
    fetchAuthorProfiles(authorIds),
    fetchAuthorMeta(authorIds),
  ]);
  const posts = scanned.map((r) => dbRowToVideoPost(r, authors[r.user_id]));
  const matches = filterFeedPostsClient(posts, {
    userId: query.userId,
    isHiring: query.isHiring,
    segment: query.segment,
    search: query.search,
    filters: query.filters,
    authorMeta,
    viewerCity: query.viewerCity,
  });
  if (matches.length > SEARCH_MATCH_CAP) truncated = true;
  return { posts: matches.slice(0, SEARCH_MATCH_CAP), authorMeta, truncated };
}

/** Posts by id (Saved Jobs backfill), chunked, newest first. */
export async function fetchPostsByIds(ids: readonly string[]): Promise<VideoPost[]> {
  const rows: DbPostRow[] = [];
  for (const chunk of chunkIds(ids)) {
    const { data } = await supabase
      .from("posts")
      .select(FEED_POST_SELECT)
      .in("id", chunk)
      .order("created_at", { ascending: false });
    if (data) rows.push(...(data as unknown as DbPostRow[]));
  }
  const authors = await fetchAuthorProfiles(rows.map((r) => r.user_id));
  return rows.map((r) => dbRowToVideoPost(r, authors[r.user_id]));
}

export async function fetchUserPosts(userId: string): Promise<VideoPost[]> {
  const { data: rows, error } = await supabase
    .from("posts")
    .select(FEED_POST_SELECT)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error || !rows) return [];
  const { data: prof } = await supabase
    .from("public_profiles")
    .select("user_id, full_name, avatar_url, role, company_name, company_logo_url, active_mode")
    .eq("user_id", userId)
    .maybeSingle();
  return (rows as unknown as DbPostRow[]).map((r) => dbRowToVideoPost(r, prof as AuthorProfile | null));
}

export async function deletePost(id: string): Promise<{ error: string | null }> {
  const { error } = await supabase.from("posts").delete().eq("id", id);
  return { error: error?.message || null };
}

/**
 * Fetch one post, keeping "the fetch failed" apart from "no
 * such post": a transient error must never read as a deleted
 * post on the detail page (2026-12-26).
 */
export async function fetchPostByIdResult(
  id: string,
): Promise<{ row: DbPostRow | null; error: string | null }> {
  try {
    const { data, error } = await supabase
      .from("posts")
      .select(FEED_POST_SELECT)
      .eq("id", id)
      .maybeSingle();
    if (error) return { row: null, error: error.message };
    return { row: (data as unknown as DbPostRow) ?? null, error: null };
  } catch (err) {
    return { row: null, error: err instanceof Error ? err.message : "fetch failed" };
  }
}

export async function fetchPostById(id: string): Promise<DbPostRow | null> {
  const { row } = await fetchPostByIdResult(id);
  return row;
}

export interface UpdatePostInput {
  jobTitle: string;
  description: string;
  category: string;
  jobType: VideoPost["jobType"] | VideoPost["jobType"][];
  salary?: string;
  /** Step 3.4 structured pay; undefined leaves stored pay untouched. */
  pay?: StructuredPay;
  city: string;
  country: string;
  /**
   * Job status lives in is_public/hidden_from_feed (paused =
   * hidden, closed = not public). Leave undefined on edit so
   * saving changes never reactivates a paused or closed job.
   */
  isPublic?: boolean;
  hiddenFromFeed?: boolean;
  workArrangement?: "remote" | "hybrid" | "onsite";
  experienceLevel?: string;
  openings?: number;
  deadline?: string;
  fullAddress?: string;
  addressVisibility?: "full" | "area" | "hidden";
  videoFile?: File | null;
  /** Staged upload progress (preparing/uploading/finishing). */
  onUploadProgress?: UploadProgressReporter;
  /** Background preparation started when the video was picked. */
  videoPreparation?: VideoPreparationHandle | null;
}

export async function updatePost(
  id: string,
  input: UpdatePostInput
): Promise<{ error: string | null }> {
  const userId = await resolveFreshUserId();
  if (!userId) return { error: "You must be signed in to update a post." };

  const payText = input.pay ? formatStructuredPay(input.pay) : "";
  const updates: Record<string, any> = {
    job_title: input.jobTitle.trim(),
    description: input.description.trim() || null,
    category: input.category || null,
    job_type: normalizeJobTypesForDb(input.jobType),
    salary: payText || input.salary?.trim() || null,
    city: input.city,
    country: input.country,
    work_arrangement: input.workArrangement || null,
    experience_level: input.experienceLevel?.trim() || null,
    openings: input.openings ?? null,
    deadline: input.deadline || null,
    full_address: input.fullAddress?.trim() || null,
  };
  // Only write status/address-visibility when the caller means
  // to change them. Editing a job must keep its paused/closed
  // status and its chosen address visibility untouched.
  if (input.isPublic !== undefined) updates.is_public = input.isPublic;
  if (input.hiddenFromFeed !== undefined) updates.hidden_from_feed = input.hiddenFromFeed;
  if (input.addressVisibility !== undefined)
    updates.address_visibility = input.addressVisibility;
  if (input.pay) {
    updates.pay_amount = input.pay.amount ?? null;
    updates.pay_amount_max = input.pay.amountMax ?? null;
    updates.pay_currency = input.pay.currency ?? null;
    updates.pay_period = input.pay.period ?? null;
  }
  // A changed deadline moves the expiry with it (Step 3.4).
  if (input.deadline) {
    updates.expires_at = expiryForNewJob(input.deadline);
  }

  if (input.videoFile) {
    const upload = await uploadPostVideoWithThumbnail(input.videoFile, userId, input.onUploadProgress, input.videoPreparation);
    if (upload.error || !upload.videoUrl) return { error: upload.error || "Video upload failed" };
    updates.video_url = upload.videoUrl;
    updates.thumbnail_url = upload.thumbnailUrl;
  } else {
    input.onUploadProgress?.setStage("finishing");
  }

  let { error } = await supabase.from("posts").update(updates as any).eq("id", id);
  if (error && isMissingStep34Column(error)) {
    delete updates.pay_amount;
    delete updates.pay_amount_max;
    delete updates.pay_currency;
    delete updates.pay_period;
    delete updates.expires_at;
    ({ error } = await supabase.from("posts").update(updates as any).eq("id", id));
  }
  if (!error) input.onUploadProgress?.completeStage();
  return { error: error?.message || null };
}
export interface UpdateFeedPostInput extends FeedPostUpdateInput {
  videoFile?: File | null;
  onUploadProgress?: UploadProgressReporter;
  videoPreparation?: VideoPreparationHandle | null;
}

/**
 * Edit a workplace/community/open-to-work post in place.
 * Unlike updatePost (jobs), this never writes job title fields,
 * category, pay, openings, deadline, address, or a required
 * location, so an old workplace post with no city/country can
 * have its caption edited and video replaced without the job
 * form blocking on "Please add a location."
 */
export async function updateFeedPost(
  id: string,
  input: UpdateFeedPostInput,
): Promise<{ error: string | null }> {
  const userId = await resolveFreshUserId();
  if (!userId) return { error: "You must be signed in to update a post." };
  if (!input.caption.trim()) return { error: "Add a short caption." };

  const updates = buildFeedPostUpdate(input);
  if (input.videoFile) {
    const upload = await uploadPostVideoWithThumbnail(
      input.videoFile,
      userId,
      input.onUploadProgress,
      input.videoPreparation,
    );
    if (upload.error || !upload.videoUrl) {
      return { error: upload.error || "Video upload failed" };
    }
    updates.video_url = upload.videoUrl;
    updates.thumbnail_url = upload.thumbnailUrl;
  } else {
    input.onUploadProgress?.setStage("finishing");
  }

  const { error } = await supabase.from("posts").update(updates as never).eq("id", id);
  if (!error) input.onUploadProgress?.completeStage();
  return { error: error?.message || null };
}
