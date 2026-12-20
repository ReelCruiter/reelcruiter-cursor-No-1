import Layout from "@/components/Layout";
import VideoPostCard from "@/components/VideoPostCard";
import EmptyState from "@/components/EmptyState";
import { FeedSkeleton } from "@/components/skeletons/FeedSkeleton";
import { jobTypes, jobTypeLabels } from "@/lib/models";
import { isJobAcceptingApplications } from "@/lib/applications";
import { dedupePostsById, withoutPosts, feedCountLabel, postKindOf } from "@/lib/feedCards";
import { countries } from "@/lib/locations";
import { useCitiesForCountry } from "@/lib/useCitiesForCountry";
import { jobCategories } from "@/lib/categories";
import SearchableCombobox from "@/components/SearchableCombobox";
import { useProfileStore } from "@/lib/profileStore";
import { useState, useMemo, useEffect, useRef } from "react";
import { Search, SlidersHorizontal, X, MapPin, Briefcase, Tag, Users, Sparkles, Rss, UserSearch } from "lucide-react";
import { useUserMode } from "@/lib/userMode";
import { Link, useSearchParams } from "react-router-dom";
import {
  TOPBAR_HEIGHT_VAR,
  searchPlaceholderForMode,
  segmentFromParam,
  type FeedSegment,
} from "@/lib/navTabs";
import { supabase } from "@/integrations/supabase/client";
import UserAvatar from "@/components/UserAvatar";
import LastActiveLabel from "@/components/LastActiveLabel";
import {
  AVAILABILITY_OPTIONS,
  DISTANCE_OPTIONS,
  EMPTY_AUTHOR_META,
  EMPTY_FILTERS,
  LANGUAGE_OPTIONS,
  activeFilterChips,
  availabilityLabel,
  clearFilter,
  countActiveFilters,
  matchesTokens,
  postMatchesFilters,
  postSearchFields,
  seekerMatchesFilters,
  seekerSearchFields,
  tokeniseQuery,
  type AuthorMeta,
  type FeedFilters,
  type SeekerPostMeta,
} from "@/lib/searchFilters";

