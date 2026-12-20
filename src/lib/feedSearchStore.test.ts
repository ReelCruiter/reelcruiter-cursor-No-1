import { beforeEach, describe, expect, it } from "vitest";
import { useFeedSearchStore } from "@/lib/feedSearchStore";
import {
  EMPTY_AUTHOR_META,
  matchesTokens,
  postSearchFields,
  tokeniseQuery,
  type FilterablePost,
} from "@/lib/searchFilters";

describe("feedSearchStore (top bar search drives Feed filtering)", () => {
  beforeEach(() => {
    useFeedSearchStore.setState({ search: "" });
  });

  it("starts empty and updates as the top bar field is typed in", () => {
    expect(useFeedSearchStore.getState().search).toBe("");
    useFeedSearchStore.getState().setSearch("barista Amsterdam");
    expect(useFeedSearchStore.getState().search).toBe("barista Amsterdam");
  });

  it("clears back to empty", () => {
    useFeedSearchStore.getState().setSearch("barista");
    useFeedSearchStore.getState().clearSearch();
    expect(useFeedSearchStore.getState().search).toBe("");
  });

  it("feeds the same tokenised matching the Feed uses", () => {
    useFeedSearchStore.getState().setSearch("barista Amsterdam");
    const tokens = tokeniseQuery(useFeedSearchStore.getState().search);
    const post: FilterablePost = {
      jobTitle: "Barista wanted",
      userName: "Cafe Central",
      description: "Weekend shifts",
      category: "Hospitality",
      location: { city: "Amsterdam", country: "Netherlands" },
    };
    expect(matchesTokens(postSearchFields(post, EMPTY_AUTHOR_META), tokens)).toBe(true);
    expect(
      matchesTokens(postSearchFields(post, EMPTY_AUTHOR_META), tokeniseQuery("baker"))
    ).toBe(false);
  });
});
