import { create } from "zustand";
import {
  fetchProfileRow,
  isMissingBioUserEditedColumn,
  isMissingBlurPhoneColumn,
  isMissingBlurredResumeColumn,
  isMissingCompanyLocationColumn,
  isMissingStep42Columns,
  isMissingAvailabilityDateColumn,
  OWN_PROFILE_SELECT,
} from "@/lib/profileFields";
import { emptyExperiences as mockExperiences, emptyPosts as mockPosts } from "./models";
import type { Experience, VideoPost } from "./models";
import { supabase } from "@/integrations/supabase/client";
import { awaitCurrentUserId, getCurrentUser, resolveFreshUserId } from "@/lib/authCache";
import {
  dbRowToVideoPost,
  fetchAuthorMeta,
  fetchAuthorProfiles,
  fetchFeedPage,
  fetchFeedSearch,
  fetchUserPosts,
  deletePost as deletePostDb,
  INITIAL_FEED_CURSOR,
  type AuthorProfile,
  type FeedCursor,
  type FeedQuery,
} from "./posts";
import { dedupePostsById, countByKind, type FeedCounts, type FeedSegment } from "./feedCards";
import {
  FEED_PAGE_SIZE,
  feedKeyOf,
  mergeFeedPages,
  usesClientOnlyFilters,
  type PostStats,
} from "./feedData";
import { fetchPostStats } from "./interactions";
import { signPosterUrls } from "./videoUrl";
import {
  baseVideoMimeType,
  prepareVideoForUpload,
  preparedVideoExtension,
  reportUploadStage,
  VIDEO_TOO_LARGE_MESSAGE,
} from "@/lib/videoUpload";
import { MAX_VIDEO_BYTES } from "@/lib/videoCompress";
import type { UploadProgressReporter } from "@/lib/videoUploadProgress";
import { isRealThumbnail } from "./videoPoster";
import { ensureAvatarUploaded, migrateLegacyAvatars } from "./avatarImage";
import type { AuthorMeta, FeedFilters } from "./searchFilters";
import {
  fetchUserExperiences,
  createExperience,
  updateExperienceDb,
  deleteExperienceDb,
} from "./experiences";
import {
  dedupeResumeExperiences,
  newExperiencesFromResume,
  type ApplyResumeResult,
} from "./applyResumeToProfile";
import { resumeFileNameFromPath } from "./resumeFileMeta";

export interface Skill {
  id: string;
  name: string;
}

export interface Education {
  id: string;
  school: string;
  degree: string;
  field: string;
  startYear: string;
  endYear: string; // "" => Present
}

export interface Certificate {
  id: string;
  name: string;
  issuer: string;
  year: string;
  credentialUrl?: string;
}

export interface ProfileData {
  name: string;
  bio: string;
  /** Step 1.1: true when the bio was written/edited by the user by hand.
   * CV uploads must ask before replacing such a bio. */
  bioUserEdited: boolean;
  city: string;
  country: string;
  companyCity: string;
  companyCountry: string;
  avatarUrl: string;
  introVideoUrl: string;
  companyName: string;
  companyDescription: string;
  companyWebsite: string;
  companyIndustry: string;
  companySize: string;
  companyLogoUrl: string;
  companyLinkedin: string;
  companyTwitter: string;
  companyInstagram: string;
  companyFacebook: string;
  companyTiktok: string;
  companyYoutube: string;
  companyWhatsapp: string;
  resumeUrl: string;
  /** Blurred preview copy of the CV (contact line hidden), shown to
   * signed-in viewers before the candidate applies. Empty when no
   * safe preview copy exists yet. */
  resumeBlurredUrl: string;
  resumeName: string;
  /** Step 1.3: persisted "Blur phone number on CV" preference.
   * Defaults ON; every CV upload/replace path honours it. */
  blurPhoneOnCv: boolean;
  /** Step 4.2: languages the person speaks or works in. Empty = not set. */
  languages: string[];
  /** Step 4.2: when a job seeker can start. "" = not set. */
  availability: string;
  /** Exact start date ("2027-01-05") when availability is "from_date". "" otherwise. */
  availabilityDate: string;
  skills: Skill[];
  education: Education[];
  certificates: Certificate[];
}

const uid = () => Math.random().toString(36).slice(2, 10);

// Sort: current ("Present" / no endDate) first, then by endDate desc, then startDate desc
export const sortExperiencesByDate = (items: Experience[]): Experience[] => {
  return [...items].sort((a, b) => {
    if (a.isCurrent && !b.isCurrent) return -1;
    if (!a.isCurrent && b.isCurrent) return 1;
    const aEnd = a.endDate ?? "9999-99";
    const bEnd = b.endDate ?? "9999-99";
    if (aEnd !== bEnd) return bEnd.localeCompare(aEnd);
    return b.startDate.localeCompare(a.startDate);
  });
};

/** Everything the Feed needs to (re)load one view of the feed. */
export interface FeedViewInput {
  isHiring: boolean;
  segment: FeedSegment;
  search: string;
  filters: FeedFilters;
  viewerCity: string;
  userId: string | null;
}