interface SeekerProfile {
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

const Feed = () => {
  const { mode, loading: modeLoading } = useUserMode();
  const isHiring = mode === "hiring";

  const allPosts = useProfileStore((s) => s.posts);
  const loadPostsFromDb = useProfileStore((s) => s.loadPostsFromDb);
  const myProfile = useProfileStore((s) => s.profile);
  const userId = useProfileStore((s) => s.userId);

  useEffect(() => {
    setPostsLoading(true);
    loadPostsFromDb().finally(() => setPostsLoading(false));
  }, [loadPostsFromDb, mode]);
  const [search, setSearch] = useState("");
  // Step 4.2: one filter state for both roles (role, distance,
  // availability, job type, languages, has video, country/city).
  const [filters, setFilters] = useState<FeedFilters>(EMPTY_FILTERS);
  const patchFilters = (patch: Partial<FeedFilters>) =>
    setFilters((f) => ({ ...f, ...patch }));
  const [showFilters, setShowFilters] = useState(false);
  const [authorMeta, setAuthorMeta] = useState<Record<string, AuthorMeta>>({});
  const [seekers, setSeekers] = useState<SeekerProfile[]>([]);
  const [seekersLoading, setSeekersLoading] = useState(false);
  const [postsLoading, setPostsLoading] = useState(true);
  // Top segment filter. Step 4.1: the Candidates and Jobs tabs deep-link
  // here through the `segment` query parameter, validated per role.
  const [searchParams, setSearchParams] = useSearchParams();
  const [segment, setSegment] = useState<FeedSegment>(() =>
    segmentFromParam(searchParams.get("segment"), isHiring)
  );
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Follow the deep link, and re-validate when the role changes so we
  // never end up with a segment the current role cannot open.
  const segmentParam = searchParams.get("segment");
  useEffect(() => {
    setSegment(segmentFromParam(segmentParam, isHiring));
  }, [segmentParam, isHiring]);

  const chooseSegment = (next: FeedSegment) => {
    setSegment(next);
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "all") params.delete("segment");
        else params.set("segment", next);
        return params;
      },
      { replace: true }
    );
  };

  // Step 4.1: the top bar search jumps here with ?focus=search.
  const focusParam = searchParams.get("focus");
  useEffect(() => {
    if (focusParam !== "search") return;
    window.scrollTo({ top: 0 });
    searchInputRef.current?.focus();
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.delete("focus");
        return params;
      },
      { replace: true }
    );
  }, [focusParam, setSearchParams]);

  // Step 4.1: the top bar filter button jumps here with ?filters=1.
  // Step 4.2: filters exist for both roles, and the segment param
  // is preserved (only `filters` is removed).
  const filtersParam = searchParams.get("filters");
  useEffect(() => {
    if (filtersParam !== "1") return;
    setShowFilters(true);
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.delete("filters");
        return params;
      },
      { replace: true }
    );
  }, [filtersParam, setSearchParams]);

  const activeFilterCount = countActiveFilters(filters);
  const hasActiveFilters = activeFilterCount > 0;
  const viewerCity = isHiring ? myProfile.companyCity : myProfile.city;

  // Step 4.2: author languages/availability/intro-video facts for
  // the filters. Falls back to the pre-4.2 columns while the
  // migration is not applied yet.
  useEffect(() => {
    const authorIds = [...new Set(allPosts.map((p) => p.userId))].filter(Boolean);
    if (authorIds.length === 0) return;
    let cancelled = false;
    (async () => {
      let { data, error } = await supabase
        .from("profiles")
        .select("user_id, languages, availability, intro_video_url")
        .in("user_id", authorIds);
      if (error) {
        ({ data } = await supabase
          .from("profiles")
          .select("user_id, intro_video_url")
          .in("user_id", authorIds));
      }
      if (cancelled || !data) return;
      const map: Record<string, AuthorMeta> = {};
      for (const row of data as any[]) {
        map[row.user_id] = {
          languages: Array.isArray(row.languages) ? row.languages : [],
          availability: row.availability || "",
          hasIntroVideo: Boolean(row.intro_video_url),
        };
      }
      setAuthorMeta(map);
    })();
    return () => { cancelled = true; };
  }, [allPosts]);

  // Load job seekers when in hiring mode
  useEffect(() => {
    if (!isHiring) return;
    let cancelled = false;
    (async () => {
      setSeekersLoading(true);
      let { data, error } = await supabase
        .from("profiles")
        .select("user_id, full_name, avatar_url, bio, location, active_mode, languages, availability, intro_video_url")
        .eq("active_mode", "job_seeker")
        .order("updated_at", { ascending: false })
        .limit(60);
      if (error) {
        ({ data } = await supabase
          .from("profiles")
          .select("user_id, full_name, avatar_url, bio, location, active_mode, intro_video_url")
          .eq("active_mode", "job_seeker")
          .order("updated_at", { ascending: false })
          .limit(60));
      }
      if (cancelled) return;
      setSeekers((data ?? []) as SeekerProfile[]);
      setSeekersLoading(false);
    })();
    return () => { cancelled = true; };
  }, [isHiring]);

  const filtered = useMemo(() => {
    // Always exclude hidden + the viewer's own posts (no self-duplication in feed).
    // Step 3.1: dedupe by post id — the same post must never appear twice.
    let posts = dedupePostsById(allPosts.filter((p) => !p.hiddenFromFeed && p.userId !== userId));

    // Hide filled or expired job listings from the public feed
    // (Step 3.4: expiry = deadline, else 30 days after posting).
    // Expired jobs are excluded here, so honest counts never include them.
    posts = posts.filter((p) => {
      const isHiringJob = p.tag === "hiring" || p.postKind === "hiring";
      if (!isHiringJob) return true;
      return isJobAcceptingApplications({
        deadline: p.deadline ?? null,
        expires_at: p.expiresAt ?? null,
        created_at: p.createdAtIso ?? null,
        is_public: true,
        hidden_from_feed: p.hiddenFromFeed ?? false,
      });
    });

    // Role-based scoping. We infer post kind from postKind, falling back to tag.
    const kindOf = postKindOf;

    if (isHiring) {
      // Employers — All Posts: Open to Work + Community. Open to Work: only seeker videos.
      posts = posts.filter((p) => {
        const k = kindOf(p);
        if (segment === "open_to_work") return k === "open_to_work";
        if (segment === "community") return k === "community";
        return k === "open_to_work" || k === "community";
      });
    } else {
      // Job seekers — All Posts: Jobs + Workplace + Community. Jobs Only: just job ads.
      posts = posts.filter((p) => {
        const k = kindOf(p);
        if (segment === "jobs") return k === "hiring";
        if (segment === "community") return k === "community";
        return k === "hiring" || k === "workplace" || k === "community";
      });
    }

    // Step 4.2: filters plus tokenised search over name, role,
    // location, description and the author's languages, so
    // "waiter Zaandam" finds a waiter post in Zaandam.
    const tokens = tokeniseQuery(search);
    posts = posts.filter((p) => {
      const author = authorMeta[p.userId] ?? EMPTY_AUTHOR_META;
      return (
        postMatchesFilters(p, filters, author, viewerCity) &&
        matchesTokens(postSearchFields(p, author), tokens)
      );
    });

    // Priority sort: primary kind for the viewer first, then by recency.
    const priority = (p: VideoPost) => {
      const k = kindOf(p);
      if (isHiring) {
        if (k === "open_to_work") return 0;
        if (k === "hiring") return 1;
        return 2; // community
      }
      if (k === "hiring") return 0;
      return 1; // community
    };
    posts = [...posts].sort((a, b) => {
      const d = priority(a) - priority(b);
      if (d !== 0) return d;
      return a.daysAgo - b.daysAgo;
    });

    return posts;
  }, [allPosts, userId, isHiring, segment, search, filters, authorMeta, viewerCity]);

  // Recommended jobs for job seekers, based on profile city/country
  const recommended = useMemo(() => {
    if (isHiring) return [];
    const myCity = myProfile.city?.toLowerCase();
    const myCountry = myProfile.country?.toLowerCase();
    if (!myCity && !myCountry) return [];
    return filtered
      .filter((p) => {
        const c = p.location.city?.toLowerCase();
        const co = p.location.country?.toLowerCase();
        return (myCity && c === myCity) || (myCountry && co === myCountry);
      })
      .slice(0, 3);
  }, [filtered, myProfile.city, myProfile.country, isHiring]);

  // Step 3.1: recommended posts are shown in their own section, so the
  // main list below excludes them — no card ever appears twice.
  const mainPosts = useMemo(
    () => withoutPosts(filtered, new Set(recommended.map((p) => p.id))),
    [filtered, recommended]
  );

  // Step 4.2: role/job-type/video facts for the candidate
  // directory, taken from each seeker's open-to-work post.
  const seekerPostMeta = useMemo(() => {
    const map: Record<string, SeekerPostMeta> = {};
    for (const p of allPosts) {
      if (postKindOf(p) !== "open_to_work") continue;
      if (!map[p.userId]) {
        map[p.userId] = {
          category: p.category,
          jobType: String(p.jobType || ""),
          hasVideo: Boolean(p.videoUrl),
        };
      }
    }
    return map;
  }, [allPosts]);

  const filteredSeekers = useMemo(() => {
    if (!isHiring) return [];
    const tokens = tokeniseQuery(search);
    return seekers.filter((s) => {
      const meta = seekerPostMeta[s.user_id];
      return (
        seekerMatchesFilters(s, filters, meta, viewerCity) &&
        matchesTokens(seekerSearchFields(s, meta), tokens)
      );
    });
  }, [seekers, search, isHiring, filters, seekerPostMeta, viewerCity]);

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSearch("");
  };

  const availableCities = useCitiesForCountry(filters.country);
  const chips = activeFilterChips(filters, (v) => jobTypeLabels[v as keyof typeof jobTypeLabels] ?? v);

  const searchPlaceholder = searchPlaceholderForMode(isHiring);

  return (
    <Layout>
      <div className="container pt-2 pb-8 sm:py-8">
        {/* Sticky search + segment filters */}
        <div
          className="sticky z-20 -mx-4 sm:mx-0 px-4 sm:px-0 py-2 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 mb-3 transition-[top] duration-200"
          style={{ top: `var(${TOPBAR_HEIGHT_VAR}, 0px)` }}
        >
        {/* Search bar (primary action) with inline filter button (mobile) */}
        <div className="relative mb-2">
          {isHiring ? (
            <UserSearch className="absolute left-2.5 sm:left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground pointer-events-none" />
          ) : (
            <Search className="absolute left-2.5 sm:left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground pointer-events-none" />
          )}
          <input
            ref={searchInputRef}
            id="feed-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder.replace(/…$/, "")}
            className={`w-full rounded-2xl border-2 border-border bg-muted/80 pl-8 sm:pl-11 py-2 sm:py-3 text-[11px] sm:text-sm leading-snug text-foreground shadow-sm placeholder:text-muted-foreground focus:outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20 dark:bg-muted dark:border-border ${
              !search ? "pr-11 sm:pr-12" : "pr-9 sm:pr-12"
            }`}
          />
          {search ? (
            <button
              onClick={() => setSearch("")}
              className="absolute right-2.5 sm:right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          ) : (
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`sm:hidden absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                showFilters || hasActiveFilters
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground hover:bg-muted/70"
              }`}
              aria-label="Toggle filters"
            >
              <SlidersHorizontal className="w-4 h-4" />
              {hasActiveFilters && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-accent text-accent-foreground text-[10px] flex items-center justify-center font-bold border-2 border-background">
                  {activeFilterCount}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Segment filter bar — role-aware (directly below search) */}
        <div className="flex items-center gap-2 overflow-x-auto -mx-1 px-1 pb-1">
          {(isHiring
            ? ([
                { id: "all", label: "All Posts" },
                { id: "open_to_work", label: "Open to Work" },
                { id: "community", label: "Community" },
              ] as const)
            : ([
                { id: "all", label: "All Posts" },
                { id: "jobs", label: "Jobs Only" },
                { id: "community", label: "Community" },
              ] as const)
          ).map((opt) => {
            const active = segment === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => chooseSegment(opt.id)}
                className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold transition-all active:scale-95 border ${
                  active
                    ? "bg-primary text-primary-foreground border-primary chip-shadow"
                    : "bg-card text-foreground border-border hover:bg-muted"
                }`}
                aria-pressed={active}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        </div>

        {/* Step 4.2: removable chips for every active filter */}
        {chips.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap mb-4" aria-label="Active filters">
            {chips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-medium border border-primary/20"
              >
                {chip.label}
                <button
                  type="button"
                  onClick={() => setFilters((f) => clearFilter(f, chip.key))}
                  className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-primary/20"
                  aria-label={`Remove filter ${chip.label}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <button onClick={clearFilters} className="text-xs text-primary hover:underline font-medium">
              Clear all
            </button>
          </div>
        )}

        {/* Filter button (both roles since Step 4.2). Desktop only:
            mobile opens filters from the button inside the search
            field, so the row must not leave an empty gap there. */}
        <div className="hidden sm:flex items-center justify-end gap-2 mb-5">
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex shrink-0 items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all active:scale-95 ${
              showFilters || hasActiveFilters
                ? "bg-primary text-primary-foreground chip-shadow"
                : "bg-card text-foreground hover:bg-muted chip-shadow border border-border/60"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            Filters
            {hasActiveFilters && (
              <span className="w-5 h-5 rounded-full bg-primary-foreground text-primary text-xs flex items-center justify-center font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Filter panel (Step 4.2: role, distance, availability,
            job type, languages, has video, country and city) */}
        {showFilters && (
          <div className="bg-card rounded-xl p-5 card-shadow mb-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading font-bold text-sm text-card-foreground">Filter Results</h3>
              {hasActiveFilters && (
                <button onClick={clearFilters} className="text-xs text-primary hover:underline font-medium">
                  Clear all
                </button>
              )}
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Role */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
                  <Tag className="w-3 h-3" /> Role
                </label>
                <SearchableCombobox
                  value={filters.category}
                  onChange={(v) => patchFilters({ category: v })}
                  options={jobCategories}
                  placeholder="All roles"
                  searchPlaceholder="Search roles…"
                  emptyText="No role found."
                />
              </div>
              {/* Job Type */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
                  <Briefcase className="w-3 h-3" /> Job Type
                </label>
                <select
                  value={filters.jobType}
                  onChange={(e) => patchFilters({ jobType: e.target.value })}
                  className="w-full bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
                >
                  <option value="">All types</option>
                  {jobTypes.map((t) => <option key={t} value={t}>{jobTypeLabels[t]}</option>)}
                </select>
              </div>
              {/* Distance */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
                  <MapPin className="w-3 h-3" /> Distance
                </label>
                <select
                  value={String(filters.distanceKm)}
                  onChange={(e) => patchFilters({ distanceKm: Number(e.target.value) })}
                  disabled={!viewerCity}
                  className="w-full bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10 disabled:opacity-50"
                >
                  <option value="0">Any distance</option>
                  {DISTANCE_OPTIONS.map((km) => (
                    <option key={km} value={km}>Within {km} km</option>
                  ))}
                </select>
                {!viewerCity && (
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Add your city in your profile to use distance.
                  </p>
                )}
              </div>
              {/* Country */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
                  <MapPin className="w-3 h-3" /> Country
                </label>
                <SearchableCombobox
                  value={filters.country}
                  onChange={(v) => patchFilters({ country: v, city: "" })}
                  options={countries}
                  placeholder="All countries"
                  searchPlaceholder="Search countries…"
                  emptyText="No country found."
                />
              </div>
              {/* City */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
                  <MapPin className="w-3 h-3" /> City
                </label>
                <SearchableCombobox
                  value={filters.city}
                  onChange={(v) => patchFilters({ city: v })}
                  options={availableCities}
                  placeholder="All cities"
                  searchPlaceholder="Search cities…"
                  emptyText="No city found."
                  disabled={!filters.country || availableCities.length === 0}
                />
              </div>
              {/* Language */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
                  <Users className="w-3 h-3" /> Language
                </label>
                <select
                  value={filters.language}
                  onChange={(e) => patchFilters({ language: e.target.value })}
                  className="w-full bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
                >
                  <option value="">Any language</option>
                  {LANGUAGE_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </div>
              {/* Availability (candidate side) */}
              {isHiring && (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1.5">
                    <Sparkles className="w-3 h-3" /> Availability
                  </label>
                  <select
                    value={filters.availability}
                    onChange={(e) => patchFilters({ availability: e.target.value })}
                    className="w-full bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring h-10"
                  >
                    <option value="">Any availability</option>
                    {AVAILABILITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              )}
              {/* Has video (a filter, never a requirement) */}
              <div className="flex items-end">
                <button
                  type="button"
                  aria-pressed={filters.hasVideo}
                  onClick={() => patchFilters({ hasVideo: !filters.hasVideo })}
                  className={`px-4 py-2 rounded-full text-sm font-medium border transition-all active:scale-95 h-10 ${
                    filters.hasVideo
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-foreground border-border hover:bg-muted"
                  }`}
                >
                  Has video
                </button>
              </div>
            </div>
          </div>
        )}

        {isHiring ? (
          <>
            {/* Employer feed: Open to Work first, then Hiring + Community */}
            <p className="text-xs text-muted-foreground mb-4">
              {feedCountLabel(filtered, { segment, isHiring: true })}
            </p>
            {postsLoading ? (
              <FeedSkeleton />
            ) : (
              <>
            {/* Step 3.1 (Claude A): white cards on the #E8ECF2 band */}
            <div className="max-w-[640px] mx-auto bg-[#E8ECF2] dark:bg-muted/30 rounded-3xl px-3 py-4 sm:px-4 flex flex-col gap-6">
              {filtered.map((post) => (
                <VideoPostCard key={post.id} post={post} />
              ))}
            </div>
            {filtered.length === 0 && (
              <EmptyState
                icon={Users}
                title="No posts yet"
                description="Candidates and recruiters will appear here as they share videos."
                actionLabel="Create a post"
                actionTo="/upload"
              />
            )}
              </>
            )}

            {/* Candidate directory */}
            <section className="mt-10 max-w-[640px] mx-auto">
              <h2 className="text-sm font-heading font-bold text-foreground mb-3 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-primary" /> Candidates
              </h2>
              <p className="text-xs text-muted-foreground mb-3">
                {seekersLoading
                  ? "Loading candidates…"
                  : `${filteredSeekers.length} candidate${filteredSeekers.length !== 1 ? "s" : ""}`}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredSeekers.map((s) => (
                  <Link
                    key={s.user_id}
                    to={`/user/${s.user_id}`}
                    className="flex items-start gap-3 bg-card rounded-2xl p-4 card-shadow hover:shadow-md transition-shadow"
                  >
                    <UserAvatar src={s.avatar_url} name={s.full_name || "Member"} className="w-12 h-12 flex-shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-heading font-bold text-sm text-card-foreground truncate">
                        {s.full_name || "Member"}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Job seeker profile</p>
                      {s.user_id !== userId && (
                        <LastActiveLabel at={s.last_active_at} className="mt-0.5" />
                      )}
                      {s.location && (
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3" /> {s.location}
                        </p>
                      )}
                      {s.bio && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{s.bio}</p>
                      )}
                      {((s.languages?.length ?? 0) > 0 || s.availability) && (
                        <p className="text-[11px] text-muted-foreground mt-1">
                          {[
                            ...(s.languages ?? []),
                            ...(s.availability ? [availabilityLabel(s.availability)] : []),
                          ].join(" · ")}
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
              {!seekersLoading && filteredSeekers.length === 0 && (
                <p className="text-sm text-muted-foreground mt-2">
                  {hasActiveFilters || search
                    ? "No candidates match your search and filters."
                    : "No candidates yet."}
                </p>
              )}
            </section>
          </>
        ) : (
          <>
            {/* Step 3.1 (Claude A): white cards on the #E8ECF2 band */}
            <div className="max-w-[640px] mx-auto bg-[#E8ECF2] dark:bg-muted/30 rounded-3xl px-3 py-4 sm:px-4">
            {/* Recommended for you */}
            {recommended.length > 0 && (
              <section className="mb-6">
                <h2 className="text-sm font-heading font-bold text-foreground mb-3 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-primary" /> Recommended for you
                </h2>
                <div className="flex flex-col gap-4">
                  {recommended.map((post) => (
                    <VideoPostCard key={`rec-${post.id}`} post={post} />
                  ))}
                </div>
              </section>
            )}

            <p className="text-xs text-muted-foreground mb-4">
              {feedCountLabel(filtered, { segment, isHiring: false })}
            </p>

            {postsLoading ? (
              <FeedSkeleton />
            ) : (
              <>
            <div className="flex flex-col gap-6">
              {mainPosts.map((post) => (
                <VideoPostCard key={post.id} post={post} />
              ))}
            </div>

            {filtered.length === 0 && (
              <EmptyState
                icon={hasActiveFilters || search ? Search : Rss}
                title={hasActiveFilters || search ? "No jobs found" : "No jobs posted yet"}
                description={
                  hasActiveFilters || search
                    ? "Try adjusting your filters or search terms."
                    : "Be the first to explore. Check back soon or widen your search."
                }
                {...(hasActiveFilters || search
                  ? { actionLabel: "Clear filters", onAction: clearFilters }
                  : {})}
              />
            )}
              </>
            )}
            </div>
          </>
        )}
      </div>
    </Layout>
  );
};

export default Feed;
