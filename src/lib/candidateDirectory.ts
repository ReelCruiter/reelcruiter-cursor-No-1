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
  intro_video_url?: string | null;
}

const FULL_SELECT =
  "user_id, full_name, avatar_url, bio, location, active_mode, languages, availability, intro_video_url, last_active_at";
const LEGACY_SELECT =
  "user_id, full_name, avatar_url, bio, location, active_mode, intro_video_url, last_active_at";

/**
 * Signature for one search/filter combination. Loaded pages and
 * reveal counts are keyed by it, so returning from a candidate
 * profile restores the exact list, while a new search starts
 * again at 10.
 */
export function candidateSignature(search: string, filters: FeedFilters): string {
  return JSON.stringify({
    q: search.trim().toLowerCase(),
    category: filters.category,
    jobType: filters.jobType,
    distanceKm: filters.distanceKm,
    country: filters.country,
    city: filters.city,
    language: filters.language.toLowerCase(),
    availability: filters.availability,
    hasVideo: filters.hasVideo,
  });
}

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
  // Pre-Step-4.2 fallback: languages/availability columns may not
  // exist yet on an unmigrated database.
  const second = await build(LEGACY_SELECT);
  return {
    seekers: (second.data ?? []) as CandidateProfile[],
    total: typeof second.count === "number" ? second.count : null,
  };
}

/** One browse page of 10 with the exact directory total. */
export async function fetchCandidatePage(offset: number): Promise<CandidatePageResult> {
  return runCandidateQuery((select) =>
    supabase
      .from("profiles")
      .select(select, { count: "exact" })
      .eq("active_mode", "job_seeker")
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
  const result = await runCandidateQuery((select) =>
    supabase
      .from("profiles")
      .select(select, { count: "exact" })
      .eq("active_mode", "job_seeker")
      .order("updated_at", { ascending: false })
      .limit(CANDIDATE_SCAN_CAP),
  );
  return {
    ...result,
    truncated: result.total !== null && result.total > result.seekers.length,
  };
}