interface ProfileStore {
  profile: ProfileData;
  experiences: Experience[];
  posts: VideoPost[];
  userId: string | null;
  loading: boolean;
  // Paginated feed cache (Performance PR A). Loaded pages stay
  // here across tab returns; a segment/search/filter change
  // resets them. `posts` holds the loaded feed posts (plus the
  // viewer's own posts merged by loadMyPostsFromDb).
  feedKey: string | null;
  feedLoaded: boolean;
  feedMode: "browse" | "search";
  feedCursor: FeedCursor;
  feedHasMore: boolean;
  feedTotals: FeedCounts;
  feedTruncated: boolean;
  feedVisibleCount: number;
  feedLoading: boolean;
  feedLoadingMore: boolean;
  feedStats: Record<string, PostStats>;
  feedPosters: Record<string, string>;
  authorMeta: Record<string, AuthorMeta>;
  feedAuthors: Record<string, AuthorProfile>;
  feedQuery: (FeedQuery & { search: string; viewerCity: string }) | null;
  ensureFeed: (input: FeedViewInput) => Promise<void>;
  loadMoreFeed: () => Promise<void>;
  /** True once the first profile load finished (success or
   * failure). Pages show skeletons until then instead of
   * placeholder names and counts. */
  profileLoaded: boolean;
  // hydration / persistence
  loadProfileFromDb: () => Promise<void>;
  saveProfileToDb: (
    onVideoProgress?: UploadProgressReporter,
  ) => Promise<{ error: string | null }>;
  loadPostsFromDb: () => Promise<void>;
  loadMyPostsFromDb: () => Promise<void>;
  loadMyExperiencesFromDb: () => Promise<void>;
  // profile
  updateProfile: (patch: Partial<ProfileData>) => void;
  // skills
  addSkill: (name: string) => void;
  removeSkill: (id: string) => void;
  // education
  addEducation: (edu: Omit<Education, "id">) => void;
  updateEducation: (id: string, patch: Partial<Education>) => void;
  removeEducation: (id: string) => void;
  // certificates
  addCertificate: (cert: Omit<Certificate, "id">) => void;
  updateCertificate: (id: string, patch: Partial<Certificate>) => void;
  removeCertificate: (id: string) => void;
  // experience videos
  addExperience: (exp: Omit<Experience, "id">) => Promise<{ error: string | null }>;
  updateExperience: (id: string, patch: Partial<Experience>) => Promise<{ error: string | null }>;
  removeExperience: (id: string) => Promise<{ error: string | null }>;
  applyResumeFromFile: (file: File) => Promise<ApplyResumeResult>;
  /** Extract and parse CV text without analysing (2026-12-21 sequencing:
   * the file is saved first, then analysis runs with the stored path). */
  parseResumeFile: (file: File) => Promise<{
    text: string;
    parsed: import("./resumeParse").ParsedResume;
    needsStoredCvAnalysis: boolean;
  }>;
  /** Apply an AI analysis result (bio, skills, languages, location,
   * experiences) to the profile and persist experiences. */
  applyAiResumeResult: (
    ai: import("./resumeAnalyze").ResumeAiProfile,
    parsed: import("./resumeParse").ParsedResume
  ) => Promise<ApplyResumeResult>;
  /** Step 1.1: CV text extracted at upload time and retained via
   * resumeTextCache, instead of re-extracting from the stored PDF, whose
   * phone-blurred copy is image-only and has no text layer. */
  resumeText: string;
  setResumeText: (text: string) => void;
  /** Intro video file already prepared and verified at pick time.
   * Save uploads this exact file; it is never re-probed or
   * re-converted. Held outside ProfileData so it is never
   * serialised into drafts. */
  pendingIntroVideoFile: File | null;
  setPendingIntroVideoFile: (file: File | null) => void;
  // Step 1.1 bio review (Accept / Edit / Discard after a CV upload)
  // posts
  removePost: (id: string) => Promise<void>;
}

// Parse "City, Country" stored in profiles.location into separate fields.
const parseLocation = (loc: string | null | undefined): { city: string; country: string } => {
  if (!loc) return { city: "", country: "" };
  const parts = loc.split(",").map((s) => s.trim());
  if (parts.length >= 2) return { city: parts[0], country: parts.slice(1).join(", ") };
  return { city: "", country: parts[0] };
};

const formatLocation = (city: string, country: string): string =>
  [city, country].filter(Boolean).join(", ");

/** Location fields for the active profile mode. */
export function profileLocationForMode(
  profile: Pick<ProfileData, "city" | "country" | "companyCity" | "companyCountry">,
  mode: "hiring" | "job_seeker"
): { city: string; country: string } {
  if (mode === "hiring") {
    return { city: profile.companyCity, country: profile.companyCountry };
  }
  return { city: profile.city, country: profile.country };
}

const INTRO_VIDEO_BUCKET = "post-videos";
const RESUME_BUCKET = "resumes";

/**
 * Base MIME type and container extension helpers live in
 * videoUpload.ts so every upload path stores videos the same way.
 * Re-exported here for the intro-video tests and callers.
 */
export { baseVideoMimeType, preparedVideoExtension };

/**
 * Upload an intro video that pick-time preparation already produced
 * and verified. The file goes to storage exactly as prepared: no
 * second probe, no second conversion. Re-running the pipeline on a
 * MediaRecorder WebM/MP4 output can misjudge it as unplayable (the
 * container reports no usable duration and seek-based decode checks
 * fail), which broke Save after a successful pick-time compression.
 */
export async function uploadPreparedIntroVideo(
  file: File,
  userId: string,
  reporter?: UploadProgressReporter,
  deps: {
    upload?: (
      path: string,
      file: File,
      contentType: string,
    ) => Promise<{ error: { message: string } | null }>;
  } = {},
): Promise<{ url: string; error: string | null }> {
  if (file.size > MAX_VIDEO_BYTES) {
    return { url: "", error: VIDEO_TOO_LARGE_MESSAGE };
  }
  reportUploadStage(reporter, file.size);
  // Live session owns the storage path (RLS: first folder = auth.uid()).
  const ownerId = await resolveFreshUserId();
  if (!ownerId) return { url: "", error: "You must be signed in to upload a video." };
  void userId;
  const path = `${ownerId}/intro/${Date.now()}.${preparedVideoExtension(file)}`;
  const contentType = baseVideoMimeType(file.type);
  const upload =
    deps.upload ??
    (async (p: string, f: File, ct: string) => {
      const { error } = await supabase.storage
        .from(INTRO_VIDEO_BUCKET)
        .upload(p, f, { contentType: ct, upsert: true });
      return { error };
    });
  const { error } = await upload(path, file, contentType);
  if (error) return { url: "", error: error.message };
  // Step 1.2: store the storage path, not a public URL. Playback signs
  // it on demand (useSecureVideoUrl); old public URLs keep working
  // because the signer parses them back to paths.
  return { url: path, error: null };
}

