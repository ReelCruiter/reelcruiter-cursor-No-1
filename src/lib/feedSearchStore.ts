import { create } from "zustand";
import { EMPTY_FILTERS, type FeedFilters } from "@/lib/searchFilters";
import type { ScrollAnchor } from "@/lib/feedScrollAnchor";

/**
 * Feed search text and filters, shared between the top bar and
 * the Feed.
 *
 * The functional search field lives in the top bar (it is the
 * real input on the Feed page), while the Feed owns the
 * filtering. Both read and write this one store, so typing in
 * the top bar filters the Feed in place, exactly as the old
 * in-page search field did. Search text and filters survive
 * navigation, so opening a candidate and pressing back
 * restores the exact search and filtered results.
 */
interface FeedSearchState {
  search: string;
  setSearch: (value: string) => void;
  clearSearch: () => void;
  filters: FeedFilters;
  patchFilters: (patch: Partial<FeedFilters>) => void;
  setFilters: (updater: (f: FeedFilters) => FeedFilters) => void;
  clearFilters: () => void;
  /**
   * Scroll anchors per Feed view key (feedScrollAnchor.ts).
   * The Feed saves the topmost visible card while scrolling
   * and on unmount, and restores from it on return, because
   * content-visibility placeholder heights make raw scrollY
   * restoration land on the wrong card.
   */
  scrollAnchors: Record<string, ScrollAnchor>;
  saveScrollAnchor: (viewKey: string, anchor: ScrollAnchor) => void;
}

export const useFeedSearchStore = create<FeedSearchState>((set) => ({
  search: "",
  setSearch: (value) => set({ search: value }),
  clearSearch: () => set({ search: "" }),
  filters: EMPTY_FILTERS,
  patchFilters: (patch) => set((s) => ({ filters: { ...s.filters, ...patch } })),
  setFilters: (updater) => set((s) => ({ filters: updater(s.filters) })),
  clearFilters: () => set({ filters: EMPTY_FILTERS }),
  scrollAnchors: {},
  saveScrollAnchor: (viewKey, anchor) =>
    set((s) => ({ scrollAnchors: { ...s.scrollAnchors, [viewKey]: anchor } })),
}));
