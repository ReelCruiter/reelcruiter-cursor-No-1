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
  availabilityDisplayLabel,
  availabilityMatches,
  availabilitySelectionPatch,
  AVAILABILITY_FILTER_OPTIONS,
  AVAILABILITY_PICKER_OPTIONS,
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
    const author = { languages: ["English"], availability: "immediate", hasIntroVideo: false };
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, availability: "immediate" }, author, "")
    ).toBe(true);
    expect(
      postMatchesFilters(waiterPost, { ...EMPTY_FILTERS, availability: "flexible" }, author, "")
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
      "With video",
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

describe("availability start date", () => {
  const now = new Date(2026, 11, 21); // 21 December 2026

  it("names the exact day for a future from_date", () => {
    expect(availabilityDisplayLabel("from_date", "2027-01-05", now)).toBe(
      "Can start from 5 January 2027"
    );
  });

  it("reads Available now once the date has arrived", () => {
    expect(availabilityDisplayLabel("from_date", "2026-12-21", now)).toBe("Available now");
    expect(availabilityDisplayLabel("from_date", "2026-12-01", now)).toBe("Available now");
  });

  it("falls back to Choose a date when no date is stored", () => {
    expect(availabilityDisplayLabel("from_date", null, now)).toBe("Choose a date");
    expect(availabilityDisplayLabel("from_date", "", now)).toBe("Choose a date");
  });

  it("offers exactly the simplified picker options", () => {
    expect(AVAILABILITY_PICKER_OPTIONS.map((o) => o.label)).toEqual([
      "Can start now",
      "Choose a date",
      "Flexible",
    ]);
    expect(AVAILABILITY_FILTER_OPTIONS.map((o) => o.value)).toEqual([
      "immediate",
      "two_weeks",
      "one_month",
      "flexible",
    ]);
  });

  it("keeps the removed values out of the picker entirely", () => {
    expect(AVAILABILITY_PICKER_OPTIONS.map((o) => o.value)).toEqual([
      "immediate",
      "from_date",
      "flexible",
    ]);
  });

  it("treats the removed values as unset", () => {
    expect(availabilityDisplayLabel("immediate", null, now)).toBe("Can start now");
    expect(availabilityDisplayLabel("two_weeks", null, now)).toBe("");
    expect(availabilityDisplayLabel("one_month", null, now)).toBe("");
    expect(availabilityDisplayLabel("flexible", null, now)).toBe("Flexible");
    expect(availabilityDisplayLabel("", null, now)).toBe("");
    expect(availabilityDisplayLabel(null, null, now)).toBe("");
    expect(availabilityMatches("two_weeks", "two_weeks", null, now)).toBe(false);
    expect(availabilityMatches("one_month", "one_month", null, now)).toBe(false);
  });

  it("matches window filters by the chosen date", () => {
    // 30 December 2026 is 9 days out: within 2 weeks and a month.
    expect(availabilityMatches("two_weeks", "from_date", "2026-12-30", now)).toBe(true);
    expect(availabilityMatches("one_month", "from_date", "2026-12-30", now)).toBe(true);
    expect(availabilityMatches("immediate", "from_date", "2026-12-30", now)).toBe(false);
    // 15 January 2027 is 25 days out: only within a month.
    expect(availabilityMatches("two_weeks", "from_date", "2027-01-15", now)).toBe(false);
    expect(availabilityMatches("one_month", "from_date", "2027-01-15", now)).toBe(true);
    // A date that has arrived matches immediate too.
    expect(availabilityMatches("immediate", "from_date", "2026-12-20", now)).toBe(true);
    // Exact values still match themselves; unrelated values do not.
    expect(availabilityMatches("from_date", "from_date", "2027-03-01", now)).toBe(true);
    expect(availabilityMatches("two_weeks", "flexible", null, now)).toBe(false);
    expect(availabilityMatches("", "from_date", "2027-03-01", now)).toBe(true);
  });

  it("keeps from_date candidates in filtered seeker results", () => {
    const futureDate = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const seeker = {
      full_name: "Test Seeker",
      bio: "",
      location: "Zaandam, Netherlands",
      languages: [],
      availability: "from_date",
      availability_date: futureDate,
      intro_video_url: null,
    };
    const filters = { ...EMPTY_FILTERS, availability: "two_weeks" };
    expect(seekerMatchesFilters(seeker, filters, undefined, "Zaandam")).toBe(true);
    const strict = { ...EMPTY_FILTERS, availability: "immediate" };
    expect(seekerMatchesFilters(seeker, strict, undefined, "Zaandam")).toBe(false);
  });

  it("clears the date when another option is chosen", () => {
    expect(availabilitySelectionPatch("two_weeks", "2027-01-05")).toEqual({
      availability: "two_weeks",
      availabilityDate: "",
    });
    expect(availabilitySelectionPatch("", "2027-01-05")).toEqual({
      availability: "",
      availabilityDate: "",
    });
    expect(availabilitySelectionPatch("from_date", "2027-01-05")).toEqual({
      availability: "from_date",
      availabilityDate: "2027-01-05",
    });
  });
});