/**
 * If the intro video URL is a data: URL (freshly picked from device),
 * upload it to storage and return the public URL.
 * Otherwise return the URL as-is (already-stored URL or empty).
 *
 * When `preparedFile` is present it is the exact file pick-time
 * preparation produced and verified, so it uploads directly. The
 * full pipeline below only runs for legacy data URLs that never went
 * through pick-time preparation (for example a restored draft).
 */
export async function ensureIntroVideoUploaded(
  url: string,
  userId: string,
  reporter?: UploadProgressReporter,
  preparedFile?: File | null,
): Promise<{ url: string; error: string | null }> {
  if (!url || !url.startsWith("data:")) return { url, error: null };
  if (preparedFile) {
    return uploadPreparedIntroVideo(preparedFile, userId, reporter);
  }
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    // Legacy path: this data URL never went through pick-time
    // preparation, so run the full pipeline: probe, 60s cap,
    // compress/convert, with all guards.
    const ext0 = (blob.type.split("/")[1] || "mp4").split(";")[0];
    const file = new File([blob], `intro.${ext0}`, { type: blob.type });
    const prepared = await prepareVideoForUpload(file, reporter);
    if (prepared.ok === false) return { url: "", error: prepared.error };
    return uploadPreparedIntroVideo(prepared.file, userId, reporter);
  } catch (e: any) {
    return { url: "", error: e?.message || "Failed to upload intro video" };
  }
}

/**
 * If the resume URL is a data: URL (freshly picked from device),
 * upload it to the resumes bucket and return its public URL.
 */
async function ensureResumeUploaded(
  url: string,
  userId: string,
  kind: "original" | "blurred" = "original",
  originalName = ""
): Promise<{ url: string; error: string | null }> {
  if (!url || !url.startsWith("data:")) return { url, error: null };
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    // The blurred preview copy carries the resume-blurred- prefix: the
    // storage policy lets any signed-in user sign those objects, while
    // originals stay owner-or-active-application only.
    const ext =
      kind === "blurred"
        ? "pdf"
        : blob.type === "application/pdf"
          ? "pdf"
          : blob.type.includes("wordprocessingml")
            ? "docx"
            : blob.type === "text/plain"
              ? "txt"
              : blob.type === "text/html"
                ? "html"
                : blob.type.startsWith("image/")
                  ? blob.type.split("/")[1].replace("jpeg", "jpg")
                  : "pdf";
    const { resumeStorageFileName } = await import("./resumePreview");
    const path =
      kind === "blurred"
        ? `${userId}/resume-blurred-${Date.now()}.pdf`
        : `${userId}/${resumeStorageFileName(originalName || `Resume.${ext}`, ext)}`;
    const { error } = await supabase.storage
      .from(RESUME_BUCKET)
      .upload(path, blob, { contentType: blob.type || "application/pdf", upsert: true });
    if (error) return { url: "", error: error.message };
    // Step 1.2: store the storage path, not a public URL. The resumes
    // bucket is private; CVs are opened via 5-minute signed URLs after
    // the access check. Old public URLs keep working (parsed to paths).
    return { url: path, error: null };
  } catch (e: any) {
    return { url: "", error: e?.message || "Failed to upload resume" };
  }
}

/** Guards against a slow feed load landing after a newer one. */
let feedLoadToken = 0;

/** Turn raw feed rows into posts, fetching only uncached authors. */
async function buildFeedPosts(
  rows: Parameters<typeof dbRowToVideoPost>[0][],
  cachedAuthors: Record<string, AuthorProfile>
): Promise<{
  posts: VideoPost[];
  authors: Record<string, AuthorProfile>;
  newAuthorIds: string[];
}> {
  const authorIds = [...new Set(rows.map((r) => r.user_id))];
  const newAuthorIds = authorIds.filter((id) => !cachedAuthors[id]);
  const fetched = newAuthorIds.length ? await fetchAuthorProfiles(newAuthorIds) : {};
  const authors = { ...cachedAuthors, ...fetched };
  return {
    posts: rows.map((r) => dbRowToVideoPost(r, authors[r.user_id])),
    authors,
    newAuthorIds,
  };
}

/** Batched stats + signed posters for a page of posts. */
async function batchCardData(posts: VideoPost[]): Promise<{
  stats: Record<string, PostStats>;
  posters: Record<string, string>;
}> {
  if (posts.length === 0) return { stats: {}, posters: {} };
  const thumbs = posts
    .map((p) => (isRealThumbnail(p.thumbnail) ? p.thumbnail : null))
    .filter(Boolean) as string[];
  const [stats, signed] = await Promise.all([
    fetchPostStats(posts.map((p) => p.id)),
    signPosterUrls(thumbs),
  ]);
  const posters: Record<string, string> = {};
  for (const p of posts) {
    const url = signed[p.thumbnail?.trim() ?? ""];
    if (url) posters[p.id] = url;
  }
  return { stats, posters };
}

// Generation guard (2026-12-25 signup CV race): a profile load that
// started before a CV patch was applied must not land afterwards
// and overwrite the filled fields with a stale snapshot.
let profileMutationGeneration = 0;

