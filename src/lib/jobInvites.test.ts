import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// jobInvites.ts imports the Supabase client, which requires
// env vars; these tests cover pure card-state logic only.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/authCache", () => ({ awaitCurrentUserId: async () => null }));
import {
  buildInviteDialogJobs,
  candidateFirstName,
  inviteBannerText,
  inviteCardState,
  type JobInvite,
} from "./jobInvites";

const invite = (status: JobInvite["status"], jobId = "job-1"): JobInvite => ({
  id: `inv-${jobId}-${status}`,
  employerId: "emp-1",
  candidateId: "cand-1",
  jobId,
  status,
  createdAt: "2026-12-20T08:00:00.000Z",
  updatedAt: "2026-12-20T08:00:00.000Z",
});

const titles = { "job-1": "Barista", "job-2": "Kitchen Assistant" };

describe("inviteCardState", () => {
  it("no invites and no access shows the invite card", () => {
    expect(inviteCardState([], false, titles)).toEqual({ kind: "none" });
  });

  it("contact access means applied, with no other open jobs by default", () => {
    expect(inviteCardState([], true, titles)).toEqual({
      kind: "applied",
      canInviteAnother: false,
    });
    expect(inviteCardState([invite("sent")], true, titles)).toEqual({
      kind: "applied",
      canInviteAnother: false,
    });
  });

  it("an applied invite without contact access is history: the employer can invite again", () => {
    // The application ended (withdrawn or rejected), so access
    // is closed even though an invite row says "applied". The
    // locked card must offer a fresh invite, not hide.
    expect(inviteCardState([invite("applied")], false, titles)).toEqual({
      kind: "none",
    });
    expect(inviteCardState([invite("applied")], false, titles, 2)).toEqual({
      kind: "none",
    });
  });

  it("an applied invite with a waiting invite falls through to sent", () => {
    expect(
      inviteCardState([invite("applied"), invite("sent", "job-2")], false, titles),
    ).toEqual({ kind: "sent", jobTitles: ["Kitchen Assistant"] });
    expect(
      inviteCardState([invite("applied"), invite("declined", "job-2")], false, titles),
    ).toEqual({ kind: "declined" });
  });

  it("applied with other open jobs offers invite to another job", () => {
    expect(inviteCardState([], true, titles, 2)).toEqual({
      kind: "applied",
      canInviteAnother: true,
    });
    expect(inviteCardState([invite("applied")], true, titles, 1)).toEqual({
      kind: "applied",
      canInviteAnother: true,
    });
  });

  it("applied with no other open jobs offers no invite action", () => {
    expect(inviteCardState([], true, titles, 0)).toEqual({
      kind: "applied",
      canInviteAnother: false,
    });
  });

  it("other open jobs do not change the none, sent or declined states", () => {
    expect(inviteCardState([], false, titles, 3)).toEqual({ kind: "none" });
    expect(inviteCardState([invite("sent")], false, titles, 3)).toEqual({
      kind: "sent",
      jobTitles: ["Barista"],
    });
    expect(inviteCardState([invite("declined")], false, titles, 3)).toEqual({
      kind: "declined",
    });
  });

  it("sent invites name their jobs", () => {
    expect(inviteCardState([invite("sent")], false, titles)).toEqual({
      kind: "sent",
      jobTitles: ["Barista"],
    });
    expect(
      inviteCardState([invite("sent"), invite("sent", "job-2")], false, titles),
    ).toEqual({ kind: "sent", jobTitles: ["Barista", "Kitchen Assistant"] });
  });

  it("sent beats declined when both exist", () => {
    expect(
      inviteCardState([invite("declined"), invite("sent", "job-2")], false, titles).kind,
    ).toBe("sent");
  });

  it("all declined offers a re-invite", () => {
    expect(inviteCardState([invite("declined")], false, titles)).toEqual({
      kind: "declined",
    });
  });

  it("missing job titles fall back gracefully", () => {
    expect(inviteCardState([invite("sent", "gone")], false, {})).toEqual({
      kind: "sent",
      jobTitles: ["your job"],
    });
  });
});

describe("buildInviteDialogJobs", () => {
  const jobs = [
    { id: "job-1", title: "Barista" },
    { id: "job-2", title: "Kitchen Assistant" },
    { id: "job-3", title: "Baker" },
    { id: "job-4", title: "Cashier" },
  ];

  it("only active applications count as already applied", () => {
    const marked = buildInviteDialogJobs(
      jobs,
      [
        { post_id: "job-1", status: "shortlisted" },
        { post_id: "job-2", status: "withdrawn" },
        { post_id: "job-3", status: "rejected" },
        { post_id: "job-4", status: "new" },
      ],
      [],
    );
    expect(marked.map((j) => [j.id, j.alreadyApplied])).toEqual([
      ["job-1", true],
      ["job-2", false],
      ["job-3", false],
      ["job-4", true],
    ]);
  });

  it("viewed counts as applied and a missing status does not", () => {
    const marked = buildInviteDialogJobs(
      jobs,
      [
        { post_id: "job-1", status: "viewed" },
        { post_id: "job-2", status: null },
      ],
      [],
    );
    expect(marked[0].alreadyApplied).toBe(true);
    expect(marked[1].alreadyApplied).toBe(false);
  });

  it("pending invites are marked separately from applications", () => {
    const marked = buildInviteDialogJobs(
      jobs,
      [{ post_id: "job-1", status: "withdrawn" }],
      [invite("sent", "job-1"), invite("applied", "job-2")],
    );
    expect(marked[0]).toMatchObject({ alreadyApplied: false, alreadyInvited: true });
    expect(marked[1]).toMatchObject({ alreadyApplied: false, alreadyInvited: false });
  });
});

