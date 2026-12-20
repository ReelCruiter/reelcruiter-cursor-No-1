import { create } from "zustand";
import {
  CANDIDATE_PAGE_SIZE,
  browseHasMore,
  fetchCandidatePage,
  fetchCandidateScan,
  mergeCandidates,
  type CandidateProfile,
} from "@/lib/candidateDirectory";
import { fetchSeekerPostMeta } from "@/lib/posts";
import type { SeekerPostMeta } from "@/lib/searchFilters";

/**
 * Candidate directory state (employers): 10 at a time.
 *
 * Browse pages and the search scan live here, keyed so that
 * returning from a candidate profile keeps the loaded pages and
 * the scroll position. Reveal counts are keyed by the
 * search/filter signature: a new search starts again at 10,
 * while back navigation restores the exact revealed list.
 * Post metadata (role, job type, has video) is fetched chunked
 * per loaded page and merged.
 */

interface CandidateDirectoryState {
  browseSeekers: CandidateProfile[];
  browseTotal: number | null;
  browseLoaded: boolean;
  browseLoading: boolean;
  browseLoadingMore: boolean;
  scanSeekers: CandidateProfile[];
  scanTotal: number | null;
  scanTruncated: boolean;
  scanLoaded: boolean;
  scanLoading: boolean;
  postMeta: Record<string, SeekerPostMeta>;
  visibleBySignature: Record<string, number>;
  ensureBrowse: () => Promise<void>;
  loadMoreBrowse: () => Promise<void>;
  ensureScan: () => Promise<void>;
  revealMore: (signature: string) => void;
}

export const useCandidateDirectoryStore = create<CandidateDirectoryState>((set, get) => {
  const mergeMeta = async (seekers: CandidateProfile[]) => {
    const missing = seekers
      .map((s) => s.user_id)
      .filter((id) => !(id in get().postMeta));
    if (missing.length === 0) return;
    const map = await fetchSeekerPostMeta(missing);
    set((s) => ({ postMeta: { ...s.postMeta, ...map } }));
  };

  return {
    browseSeekers: [],
    browseTotal: null,
    browseLoaded: false,
    browseLoading: false,
    browseLoadingMore: false,
    scanSeekers: [],
    scanTotal: null,
    scanTruncated: false,
    scanLoaded: false,
    scanLoading: false,
    postMeta: {},
    visibleBySignature: {},

    ensureBrowse: async () => {
      const s = get();
      if (s.browseLoaded || s.browseLoading) return;
      set({ browseLoading: true });
      const page = await fetchCandidatePage(0);
      set({
        browseSeekers: page.seekers,
        browseTotal: page.total,
        browseLoaded: true,
        browseLoading: false,
      });
      void mergeMeta(page.seekers);
    },

    loadMoreBrowse: async () => {
      const s = get();
      if (s.browseLoading || s.browseLoadingMore) return;
      if (!browseHasMore(s.browseSeekers.length, s.browseTotal)) return;
      set({ browseLoadingMore: true });
      const page = await fetchCandidatePage(s.browseSeekers.length);
      set((prev) => ({
        browseSeekers: mergeCandidates(prev.browseSeekers, page.seekers),
        browseTotal: page.total ?? prev.browseTotal,
        browseLoadingMore: false,
      }));
      void mergeMeta(page.seekers);
    },

    ensureScan: async () => {
      const s = get();
      if (s.scanLoaded || s.scanLoading) return;
      set({ scanLoading: true });
      const scan = await fetchCandidateScan();
      set({
        scanSeekers: scan.seekers,
        scanTotal: scan.total,
        scanTruncated: scan.truncated,
        scanLoaded: true,
        scanLoading: false,
      });
      void mergeMeta(scan.seekers);
    },

    revealMore: (signature) => {
      set((s) => ({
        visibleBySignature: {
          ...s.visibleBySignature,
          [signature]:
            (s.visibleBySignature[signature] ?? CANDIDATE_PAGE_SIZE) + CANDIDATE_PAGE_SIZE,
        },
      }));
    },
  };
});
