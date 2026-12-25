import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InviteToApplyDialog from "@/components/InviteToApplyDialog";

/**
 * No-jobs state (Muhammad, 2026-12-20): the employer is
 * never sent away with a Post a job button that loses the
 * candidate. They can follow the candidate to find them
 * again, and Go to my profile navigates only after the
 * dialog has closed.
 */

const mocks = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  followMock: vi.fn(async () => ({ error: null })),
  unfollowMock: vi.fn(async () => ({ error: null })),
  followState: {
    isFollowing: false,
    isSelf: false,
    currentUserId: "employer-1" as string | null,
    loading: false,
  },
  jobsResult: [] as unknown[],
  pendingAfterClose: null as (() => void) | null,
  closeMock: vi.fn(),
}));

const { navigateMock, followMock, unfollowMock, closeMock } = mocks;

vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigateMock,
}));

vi.mock("@/lib/useModalHistory", () => ({
  useModalHistory: () => mocks.closeMock,
}));

vi.mock("@/lib/follows", () => ({
  useFollow: () => ({
    ...mocks.followState,
    followers: 0,
    following: 0,
    follow: mocks.followMock,
    unfollow: mocks.unfollowMock,
    refresh: vi.fn(async () => undefined),
  }),
}));

vi.mock("@/lib/jobInvites", () => ({
  candidateFirstName: (name: string | null) =>
    (name ?? "").trim().split(/\s+/)[0] || "them",
  fetchInviteDialogJobs: vi.fn(async () => mocks.jobsResult),
  sendJobInvites: vi.fn(async () => ({ ok: true })),
}));

function renderDialog() {
  return render(
    <InviteToApplyDialog
      open
      onOpenChange={vi.fn()}
      candidateId="candidate-1"
      candidateName="Ali Hassan"
      onSent={vi.fn()}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pendingAfterClose = null;
  mocks.jobsResult = [];
  mocks.followState = {
    isFollowing: false,
    isSelf: false,
    currentUserId: "employer-1",
    loading: false,
  };
  closeMock.mockImplementation((afterClose?: unknown) => {
    mocks.pendingAfterClose =
      typeof afterClose === "function" ? (afterClose as () => void) : null;
  });
});

describe("InviteToApplyDialog no-jobs state", () => {
  it("points to the profile and offers Follow instead of sending the employer away", async () => {
    renderDialog();
    expect(
      await screen.findByText(/You have no active jobs yet\. Post a job from your profile/),
    ).toBeInTheDocument();
    expect(screen.getByText(/then come back here to invite Ali\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Ali for later" })).toBeInTheDocument();
    expect(
      screen.getByText(
        /Follow to find Ali anytime in your Following list, even after you post a job\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go to my profile" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post a job" })).not.toBeInTheDocument();
  });

  it("follows the candidate and shows where to find them again", async () => {
    const { rerender } = renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Save Ali for later" }));
    await waitFor(() => expect(followMock).toHaveBeenCalledTimes(1));

    mocks.followState = { ...mocks.followState, isFollowing: true };
    rerender(
      <InviteToApplyDialog
        open
        onOpenChange={vi.fn()}
        candidateId="candidate-1"
        candidateName="Ali Hassan"
        onSent={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Following" })).toBeInTheDocument();
    expect(
      screen.getByText(/You can find Ali anytime in your Following list on your profile\./),
    ).toBeInTheDocument();
  });

  it("shows the Following state immediately when already following", async () => {
    mocks.followState = { ...mocks.followState, isFollowing: true };
    renderDialog();
    expect(await screen.findByRole("button", { name: "Following" })).toBeInTheDocument();
    expect(
      screen.getByText(/You can find Ali anytime in your Following list on your profile\./),
    ).toBeInTheDocument();
  });

  it("navigates to the profile only after the dialog close completes", async () => {
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Go to my profile" }));
    expect(closeMock).toHaveBeenCalledTimes(1);
    // Not yet: navigating in the same click races the pop
    // and bounces the employer back to the candidate.
    expect(navigateMock).not.toHaveBeenCalled();

    mocks.pendingAfterClose?.();
    expect(navigateMock).toHaveBeenCalledWith("/profile");
  });
});