export const useProfileStore = create<ProfileStore>((set, get) => ({
  profile: {
    name: "",
    bio: "",
    bioUserEdited: false,
    city: "",
    country: "",
    companyCity: "",
    companyCountry: "",
    avatarUrl: "",
    introVideoUrl: "",
    companyName: "",
    companyDescription: "",
    companyWebsite: "",
    companyIndustry: "",
    companySize: "",
    companyLogoUrl: "",
    companyLinkedin: "",
    companyTwitter: "",
    companyInstagram: "",
    companyFacebook: "",
    companyTiktok: "",
    companyYoutube: "",
    companyWhatsapp: "",
    resumeUrl: "",
    resumeBlurredUrl: "",
    resumeName: "",
    blurPhoneOnCv: true,
    languages: [],
    availability: "",
    availabilityDate: "",
    skills: [],
    education: [],
    certificates: [],
  },
  experiences: [],
  posts: [],
  userId: null,
  loading: false,
  feedKey: null,
  feedLoaded: false,
  feedMode: "browse",
  feedCursor: INITIAL_FEED_CURSOR,
  feedHasMore: true,
  feedTotals: { jobs: 0, openToWork: 0, workplace: 0, community: 0, total: 0 },
  feedTruncated: false,
  feedVisibleCount: FEED_PAGE_SIZE,
  feedLoading: false,
  feedLoadingMore: false,
  feedStats: {},
  feedPosters: {},
  authorMeta: {},
  feedAuthors: {},
  feedQuery: null,
  profileLoaded: false,
  resumeText: "",
  setResumeText: (text) => set({ resumeText: text }),
  pendingIntroVideoFile: null,
  setPendingIntroVideoFile: (file) => set({ pendingIntroVideoFile: file }),

  loadProfileFromDb: async () => {
    const generationAtStart = profileMutationGeneration;
    set({ loading: true });
    const userId = await awaitCurrentUserId();
    if (!userId) {
      set({ loading: false, userId: null, profileLoaded: true });
      return;
    }
    const { data, error } = await fetchProfileRow(userId, OWN_PROFILE_SELECT);
    if (error) {
      console.error("loadProfileFromDb error", error);
      set({ loading: false, userId, profileLoaded: true });
      return;
    }
    const { city, country } = parseLocation(data?.location);
    const { city: companyCity, country: companyCountry } = parseLocation(
      (data as { company_location?: string | null })?.company_location
    );

    // Restore pending draft saved before sign-in (if any)
    let pending: Partial<ProfileData> | null = null;
    try {
      const raw = sessionStorage.getItem("hr_pending_profile");
      if (raw) pending = JSON.parse(raw) as Partial<ProfileData>;
    } catch { /* best effort: ignore failure */ }

    // Load skills, education, certificates in parallel
    const [skillsRes, eduRes, certsRes] = await Promise.all([
      supabase.from("user_skills").select("id, name").eq("user_id", userId).order("created_at", { ascending: true }),
      supabase.from("user_education").select("id, school, degree, field, start_year, end_year").eq("user_id", userId).order("created_at", { ascending: true }),
      supabase.from("user_certificates").select("id, name, issuer, year, credential_url").eq("user_id", userId).order("created_at", { ascending: true }),
    ]);

    const skills: Skill[] = (skillsRes.data || []).map((r: any) => ({ id: r.id, name: r.name }));
    const education: Education[] = (eduRes.data || []).map((r: any) => ({
      id: r.id,
      school: r.school || "",
      degree: r.degree || "",
      field: r.field || "",
      startYear: r.start_year || "",
      endYear: r.end_year || "",
    }));
    const certificates: Certificate[] = (certsRes.data || []).map((r: any) => ({
      id: r.id,
      name: r.name || "",
      issuer: r.issuer || "",
      year: r.year || "",
      credentialUrl: r.credential_url || undefined,
    }));

    const dbResumeUrl = (data as any)?.resume_url || "";
    const pendingSafe = pending ? { ...pending } : null;
    if (pendingSafe && !pendingSafe.resumeUrl) {
      delete pendingSafe.resumeUrl;
    }
    if (pendingSafe && !pendingSafe.resumeName) {
      delete pendingSafe.resumeName;
    }

    const { loadCachedResumeText } = await import("./resumeTextCache");

    if (generationAtStart !== profileMutationGeneration) {
      // A newer local change (for example a CV fill) landed while
      // this load was in flight. Discard the stale snapshot.
      set({ loading: false, profileLoaded: true });
      return;
    }

    set((s) => ({
      userId,
      loading: false,
      profileLoaded: true,
      resumeText: s.resumeText || loadCachedResumeText(userId),
      profile: {
        ...s.profile,
        name:
          data?.full_name ||
          (getCurrentUser()?.user_metadata?.full_name as string) ||
          getCurrentUser()?.email?.split("@")[0] ||
          "",
        bio: data?.bio || "",
        bioUserEdited: Boolean((data as any)?.bio_user_edited),
        city,
        country,
        companyCity,
        companyCountry,
        avatarUrl: data?.avatar_url || s.profile.avatarUrl,
        companyName: (data as any)?.company_name || "",
        companyDescription: (data as any)?.company_description || "",
        companyWebsite: (data as any)?.company_website || "",
        companyIndustry: (data as any)?.company_industry || "",
        companySize: (data as any)?.company_size || "",
        companyLogoUrl: (data as any)?.company_logo_url || "",
        companyLinkedin: (data as any)?.company_linkedin || "",
        companyTwitter: (data as any)?.company_twitter || "",
        companyInstagram: (data as any)?.company_instagram || "",
        companyFacebook: (data as any)?.company_facebook || "",
        companyTiktok: (data as any)?.company_tiktok || "",
        companyYoutube: (data as any)?.company_youtube || "",
        companyWhatsapp: (data as any)?.company_whatsapp || "",
        introVideoUrl: (data as any)?.intro_video_url || "",
        resumeUrl: pendingSafe?.resumeUrl || dbResumeUrl,
        resumeBlurredUrl:
          pendingSafe?.resumeBlurredUrl || (data as any)?.resume_blurred_url || "",
        resumeName:
          pendingSafe?.resumeName ||
          // Filename from storage path suffix, any URL form (bare
          // path, public or signed URL). Stale in-memory name must
          // not win over the stored file after a replace + reload.
          resumeFileNameFromPath(dbResumeUrl) ||
          s.profile.resumeName ||
          "",
        blurPhoneOnCv: (data as any)?.blur_phone_on_cv !== false,
        languages: Array.isArray((data as any)?.languages) ? (data as any).languages : [],
        availability: (data as any)?.availability || "",
        availabilityDate: (data as any)?.availability_date || "",
        skills,
        education,
        certificates,
        ...(pendingSafe || {}),
      },
    }));

    // If there was a pending draft, persist it now and clear it
    if (pending) {
      const { error: saveErr } = await get().saveProfileToDb();
      if (!saveErr) {
        try { sessionStorage.removeItem("hr_pending_profile"); } catch { /* best effort: ignore failure */ }
      }
    }

    // Best-effort silent self-migration: a legacy base64 avatar
    // or logo is re-uploaded resized to the avatars bucket in
    // the background. Local state only changes when the value
    // is still the legacy one we migrated.
    const legacyAvatar = data?.avatar_url || "";
    const legacyLogo = (data as any)?.company_logo_url || "";
    void migrateLegacyAvatars({
      userId,
      avatarUrl: legacyAvatar,
      companyLogoUrl: legacyLogo,
    }).then((migrated) => {
      if (!migrated) return;
      set((s) => ({
        profile: {
          ...s.profile,
          avatarUrl:
            migrated.avatarUrl && s.profile.avatarUrl === legacyAvatar
              ? migrated.avatarUrl
              : s.profile.avatarUrl,
          companyLogoUrl:
            migrated.companyLogoUrl && s.profile.companyLogoUrl === legacyLogo
              ? migrated.companyLogoUrl
              : s.profile.companyLogoUrl,
        },
      }));
    });

    // Load this user's experiences from the database
    await get().loadMyExperiencesFromDb();
  },

  saveProfileToDb: async (onVideoProgress) => {
    const { profile, userId } = get();
    if (!userId) return { error: "You must be signed in to save your profile." };

    // Step 3.4: an empty name or invalid company website must be
    // refused with a clear message, never silently "saved".
    const { validateProfileSave } = await import("./profileValidation");
    const validation = validateProfileSave({
      name: profile.name,
      companyWebsite: profile.companyWebsite,
    });
    if (validation.ok === false) return { error: validation.error };

    // 1. Upload intro video if it's a fresh data: URL. A pending
    // prepared file (pick-time preparation already verified it)
    // uploads directly; only legacy data URLs run the full pipeline.
    let introUrl = profile.introVideoUrl;
    if (introUrl && introUrl.startsWith("data:")) {
      const res = await ensureIntroVideoUploaded(
        introUrl,
        userId,
        onVideoProgress,
        get().pendingIntroVideoFile,
      );
      if (res.error) return { error: `Intro video upload failed: ${res.error}` };
      introUrl = res.url;
      // Reflect uploaded URL in state so UI no longer holds the data URL
      set((s) => ({
        profile: { ...s.profile, introVideoUrl: introUrl },
        pendingIntroVideoFile: null,
      }));
    } else if (get().pendingIntroVideoFile) {
      // Video was removed or already stored: drop the stale file.
      set({ pendingIntroVideoFile: null });
    }

    // 1b. Upload resume PDF if it's a fresh data: URL.
    let resumeUrl = profile.resumeUrl;
    if (resumeUrl && resumeUrl.startsWith("data:")) {
      const res = await ensureResumeUploaded(resumeUrl, userId, "original", profile.resumeName);
      if (res.error) return { error: `Resume upload failed: ${res.error}` };
      resumeUrl = res.url;
      set((s) => ({ profile: { ...s.profile, resumeUrl } }));
    }

    // 1b2. Upload the blurred preview copy alongside the original.
    let resumeBlurredUrl = profile.resumeBlurredUrl;
    if (resumeBlurredUrl && resumeBlurredUrl.startsWith("data:")) {
      const res = await ensureResumeUploaded(resumeBlurredUrl, userId, "blurred");
      if (res.error) return { error: `Resume preview upload failed: ${res.error}` };
      resumeBlurredUrl = res.url;
      set((s) => ({ profile: { ...s.profile, resumeBlurredUrl } }));
    }

    // 1c. Upload avatar / company logo data: URLs to the avatars
    // bucket (resized) and store the path. A failed upload keeps
    // the data URL so saving still works before the bucket
    // migration is applied; legacy data URLs keep rendering.
    const avatarUrl = await ensureAvatarUploaded(profile.avatarUrl, userId);
    const companyLogoUrl = await ensureAvatarUploaded(profile.companyLogoUrl, userId);
    if (avatarUrl !== profile.avatarUrl || companyLogoUrl !== profile.companyLogoUrl) {
      set((s) => ({ profile: { ...s.profile, avatarUrl, companyLogoUrl } }));
    }

    // Re-read the latest profile: a CV patch may have landed while
    // uploads above were in flight, and the captured snapshot must
    // not overwrite it.
    const latest = get().profile;
    const payload = {
      user_id: userId,
      full_name: validation.name,
      bio: latest.bio,
      bio_user_edited: latest.bioUserEdited,
      location: formatLocation(latest.city, latest.country),
      company_location: formatLocation(latest.companyCity, latest.companyCountry) || null,
      avatar_url: avatarUrl,
      company_name: latest.companyName || null,
      company_description: latest.companyDescription || null,
      company_website: validation.companyWebsite,
      company_industry: latest.companyIndustry || null,
      company_size: latest.companySize || null,
      company_logo_url: companyLogoUrl || null,
      company_linkedin: latest.companyLinkedin || null,
      company_twitter: latest.companyTwitter || null,
      company_instagram: latest.companyInstagram || null,
      company_facebook: latest.companyFacebook || null,
      company_tiktok: latest.companyTiktok || null,
      company_youtube: latest.companyYoutube || null,
      company_whatsapp: latest.companyWhatsapp || null,
      intro_video_url: introUrl || null,
      resume_url: resumeUrl || null,
      resume_blurred_url: resumeBlurredUrl || null,
      blur_phone_on_cv: latest.blurPhoneOnCv,
      languages: latest.languages,
      availability: latest.availability || null,
      availability_date:
        latest.availability === "from_date" ? latest.availabilityDate || null : null,
    };
    onVideoProgress?.setStage("finishing");
    let { error } = await supabase
      .from("profiles")
      .upsert(payload, { onConflict: "user_id" });

    if (
      error &&
      (isMissingCompanyLocationColumn(error) ||
        isMissingBioUserEditedColumn(error) ||
        isMissingBlurPhoneColumn(error) ||
        isMissingBlurredResumeColumn(error) ||
        isMissingStep42Columns(error) ||
        isMissingAvailabilityDateColumn(error))
    ) {
      // Retry without not-yet-migrated columns so saving keeps working
      // before the migrations are applied.
      const {
        company_location: _omitLocation,
        bio_user_edited: _omitBioFlag,
        blur_phone_on_cv: _omitBlurFlag,
        resume_blurred_url: _omitBlurredResume,
        languages: _omitLanguages,
        availability: _omitAvailability,
        availability_date: _omitAvailabilityDate,
        ...legacyPayload
      } = payload;
      ({ error } = await supabase.from("profiles").upsert(legacyPayload, { onConflict: "user_id" }));
    }

    if (error) {
      console.error("saveProfileToDb error", error);
      return { error: error.message };
    }
    onVideoProgress?.completeStage();

    // Reflect the validated/normalised values in local state.
    set((s) => ({
      profile: {
        ...s.profile,
        name: validation.name,
        companyWebsite: validation.companyWebsite ?? "",
      },
    }));

    // 2. Persist skills, education, certificates with a delete-then-insert
    //    pattern. Simple, atomic-feeling, and easy to keep in sync with UI.
    const skillsRows = latest.skills
      .map((s) => ({ user_id: userId, name: s.name.trim() }))
      .filter((r) => r.name.length > 0);
    const eduRows = latest.education.map((e) => ({
      user_id: userId,
      school: e.school || "",
      degree: e.degree || "",
      field: e.field || "",
      start_year: e.startYear || "",
      end_year: e.endYear || "",
    }));
    const certRows = latest.certificates.map((c) => ({
      user_id: userId,
      name: c.name || "",
      issuer: c.issuer || "",
      year: c.year || "",
      credential_url: c.credentialUrl || null,
    }));

    const [delSkills, delEdu, delCerts] = await Promise.all([
      supabase.from("user_skills").delete().eq("user_id", userId),
      supabase.from("user_education").delete().eq("user_id", userId),
      supabase.from("user_certificates").delete().eq("user_id", userId),
    ]);
    const delErr = delSkills.error || delEdu.error || delCerts.error;
    if (delErr) {
      console.error("saveProfileToDb delete error", delErr);
      return { error: delErr.message };
    }

    const insertResults = await Promise.all([
      skillsRows.length
        ? supabase.from("user_skills").insert(skillsRows)
        : Promise.resolve({ error: null } as { error: any }),
      eduRows.length
        ? supabase.from("user_education").insert(eduRows)
        : Promise.resolve({ error: null } as { error: any }),
      certRows.length
        ? supabase.from("user_certificates").insert(certRows)
        : Promise.resolve({ error: null } as { error: any }),
    ]);
    for (const r of insertResults) {
      if ((r as any).error) {
        console.error("saveProfileToDb insert error", (r as any).error);
        return { error: (r as any).error.message };
      }
    }

    // 3. Reload from DB so local IDs match server IDs.
    await get().loadProfileFromDb();

    return { error: null };
  },

  updateProfile: (patch) => {
    profileMutationGeneration++;
    set((s) => {
      // Step 1.1: a manual bio change marks the bio as user-edited, unless
      // the caller sets the flag explicitly (CV apply / review actions do).
      const bioEditedByHand =
        patch.bio !== undefined &&
        patch.bioUserEdited === undefined &&
        patch.bio !== s.profile.bio;
      return {
        profile: {
          ...s.profile,
          ...patch,
          ...(bioEditedByHand ? { bioUserEdited: true } : {}),
        },
        // Removing the intro video drops its prepared file too, so a
        // later Save can never upload a stale pick.
        ...(patch.introVideoUrl === "" ? { pendingIntroVideoFile: null } : {}),
      };
    });
  },

  addSkill: (name) =>
    set((s) => ({
      profile: { ...s.profile, skills: [...s.profile.skills, { id: uid(), name: name.trim() }] },
    })),
  removeSkill: (id) =>
    set((s) => ({
      profile: { ...s.profile, skills: s.profile.skills.filter((sk) => sk.id !== id) },
    })),

  addEducation: (edu) =>
    set((s) => ({
      profile: { ...s.profile, education: [...s.profile.education, { ...edu, id: uid() }] },
    })),
  updateEducation: (id, patch) =>
    set((s) => ({
      profile: {
        ...s.profile,
        education: s.profile.education.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      },
    })),
  removeEducation: (id) =>
    set((s) => ({
      profile: { ...s.profile, education: s.profile.education.filter((e) => e.id !== id) },
    })),

  addCertificate: (cert) =>
    set((s) => ({
      profile: { ...s.profile, certificates: [...s.profile.certificates, { ...cert, id: uid() }] },
    })),
  updateCertificate: (id, patch) =>
    set((s) => ({
      profile: {
        ...s.profile,
        certificates: s.profile.certificates.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      },
    })),
  removeCertificate: (id) =>
    set((s) => ({
      profile: { ...s.profile, certificates: s.profile.certificates.filter((c) => c.id !== id) },
    })),

  addExperience: async (exp) => {
    const { id, error } = await createExperience({
      title: exp.title,
      company: exp.company,
      startDate: exp.startDate,
      endDate: exp.endDate ?? null,
      isCurrent: exp.isCurrent,
      videoUrl: exp.videoUrl,
      category: exp.category,
    });
    if (error || !id) return { error: error || "Failed to add experience" };
    set((s) => ({
      experiences: sortExperiencesByDate([...s.experiences, { ...exp, id }]),
    }));
    return { error: null };
  },
  updateExperience: async (id, patch) => {
    const current = get().experiences.find((e) => e.id === id);
    if (!current) return { error: "Experience not found" };
    const merged = { ...current, ...patch };
    const { error } = await updateExperienceDb(id, {
      title: merged.title,
      company: merged.company,
      startDate: merged.startDate,
      endDate: merged.endDate ?? null,
      isCurrent: merged.isCurrent,
      videoUrl: merged.videoUrl,
      category: merged.category,
    });
    if (error) return { error };
    set((s) => ({
      experiences: sortExperiencesByDate(
        s.experiences.map((e) => (e.id === id ? merged : e))
      ),
    }));
    return { error: null };
  },
  removeExperience: async (id) => {
    const { error } = await deleteExperienceDb(id);
    if (error) return { error };
    set((s) => ({ experiences: s.experiences.filter((e) => e.id !== id) }));
    return { error: null };
  },

  parseResumeFile: async (file) => {
    const { parseResumeText } = await import("./resumeParse");
    const { extractTextFromResumeFile } = await import("./resumeFormats");
    const { preloadCitiesData } = await import("./locations");

    await preloadCitiesData();
    let text = "";
    try {
      text = await extractTextFromResumeFile(file);
    } catch {
      // A PDF the browser cannot read at all (corrupt text layer,
      // parser failure) must not fail the upload: the file is saved
      // first and the stored CV is analysed server-side instead.
      text = "";
    }
    if (!text || text.length < 40) {
      set({ resumeText: "" });
      return {
        text: "",
        parsed: { skills: [], experiences: [], languages: [] },
        needsStoredCvAnalysis: true,
      };
    }

    const parsed = parseResumeText(text);
    set({ resumeText: text });
    const { cacheResumeText } = await import("./resumeTextCache");
    cacheResumeText(get().userId, text);
    return { text, parsed, needsStoredCvAnalysis: false };
  },

  applyAiResumeResult: async (aiProfile, parsed) => {
    const { buildProfilePatchFromResume, newExperiencesFromResume, bioLooksCopiedFromSummary } =
      await import("./applyResumeToProfile");
    const { profile } = get();
    const result: ApplyResumeResult = {
      bio: false,
      name: false,
      location: false,
      skills: 0,
      experiences: 0,
      languages: 0,
      aiSource: aiProfile.source,
      aiError: aiProfile.errorCode,
    };

    const patch = buildProfilePatchFromResume(profile, parsed, {
      aiBio: aiProfile.bio || undefined,
      aiSkills: aiProfile.skills,
      aiLanguages: aiProfile.languages,
      aiCity: aiProfile.city,
      aiCountry: aiProfile.country,
    });
    if (patch.bio) result.bio = true;
    result.bioSource = patch.bio
      ? aiProfile.source === "ai" &&
        aiProfile.bio &&
        !bioLooksCopiedFromSummary(aiProfile.bio, parsed.bio)
        ? "ai"
        : "composed"
      : "none";
    if (patch.name) result.name = true;
    if (patch.city || patch.country) result.location = true;
    if (patch.languages) {
      result.languages =
        patch.languages.length - (profile.languages ?? []).length;
    }

    // Skills (Muhammad's rule, 2026-12-21): fill only when the
    // profile has no skills yet. If skills already exist, a CV
    // re-upload adds none and result.skills stays 0 for the toast.
    // AI skills win, the client parse fills gaps on first fill.
    const { newSkillsToAdd } = await import("./applyResumeToProfile");
    const skillsToAdd = newSkillsToAdd(profile, [
      ...aiProfile.skills,
      ...parsed.skills,
    ]);
    if (skillsToAdd.length > 0) {
      patch.skills = [
        ...profile.skills,
        ...skillsToAdd.map((name) => ({ id: uid(), name })),
      ];
      result.skills = skillsToAdd.length;
    }

    if (Object.keys(patch).length > 0) {
      get().updateProfile(patch);
    }

    // Experiences (2026-12-21): the AI work history wins, the client
    // parse fills gaps. The server may already have saved the AI
    // entries during analysis, so reload from the database first and
    // insert only what is missing (dedupe by title and company).
    const aiExperiences = aiProfile.experiences.map((exp) => ({
      title: exp.title,
      company: exp.company,
      startDate: exp.startDate,
      endDate: exp.endDate,
      isCurrent: exp.isCurrent,
      category: exp.category,
    }));
    const mergedExperiences = dedupeResumeExperiences([
      ...aiExperiences,
      ...parsed.experiences,
    ]);
    const mergedParsed = { ...parsed, experiences: mergedExperiences };
    await get().loadMyExperiencesFromDb();
    const toAdd = newExperiencesFromResume(get().experiences, mergedParsed);
    let inserted = 0;
    for (const exp of toAdd) {
      const { error } = await get().addExperience({
        title: exp.title,
        company: exp.company,
        startDate: exp.startDate,
        endDate: exp.endDate,
        isCurrent: exp.isCurrent,
        videoUrl: "",
        category: exp.category || "Other",
      });
      if (!error) inserted++;
    }
    if (inserted > 0) {
      await get().loadMyExperiencesFromDb();
    }
    // Actual newly added: rows the edge saved during analysis
    // plus rows inserted here. Counting only the client inserts
    // understated the toast (said 2, profile gained 3).
    result.experiences = (aiProfile.experiencesInserted ?? 0) + inserted;

    return result;
  },

  applyResumeFromFile: async (file) => {
    const { analyzeResumeWithAi } = await import("./resumeAnalyze");
    const { text, parsed, needsStoredCvAnalysis } = await get().parseResumeFile(file);
    if (needsStoredCvAnalysis) {
      return {
        bio: false,
        name: false,
        location: false,
        skills: 0,
        experiences: 0,
        languages: 0,
        needsStoredCvAnalysis: true,
      };
    }
    const aiProfile = await analyzeResumeWithAi(text, parsed);
    return get().applyAiResumeResult(aiProfile, parsed);
  },

  loadMyExperiencesFromDb: async () => {
    const { userId } = get();
    if (!userId) return;
    const items = await fetchUserExperiences(userId);
    set({ experiences: sortExperiencesByDate(items) });
  },

  removePost: async (id) => {
    // Try delete in DB (no-op for legacy mock IDs); always remove locally.
    try { await deletePostDb(id); } catch { /* best effort: ignore failure */ }
    set((s) => {
      const feedStats = { ...s.feedStats };
      const feedPosters = { ...s.feedPosters };
      delete feedStats[id];
      delete feedPosters[id];
      return { posts: s.posts.filter((p) => p.id !== id), feedStats, feedPosters };
    });
  },

  loadPostsFromDb: async () => {
    // Compatibility shim (mode switch, older callers): drop the
    // cached feed view so the Feed reloads its first page for
    // the new context. Loaded posts stay until then.
    set({ feedKey: null, feedLoaded: false });
  },

  ensureFeed: async (input) => {
    const key = feedKeyOf(input);
    const state = get();
    if (state.feedKey === key && state.feedLoaded) return;
    if (state.feedKey === key && state.feedLoading) return;

    const token = ++feedLoadToken;
    const mode = usesClientOnlyFilters(input.filters, input.search) ? "search" : "browse";
    const query: FeedQuery & { search: string; viewerCity: string } = {
      isHiring: input.isHiring,
      segment: input.segment,
      filters: input.filters,
      userId: input.userId,
      search: input.search,
      viewerCity: input.viewerCity,
    };
    // Keep the viewer's own posts (Profile reads them from this
    // store); the Feed itself filters them out of display.
    const ownKept = state.posts.filter((p) => input.userId && p.userId === input.userId);
    set({
      feedKey: key,
      feedLoaded: false,
      feedMode: mode,
      feedQuery: query,
      feedCursor: INITIAL_FEED_CURSOR,
      feedHasMore: true,
      feedTruncated: false,
      feedVisibleCount: FEED_PAGE_SIZE,
      feedLoading: true,
      feedLoadingMore: false,
      feedStats: {},
      feedPosters: {},
      posts: ownKept,
    });

    try {
      if (mode === "search") {
        const result = await fetchFeedSearch(query);
        if (token !== feedLoadToken) return;
        const cardData = await batchCardData(result.posts);
        if (token !== feedLoadToken) return;
        set((s) => ({
          posts: mergeFeedPages(result.posts, ownKept),
          feedStats: cardData.stats,
          feedPosters: cardData.posters,
          authorMeta: { ...s.authorMeta, ...result.authorMeta },
          feedTotals: countByKind(result.posts),
          feedTruncated: result.truncated,
          feedHasMore: result.posts.length > FEED_PAGE_SIZE,
          feedLoaded: true,
          feedLoading: false,
        }));
        return;
      }

      const page = await fetchFeedPage(query, INITIAL_FEED_CURSOR, { withTotals: true });
      if (token !== feedLoadToken) return;
      const built = await buildFeedPosts(page.rows, get().feedAuthors);
      if (token !== feedLoadToken) return;
      const cardData = await batchCardData(built.posts);
      if (token !== feedLoadToken) return;
      const meta = await fetchAuthorMeta(built.newAuthorIds);
      if (token !== feedLoadToken) return;
      set((s) => ({
        posts: mergeFeedPages(built.posts, ownKept),
        feedAuthors: built.authors,
        feedStats: cardData.stats,
        feedPosters: cardData.posters,
        authorMeta: { ...s.authorMeta, ...meta },
        feedCursor: page.cursor,
        feedHasMore: page.hasMore,
        feedTotals: page.totals,
        feedLoaded: true,
        feedLoading: false,
      }));
    } catch {
      if (token === feedLoadToken) {
        set({ feedLoading: false, feedLoaded: true, feedHasMore: false });
      }
    }
  },

  loadMoreFeed: async () => {
    const state = get();
    if (!state.feedQuery || state.feedLoading || state.feedLoadingMore) return;
    if (state.feedMode === "search") {
      const feedCount = state.posts.filter(
        (p) => !state.feedQuery?.userId || p.userId !== state.feedQuery.userId
      ).length;
      if (state.feedVisibleCount >= feedCount) {
        set({ feedHasMore: false });
        return;
      }
      const next = state.feedVisibleCount + FEED_PAGE_SIZE;
      set({ feedVisibleCount: next, feedHasMore: next < feedCount });
      return;
    }
    if (!state.feedHasMore) return;
    const token = feedLoadToken;
    const query = state.feedQuery;
    set({ feedLoadingMore: true });
    try {
      const page = await fetchFeedPage(query, state.feedCursor);
      if (token !== feedLoadToken) return;
      const built = await buildFeedPosts(page.rows, get().feedAuthors);
      if (token !== feedLoadToken) return;
      const cardData = await batchCardData(built.posts);
      if (token !== feedLoadToken) return;
      const meta = await fetchAuthorMeta(built.newAuthorIds);
      if (token !== feedLoadToken) return;
      set((s) => ({
        posts: mergeFeedPages(s.posts, built.posts),
        feedAuthors: built.authors,
        feedStats: { ...s.feedStats, ...cardData.stats },
        feedPosters: { ...s.feedPosters, ...cardData.posters },
        authorMeta: { ...s.authorMeta, ...meta },
        feedCursor: page.cursor,
        feedHasMore: page.hasMore,
        feedLoadingMore: false,
      }));
    } catch {
      if (token === feedLoadToken) set({ feedLoadingMore: false });
    }
  },

  loadMyPostsFromDb: async () => {
    const { userId } = get();
    if (!userId) return;
    const mine = await fetchUserPosts(userId);
    set((s) => {
      // Replace any existing posts by this user with fresh DB data
      const others = s.posts.filter((p) => p.userId !== userId);
      return { posts: dedupePostsById([...mine, ...others]) };
    });
  },
}));
