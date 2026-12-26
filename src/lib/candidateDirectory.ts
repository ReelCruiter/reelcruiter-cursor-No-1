import { supabase } from "@/integrations/supabase/client";
import type { FeedFilters } from "@/lib/searchFilters";

/**
 * Candidate directory paging (employers).
 *
 * Muhammad's rule: employers see 10 candidates at a time, with a
 * "Load more candidates" button revealing the next 10.
 *
 * - Browse mode (no search text, no filters): server pages of 10
 *   with an exact total count, so the directory stays fast at any
 *   marketplace size.
 * - Search/filter mode: PR #39 semantics kept. One capped scan of
 *   the 200 newest seekers is filtered client-side (search tokens
 *   and filters need post metadata), then matches are revealed 10
 *   at a time. Counts stay honest: when the scan cap stops early
 *   the total is marked truncated.
 */

export const CANDIDATE_PAGE_SIZE = 10;
export const CANDIDATE_SCAN_CAP = 200;

export interface CandidateProfile {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  location: string | null;
  last_active_at: string | null;
  languages?: string[] | null;
  availability?: string | null;
  availability_date?: string | null;
  intro_video_url?: string | null;
}

const FULL_SELECT =
  "user_id, full_name, avatar_url, bio, location, active_mode, languages, availability, availability_date, intro_video_url, last_active_at";
const STEP42_SELECT =
  "user_id, full_name, avatar_url, bio, location, active_mode, languages, availability, intro_video_url, last_active_at";
const LEGACY_SELECT =
  "user_id, full_name, avatar_url, bio, location, active_mode, intro_video_url, last_active_at";

/**
 * Signature for one search/filter combination. Loaded pages and
 * reveal counts are keyed by it, so returning from a candidate
 * profile restores the exact list, while a new search starts
 * again at 10. The pure implementation lives in searchFilters.ts
 * (this module imports the Supabase client, which pure helpers
 * and their tests must not pull in); re-exported here for the
 * existing import sites.
 */
export { candidateSignature } from "@/lib/searchFilters";

export function isCandidateBrowseMode(search: string, filters: FeedFilters): boolean {
  return (
    !search.trim() &&
    !filters.category &&
    !filters.jobType &&
    !filters.distanceKm &&
    !filters.country &&
    !filters.city &&
    !filters.language &&
    !filters.availability &&
    !filters.hasVideo
  );
}

/** Merge a new page into the loaded list, de-duplicated by user. */
export function mergeCandidates(
  existing: readonly CandidateProfile[],
  next: readonly CandidateProfile[],
): CandidateProfile[] {
  const seen = new Set(existing.map((c) => c.user_id));
  const merged = [...existing];
  for (const c of next) {
    if (!seen.has(c.user_id)) {
      seen.add(c.user_id);
      merged.push(c);
    }
  }
  return merged;
}

export function browseHasMore(loaded: number, total: number | null): boolean {
  if (total === null) return false;
  return loaded < total;
}

/** "Showing X of Y candidates" (Y gets a "+" when the scan capped). */
export function candidateShowingLabel(showing: number, total: number, truncated = false): string {
  return `Showing ${showing} of ${total}${truncated ? "+" : ""} candidates`;
}

export interface CandidatePageResult {
  seekers: CandidateProfile[];
  total: number | null;
}

async function runCandidateQuery(
  build: (select: string) => PromiseLike<{ data: unknown; error: unknown; count?: number | null }>,
): Promise<CandidatePageResult> {
  const first = await build(FULL_SELECT);
  if (!first.error) {
    return {
      seekers: (first.data ?? []) as CandidateProfile[],
      total: typeof first.count === "number" ? first.count : null,
    };
  }
  // Availability-date fallback: the availability_date column may
  // not exist yet on an unmigrated database.
  const step42 = await build(STEP42_SELECT);
  if (!step42.error) {
    return {
      seekers: (step42.data ?? []) as CandidateProfile[],
      total: typeof step42.count === "number" ? step42.count : null,
    };
  }
  // Pre-Step-4.2 fallback: languages/availability columns may not
  // exist yet on an unmigrated database.
  const second = await build(LEGACY_SELECT);
  return {
    seekers: (second.data ?? []) as CandidateProfile[],
    total: typeof second.count === "number" ? second.count : null,
  };
}

/**
 * PostgREST OR filter for "is a candidate": seeker role, a
 * stored CV, or an Open to Work post. The owner's active_mode
 * is deliberately NOT a condition: a dual-mode candidate who
 * switched to hiring mode must stay in the directory (their
 * profile renders as a candidate to employers too, see
 * profileView.ts). The has_resume clause is the public view's
 * boolean only; no CV path exists on public_profiles.
 */
export function candidateSignalFilter(openToWorkAuthorIds: readonly string[]): string {
  const clauses = ["role.eq.job_seeker", "has_resume.eq.true"];
  const ids = [...new Set(openToWorkAuthorIds)].filter(Boolean);
  if (ids.length > 0) {
    clauses.push(`user_id.in.(${ids.map((id) => `"${id}"`).join(",")})`);
  }
  return clauses.join(",");
}

/** Authors of visible Open to Work posts (a candidate signal). */
async function fetchOpenToWorkAuthorIds(): Promise<string[]> {
  const { data, error } = await supabase
    .from("posts")
    .select("user_id")
    .eq("post_kind", "open_to_work")
    .eq("hidden_from_feed", false)
    .limit(1000);
  if (error || !data) return [];
  return (data as { user_id: string }[]).map((r) => r.user_id);
}

/** One browse page of 10 with the exact directory total. */
export async function fetchCandidatePage(offset: number): Promise<CandidatePageResult> {
  const filter = candidateSignalFilter(await fetchOpenToWorkAuthorIds());
  return runCandidateQuery((select) =>
    supabase
      .from("public_profiles")
      .select(select, { count: "exact" })
      .or(filter)
      .order("updated_at", { ascending: false })
      .range(offset, offset + CANDIDATE_PAGE_SIZE - 1),
  );
}

export interface CandidateScanResult extends CandidatePageResult {
  /** True when more seekers exist beyond the scan cap. */
  truncated: boolean;
}

/** The capped scan behind search/filter mode (PR #39 semantics). */
export async function fetchCandidateScan(): Promise<CandidateScanResult> {
  const filter = candidateSignalFilter(await fetchOpenToWorkAuthorIds());
  const result = await runCandidateQuery((select) =>
    supabase
      .from("public_profiles")
      .select(select, { count: "exact" })
      .or(filter)
      .order("updated_at", { ascending: false })
      .limit(CANDIDATE_SCAN_CAP),
  );
  return {
    ...result,
    truncated: result.total !== null && result.total > result.seekers.length,
  };
}
