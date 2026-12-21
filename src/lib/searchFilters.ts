/**
 * Step 4.2: search and filter logic for the Feed.
 *
 * Pure helpers, shared by the Feed page and its tests:
 * - tokenised search, so "waiter Zaandam" matches a waiter post in
 *   Zaandam even though no single field contains both words;
 * - a small city coordinate table for the distance filter (city
 *   centres, pilot cities first);
 * - the filter state shape, active-filter chips and matching rules
 *   for posts and for the candidate directory.
 */

import { COMMON_LANGUAGES } from "./languages";

export interface FeedFilters {
  country: string;
  city: string;
  jobType: string;
  /** Role/category the viewer is looking for. */
  category: string;
  /** 0 = any distance. Otherwise 10, 25 or 50 km. */
  distanceKm: number;
  /** Availability value from AVAILABILITY_OPTIONS, or "". */
  availability: string;
  /** One stored language name (common or custom), or "". */
  language: string;
  hasVideo: boolean;
}

export const EMPTY_FILTERS: FeedFilters = {
  country: "",
  city: "",
  jobType: "",
  category: "",
  distanceKm: 0,
  availability: "",
  language: "",
  hasVideo: false,
};

export const DISTANCE_OPTIONS = [10, 25, 50] as const;

/**
 * Options in the Edit Profile "When can you start?" picker. The
 * relative windows ("Within 2 weeks", "Within a month") were removed
 * on 2026-12-21: they go stale and never update, while an exact date
 * always tells employers when someone can really start. No real
 * users had picked them, so the stored values were removed entirely
 * (migration 20261221090000); any leftover value reads as unset.
 */
export const AVAILABILITY_PICKER_OPTIONS = [
  { value: "immediate", label: "Can start immediately" },
  { value: "from_date", label: "Choose a date" },
  { value: "flexible", label: "Flexible" },
] as const;

/**
 * Employer-side availability filter options. The window labels stay
 * because they describe how soon the employer needs someone: a
 * candidate whose chosen date falls inside the window matches.
 * They are filter windows only, never stored profile values.
 */
export const AVAILABILITY_FILTER_OPTIONS = [
  { value: "immediate", label: "Can start immediately" },
  { value: "two_weeks", label: "Within 2 weeks" },
  { value: "one_month", label: "Within a month" },
  { value: "flexible", label: "Flexible" },
] as const;

/** Every stored availability value with its display label. */
export const AVAILABILITY_OPTIONS = AVAILABILITY_PICKER_OPTIONS;

export function availabilityLabel(value: string | null | undefined): string {
  return AVAILABILITY_OPTIONS.find((o) => o.value === value)?.label ?? "";
}

