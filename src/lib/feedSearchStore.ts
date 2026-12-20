import { create } from "zustand";

/**
 * Feed search text, shared between the top bar and the Feed.
 *
 * The functional search field lives in the top bar (it is the
 * real input on the Feed page), while the Feed owns the
 * filtering. Both read and write this one store, so typing in
 * the top bar filters the Feed in place, exactly as the old
 * in-page search field did. The value survives tab switches,
 * so coming back to the Feed keeps the query the user typed.
 */
interface FeedSearchState {
  search: string;
  setSearch: (value: string) => void;
  clearSearch: () => void;
}

export const useFeedSearchStore = create<FeedSearchState>((set) => ({
  search: "",
  setSearch: (value) => set({ search: value }),
  clearSearch: () => set({ search: "" }),
}));
