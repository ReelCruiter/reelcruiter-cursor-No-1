import { resumeFileNameFromPath } from "@/lib/resumeFileMeta";
import Layout from "@/components/Layout";
import type { Experience, VideoPost } from "@/lib/models";
import { postKindOf } from "@/lib/feedCards";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  Play,
  Briefcase,
  Calendar,
  CheckCircle,
  MapPin,
  MessageSquare,
  UserPlus,
  UserCheck,
  BadgeCheck,
  Video as VideoIcon,
  FileText,
  Building2,
  Lock,
  Share2,
  Globe,
  Users,
} from "lucide-react";
import { useState, useEffect } from "react";
import VideoPostCard from "@/components/VideoPostCard";
import { usePostCardData } from "@/lib/usePostCardData";
import BlockReportMenu from "@/components/BlockReportMenu";
import UserAvatar from "@/components/UserAvatar";
import SecureVideo from "@/components/SecureVideo";
import ResumePdfCard from "@/components/ResumePdfCard";
import UnlockedCvContact from "@/components/UnlockedCvContact";
import { isHiringProfile } from "@/lib/avatarDisplay";
import LastActiveLabel from "@/components/LastActiveLabel";
import { communityPostPublicProfileCopy } from "@/lib/communityPostCopy";
import CommunityPostInfoBanner from "@/components/CommunityPostInfoBanner";
import ProfileSkillsSection from "@/components/ProfileSkillsSection";
import ProfileLanguagesSection from "@/components/ProfileLanguagesSection";
import ProfileAvailabilityLine from "@/components/ProfileAvailabilityLine";
import ProfileVideosEmptyState from "@/components/ProfileVideosEmptyState";
import { PROFILE_INTRO_VIDEO_GUIDANCE } from "@/lib/uploadVideoGuidance";
import FollowListDialog from "@/components/FollowListDialog";
import { useFollow } from "@/lib/follows";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchProfileRow,
  PUBLIC_PROFILE_SELECT,
  fetchCandidateCvView,
  type CandidateCvView,
  fetchCandidateHasResume,
} from "@/lib/profileFields";
import { profileViewForOtherViewer } from "@/lib/profileView";
import { isUuidLike } from "@/lib/routeAliases";
import { fetchUserPosts, brandPostForEmployer, employerProfileByline } from "@/lib/posts";
import InviteToApplyDialog from "@/components/InviteToApplyDialog";
import { useUserMode } from "@/lib/userMode";
import {
  candidateFirstName,
  fetchEmployerInvitesForCandidate,
  fetchInviteDialogJobs,
  fetchJobTitlesById,
  inviteCardState,
  type JobInvite,
} from "@/lib/jobInvites";
import { jobListingStatus } from "@/lib/applications";
import { shareProfile } from "@/lib/sharePost";
import { rolesWeHireFor } from "@/lib/companyRoles";
import { experienceDisplayTitle, formatExperienceRange, formatMonthYear } from "@/lib/experienceDates";
import { normalizeWebsiteUrl } from "@/lib/websiteUrl";
import { fetchUserExperiences } from "@/lib/experiences";
import {
  IconLinkedin,
  IconTwitter,
  IconInstagram,
  IconFacebook,
  IconTiktok,
  IconYoutube,
  IconWhatsapp,
} from "@/components/SocialIcons";

type PublicProfile = {
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  location: string | null;
  company_location: string | null;
  role: string | null;
  languages?: string[] | null;
  availability?: string | null;
  availability_date?: string | null;
  active_mode?: string | null;
  company_name?: string | null;
  company_description?: string | null;
  company_logo_url?: string | null;
  company_website?: string | null;
  company_industry?: string | null;
  company_size?: string | null;
  company_linkedin?: string | null;
  company_twitter?: string | null;
  company_instagram?: string | null;
  company_facebook?: string | null;
  company_tiktok?: string | null;
  company_youtube?: string | null;
  company_whatsapp?: string | null;
  intro_video_url?: string | null;
  // Step 1.2: no resume_url here — the public select must not carry it.
  last_active_at?: string | null;
};

type ProfileTab = "experience" | "open_to_work" | "hiring_posts" | "community" | "workplace";

const normalizeUrl = (u: string) => {
  const v = u.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
};

const whatsappLink = (raw: string) => {
  const digits = raw.replace(/[^\d]/g, "");
  return digits ? `https://wa.me/${digits}` : "";
};

const resumeFileName = (url: string) => {
  const fromPath = resumeFileNameFromPath(url);
  if (fromPath) return fromPath;
  try {
    const part = decodeURIComponent(url.split("/").pop()?.split("?")[0] || "");
    return part && part.includes(".") && !part.startsWith("resume-") ? part : "Resume.pdf";
  } catch {
    return "Resume.pdf";
  }
};