/** Parse a stored availability_date ("2027-01-05") as a local date. */
export function parseAvailabilityDate(
  value: string | null | undefined
): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "2027-01-05" -> "5 January 2027". Empty when unparseable. */
export function formatAvailabilityDate(value: string | null | undefined): string {
  const date = parseAvailabilityDate(value);
  if (!date) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * Display label for a candidate's availability. A from_date in the
 * future names the exact day ("Available from 5 January 2027") so
 * employers never have to guess; a date that has arrived reads
 * "Available now". Removed values read as unset.
 */
export function availabilityDisplayLabel(
  value: string | null | undefined,
  date?: string | null,
  now: Date = new Date()
): string {
  if (value === "from_date") {
    const parsed = parseAvailabilityDate(date);
    if (!parsed) return "Choose a date";
    if (startOfDay(parsed) <= startOfDay(now)) return "Available now";
    return `Available from ${formatAvailabilityDate(date)}`;
  }
  return availabilityLabel(value);
}

/**
 * Does a candidate's availability satisfy an availability filter?
 * Exact values match themselves. A from_date candidate also matches
 * the window filters their date falls into: a date that has arrived
 * matches "immediate", within 14 days matches "two_weeks", and
 * within 31 days matches "one_month".
 */
export function availabilityMatches(
  filterValue: string,
  candidateValue: string | null | undefined,
  candidateDate?: string | null,
  now: Date = new Date()
): boolean {
  if (!filterValue) return true;
  // Removed stored values (two_weeks, one_month) count as unset:
  // they never match a filter, not even their old window.
  if (candidateValue === "two_weeks" || candidateValue === "one_month") return false;
  if ((candidateValue ?? "") === filterValue) return true;
  if (candidateValue !== "from_date") return false;
  const parsed = parseAvailabilityDate(candidateDate);
  if (!parsed) return false;
  const days = Math.round((startOfDay(parsed) - startOfDay(now)) / 86400000);
  if (filterValue === "immediate") return days <= 0;
  if (filterValue === "two_weeks") return days <= 14;
  if (filterValue === "one_month") return days <= 31;
  return false;
}

/**
 * Profile patch for an availability select change: choosing any
 * option other than from_date clears the stored date.
 */
export function availabilitySelectionPatch(
  value: string,
  currentDate: string
): { availability: string; availabilityDate: string } {
  return {
    availability: value,
    availabilityDate: value === "from_date" ? currentDate : "",
  };
}

/**
 * The common languages, kept as the filter's base options. The
 * full picker list and custom-entry rules live in lib/languages;
 * the Feed filter merges in languages actually present on
 * profiles so custom entries stay filterable.
 */
export const LANGUAGE_OPTIONS = COMMON_LANGUAGES;

/** Split a search query into lowercase words. */
export function tokeniseQuery(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Every query word must appear somewhere in the combined fields.
 * An empty query matches everything.
 */
export function matchesTokens(
  fields: readonly (string | null | undefined)[],
  tokens: readonly string[]
): boolean {
  if (tokens.length === 0) return true;
  const haystack = fields.filter(Boolean).join(" \n ").toLowerCase();
  return tokens.every((t) => haystack.includes(t));
}

/**
 * City centre coordinates for the distance filter. Pilot area
 * (Randstad and the rest of the Netherlands) first, plus common
 * cities from test and early user data. Unknown cities simply
 * cannot be distance-matched yet.
 */
const CITY_COORDS: Record<string, [number, number]> = {
  amsterdam: [52.3676, 4.9041],
  rotterdam: [51.9244, 4.4777],
  utrecht: [52.0907, 5.1214],
  "the hague": [52.0705, 4.3007],
  "'s-gravenhage": [52.0705, 4.3007],
  eindhoven: [51.4416, 5.4697],
  groningen: [53.2194, 6.5665],
  tilburg: [51.5555, 5.0913],
  almere: [52.3508, 5.2647],
  breda: [51.5719, 4.7683],
  nijmegen: [51.8126, 5.8372],
  enschede: [52.2215, 6.8937],
  haarlem: [52.3874, 4.6462],
  arnhem: [51.9851, 5.8987],
  "s-hertogenbosch": [51.6978, 5.3037],
  amersfoort: [52.1561, 5.3878],
  zaandam: [52.442, 4.8292],
  hoofddorp: [52.3061, 4.6892],
  leiden: [52.1601, 4.497],
  dordrecht: [51.8133, 4.6901],
  zoetermeer: [52.0575, 4.4931],
  zwolle: [52.5168, 6.083],
  leeuwarden: [53.2012, 5.7999],
  maastricht: [50.8514, 5.691],
  delft: [52.0116, 4.3571],
  alkmaar: [52.6324, 4.7534],
  hilversum: [52.2292, 5.1669],
  amstelveen: [52.3114, 4.8702],
  schiedam: [51.9167, 4.4],
  vlaardingen: [51.9122, 4.3417],
  spijkenisse: [51.8467, 4.3278],
  gouda: [52.0115, 4.7105],
  "alphen aan den rijn": [52.1292, 4.655],
  purmerend: [52.505, 4.9597],
  hoorn: [52.6424, 5.0603],
  emmen: [52.7792, 6.8978],
  venlo: [51.3704, 6.1724],
  deventer: [52.255, 6.1639],
  middelburg: [51.4988, 3.6109],
  assen: [52.9925, 6.5642],
  lelystad: [52.5185, 5.475],
  roermond: [51.1942, 5.9876],
  helmond: [51.4793, 5.657],
  oss: [51.765, 5.5183],
  velsen: [52.4636, 4.6239],
  "den bosch": [51.6978, 5.3037],
  // A few non-Dutch cities that show up in early data.
  manchester: [53.4808, -2.2426],
  london: [51.5074, -0.1278],
  berlin: [52.52, 13.405],
  brussels: [50.8503, 4.3517],
  antwerp: [51.2194, 4.4025],
  ghent: [51.0543, 3.7174],
  warsaw: [52.2297, 21.0122],
  krakow: [50.0647, 19.945],
  madrid: [40.4168, -3.7038],
  barcelona: [41.3874, 2.1686],
  paris: [48.8566, 2.3522],
  lisbon: [38.7223, -9.1393],
  porto: [41.1579, -8.6291],
  rome: [41.9028, 12.4964],
  milan: [45.4642, 9.19],
  vienna: [48.2082, 16.3738],
  prague: [50.0755, 14.4378],
  budapest: [47.4979, 19.0402],
  bucharest: [44.4268, 26.1025],
  kyiv: [50.4501, 30.5234],
  istanbul: [41.0082, 28.9784],
  ankara: [39.9334, 32.8597],
};

export function cityCoords(city: string | null | undefined): [number, number] | null {
  if (!city) return null;
  return CITY_COORDS[city.trim().toLowerCase()] ?? null;
}

/** Great-circle distance in km, or null when either city is unknown. */
export function distanceKmBetween(
  cityA: string | null | undefined,
  cityB: string | null | undefined
): number | null {
  const a = cityCoords(cityA);
  const b = cityCoords(cityB);
  if (!a || !b) return null;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * True when targetCity is within maxKm of viewerCity. Unknown
 * cities return false: with a distance filter on, we only show
 * what we can actually place.
 */
export function withinDistance(
  viewerCity: string | null | undefined,
  targetCity: string | null | undefined,
  maxKm: number
): boolean {
  if (!maxKm) return true;
  const d = distanceKmBetween(viewerCity, targetCity);
  return d !== null && d <= maxKm;
}

/** Extra per-author facts the filters need, loaded from profiles. */
export interface AuthorMeta {
  languages: string[];
  availability: string;
  availabilityDate?: string | null;
  hasIntroVideo: boolean;
}

export const EMPTY_AUTHOR_META: AuthorMeta = {
  languages: [],
  availability: "",
  availabilityDate: null,
  hasIntroVideo: false,
};

export interface FilterablePost {
  jobTitle: string;
  userName: string;
  description: string;
  category: string;
  jobType?: string;
  desiredRole?: string;
  videoUrl?: string;
  location: { city: string; country: string };
}

/** Search haystack for a post, including the author's languages. */
export function postSearchFields(post: FilterablePost, author: AuthorMeta): string[] {
  return [
    post.jobTitle,
    post.userName,
    post.description,
    post.location.city,
    post.location.country,
    post.category,
    post.desiredRole ?? "",
    ...author.languages,
  ];
}

export function postMatchesFilters(
  post: FilterablePost,
  filters: FeedFilters,
  author: AuthorMeta,
  viewerCity: string
): boolean {
  if (filters.country && post.location.country !== filters.country) return false;
  if (filters.city && post.location.city !== filters.city) return false;
  if (filters.jobType) {
    const types = String(post.jobType || "")
      .split(",")
      .map((t) => t.trim());
    if (!types.includes(filters.jobType)) return false;
  }
  if (filters.category && post.category !== filters.category) return false;
  if (!withinDistance(viewerCity, post.location.city, filters.distanceKm)) return false;
  if (
    filters.availability &&
    !availabilityMatches(filters.availability, author.availability, author.availabilityDate)
  )
    return false;
  if (
    filters.language &&
    !author.languages.some((l) => l.toLowerCase() === filters.language.toLowerCase())
  )
    return false;
  if (filters.hasVideo && !post.videoUrl && !author.hasIntroVideo) return false;
  return true;
}

export interface FilterableSeeker {
  full_name: string | null;
  bio: string | null;
  location: string | null;
  languages?: string[] | null;
  availability?: string | null;
  availability_date?: string | null;
  intro_video_url?: string | null;
}

/** Facts about a seeker derived from their open-to-work post, if any. */
export interface SeekerPostMeta {
  category: string;
  jobType: string;
  hasVideo: boolean;
}

export function seekerSearchFields(seeker: FilterableSeeker, postMeta?: SeekerPostMeta): string[] {
  return [
    seeker.full_name ?? "",
    seeker.bio ?? "",
    seeker.location ?? "",
    ...(seeker.languages ?? []),
    postMeta?.category ?? "",
  ];
}

export function seekerMatchesFilters(
  seeker: FilterableSeeker,
  filters: FeedFilters,
  postMeta: SeekerPostMeta | undefined,
  viewerCity: string
): boolean {
  const [city = "", country = ""] = (seeker.location ?? "").split(",").map((s) => s.trim());
  if (filters.country && country !== filters.country) return false;
  if (filters.city && city !== filters.city) return false;
  if (filters.category && postMeta?.category !== filters.category) return false;
  if (filters.jobType) {
    const types = String(postMeta?.jobType || "")
      .split(",")
      .map((t) => t.trim());
    if (!types.includes(filters.jobType)) return false;
  }
  if (!withinDistance(viewerCity, city, filters.distanceKm)) return false;
  if (
    filters.availability &&
    !availabilityMatches(filters.availability, seeker.availability, seeker.availability_date)
  )
    return false;
  if (
    filters.language &&
    !(seeker.languages ?? []).some((l) => l.toLowerCase() === filters.language.toLowerCase())
  )
    return false;
  if (filters.hasVideo && !seeker.intro_video_url && !postMeta?.hasVideo) return false;
  return true;
}

export interface FilterChip {
  key: keyof FeedFilters;
  label: string;
}

/** Removable chips for every active filter, in display order. */
export function activeFilterChips(
  filters: FeedFilters,
  jobTypeLabel: (value: string) => string
): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.category) chips.push({ key: "category", label: filters.category });
  if (filters.jobType) chips.push({ key: "jobType", label: jobTypeLabel(filters.jobType) });
  if (filters.city) chips.push({ key: "city", label: filters.city });
  else if (filters.country) chips.push({ key: "country", label: filters.country });
  if (filters.distanceKm) chips.push({ key: "distanceKm", label: `Within ${filters.distanceKm} km` });
  if (filters.availability)
    chips.push({ key: "availability", label: availabilityLabel(filters.availability) });
  if (filters.language) chips.push({ key: "language", label: filters.language });
  if (filters.hasVideo) chips.push({ key: "hasVideo", label: "Has video" });
  return chips;
}

export function countActiveFilters(filters: FeedFilters): number {
  return activeFilterChips(filters, (v) => v).length;
}

/**
 * Signature for one search/filter combination. Candidate
 * directory pages, reveal counts and Feed scroll anchors are
 * keyed by it, so returning from a profile restores the exact
 * list and position, while a new search starts again.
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

/** Clear one filter by chip key, returning the next filter state. */
export function clearFilter(filters: FeedFilters, key: keyof FeedFilters): FeedFilters {
  const next = { ...filters };
  if (key === "distanceKm") next.distanceKm = 0;
  else if (key === "hasVideo") next.hasVideo = false;
  else next[key] = "";
  if (key === "country") next.city = "";
  return next;
}
