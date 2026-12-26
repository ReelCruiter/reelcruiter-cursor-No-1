import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import UserProfile from "@/pages/UserProfile";

const mocks = vi.hoisted(() => ({
  profileRow: null as unknown,
  posts: [] as unknown[],
  experiences: [] as unknown[],
  skills: [] as unknown[],
  hasResume: false as boolean | Error,
  cvView: { kind: "locked" } as { kind: string; ref?: string },
  whatsapp: null as string | null,
  rpcCalls: [] as unknown[][],
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({ userId: "11111111-2222-3333-4444-555555555555" }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

vi.mock("@/components/Layout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/VideoPostCard", () => ({
  default: () => <div>post card</div>,
}));
vi.mock("@/components/SecureVideo", () => ({
  default: () => <div>video</div>,
}));
vi.mock("@/components/ResumePdfCard", () => ({
  default: () => <div>resume</div>,
}));
vi.mock("@/components/BlockReportMenu", () => ({
  default: () => <div>menu</div>,
}));
vi.mock("@/components/UserAvatar", () => ({
  default: () => <div>avatar</div>,
}));
vi.mock("@/components/LastActiveLabel", () => ({
  default: () => <div>active</div>,
}));
vi.mock("@/components/CommunityPostInfoBanner", () => ({
  default: () => <div>banner</div>,
}));
vi.mock("@/components/ProfileVideosEmptyState", () => ({
  default: () => <div>empty</div>,
}));
vi.mock("@/components/FollowListDialog", () => ({
  default: () => <div>follow list</div>,
}));
vi.mock("@/components/InviteToApplyDialog", () => ({
  default: () => <div>invite dialog</div>,
}));

vi.mock("@/lib/usePostCardData", () => ({
  usePostCardData: () => ({ statsById: {}, posterById: {} }),
}));

vi.mock("@/lib/follows", () => ({
  useFollow: () => ({
    followers: 1,
    following: 2,
    isFollowing: false,
    isSelf: false,
    currentUserId: "employer-1",
    loading: false,
    follow: vi.fn(async () => ({ error: null })),
    unfollow: vi.fn(async () => ({ error: null })),
  }),
}));

vi.mock("@/lib/userMode", () => ({
  useUserMode: () => ({ mode: "hiring" }),
}));

vi.mock("@/lib/profileFields", () => ({
  PUBLIC_PROFILE_SELECT: "full_name",
  fetchProfileRow: vi.fn(async () => ({ data: mocks.profileRow, error: null })),
  fetchCandidateCvView: vi.fn(async () => mocks.cvView),
  fetchCandidateHasResume: vi.fn(async () => {
    if (mocks.hasResume instanceof Error) throw mocks.hasResume;
    return mocks.hasResume;
  }),
}));

vi.mock("@/lib/posts", () => ({
  fetchUserPosts: vi.fn(async () => mocks.posts),
  brandPostForEmployer: (p: unknown) => p,
  employerProfileByline: () => "",
}));

vi.mock("@/lib/experiences", () => ({
  fetchUserExperiences: vi.fn(async () => mocks.experiences),
}));

vi.mock("@/lib/jobInvites", () => ({
  candidateFirstName: (name: string | null | undefined) =>
    (name ?? "").trim().split(/\s+/)[0] || "them",
  inviteCardState: (
    invites: { status: string; jobId: string }[],
    hasContactAccess: boolean,
    jobTitleById: Record<string, string>,
    otherOpenJobCount = 0,
  ) => {
    if (hasContactAccess)
      return { kind: "applied", canInviteAnother: otherOpenJobCount > 0 };
    if (invites.some((i) => i.status === "applied"))
      return { kind: "applied", canInviteAnother: otherOpenJobCount > 0 };
    const sent = invites.filter((i) => i.status === "sent");
    if (sent.length > 0)
      return { kind: "sent", jobTitles: sent.map((i) => jobTitleById[i.jobId]?.trim() || "your job") };
    if (invites.some((i) => i.status === "declined")) return { kind: "declined" };
    return { kind: "none" };
  },
  fetchEmployerInvitesForCandidate: vi.fn(async () => []),
  fetchInviteDialogJobs: vi.fn(async () => []),
  fetchJobTitlesById: vi.fn(async () => ({})),
}));

vi.mock("@/lib/sharePost", () => ({
  shareProfile: vi.fn(async () => undefined),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      getSession: async () => ({ data: { session: null } }),
      getUser: async () => ({ data: { user: null } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: mocks.skills, error: null }),
        }),
      }),
    }),
    rpc: async (...args: unknown[]) => {
      mocks.rpcCalls.push(args);
      return { data: mocks.whatsapp, error: null };
    },
  },
}));

const basePost = {
  id: "post-1",
  userId: "11111111-2222-3333-4444-555555555555",
  userName: "Ali Hassan",
  userAvatar: "",
  userTitle: "",
  tag: "job-seeker" as const,
  postKind: "open_to_work" as const,
  description: "Looking for work",
  category: "Hospitality",
  jobTitle: "Barista",
  location: { city: "Zaandam", country: "Netherlands" },
  jobType: "full-time" as const,
  videoUrl: "https://example.com/v.mp4",
  thumbnail: "",
  likes: 0,
  comments: 0,
  saved: false,
  createdAt: "2h ago",
  daysAgo: 0,
};