const CompanySocialLinks = ({ profile }: { profile: PublicProfile }) => {
  const links = [
    { key: "linkedin", url: normalizeUrl(profile.company_linkedin || ""), Icon: IconLinkedin, label: "LinkedIn", color: "#0A66C2" },
    { key: "instagram", url: normalizeUrl(profile.company_instagram || ""), Icon: IconInstagram, label: "Instagram", color: "#E4405F" },
    { key: "facebook", url: normalizeUrl(profile.company_facebook || ""), Icon: IconFacebook, label: "Facebook", color: "#1877F2" },
    { key: "tiktok", url: normalizeUrl(profile.company_tiktok || ""), Icon: IconTiktok, label: "TikTok", color: "currentColor" },
    { key: "youtube", url: normalizeUrl(profile.company_youtube || ""), Icon: IconYoutube, label: "YouTube", color: "#FF0000" },
    { key: "twitter", url: normalizeUrl(profile.company_twitter || ""), Icon: IconTwitter, label: "X", color: "currentColor" },
    { key: "whatsapp", url: whatsappLink(profile.company_whatsapp || ""), Icon: IconWhatsapp, label: "WhatsApp", color: "#25D366" },
  ].filter((l) => l.url.length > 0);

  if (links.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {links.map(({ key, url, Icon, label, color }) => (
        <a
          key={key}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${label}`}
          title={label}
          className="w-10 h-10 rounded-full border border-border bg-background hover:bg-muted flex items-center justify-center transition-colors"
          style={{ color }}
        >
          <Icon className="w-5 h-5" />
        </a>
      ))}
    </div>
  );
};

const UserProfile = () => {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const [tab, setTab] = useState<ProfileTab>("experience");
  const [listMode, setListMode] = useState<"followers" | "following" | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  // A failed fetch is not a missing user: transient errors retry
  // automatically, then offer Try again instead of claiming the
  // profile does not exist (2026-12-26 live recheck).
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  // company_whatsapp is not on public_profiles: signed-in viewers get
  // it from the get_company_whatsapp RPC and it is merged at render.
  const [companyWhatsapp, setCompanyWhatsapp] = useState<string | null>(null);
  const [userPosts, setUserPosts] = useState<VideoPost[]>([]);
  const [userExperiences, setUserExperiences] = useState<Experience[]>([]);
  const [userSkills, setUserSkills] = useState<{ id: string; name: string }[]>([]);
  // CV preview model: "loading" until the access check resolves so the
  // wrong card never flashes. full = original CV (owner, or employer
  // with an active application); blurred = preview copy with the
  // contact line hidden (any signed-in viewer); locked = CV exists
  // but no preview copy yet; signin = signed-out visitor.
  const [cvView, setCvView] = useState<CandidateCvView | { kind: "loading" }>({
    kind: "loading",
  });
  // Candidate signal for the public view: a stored CV exists
  // (boolean only, the path itself stays gated by Step 1.2).
  const [hasResume, setHasResume] = useState(false);
  // Invite to apply: a hiring viewer without contact access can
  // invite this candidate to apply to their jobs, which is the
  // only way the full profile unlocks.
  const { mode: viewerMode } = useUserMode();
  const viewerIsHiring = viewerMode === "hiring";
  const [invites, setInvites] = useState<JobInvite[]>([]);
  const [inviteJobTitles, setInviteJobTitles] = useState<Record<string, string>>({});
  const [otherOpenJobCount, setOtherOpenJobCount] = useState(0);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [userId]);

  const { followers, following, countsReady, isFollowing, isSelf, currentUserId, loading, follow, unfollow } = useFollow(userId);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      setLoadingProfile(true);
      setProfileLoadFailed(false);
      // A malformed id (a name pasted into /user/...) can never
      // match a profile: show the honest not-found face without
      // querying uuid columns with junk.
      if (!isUuidLike(userId)) {
        setProfile(null);
        setUserPosts([]);
        setLoadingProfile(false);
        return;
      }
      try {
        // Transient failures (cold start, flaky network) retry
        // twice before the page admits defeat: one failed fetch
        // must never read as "this user does not exist".
        for (let attempt = 0; attempt < 3; attempt++) {
          // Every input falls back on failure instead of rejecting
          // the batch: one failed lookup (for example the CV signal
          // RPC) must never leave the page stuck or crashed. The
          // view determination then runs on whatever signals loaded.
          const [{ data: prof, error: profErr }, posts, exps, skillsRes, resumeExists] = await Promise.all([
            fetchProfileRow(userId, PUBLIC_PROFILE_SELECT, "public_profiles").catch((err) => ({ data: null, error: err })),
            fetchUserPosts(userId).catch(() => [] as VideoPost[]),
            fetchUserExperiences(userId).catch(() => [] as Experience[]),
            Promise.resolve(
              supabase.from("user_skills").select("id, name").eq("user_id", userId).order("created_at", { ascending: true }),
            ).catch(() => ({ data: [] as { id: string; name: string }[], error: null })),
            fetchCandidateHasResume(userId).catch(() => false),
          ]);
          if (cancelled) return;
          if (profErr && !prof && posts.length === 0 && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
            if (cancelled) return;
            continue;
          }
          if (profErr) console.error("UserProfile profile fetch error", profErr);
          setProfileLoadFailed(!!profErr && !prof);
          setHasResume(resumeExists);
          setProfile(prof ?? null);
          setUserPosts(posts);
          setUserExperiences(exps);
          setUserSkills(
            (skillsRes.data || []).map((row: { id: string; name: string }) => ({
              id: row.id,
              name: row.name,
            }))
          );
          break;
        }
      } finally {
        if (!cancelled) setLoadingProfile(false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId, profileReloadKey]);

  const fallback = userPosts[0];
  const role = profile?.role || (fallback?.tag === "hiring" ? "hiring" : "job_seeker");
  const kindOf = (p: VideoPost) =>
    postKindOf(p);
  const openToWorkPosts = userPosts.filter((p) => kindOf(p) === "open_to_work");
  // Step 3.4: expired jobs stay visible with an Expired state; filled
  // and paused jobs stay hidden from the public profile.
  const hiringPosts = userPosts.filter((p) => {
    if (kindOf(p) !== "hiring") return false;
    const status = jobListingStatus(p);
    return status === "active" || status === "expired";
  });
  // The owner's own view still follows their active mode. For
  // everyone else the view follows candidate/recruiter signals,
  // so a dual-mode candidate stays a candidate (and invitable)
  // even while their account sits in hiring mode.
  const isHiring = isSelf
    ? isHiringProfile(
        profile ? { active_mode: profile.active_mode, role: profile.role ?? role } : { role }
      )
    : profileViewForOtherViewer(
        {
          role: profile?.role ?? role,
          activeMode: profile?.active_mode,
          hasOpenToWorkPost: openToWorkPosts.length > 0,
          hasResume,
          hasHiringPosts: hiringPosts.length > 0,
          hasActiveApplicationWithViewer: cvView.kind === "full",
        },
        !currentUserId ? "signed_out" : viewerIsHiring ? "hiring" : "seeker",
      ) === "employer";
  const displayName = isHiring
    ? profile?.company_name?.trim() || profile?.full_name || fallback?.userName || "Member"
    : profile?.full_name || fallback?.userName || "Member";
  const employerByline = isHiring
    ? employerProfileByline(profile?.full_name, profile?.company_name)
    : null;
  const displayAvatar = isHiring
    ? profile?.company_logo_url || profile?.avatar_url || fallback?.userAvatar || ""
    : profile?.avatar_url || fallback?.userAvatar || "";
  const displayBio = profile?.bio || fallback?.description || "";
  const introVideoUrl = profile?.intro_video_url || "";

  // The access check decides which CV copy (if any) this viewer may
  // open. Signed-out viewers never receive a CV path or link; the
  // storage policy enforces the same split server-side.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      setCvView({ kind: "loading" });
      // Fail closed on any error: locked is the safe state.
      const view = await fetchCandidateCvView(userId).catch(
        () => ({ kind: "locked" }) as CandidateCvView
      );
      if (cancelled) return;
      setCvView(view);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, currentUserId]);

  // WhatsApp is signed-in only: the RPC returns null signed-out, and
  // we do not even call it without a signed-in viewer.
  useEffect(() => {
    if (!userId || !currentUserId) {
      setCompanyWhatsapp(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.rpc("get_company_whatsapp", {
        p_user_id: userId,
      });
      if (cancelled) return;
      setCompanyWhatsapp(!error && typeof data === "string" ? data : null);
    })().catch(() => {
      if (!cancelled) setCompanyWhatsapp(null);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, currentUserId]);

  // Invite state for the locked card: only a signed-in hiring
  // viewer looking at a candidate profile needs it.
  const refreshInvites = async () => {
    if (!userId) return;
    const list = await fetchEmployerInvitesForCandidate(userId);
    setInvites(list);
    setInviteJobTitles(await fetchJobTitlesById(list.map((i) => i.jobId)));
    // Jobs this candidate could still be invited to: active
    // listings they have neither applied to nor a pending
    // invite for. Keeps "Invite to another job" available
    // after they applied to one job.
    const dialogJobs = await fetchInviteDialogJobs(userId).catch(() => []);
    setOtherOpenJobCount(
      dialogJobs.filter((j) => !j.alreadyApplied && !j.alreadyInvited).length,
    );
  };
  useEffect(() => {
    if (!userId || !viewerIsHiring || isSelf || isHiring) return;
    void refreshInvites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, viewerIsHiring, isSelf, isHiring]);

  const locationSource = isHiring ? profile?.company_location : profile?.location;
  const [city, country] = (locationSource || "").split(",").map((s) => s.trim());
  const displayCity = city || fallback?.location.city || "";
  const displayCountry = country || fallback?.location.country || "";

  const tagStyles = isHiring
    ? "bg-hiring text-hiring-foreground"
    : "bg-accent text-accent-foreground";

  // Batched stats + posters for every card on this page.
  const { statsById, posterById } = usePostCardData(userPosts);
  const roles = rolesWeHireFor(
    hiringPosts.map((p) => ({
      category: p.category,
      jobTitle: p.jobTitle,
      isActive: jobListingStatus(p) === "active",
    })),
  );
  const companyWebsite = normalizeWebsiteUrl(profile?.company_website);
  const companyWebsiteUrl = companyWebsite.ok ? companyWebsite.url : null;
  const workplacePosts = userPosts.filter((p) => kindOf(p) === "workplace");
  const communityPosts = userPosts.filter((p) => kindOf(p) === "community");

  const brandEmployerPost = (post: VideoPost) =>
    isHiring
      ? brandPostForEmployer(post, {
          name: profile?.company_name || undefined,
          logoUrl: profile?.company_logo_url || undefined,
          representativeName: profile?.full_name || undefined,
        })
      : post;

  useEffect(() => {
    if (isHiring) {
      setTab((cur) =>
        cur === "hiring_posts" || cur === "workplace" || cur === "community" ? cur : "hiring_posts"
      );
    } else {
      setTab((cur) =>
        cur === "experience" || cur === "open_to_work" || cur === "community" ? cur : "experience"
      );
    }
  }, [isHiring, userId]);

  const onFollowClick = async () => {
    if (!currentUserId) {
      toast.error("Sign in to follow users");
      navigate("/signin", { state: { from: `/user/${userId}` } });
      return;
    }
    const { error } = isFollowing ? await unfollow() : await follow();
    if (error) toast.error(error);
  };

  if (loadingProfile) {
    return (
      <Layout>
        <div className="container py-20 text-center text-muted-foreground">Loading profile…</div>
      </Layout>
    );
  }

  if (!profile && userPosts.length === 0 && profileLoadFailed) {
    return (
      <Layout>
        <div className="container py-20 min-h-[60dvh] flex flex-col items-center justify-center text-center">
          <p className="text-lg text-muted-foreground">Couldn&apos;t load this profile</p>
          <p className="text-sm text-muted-foreground mt-2">Check your connection and try again.</p>
          <button
            onClick={() => setProfileReloadKey((key) => key + 1)}
            className="mt-4 text-primary hover:underline text-sm"
          >
            Try again
          </button>
          <button onClick={() => navigate("/feed", { replace: true })} className="mt-2 text-muted-foreground hover:underline text-sm">
            Back to Feed
          </button>
        </div>
      </Layout>
    );
  }

  if (!profile && userPosts.length === 0) {
    return (
      <Layout>
        <div className="container py-20 min-h-[60dvh] flex flex-col items-center justify-center text-center">
          <p className="text-lg text-muted-foreground">User not found</p>
          <button onClick={() => navigate("/feed", { replace: true })} className="mt-4 text-primary hover:underline text-sm">
            Back to Feed
          </button>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="container py-6 max-w-2xl lg:max-w-3xl">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 h-10 text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        {/* Header */}
        <header className="bg-background rounded-2xl card-shadow px-5 py-6">
          {/* The identity block keeps a minimum width from sm up
              so the action buttons can never crush the name into
              a sliver; when space runs out the buttons wrap below
              instead (2026-12-20 desktop audit: the name column
              collapsed to about 55px and wrapped mid-word). */}
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
            <div className="flex items-start gap-4 min-w-0 flex-1 sm:min-w-[260px]">
              <UserAvatar
                src={displayAvatar}
                name={displayName}
                className="rounded-full flex-shrink-0 !w-[72px] !h-[72px] sm:!w-[88px] sm:!h-[88px] object-cover ring-2 ring-background"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-1.5 min-w-0">
                  <h1 className="text-xl sm:text-[22px] leading-tight font-heading font-extrabold text-foreground break-words min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {displayName}
                  </h1>
                  <BadgeCheck className="w-4 h-4 text-primary flex-shrink-0 mt-1" />
                </div>
                {employerByline && (
                  <p className="text-sm text-foreground/70 mt-1 break-words">{employerByline}</p>
                )}
                <span className={`inline-block mt-2 text-[10px] px-2 py-0.5 rounded-full font-semibold ${tagStyles}`}>
                  {isHiring ? "Employer profile" : "Job seeker profile"}
                </span>
                {(displayCity || displayCountry) && (
                  <div className="flex items-start gap-1 mt-2 text-xs text-muted-foreground">
                    <MapPin className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    <span className="break-words">
                      {[displayCity, displayCountry].filter(Boolean).join(", ")}
                    </span>
                  </div>
                )}
                {/* Availability belongs to the job-seeker side;
                    employer profiles never show it. */}
                {!isHiring && (
                  <ProfileAvailabilityLine
                    availability={profile?.availability}
                    availabilityDate={profile?.availability_date}
                  />
                )}
                {!isSelf && <LastActiveLabel at={profile?.last_active_at} className="mt-2" />}
              </div>
            </div>

            {!isSelf && (
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-shrink-0 sm:justify-end">
                <Button
                  onClick={onFollowClick}
                  disabled={loading}
                  variant={isFollowing ? "secondary" : "default"}
                  size="sm"
                  className="flex-1 min-w-[7rem] sm:flex-none sm:min-w-0"
                >
                  {isFollowing ? (
                    <><UserCheck className="w-4 h-4 mr-1.5" /> Following</>
                  ) : (
                    <><UserPlus className="w-4 h-4 mr-1.5" /> Follow</>
                  )}
                </Button>
                <Link
                  to={`/messages?to=${userId}&toMode=${isHiring ? "hiring" : "job_seeker"}`}
                  className="flex flex-1 min-w-[7rem] sm:flex-none sm:min-w-0 items-center justify-center gap-2 px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
                >
                  <MessageSquare className="w-4 h-4" />
                  Message
                </Link>
                <Button
                  onClick={() => shareProfile({ userId: userId!, name: displayName })}
                  variant="secondary"
                  size="sm"
                  className="flex-1 min-w-[7rem] sm:flex-none sm:min-w-0"
                >
                  <Share2 className="w-4 h-4 mr-1.5" /> Share
                </Button>
                <BlockReportMenu
                  targetUserId={userId!}
                  targetUserName={displayName}
                />
              </div>
            )}
            {isSelf && (
              <div className="flex w-full sm:w-auto sm:flex-shrink-0 sm:justify-end">
                <Button
                  onClick={() => shareProfile({ userId: userId!, name: displayName })}
                  variant="secondary"
                  size="sm"
                  className="flex-1 sm:flex-none"
                >
                  <Share2 className="w-4 h-4 mr-1.5" /> Share profile
                </Button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 mt-5 border-t border-border/60 pt-4">
            <button onClick={() => setListMode("followers")} className="text-center hover:opacity-80 transition-opacity">
              <p className="text-base font-heading font-extrabold text-foreground leading-none">{countsReady ? followers : "–"}</p>
              <p className="text-[11px] text-muted-foreground mt-1 uppercase tracking-tag">Followers</p>
            </button>
            <button onClick={() => setListMode("following")} className="text-center hover:opacity-80 transition-opacity border-x border-border/60">
              <p className="text-base font-heading font-extrabold text-foreground leading-none">{countsReady ? following : "–"}</p>
              <p className="text-[11px] text-muted-foreground mt-1 uppercase tracking-tag">Following</p>
            </button>
            <div className="text-center">
              <p className="text-base font-heading font-extrabold text-foreground leading-none">{loadingProfile ? "–" : userPosts.length}</p>
              <p className="text-[11px] text-muted-foreground mt-1 uppercase tracking-tag">Posts</p>
            </div>
          </div>
        </header>

        {/* Intro video */}
        {!isHiring && introVideoUrl && (
          <section className="mt-5 bg-background rounded-2xl card-shadow overflow-hidden">
            <div className="flex items-center gap-2 px-5 pt-5">
              <VideoIcon className="w-4 h-4 text-primary" />
              <h2 className="font-heading font-extrabold text-foreground text-[15px]">
                {PROFILE_INTRO_VIDEO_GUIDANCE.sectionTitle}
              </h2>
            </div>
            <div className="px-5 pb-5 pt-3">
              <SecureVideo
                src={introVideoUrl}
                streamDirectly
                controls
                playsInline
                preload="metadata"
                className="w-full rounded-xl aspect-video bg-black object-contain"
              />
            </div>
          </section>
        )}

        {/* Resume PDF: the full CV for the candidate themself or an
            employer they have an active application with; the blurred
            preview copy for every other signed-in viewer. Signed-out
            visitors get a sign-in card and never a CV path or link. */}
        {cvView.kind === "full" && (
          <>
            <ResumePdfCard url={cvView.ref} fileName={resumeFileName(cvView.ref)} variant="public" access="full" />
            {/* Pilot unlock: applying makes phone/email visible
                in the UI for the hiring viewer, not only inside
                the downloaded file (audit 2026-12-25). */}
            {viewerIsHiring && !!currentUserId && !isSelf && (
              <UnlockedCvContact
                url={cvView.ref}
                fileName={resumeFileName(cvView.ref)}
                candidateFirstName={candidateFirstName(profile?.full_name || displayName)}
                regionHint={[displayCity, displayCountry].filter(Boolean).join(", ") || null}
              />
            )}
          </>
        )}
        {cvView.kind === "blurred" && (
          <>
            <ResumePdfCard url={cvView.ref} fileName="Resume preview.pdf" variant="public" access="blurred" />
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              You see this CV without phone and email. If this candidate applies to your job, you see the full CV with contact details.
            </p>
          </>
        )}
        {cvView.kind === "locked" && hasResume && !isHiring && (
          <section
            className="mt-5 rounded-2xl border border-border bg-muted/40 p-5 sm:p-6"
            aria-label="CV preview not available yet"
          >
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center shrink-0">
                <Lock className="w-6 h-6 text-muted-foreground" />
              </div>
              <div className="min-w-0">
                <h2 className="font-heading font-bold text-base text-foreground">
                  CV preview not available yet
                </h2>
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                  {candidateFirstName(profile?.full_name || displayName)} has a CV
                  on Reelcruiter, but the preview copy is not ready yet.{" "}
                  {viewerIsHiring
                    ? "Invite them to apply to see their CV with phone and email."
                    : "Others see this CV without phone and email. Only an employer they apply to sees the full CV with contact details."}
                </p>
              </div>
            </div>
          </section>
        )}
        {cvView.kind === "signin" && hasResume && !isHiring && (
          <section
            className="mt-5 rounded-2xl border border-border bg-muted/40 p-5 sm:p-6"
            aria-label="Sign in to view CV"
          >
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center shrink-0">
                <Lock className="w-6 h-6 text-muted-foreground" />
              </div>
              <div className="min-w-0">
                <h2 className="font-heading font-bold text-base text-foreground">
                  Sign in to view this CV
                </h2>
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                  Signed-in employers can read the CV with contact details
                  hidden. The full CV, including phone and email, opens when
                  the candidate applies to your job.
                </p>
                <Button
                  type="button"
                  className="mt-3"
                  onClick={() => navigate("/signin", { state: { from: `/user/${userId}` } })}
                >
                  Sign in
                </Button>
              </div>
            </div>
          </section>
        )}
        {/* Applied state: the CV is unlocked, and the employer
            can still invite this candidate to another open job
            they have not applied to (Muhammad, 2026-12-20). */}
        {cvView.kind === "full" && !isHiring && viewerIsHiring && !!currentUserId && !isSelf && (() => {
          const appliedState = inviteCardState(invites, true, inviteJobTitles, otherOpenJobCount);
          if (appliedState.kind !== "applied" || !appliedState.canInviteAnother) return null;
          const firstName = candidateFirstName(profile?.full_name || displayName);
          return (
            <section
              className="mt-5 rounded-2xl border border-border bg-muted/40 p-5 sm:p-6"
              aria-label="Invite to another job"
            >
              <h2 className="font-heading font-bold text-base text-foreground">
                Invite {firstName} to another job
              </h2>
              <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                {firstName} has applied to one of your jobs, so you can see their full
                CV including phone and email. You can invite them to another open job too.
              </p>
              <Button
                type="button"
                className="mt-3"
                onClick={() => setInviteDialogOpen(true)}
              >
                Invite to another job
              </Button>
            </section>
          );
        })()}
        {(cvView.kind === "locked" || cvView.kind === "blurred" || cvView.kind === "none") && !isHiring && (() => {
          const firstName = candidateFirstName(profile?.full_name || displayName);
          const inviteState = inviteCardState(invites, false, inviteJobTitles);
          const canInvite = viewerIsHiring && !!currentUserId && !isSelf;
          if (canInvite && inviteState.kind !== "applied") {
            return (
              <section
                className="mt-5 rounded-2xl border border-border bg-muted/40 p-5 sm:p-6"
                aria-label="Invite to apply"
              >
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center shrink-0">
                    {cvView.kind === "locked" ? (
                      <Lock className="w-6 h-6 text-muted-foreground" />
                    ) : (
                      <UserPlus className="w-6 h-6 text-muted-foreground" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {inviteState.kind === "sent" ? (
                      <>
                        <h2 className="font-heading font-bold text-base text-foreground">
                          Invite sent
                        </h2>
                        <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                          Invite sent for {inviteState.jobTitles.join(", ")}. Waiting for{" "}
                          {firstName} to apply. When they apply, you can see their full
                          CV including phone and email.
                        </p>
                        <Button
                          type="button"
                          className="mt-3"
                          onClick={() => setInviteDialogOpen(true)}
                        >
                          Invite to another job
                        </Button>
                      </>
                    ) : inviteState.kind === "declined" ? (
                      <>
                        <h2 className="font-heading font-bold text-base text-foreground">
                          Invite declined
                        </h2>
                        <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                          {firstName} declined the invite. Their phone and email stay
                          hidden until they apply, so you can invite them again if a
                          better fitting job opens.
                        </p>
                        <Button
                          type="button"
                          className="mt-3"
                          onClick={() => setInviteDialogOpen(true)}
                        >
                          Invite to apply
                        </Button>
                      </>
                    ) : (
                      <>
                        <h2 className="font-heading font-bold text-base text-foreground">
                          {cvView.kind === "none"
                            ? `Invite ${firstName} to apply`
                            : "Phone and email hidden"}
                        </h2>
                        <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                          {cvView.kind === "none"
                            ? `${firstName} has not uploaded a CV yet. Invite them to apply for one of your jobs. Or message them directly here.`
                            : cvView.kind === "blurred"
                              ? `You see ${firstName}'s CV above without phone and email. Invite them to apply to see the full CV with contact details. Or message them directly here.`
                              : `Invite ${firstName} to apply to see their phone and email. Or message them directly here.`}
                        </p>
                        <Button
                          type="button"
                          className="mt-3"
                          onClick={() => setInviteDialogOpen(true)}
                        >
                          Invite to apply
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </section>
            );
          }
          return (
            <section
              className="mt-5 rounded-2xl border border-border bg-muted/40 p-5 sm:p-6"
              aria-label="Contact details locked"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center shrink-0">
                  <Lock className="w-6 h-6 text-muted-foreground" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-heading font-bold text-base text-foreground">
                    Contact details unlock after they apply
                  </h2>
                  <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                    Their phone and email stay hidden until they apply to a job.
                    You can message them directly here.
                  </p>
                </div>
              </div>
            </section>
          );
        })()}
        {userId && (
          <InviteToApplyDialog
            open={inviteDialogOpen}
            onOpenChange={setInviteDialogOpen}
            candidateId={userId}
            candidateName={profile?.full_name || displayName}
            onSent={() => void refreshInvites()}
          />
        )}

        {/* About */}
        {displayBio && (
          <Section title="About" icon={<FileText className="w-4 h-4" />}>
            <p className="text-sm text-foreground/80 leading-relaxed whitespace-pre-wrap">{displayBio}</p>
          </Section>
        )}

        {!isHiring && userSkills.length > 0 && (
          <ProfileSkillsSection skills={userSkills} />
        )}

        {/* Step 4.2: languages belong to the job-seeker side;
            employer views never show them. Availability sits in
            the header above. */}
        {!isHiring && (
          <ProfileLanguagesSection languages={profile?.languages} />
        )}

        {/* Work history (Step 3.4): title/company/dates for signed-in
            viewers. No contact details here; the CV preview hides them. */}
        {!isHiring && currentUserId && userExperiences.length > 0 && (
          <Section title="Work history" icon={<Briefcase className="w-4 h-4" />}>
            <ul className="space-y-3">
              {userExperiences.map((exp) => (
                <li key={exp.id} className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <Briefcase className="w-4 h-4 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground leading-tight">
                      {experienceDisplayTitle(exp)}
                    </p>
                    <p className="text-sm text-muted-foreground leading-tight">{exp.company}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {formatExperienceRange(exp)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {/* Company */}
        {isHiring &&
          (profile?.company_name ||
            profile?.company_description ||
            companyWebsiteUrl ||
            profile?.company_industry ||
            profile?.company_size ||
            roles.length > 0) && (
          <Section title="About the company" icon={<Building2 className="w-4 h-4" />}>
            {profile?.company_name && (
              <p className="font-heading font-bold text-foreground">{profile.company_name}</p>
            )}
            {profile?.company_description && (
              <p className="text-sm text-muted-foreground leading-relaxed mt-1 whitespace-pre-wrap">
                {profile.company_description}
              </p>
            )}
            <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
              {companyWebsiteUrl && (
                <li className="flex items-center gap-2">
                  <Globe className="w-3.5 h-3.5 flex-shrink-0" />
                  <a
                    href={companyWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline break-all"
                  >
                    {companyWebsiteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                  </a>
                </li>
              )}
              {profile?.company_industry && (
                <li className="flex items-center gap-2">
                  <Briefcase className="w-3.5 h-3.5 flex-shrink-0" />
                  {profile.company_industry}
                </li>
              )}
              {profile?.company_size && (
                <li className="flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 flex-shrink-0" />
                  {profile.company_size} employees
                </li>
              )}
              {(displayCity || displayCountry) && (
                <li className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                  {[displayCity, displayCountry].filter(Boolean).join(", ")}
                </li>
              )}
            </ul>
            {roles.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-foreground mb-2">Roles we hire for</h3>
                <div className="flex flex-wrap gap-1.5">
                  {roles.map((role) => (
                    <span
                      key={role}
                      className="text-xs bg-primary/10 text-primary font-medium px-2.5 py-1 rounded-full"
                    >
                      {role}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {profile && (
              <CompanySocialLinks
                profile={{ ...profile, company_whatsapp: companyWhatsapp }}
              />
            )}
          </Section>
        )}

        {/* Video tabs */}
        <div className="mt-6 px-1">
          <h2 className="font-heading font-extrabold text-foreground text-[15px] mb-3 flex items-center gap-2">
            <VideoIcon className="w-4 h-4 text-primary" />
            Videos
          </h2>
        </div>
        <div className="flex gap-6 border-b border-border overflow-x-auto no-scrollbar">
          {isHiring ? (
            <>
              <TabBtn active={tab === "hiring_posts"} onClick={() => setTab("hiring_posts")}>
                Jobs ({hiringPosts.length})
              </TabBtn>
              <TabBtn active={tab === "workplace"} onClick={() => setTab("workplace")}>
                Workplace ({workplacePosts.length})
              </TabBtn>
              <TabBtn active={tab === "community"} onClick={() => setTab("community")}>
                Community ({communityPosts.length})
              </TabBtn>
            </>
          ) : (
            <>
              <TabBtn active={tab === "experience"} onClick={() => setTab("experience")}>
                Experience ({userExperiences.length})
              </TabBtn>
              <TabBtn active={tab === "open_to_work"} onClick={() => setTab("open_to_work")}>
                Open ({openToWorkPosts.length})
              </TabBtn>
              <TabBtn active={tab === "community"} onClick={() => setTab("community")}>
                Community ({communityPosts.length})
              </TabBtn>
            </>
          )}
        </div>

        <div className="mt-6 space-y-4">
          {tab === "experience" && !isHiring && (
            userExperiences.length > 0 ? (
              <div className="space-y-6">
                {userExperiences.map((exp) => <ExperienceCard key={exp.id} experience={exp} />)}
              </div>
            ) : isSelf ? (
              <ProfileVideosEmptyState kind="experience" />
            ) : (
              <EmptyHint text="No experience videos yet." />
            )
          )}

          {tab === "open_to_work" && !isHiring && (
            openToWorkPosts.length > 0 ? (
              <div className="grid sm:grid-cols-2 gap-4">
                {openToWorkPosts.map((post) => (
                  <VideoPostCard key={post.id} post={post} stats={statsById[post.id]} signedPoster={posterById[post.id]} />
                ))}
              </div>
            ) : isSelf ? (
              <ProfileVideosEmptyState kind="open_to_work" />
            ) : (
              <EmptyHint text="No Open to Work posts yet." />
            )
          )}

          {tab === "hiring_posts" && isHiring && (
            hiringPosts.length > 0 ? (
              <div className="grid sm:grid-cols-2 gap-4">
                {hiringPosts.map((post) => (
                  <VideoPostCard key={post.id} post={brandEmployerPost(post)} stats={statsById[post.id]} signedPoster={posterById[post.id]} />
                ))}
              </div>
            ) : isSelf ? (
              <ProfileVideosEmptyState kind="hiring" />
            ) : (
              <EmptyHint text="No active job posts yet." />
            )
          )}

          {tab === "workplace" && isHiring && (
            workplacePosts.length > 0 ? (
              <div className="grid sm:grid-cols-2 gap-4">
                {workplacePosts.map((post) => (
                  <VideoPostCard key={post.id} post={brandEmployerPost(post)} stats={statsById[post.id]} signedPoster={posterById[post.id]} />
                ))}
              </div>
            ) : isSelf ? (
              <ProfileVideosEmptyState kind="workplace" />
            ) : (
              <EmptyHint text="No workplace videos yet." />
            )
          )}

          {tab === "community" && (
            <>
              <CommunityPostInfoBanner text={communityPostPublicProfileCopy} className="mb-4" />
              {communityPosts.length > 0 ? (
                <div className="grid sm:grid-cols-2 gap-4">
                  {communityPosts.map((post) => (
                    <VideoPostCard key={post.id} post={post} stats={statsById[post.id]} signedPoster={posterById[post.id]} />
                  ))}
                </div>
              ) : isSelf ? (
                <ProfileVideosEmptyState kind="community" />
              ) : (
                <EmptyHint text="No community posts yet." />
              )}
            </>
          )}
        </div>
      </div>

      {listMode && (
        <FollowListDialog
          open={!!listMode}
          onOpenChange={(o) => !o && setListMode(null)}
          userId={userId!}
          mode={listMode}
        />
      )}
    </Layout>
  );
};

const Section = ({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <section className="mt-4 bg-background rounded-2xl px-5 py-5 card-shadow">
    <h2 className="font-heading font-extrabold text-foreground text-[15px] flex items-center gap-2 mb-3">
      {icon && <span className="text-primary">{icon}</span>}
      {title}
    </h2>
    {children}
  </section>
);

const TabBtn = ({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    onClick={onClick}
    className={`relative pb-3 pt-1 text-sm font-semibold whitespace-nowrap transition-colors ${
      active
        ? "text-foreground after:absolute after:left-0 after:right-0 after:-bottom-px after:h-[2px] after:bg-primary"
        : "text-muted-foreground hover:text-foreground"
    }`}
  >
    {children}
  </button>
);

const EmptyHint = ({ text }: { text: string }) => (
  <p className="text-sm text-muted-foreground text-center py-12">{text}</p>
);

const ExperienceCard = ({ experience }: { experience: Experience }) => {
  const dateRange = (
    <>
      <span>{formatMonthYear(experience.startDate)}</span>
      <span className="mx-1">to</span>
      {experience.isCurrent ? (
        <span className="inline-flex items-center gap-1 text-accent font-medium">
          <CheckCircle className="w-3 h-3" /> Present
        </span>
      ) : (
        <span>{experience.endDate ? formatMonthYear(experience.endDate) : ""}</span>
      )}
    </>
  );

  return (
    <article className="bg-background rounded-2xl ring-1 ring-border/70 shadow-[0_4px_20px_rgba(0,0,0,0.10)] overflow-hidden">
      {experience.videoUrl ? (
        <div className="relative aspect-video bg-black">
          <SecureVideo
            src={experience.videoUrl}
            streamDirectly
            controls
            playsInline
            preload="metadata"
            className="w-full h-full object-contain"
          />
        </div>
      ) : (
        <div className="relative aspect-video bg-gradient-to-br from-muted to-muted/40 flex flex-col items-center justify-center gap-2 px-4 text-center">
          <div className="w-14 h-14 rounded-full bg-card/90 flex items-center justify-center shadow-md">
            <Play className="w-6 h-6 text-muted-foreground ml-0.5" />
          </div>
          <p className="text-sm font-medium text-muted-foreground">Video not uploaded yet</p>
        </div>
      )}
      <div className="p-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Briefcase className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-heading text-base font-extrabold text-card-foreground leading-tight truncate">
              {experienceDisplayTitle(experience)}
            </h3>
            <p className="text-sm text-muted-foreground mt-0.5 truncate">{experience.company}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-4 pt-4 border-t border-border/60">
          <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Calendar className="w-3.5 h-3.5" />
            {dateRange}
          </div>
          <span className="inline-block text-xs bg-primary/10 text-primary font-medium px-2.5 py-1 rounded-full">
            {experience.category}
          </span>
        </div>
      </div>
    </article>
  );
};

export default UserProfile;
