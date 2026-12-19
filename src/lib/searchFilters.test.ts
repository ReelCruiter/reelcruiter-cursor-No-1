import { describe, expect, it } from "vitest";
import {
  EMPTY_AUTHOR_META,
  EMPTY_FILTERS,
  activeFilterChips,
  clearFilter,
  countActiveFilters,
  distanceKmBetween,
  matchesTokens,
  postMatchesFilters,
  postSearchFields,
  seekerMatchesFilters,
  tokeniseQuery,
  withinDistance,
  type FilterablePost,
} from "./searchFilters";

const waiterPost: FilterablePost = {
  jobTitle: "Waiter",
  userName: "Cafe Central",
  description: "Serve guests on our terrace.",
  category: "Hospitality",
  jobType: "part-time",
  videoUrl: "posts/waiter.mp4",
  location: { city: "Zaandam", country: "Netherlands" },
};

describe("tokenised search", () => {
  it("splits the query into words", () => {
    expect(tokeniseQuery("  Waiter   Zaandam ")).toEqual(["waiter", "zaandam"]);
    expect(tokeniseQuery("")).toEqual([]);
  });

  it("matches role plus location across different fields", () => {
    const fields = postSearchFields(waiterPost, EMPTY_AUTHOR_META);
    expect(matchesTokens(fields, tokeniseQuery("waiter Zaandam"))).toBe(true);
    expect(matchesTokens(fields, tokeniseQuery("bartender Amsterdam"))).toBe(false);
    expect(matchesTokens(fields, tokeniseQuery(""))).toBe(true);
  });

  it("finds candidates by language word", () => {
    const fields = postSearchFields(waiterPost, {
      languages: ["Dutch", "Polish"],
      availability: "immediate",
      hasIntroVideo: false,
    });
    expect(matchesTokens(fields, tokeniseQuery("polish waiter"))).toBe(true);
  });
});

describe("distance filter", () => {
  it("computes sensible distances between pilot cities", () => {
    const amsZaandam = distanceKmBetween("Amsterdam", "Zaandam");
    expect(amsZaandam).not.toBeNull();
    expect(amsZaandam!).toBeGreaterThan(5);
    expect(amsZaandam!).toBeLessThan(15);
    expect(distanceKmBetween("Amsterdam", "Amsterdam")).toBe(0);
    expect(distanceKmBetween("Amsterdam", "Nowheresville")).toBeNull();
  });

  it("includes cities inside the radius and excludes outside", () => {
    expect(withinDistance("Amsterdam", "Zaandam", 25)).toBe(true);
    expect(withinDistance("Amsterdam", "Groningen", 25)).toBe(false);
    expect(withinDistance("Amsterdam", "Groningen", 0)).toBe(true);
    expect(withinDistance("", "Zaandam", 25)).toBe(false);
  });
});

describe("post filters", () => {
  it("applies role, job type and video together", () => {
    const filters = { ...EMPTY_FILTERS, category: "Hospitality", jobType: "part-time", hasVideo: true };
    expect(postMatchesFilters(waiterPost, filters, EMPTY_AUTHOR_META, "Amsterdam")).toBe(true);
    expect(
      postMatchesFilters({ ...waiterPost, videoUrl: "" }, filters, EMPTY_AUTHOR_META, "Amsterdam")
    ).toBe(false);
    expect(
      postMatchesFilters({ ...waiterPost, videoUrl: "" }, filters, { ...EMPTY_AUTHOR_META, hasIntroVideo: true }, "Amsterdam")
    ).toBe(true);
  });

  it("applies availability and language from the author profile", () => {
    const author = { languages: ["English"], availability: "two_weeks", hasIntroVideo: false };
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, availability: "two_weeks" }, author, "")
    ).toBe(true);
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, availability: "immediate" }, author, "")
    ).toBe(false);
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, language: "english" }, author, "")
    ).toBe(true);
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, language: "Dutch" }, author, "")
    ).toBe(false);
  });

  it("applies the distance radius from the viewer's city", () => {
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, distanceKm: 25 }, EMPTY_AUTHOR_META, "Amsterdam")
    ).toBe(true);
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, distanceKm: 10 }, EMPTY_AUTHOR_META, "Groningen")
    ).toBe(false);
  });
});

describe("seeker filters", () => {
  const seeker = {
    full_name: "Emma",
    bio: "Barista with cafe experience.",
    location: "Zaandam, Netherlands",
    languages: ["Dutch", "English"],
    availability: "immediate",
    intro_video_url: null,
  };
  const postMeta = { category: "Hospitality", jobType: "part-time", hasVideo: true };

  it("matches on availability, language, role and video from the post", () => {
    const filters = {
      ...EMPTY_FILTERS,
      availability: "immediate",
      language: "Dutch",
      category: "Hospitality",
      hasVideo: true,
    };
    expect(seekerMatchesFilters(seeker, filters, postMeta, "Amsterdam")).toBe(true);
    expect(seekerMatchesFilters(seeker, filters, undefined, "Amsterdam")).toBe(false);
  });

  it("keeps seekers without a video when the video filter is off", () => {
    expect(seekerMatchesFilters(seeker, EMPTY_FILTERS, undefined, "")).toBe(true);
  });
});

describe("filter chips", () => {
  it("lists one removable chip per active filter", () => {
    const filters = {
      ...EMPTY_FILTERS,
      category: "Hospitality",
      distanceKm: 25,
      hasVideo: true,
      city: "Zaandam",
      country: "Netherlands",
    };
    const chips = activeFilterChips(filters, (v) => v);
    expect(chips.map((c) => c.label)).toEqual([
      "Hospitality",
      "Zaandam",
      "Within 25 km",
      "Has video",
    ]);
    expect(countActiveFilters(filters)).toBe(4);
    expect(countActiveFilters(EMPTY_FILTERS)).toBe(0);
  });

  it("clears one filter at a time, and city with country", () => {
    const filters = { ...EMPTY_FILTERS, city: "Zaandam", country: "Netherlands", distanceKm: 50 };
    expect(clearFilter(filters, "distanceKm").distanceKm).toBe(0);
    const noCountry = clearFilter(filters, "country");
    expect(noCountry.country).toBe("");
    expect(noCountry.city).toBe("");
  });
});