beforeEach(() => {
  mocks.profileRow = {
    full_name: "Ali Hassan",
    avatar_url: null,
    bio: "Dependable professional",
    location: "Zaandam, Netherlands",
    company_location: null,
    role: "job_seeker",
    active_mode: "hiring",
    languages: ["English", "Dutch"],
    availability: "immediate",
    intro_video_url: "https://example.com/intro.mp4",
    last_active_at: null,
  };
  mocks.posts = [basePost];
  mocks.experiences = [
    {
      id: "exp-1",
      title: "Barista",
      company: "Cafe Central",
      startDate: "2023-01",
      endDate: null,
      isCurrent: true,
      videoUrl: "",
      category: "Hospitality",
    },
  ];
  mocks.skills = [{ id: "s1", name: "Espresso" }];
  mocks.hasResume = true;
  mocks.cvView = { kind: "locked" };
  mocks.whatsapp = null;
  mocks.rpcCalls = [];
});

/**
 * Public profile crash regression (2026-12-20): candidate
 * profiles hit the error boundary. The page must render for
 * a hiring viewer, and a failed view-determination input
 * (the CV signal RPC throwing) must fall back to a safe
 * view instead of leaving the page stuck or crashed.
 */
describe("UserProfile public candidate profile", () => {
  it("renders a candidate profile for a hiring viewer", async () => {
    render(<UserProfile />);
    expect(await screen.findByText("Ali Hassan")).toBeInTheDocument();
    expect(await screen.findByText("Phone and email hidden")).toBeInTheDocument();
    expect(screen.queryByText("See their full CV")).not.toBeInTheDocument();
  });

  it("shows availability in the header and languages in their own card", async () => {
    render(<UserProfile />);
    expect(await screen.findByText("Ali Hassan")).toBeInTheDocument();
    // Availability sits near the top, under the location line.
    expect(screen.getByText("Can start now")).toBeInTheDocument();
    expect(screen.queryByText(/Availability:/)).not.toBeInTheDocument();
    // The lower card is Languages only.
    expect(screen.getByText("Languages")).toBeInTheDocument();
    expect(screen.queryByText("Languages and availability")).not.toBeInTheDocument();
    expect(screen.getByText("English")).toBeInTheDocument();
    expect(screen.getByText("Dutch")).toBeInTheDocument();
  });

  it("locked CV state shows a placeholder and the new-model invite card", async () => {
    render(<UserProfile />);
    expect(
      await screen.findByText("CV preview not available yet"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/has a CV on Reelcruiter, but the preview copy is not ready yet/),
    ).toBeInTheDocument();
    expect(screen.getByText("Phone and email hidden")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Invite to apply" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/right for your team/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Save to talent/)).not.toBeInTheDocument();
  });

  it("blurred CV is visible to signed-in viewers, only contact hidden", async () => {
    mocks.cvView = { kind: "blurred", ref: "cand-1/resume-blurred-1.pdf" };
    render(<UserProfile />);
    expect(await screen.findByText("resume")).toBeInTheDocument();
    expect(screen.getByText("Phone and email hidden")).toBeInTheDocument();
    expect(
      screen.getByText(/You see Ali's CV above without phone and email/),
    ).toBeInTheDocument();
    expect(screen.queryByText("CV preview not available yet")).not.toBeInTheDocument();
  });

  it("no CV uploaded shows a plain invite, not a locked CV", async () => {
    mocks.hasResume = false;
    mocks.cvView = { kind: "none" };
    render(<UserProfile />);
    expect(await screen.findByText("Invite Ali to apply")).toBeInTheDocument();
    expect(screen.getByText(/has not uploaded a CV yet/)).toBeInTheDocument();
    expect(screen.queryByText("Phone and email hidden")).not.toBeInTheDocument();
    expect(screen.queryByText(/CV locked/)).not.toBeInTheDocument();
  });

  it("renders when the resume RPC throws", async () => {
    mocks.hasResume = new Error("rpc boom");
    render(<UserProfile />);
    expect(await screen.findByText("Ali Hassan")).toBeInTheDocument();
  });

  it("renders with null languages and odd experience dates", async () => {
    mocks.profileRow = {
      ...(mocks.profileRow as Record<string, unknown>),
      languages: null,
      availability: null,
      intro_video_url: null,
    };
    mocks.experiences = [
      {
        id: "exp-2",
        title: "Waiter",
        company: "Bistro",
        startDate: null,
        endDate: "not-a-date",
        isCurrent: false,
        videoUrl: null,
        category: null,
      },
    ];
    render(<UserProfile />);
    expect(await screen.findByText("Ali Hassan")).toBeInTheDocument();
    // Unset availability and empty languages render neither line nor card.
    expect(screen.queryByText("Can start now")).not.toBeInTheDocument();
    expect(screen.queryByText("Languages")).not.toBeInTheDocument();
  });

  it("merges company WhatsApp from the signed-in RPC, not the public row", async () => {
    mocks.hasResume = false;
    mocks.posts = [];
    mocks.whatsapp = "+31 6 1234 5678";
    mocks.profileRow = {
      full_name: "Emma Employer",
      avatar_url: null,
      bio: "We hire baristas",
      location: "Amsterdam, Netherlands",
      company_location: "Amsterdam, Netherlands",
      role: "employer",
      active_mode: "hiring",
      company_name: "Cafe Emma",
      company_description: "A cafe",
      languages: [],
      availability: null,
      intro_video_url: null,
      last_active_at: null,
      // Deliberately no company_whatsapp: public_profiles has none.
    };
    render(<UserProfile />);
    const link = await screen.findByRole("link", { name: "Open WhatsApp" });
    expect(link).toHaveAttribute("href", "https://wa.me/31612345678");
    expect(mocks.rpcCalls).toContainEqual([
      "get_company_whatsapp",
      { p_user_id: "11111111-2222-3333-4444-555555555555" },
    ]);
  });
});