describe("candidateFirstName", () => {
  it("takes the first word", () => {
    expect(candidateFirstName("Emma Johnson")).toBe("Emma");
    expect(candidateFirstName("  Sara  ")).toBe("Sara");
    expect(candidateFirstName(null)).toBe("them");
    expect(candidateFirstName("")).toBe("them");
  });

  it("skips placeholder tokens so test accounts read naturally", () => {
    expect(candidateFirstName("TEST QA Emma - Please Delete")).toBe("Emma");
    expect(candidateFirstName("test qa sara please delete")).toBe("sara");
    expect(candidateFirstName("QA Lucas")).toBe("Lucas");
    expect(candidateFirstName("Please Delete")).toBe("them");
    expect(candidateFirstName("TEST")).toBe("them");
  });
});

describe("invite copy and wiring", () => {
  it("profile card uses the approved plain wording, dash-free", () => {
    const page = readFileSync("src/pages/UserProfile.tsx", "utf8");
    expect(page).toContain("Phone and email hidden");
    expect(page).not.toContain("See their full CV");
    expect(page).toContain(
      "Only their phone and email are hidden.",
    );
    expect(page).toContain("Or message them directly here.");
    expect(page).toContain("Invite to apply");
    expect(page).toContain("Invite to another job");
    expect(page).toContain("has applied to one of your jobs, so you can see their full");
    expect(page).toContain("canInviteAnother");
    expect(page).toContain("Invite declined");
    expect(page).toContain("Waiting for");
    expect(page).not.toMatch(/Phone and email hidden[^<]*[—–]/);
  });

  it("dialog offers multi-select, already-applied and the no-jobs state", () => {
    const dialog = readFileSync("src/components/InviteToApplyDialog.tsx", "utf8");
    expect(dialog).toContain("Already applied");
    // No-jobs state (Muhammad, 2026-12-20): never send the
    // employer away and risk losing the candidate. Point
    // them to their profile and let them follow the
    // candidate so they can find them again.
    expect(dialog).toContain("You have no active jobs yet. Post a job from your profile");
    expect(dialog).toContain("Go to my profile");
    expect(dialog).toContain("Following list on your");
    // Benefit before the tap (Muhammad, 2026-12-25): save
    // for later, with the reason shown before following.
    expect(dialog).toContain("Save ${firstName} for later");
    expect(dialog).toContain("Follow to find {firstName} anytime in your Following list");
    expect(dialog).not.toContain("Post a job first, then you can invite candidates to apply.");
    expect(dialog).not.toContain('to="/upload"');
    expect(dialog).toContain("Invite sent to");
    expect(dialog).toContain("Checkbox");
  });

  it("dialog navigates only after the modal history entry is consumed", () => {
    const dialog = readFileSync("src/components/InviteToApplyDialog.tsx", "utf8");
    expect(dialog).toContain('closeDialog(() => navigate("/profile"))');
    const followList = readFileSync("src/components/FollowListDialog.tsx", "utf8");
    expect(followList).toContain("closeDialog(() => navigate(`/user/${userId}`))");
  });

  it("job page banner offers Decline and keeps Apply unchanged", () => {
    const detail = readFileSync("src/pages/PostDetail.tsx", "utf8");
    // The banner names the person and their company
    // (Muhammad, 2026-12-20).
    expect(detail).toContain("inviteBannerText(inviterNames.person, inviterNames.company)");
    expect(detail).toContain("declineInviteForJob");
    expect(detail).toContain("handleApply");
  });

  it("banner text names person and company with plain fallbacks", () => {
    expect(inviteBannerText("Abbas", "reelcruiter.com")).toBe(
      "Abbas from reelcruiter.com invited you to apply for this job.",
    );
    expect(inviteBannerText(null, "Cafe Central")).toBe(
      "Cafe Central invited you to apply for this job.",
    );
    expect(inviteBannerText("Abbas", null)).toBe(
      "Abbas invited you to apply for this job.",
    );
    expect(inviteBannerText("  Abbas  ", "  Cafe Central  ")).toBe(
      "Abbas from Cafe Central invited you to apply for this job.",
    );
    for (const missing of [null, undefined, "", "  ", "Company", "Member", "Someone"]) {
      expect(inviteBannerText(missing, missing)).toBe(
        "You were invited to apply for this job.",
      );
    }
    expect(inviteBannerText("Abbas", "reelcruiter.com")).not.toMatch(/[—–]/);
  });

  it("withdrawn migration keeps invites flippable on re-apply", () => {
    const migration = readFileSync(
      "supabase/migrations/20261220180000_withdrawn_status.sql",
      "utf8",
    );
    expect(migration).toContain("'application_withdrawn'");
    expect(migration).toContain("AFTER INSERT OR UPDATE OF status ON public.job_applications");
    expect(migration).toContain("status IN ('withdrawn', 'new')");
    expect(migration).toContain("status <> 'withdrawn'");
    expect(migration).toContain("EXCEPTION WHEN OTHERS");
    expect(migration).not.toMatch(/DECLARE[^$]*\bjob_title TEXT/);
  });

  it("migration keeps triggers failure-contained with v_ variables", () => {
    const migration = readFileSync(
      "supabase/migrations/20261220140000_job_invites.sql",
      "utf8",
    );
    expect(migration).toContain("UNIQUE (employer_id, candidate_id, job_id)");
    expect(migration).toContain("v_job_title");
    expect(migration).toContain("EXCEPTION WHEN OTHERS");
    expect(migration).toContain("'invite'::public.notification_type");
    expect(migration).toContain("trg_mark_invite_applied");
    expect(migration).not.toMatch(/DECLARE[^$]*\bjob_title TEXT/);
  });
});
