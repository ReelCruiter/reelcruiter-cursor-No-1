import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// candidateDirectory.ts imports the Supabase client, which
// requires env vars; these tests cover pure paging logic only.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import {
  CANDIDATE_PAGE_SIZE,
  browseHasMore,
  candidateShowingLabel,
  candidateSignature,
  candidateSignalFilter,
  isCandidateBrowseMode,
  mergeCandidates,
  type CandidateProfile,
} from "./candidateDirectory";
import { EMPTY_FILTERS, type FeedFilters } from "./searchFilters";

const filters = (patch: Partial<FeedFilters> = {}): FeedFilters => ({
  ...EMPTY_FILTERS,
  ...patch,
});

const candidate = (id: string): CandidateProfile => ({
  user_id: id,
  full_name: `Candidate ${id}`,
  avatar_url: null,
  bio: null,
  location: null,
  last_active_at: null,
});

describe("candidate paging (10 at a time)", () => {
  it("page size is 10", () => {
    expect(CANDIDATE_PAGE_SIZE).toBe(10);
  });

  it("browse mode is only no search and no filters", () => {
    expect(isCandidateBrowseMode("", filters())).toBe(true);
    expect(isCandidateBrowseMode("  ", filters())).toBe(true);
    expect(isCandidateBrowseMode("emma", filters())).toBe(false);
    expect(isCandidateBrowseMode("", filters({ language: "Dutch" }))).toBe(false);
    expect(isCandidateBrowseMode("", filters({ hasVideo: true }))).toBe(false);
    expect(isCandidateBrowseMode("", filters({ distanceKm: 25 }))).toBe(false);
  });

  it("signature changes with search and filters, stable otherwise", () => {
    const base = candidateSignature("Emma", filters());
    expect(candidateSignature("emma", filters())).toBe(base);
    expect(candidateSignature("Sara", filters())).not.toBe(base);
    expect(candidateSignature("Emma", filters({ city: "Amsterdam" }))).not.toBe(base);
    expect(candidateSignature("Emma", filters({ language: "dutch" }))).toBe(
      candidateSignature("Emma", filters({ language: "Dutch" })),
    );
  });

  it("mergeCandidates appends new pages without duplicates", () => {
    const first = [candidate("a"), candidate("b")];
    const second = [candidate("b"), candidate("c")];
    expect(mergeCandidates(first, second).map((c) => c.user_id)).toEqual(["a", "b", "c"]);
    expect(mergeCandidates([], first)).toHaveLength(2);
  });

  it("browseHasMore follows the exact total", () => {
    expect(browseHasMore(10, 26)).toBe(true);
    expect(browseHasMore(26, 26)).toBe(false);
    expect(browseHasMore(10, null)).toBe(false);
    expect(browseHasMore(0, 0)).toBe(false);
  });

  it("showing label is honest, with + only when truncated", () => {
    expect(candidateShowingLabel(10, 26)).toBe("Showing 10 of 26 candidates");
    expect(candidateShowingLabel(26, 26)).toBe("Showing 26 of 26 candidates");
    expect(candidateShowingLabel(10, 87, true)).toBe("Showing 10 of 87+ candidates");
  });

  it("candidate filter follows signals, never the owner's active mode", () => {
    expect(candidateSignalFilter([])).toBe("role.eq.job_seeker,has_resume.eq.true");
    expect(candidateSignalFilter(["u1", "u2", "u1"])).toBe(
      'role.eq.job_seeker,has_resume.eq.true,user_id.in.("u1","u2")',
    );
    expect(candidateSignalFilter([""])).toBe("role.eq.job_seeker,has_resume.eq.true");
    expect(candidateSignalFilter(["u1"])).not.toContain("active_mode");
  });

  it("directory queries use the signal filter, not active_mode", () => {
    const src = readFileSync("src/lib/candidateDirectory.ts", "utf8");
    expect(src).not.toContain('.eq("active_mode"');
    expect(src).toContain("candidateSignalFilter(await fetchOpenToWorkAuthorIds())");
    // Other users come from the public view only: no direct profiles
    // read and no resume_url filter can leak a CV path.
    expect(src).toContain('.from("public_profiles")');
    expect(src).not.toContain('.from("profiles")');
    expect(src).not.toContain("resume_url");
  });

  it("Feed wires the Load more button", () => {
    const feed = readFileSync("src/pages/Feed.tsx", "utf8");
    expect(feed).toContain("Load more candidates");
    // The "Showing X of Y" count line was deleted in the plain-copy
    // audit (PR #104); Feed must not bring it back.
    expect(feed).not.toContain("candidateShowingLabel");
    expect(feed).toContain("useCandidateDirectoryStore");
    expect(feed).not.toContain(".limit(60)");
  });
});
