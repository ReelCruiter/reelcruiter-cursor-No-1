import { describe, expect, it } from "vitest";
import {
  hasCandidateSignals,
  hasRecruiterSignals,
  profileViewForOtherViewer,
  type ProfileViewSignals,
} from "./profileView";

const signals = (patch: Partial<ProfileViewSignals> = {}): ProfileViewSignals => ({
  role: null,
  activeMode: null,
  hasOpenToWorkPost: false,
  hasResume: false,
  hasHiringPosts: false,
  hasActiveApplicationWithViewer: false,
  ...patch,
});

describe("profile view for other viewers", () => {
  it("seeker role in recruiter mode still renders as a candidate (the live bug)", () => {
    const s = signals({ role: "job_seeker", activeMode: "hiring" });
    expect(profileViewForOtherViewer(s, "hiring")).toBe("candidate");
    expect(profileViewForOtherViewer(s, "seeker")).toBe("candidate");
    expect(profileViewForOtherViewer(s, "signed_out")).toBe("candidate");
  });

  it("recruiter role in seeker mode renders as an employer", () => {
    const s = signals({ role: "recruiter", activeMode: "job_seeker" });
    expect(profileViewForOtherViewer(s, "hiring")).toBe("employer");
    expect(profileViewForOtherViewer(s, "seeker")).toBe("employer");
    expect(profileViewForOtherViewer(s, "signed_out")).toBe("employer");
  });

  it("an Open to Work post alone makes a candidate, whatever the role", () => {
    const s = signals({ role: "recruiter", hasOpenToWorkPost: true });
    expect(hasCandidateSignals(s)).toBe(true);
    expect(hasRecruiterSignals(s)).toBe(true);
    expect(profileViewForOtherViewer(s, "hiring")).toBe("candidate");
  });

  it("a stored CV alone makes a candidate", () => {
    const s = signals({ hasResume: true });
    expect(profileViewForOtherViewer(s, "hiring")).toBe("candidate");
    expect(profileViewForOtherViewer(s, "signed_out")).toBe("candidate");
  });

  it("an active application with the viewer makes a candidate", () => {
    const s = signals({ role: "recruiter", hasActiveApplicationWithViewer: true });
    expect(profileViewForOtherViewer(s, "hiring")).toBe("candidate");
  });

  it("dual signals: hiring viewers see the candidate, seekers see the employer", () => {
    const s = signals({
      role: "job_seeker",
      hasOpenToWorkPost: true,
      hasResume: true,
      hasHiringPosts: true,
    });
    expect(profileViewForOtherViewer(s, "hiring")).toBe("candidate");
    expect(profileViewForOtherViewer(s, "seeker")).toBe("employer");
    expect(profileViewForOtherViewer(s, "signed_out")).toBe("candidate");
  });

  it("signed-out: candidate signals give the candidate view, otherwise employer", () => {
    expect(profileViewForOtherViewer(signals({ role: "job_seeker" }), "signed_out")).toBe(
      "candidate",
    );
    expect(profileViewForOtherViewer(signals({ role: "recruiter" }), "signed_out")).toBe(
      "employer",
    );
    expect(profileViewForOtherViewer(signals(), "signed_out")).toBe("employer");
  });

  it("no signals: signed-in viewers fall back to the profile active mode", () => {
    expect(profileViewForOtherViewer(signals({ activeMode: "hiring" }), "hiring")).toBe(
      "employer",
    );
    expect(profileViewForOtherViewer(signals({ activeMode: "hiring" }), "seeker")).toBe(
      "employer",
    );
    expect(profileViewForOtherViewer(signals({ activeMode: "job_seeker" }), "hiring")).toBe(
      "candidate",
    );
    expect(profileViewForOtherViewer(signals(), "seeker")).toBe("candidate");
  });

  it("recruiter role spellings all count as recruiter signals", () => {
    for (const role of ["recruiter", "hiring", "employer", "hirer", " Recruiter "]) {
      expect(hasRecruiterSignals(signals({ role }))).toBe(true);
    }
    expect(hasRecruiterSignals(signals({ role: "job_seeker" }))).toBe(false);
    expect(hasCandidateSignals(signals({ role: "job_seeker" }))).toBe(true);
    expect(hasCandidateSignals(signals())).toBe(false);
  });
});
