import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";

// applications.ts imports the Supabase client, which requires env vars;
// these tests cover pure status logic only, so stub the client out.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/authCache", () => ({ awaitCurrentUserId: async () => null }));

import {
  deriveJobStatus,
  isJobAcceptingApplications,
  jobListingStatus,
  JOB_STATUS_LABEL,
  isJobPostRow,
  MY_JOBS_OR_FILTER,
} from "./applications";

const NOW = new Date("2026-12-19T12:00:00");

describe("deriveJobStatus (Step 3.4 expiry)", () => {
  it("marks jobs past their 30 days as expired, not closed", () => {
    expect(deriveJobStatus({ created_at: "2026-11-01T09:00:00" }, NOW)).toBe("expired");
    expect(deriveJobStatus({ deadline: "2026-12-01" }, NOW)).toBe("expired");
    expect(deriveJobStatus({ expires_at: "2026-12-01T00:00:00.000Z" }, NOW)).toBe("expired");
  });

  it("keeps fresh jobs active", () => {
    expect(deriveJobStatus({ created_at: "2026-12-15T09:00:00" }, NOW)).toBe("active");
    expect(deriveJobStatus({ deadline: "2027-01-15" }, NOW)).toBe("active");
  });

  it("filled jobs stay closed even when also past expiry", () => {
    expect(
      deriveJobStatus({ is_public: false, created_at: "2026-11-01T09:00:00" }, NOW),
    ).toBe("closed");
  });

  it("paused jobs report paused while unexpired, expired after", () => {
    expect(
      deriveJobStatus({ hidden_from_feed: true, created_at: "2026-12-15T09:00:00" }, NOW),
    ).toBe("paused");
    expect(
      deriveJobStatus({ hidden_from_feed: true, created_at: "2026-11-01T09:00:00" }, NOW),
    ).toBe("expired");
  });

  it("expired jobs do not accept applications", () => {
    expect(isJobAcceptingApplications({ created_at: "2026-11-01T09:00:00" })).toBe(false);
    expect(jobListingStatus({ createdAtIso: "2026-11-01T09:00:00" })).toBe("expired");
    expect(JOB_STATUS_LABEL.expired).toBe("Expired");
  });
});

describe("withdrawn lifecycle wiring (2026-12-20)", () => {
  const source = readFileSync("src/lib/applications.ts", "utf8");

  it("withdrawing updates the status instead of deleting the row", () => {
    expect(source).toContain('.update({ status: "withdrawn" })');
    const withdrawBody = source.slice(
      source.indexOf("export async function withdrawApplication"),
      source.indexOf("export async function reapplyToPost"),
    );
    expect(withdrawBody).not.toContain(".delete()");
  });

  it("applying reactivates a rejected or withdrawn row as new", () => {
    expect(source).toContain('existing.status !== "rejected" && existing.status !== "withdrawn"');
    expect(source).toContain('status: "new"');
  });

  it("applicant counts exclude withdrawn rows", () => {
    expect(source).toContain('.neq("status", "withdrawn")');
    expect(source).toContain('if (a.status === "withdrawn") return;');
  });

  it("candidate and employer pages show the Withdrawn state", () => {
    const mine = readFileSync("src/pages/Applications.tsx", "utf8");
    expect(mine).toContain('withdrawn: "Withdrawn"');
    expect(mine).toContain('a.status === "withdrawn"');
    const manage = readFileSync("src/pages/JobApplications.tsx", "utf8");
    expect(manage).toContain('label: "Withdrawn"');
    expect(manage).toContain('key: "withdrawn"');
    expect(manage).toContain('a.status !== "withdrawn"');
  });
});

describe("applicant count RPC wiring (audit 2026-12-25)", () => {
  const source = readFileSync("src/lib/applications.ts", "utf8");
  const migration = readFileSync(
    "supabase/migrations/20261225190000_job_applicant_count.sql",
    "utf8",
  );

  it("client asks the RPC first and falls back to the row count", () => {
    const body = source.slice(
      source.indexOf("export async function fetchApplicantCount"),
      source.indexOf("export function formatApplicantCount"),
    );
    expect(body).toContain('supabase.rpc("job_applicant_count"');
    expect(body).toContain("p_post_id: postId");
    expect(body.indexOf("job_applicant_count")).toBeLessThan(
      body.indexOf('.from("job_applications")'),
    );
  });

  it("migration is security definer, count only, excludes withdrawn", () => {
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain("status <> 'withdrawn'");
    expect(migration).toContain("GRANT EXECUTE");
    expect(migration).not.toContain("applicant_id");
  });
});

describe("My Jobs lists job posts only (2026-12-26)", () => {
  it("employer Community and Workplace posts are not jobs, despite tag hiring", () => {
    expect(isJobPostRow({ post_kind: "community", tag: "hiring" })).toBe(false);
    expect(isJobPostRow({ post_kind: "workplace", tag: "hiring", is_workplace_video: true })).toBe(false);
    expect(isJobPostRow({ post_kind: "open_to_work", tag: "job-seeker" })).toBe(false);
  });

  it("real job posts pass, including legacy rows without post_kind", () => {
    expect(isJobPostRow({ post_kind: "hiring", tag: "hiring" })).toBe(true);
    expect(isJobPostRow({ post_kind: null, is_workplace_video: false, tag: "hiring" })).toBe(true);
    expect(isJobPostRow({ post_kind: null, is_workplace_video: true, tag: "hiring" })).toBe(false);
    expect(isJobPostRow({ post_kind: null, tag: "job-seeker" })).toBe(false);
  });

  it("fetchMyJobs filters by post kind in the query, not tag alone", () => {
    const source = readFileSync("src/lib/applications.ts", "utf8");
    const body = source.slice(source.indexOf("export async function fetchMyJobs"));
    expect(body.slice(0, 600)).toContain(".or(MY_JOBS_OR_FILTER)");
    expect(body.slice(0, 600)).not.toContain('.eq("tag", "hiring")');
    expect(MY_JOBS_OR_FILTER).toContain("post_kind.eq.hiring");
  });
});
