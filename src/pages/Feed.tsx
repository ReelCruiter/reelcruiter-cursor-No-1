import Layout from "@/components/Layout";
import VideoPostCard from "@/components/VideoPostCard";
import EmptyState from "@/components/EmptyState";
import { FeedSkeleton } from "@/components/skeletons/FeedSkeleton";
import { jobTypes, jobTypeLabels } from "@/lib/models";
import { withoutPosts, countByKind, feedCountLabelFromCounts, feedLoadingLabel } from "@/lib/feedCards";
import { countries } from "@/lib/locations";
import { useCitiesForCountry } from "@/lib/useCitiesForCountry";
import { jobCategories } from "@/lib/categories";
import SearchableCombobox from "@/components/SearchableCombobox";
import { useProfileStore } from "@/lib/profileStore";
import {
  CANDIDATE_PAGE_SIZE,
  browseHasMore,
  candidateShowingLabel,
  candidateSignature,
  isCandidateBrowseMode,
  type CandidateProfile,
} from "@/lib/candidateDirectory";
import { useCandidateDirectoryStore } from "@/lib/candidateDirectoryStore";
import { useState, useMemo, useEffect, useLayoutEffect, useRef } from "react";
import { Search, SlidersHorizontal, X, MapPin, Briefcase, Tag, Users, Sparkles, Rss } from "lucide-react";
import { useUserMode } from "@/lib/userMode";
import { useFeedSearchStore } from "@/lib/feedSearchStore";
import { useModalHistory } from "@/lib/useModalHistory";
import { formatLocationLabel, titleCaseName } from "@/lib/avatarDisplay";
import { Link, useSearchParams } from "react-router-dom";
import {
  TOPBAR_HEIGHT_VAR,
  segmentFromParam,
  type FeedSegment,
} from "@/lib/navTabs";
import UserAvatar from "@/components/UserAvatar";
import LastActiveLabel from "@/components/LastActiveLabel";
import {
  AVAILABILITY_FILTER_OPTIONS,
  DISTANCE_OPTIONS,
  activeFilterChips,
  availabilityDisplayLabel,
  clearFilter,
  countActiveFilters,
  matchesTokens,
  seekerMatchesFilters,
  seekerSearchFields,
  tokeniseQuery,
} from "@/lib/searchFilters";
import { mergeLanguageFilterOptions } from "@/lib/languages";
import {
  anchorScrollTarget,
  decideRestore,
  feedViewKey,
  pickTopmostAnchor,
  shouldRetryRestore,
  type AnchorCandidate,
  type ScrollAnchor,
} from "@/lib/feedScrollAnchor";

type SeekerProfile = CandidateProfile;

const Feed = () => {
  const { mode, loading: modeLoading } = useUserMode();
  const isHiring = mode === "hiring";

  const allPosts = useProfileStore((s) => s.posts);
  const myProfile = useProfileStore((s) => s.profile);
  const userId = useProfileStore((s) => s.userId);
  // Paginated feed cache (Performance PR A): pages of 20 with
  // batched stats and posters live in the store, so returning
  // to this tab re-renders instantly instead of refetching.
  const ensureFeed = useProfileStore((s) => s.ensureFeed);
  const loadMoreFeed = useProfileStore((s) => s.loadMoreFeed);
  const feedLoading = useProfileStore((s) => s.feedLoading);
  const feedLoaded = useProfileStore((s) => s.feedLoaded);
  const feedMode = useProfileStore((s) => s.feedMode);
  const feedTotals = useProfileStore((s) => s.feedTotals);
  const feedTruncated = useProfileStore((s) => s.feedTruncated);
  const feedVisibleCount = useProfileStore((s) => s.feedVisibleCount);
  const feedHasMore = useProfileStore((s) => s.feedHasMore);
  const feedLoadingMore = useProfileStore((s) => s.feedLoadingMore);
  const feedStats = useProfileStore((s) => s.feedStats);
  const feedPosters = useProfileStore((s) => s.feedPosters);
  const authorMeta = useProfileStore((s) => s.authorMeta);
  // The search field lives in the top bar now; the Feed reads
  // the shared store so typing there filters this page in place.
  const search = useFeedSearchStore((s) => s.search);
  const setSearch = useFeedSearchStore((s) => s.setSearch);
  // Step 4.2: one filter state for both roles (role, distance,
  // availability, job type, languages, has video, country/city).
  // Filters live in the shared store so back from a profile
  // restores the exact search and filtered results.
  const filters = useFeedSearchStore((s) => s.filters);
  const patchFilters = useFeedSearchStore((s) => s.patchFilters);
  const setFilters = useFeedSearchStore((s) => s.setFilters);
  const [showFilters, setShowFilters] = useState(false);
  // Back closes the filter panel instead of leaving the Feed.
  const closeFilters = useModalHistory(showFilters, () => setShowFilters(false), "feed-filters");
  // Candidate directory: 10 at a time. Browse pages and the
  // search scan live in the directory store, so returning from
  // a candidate profile keeps the loaded pages and scroll.
  const browseSeekers = useCandidateDirectoryStore((s) => s.browseSeekers);
  const browseTotal = useCandidateDirectoryStore((s) => s.browseTotal);
  const browseLoaded = useCandidateDirectoryStore((s) => s.browseLoaded);
  const browseLoading = useCandidateDirectoryStore((s) => s.browseLoading);
  const browseLoadingMore = useCandidateDirectoryStore((s) => s.browseLoadingMore);
  const scanSeekers = useCandidateDirectoryStore((s) => s.scanSeekers);
  const scanTruncated = useCandidateDirectoryStore((s) => s.scanTruncated);
  const scanLoaded = useCandidateDirectoryStore((s) => s.scanLoaded);
  const scanLoading = useCandidateDirectoryStore((s) => s.scanLoading);
  const seekerPostMeta = useCandidateDirectoryStore((s) => s.postMeta);
  const visibleBySignature = useCandidateDirectoryStore((s) => s.visibleBySignature);
  const ensureBrowse = useCandidateDirectoryStore((s) => s.ensureBrowse);
  const loadMoreBrowse = useCandidateDirectoryStore((s) => s.loadMoreBrowse);
  const ensureScan = useCandidateDirectoryStore((s) => s.ensureScan);
  const revealMoreCandidates = useCandidateDirectoryStore((s) => s.revealMore);
  // Typing in the top bar search should not refetch per keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  // Top segment filter. Step 4.1: the Candidates and Jobs tabs deep-link
  // here through the `segment` query parameter, validated per role.
  const [searchParams, setSearchParams] = useSearchParams();
  const [segment, setSegment] = useState<FeedSegment>(() =>
    segmentFromParam(searchParams.get("segment"), isHiring)
  );
  // Follow the deep link, and re-validate when the role changes so we
  // never end up with a segment the current role cannot open.
  const segmentParam = searchParams.get("segment");
  useEffect(() => {
    setSegment(segmentFromParam(segmentParam, isHiring));
  }, [segmentParam, isHiring]);

  const chooseSegment = (next: FeedSegment) => {
    // A segment switch is a new list, so start it at the top
    // instead of keeping the previous list's scroll position
    // and landing mid-card under the sticky tabs (2026-12-20
    // desktop audit; mobile chips shared the behaviour). The
    // back-navigation anchor restore is untouched: it only
    // runs on mount, never on a chip tap.
    if (next !== segment) window.scrollTo(0, 0);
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

  // The ?focus=search jump is handled by the top bar, which owns
  // the search field now and focuses it on arrival.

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

  // Load (or reuse) the paginated feed for this exact view.
  // ensureFeed is a no-op when the cached pages already match
  // the segment, search and filters, so tab returns and back
  // navigation keep their posts and scroll position. Author
  // languages/availability facts for the filters are fetched
  // chunked for loaded-page authors inside the store.
  useEffect(() => {
    void ensureFeed({
      isHiring,
      segment,
      search: debouncedSearch,
      filters,
      viewerCity,
      userId,
    });
  }, [ensureFeed, isHiring, segment, debouncedSearch, filters, viewerCity, userId]);

  // Infinite scroll: load the next page (or reveal more search
  // matches) when the sentinel nears the viewport.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void loadMoreFeed();
      },
      { rootMargin: "600px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMoreFeed, feedHasMore, feedLoaded]);
  // After a page lands the sentinel may still be near the
  // viewport without a fresh intersection event; re-check so
  // short pages keep filling the screen.
  useEffect(() => {
    if (feedLoadingMore || !feedHasMore || !feedLoaded) return;
    const el = sentinelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight + 600) void loadMoreFeed();
  }, [feedLoadingMore, feedHasMore, feedLoaded, loadMoreFeed, allPosts.length]);

  // Anchor-based scroll restoration (feedScrollAnchor.ts).
  // Cards render with estimated heights until they first
  // paint, so the browser's raw scrollY restore lands on the
  // wrong card after back navigation. The Feed instead saves
  // the topmost visible card (post or candidate) per exact
  // view and, on return, scrolls that card back to its stored
  // offset once the cached pages render, with one settle
  // retry that never fights a user who already scrolled.
  const viewKey = feedViewKey({
    userId,
    isHiring,
    segment,
    search: debouncedSearch,
    filters,
  });
  const viewKeyRef = useRef(viewKey);
  useEffect(() => {
    viewKeyRef.current = viewKey;
  }, [viewKey]);
  // The view this mount may restore: captured once, so typing
  // in search while a restore is pending cancels it instead
  // of yanking the page under the user.
  const restoreKeyRef = useRef(viewKey);
  const restorePhaseRef = useRef<"pending" | "applied" | "done">("pending");
  const restoredScrollYRef = useRef(0);
  const restoringRef = useRef(false);

  const findAnchorElement = (anchor: ScrollAnchor): HTMLElement | null => {
    const attr = anchor.kind === "post" ? "data-feed-post-id" : "data-candidate-id";
    return document.querySelector<HTMLElement>(`[${attr}="${CSS.escape(anchor.id)}"]`);
  };

  const captureAnchor = () => {
    if (restoringRef.current) return;
    const items: AnchorCandidate[] = [];
    document
      .querySelectorAll<HTMLElement>("[data-feed-post-id],[data-candidate-id]")
      .forEach((el) => {
        const rect = el.getBoundingClientRect();
        const postId = el.dataset.feedPostId;
        const candidateId = el.dataset.candidateId;
        if (postId) items.push({ kind: "post", id: postId, top: rect.top, bottom: rect.bottom });
        else if (candidateId)
          items.push({ kind: "candidate", id: candidateId, top: rect.top, bottom: rect.bottom });
      });
    const anchor = pickTopmostAnchor(items, window.scrollY);
    if (anchor) useFeedSearchStore.getState().saveScrollAnchor(viewKeyRef.current, anchor);
  };

  // While the Feed is mounted, restoration is ours: native
  // restore would replay scrollY against placeholder heights.
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous ?? "auto";
    };
  }, []);

  // Keep the anchor current while scrolling (rAF-throttled),
  // and capture once more on the way out. The layout-effect
  // cleanup runs while the cards are still in the DOM.
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        captureAnchor();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
    // captureAnchor reads refs and the store only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const restoreTimersRef = useRef<number[]>([]);
  useLayoutEffect(() => {
    return () => {
      captureAnchor();
      restoreTimersRef.current.forEach((t) => window.clearTimeout(t));
      restoreTimersRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Candidate directory mode: browse (server pages of 10) when
  // no search or filters are active; otherwise the capped scan
  // behind search/filter, revealed 10 at a time.
  const candidateBrowseMode = isCandidateBrowseMode(search, filters);
  const candidateSig = candidateSignature(search, filters);
  useEffect(() => {
    if (!isHiring) return;
    if (candidateBrowseMode) void ensureBrowse();
    else void ensureScan();
  }, [isHiring, candidateBrowseMode, ensureBrowse, ensureScan]);
  const seekersLoading = candidateBrowseMode
    ? browseLoading || !browseLoaded
    : scanLoading || !scanLoaded;

  // Loaded feed posts for this view. Segment, expiry, filters
  // and search were applied by the store (in the query where
  // feasible, client-side over a capped scan for search); the
  // only local guard left is excluding hidden and own posts,
  // which the store may hold for the Profile page. Order is
  // already priority kind first, then newest first.
  const filtered = useMemo(
    () => allPosts.filter((p) => !p.hiddenFromFeed && p.userId !== userId),
    [allPosts, userId]
  );

  // Search mode reveals matches in pages of 20; browse mode
  // shows every loaded page.
  const visiblePosts = useMemo(
    () => (feedMode === "search" ? filtered.slice(0, feedVisibleCount) : filtered),
    [filtered, feedMode, feedVisibleCount]
  );

  // Honest counts: exact server totals in browse mode; matched
  // counts in search mode, marked with "+" when the scan cap
  // stopped early.
  const countLabel = useMemo(
    () =>
      // Until the first load completes the totals are still
      // zero, so a count label would falsely claim "0 jobs
      // found". Show a neutral loading label instead.
      !feedLoaded
        ? feedLoadingLabel({ segment, isHiring })
        : feedMode === "search"
          ? feedCountLabelFromCounts(countByKind(filtered), {
              segment,
              isHiring,
              truncated: feedTruncated,
            })
          : feedCountLabelFromCounts(feedTotals, { segment, isHiring }),
    [feedLoaded, feedMode, filtered, feedTotals, feedTruncated, segment, isHiring]
  );

  // feedLoaded starts false before the first fetch even begins,
  // so treat that as loading too: no empty state may flash.
  const postsLoading = (feedLoading || !feedLoaded) && filtered.length === 0;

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
  // main list below excludes them: no card ever appears twice.
  const mainPosts = useMemo(
    () => withoutPosts(visiblePosts, new Set(recommended.map((p) => p.id))),
    [visiblePosts, recommended]
  );

  // Search/filter mode filters the capped scan client-side
  // (PR #39 semantics); browse mode shows the loaded server
  // pages. Post metadata is fetched chunked per loaded page
  // inside the directory store.
  const filteredSeekers = useMemo(() => {
    if (!isHiring) return [];
    if (candidateBrowseMode) return browseSeekers;
    const tokens = tokeniseQuery(search);
    return scanSeekers.filter((s) => {
      const meta = seekerPostMeta[s.user_id];
      return (
        seekerMatchesFilters(s, filters, meta, viewerCity) &&
        matchesTokens(seekerSearchFields(s, meta), tokens)
      );
    });
  }, [browseSeekers, scanSeekers, candidateBrowseMode, search, isHiring, filters, seekerPostMeta, viewerCity]);

  const visibleSeekers = useMemo(() => {
    if (candidateBrowseMode) return filteredSeekers;
    const visible = visibleBySignature[candidateSig] ?? CANDIDATE_PAGE_SIZE;
    return filteredSeekers.slice(0, visible);
  }, [filteredSeekers, candidateBrowseMode, visibleBySignature, candidateSig]);

  const candidateTotal = candidateBrowseMode
    ? browseTotal ?? filteredSeekers.length
    : filteredSeekers.length;
  const candidatesHasMore = candidateBrowseMode
    ? browseHasMore(browseSeekers.length, browseTotal)
    : visibleSeekers.length < filteredSeekers.length;
  const candidatesLoadingMore = candidateBrowseMode && browseLoadingMore;
  const loadMoreCandidates = () => {
    if (candidateBrowseMode) void loadMoreBrowse();
    else revealMoreCandidates(candidateSig);
  };

  // Restore the saved anchor once the cached pages render.
  // Browse mode renders every loaded page (page 2 included)
  // from the store, and search mode renders its revealed
  // count, so the anchor card is in the DOM before we scroll.
  // One retry after posters settle corrects any remaining
  // shift from cards rendering at true heights.
  useEffect(() => {
    if (restorePhaseRef.current !== "pending") return;
    if (viewKey !== restoreKeyRef.current) {
      restorePhaseRef.current = "done";
      return;
    }
    const anchor = useFeedSearchStore.getState().scrollAnchors[restoreKeyRef.current];
    if (!anchor) {
      if (feedLoaded) restorePhaseRef.current = "done";
      return;
    }
    if (!feedLoaded || visiblePosts.length === 0) return;
    const el = findAnchorElement(anchor);
    // A candidate anchor may need the directory to finish.
    if (!el && anchor.kind === "candidate" && seekersLoading) return;
    restorePhaseRef.current = "applied";
    restoringRef.current = true;
    const apply = () => {
      const target = findAnchorElement(anchor);
      const plan = decideRestore(anchor, !!target);
      if (plan === "anchor" && target) {
        window.scrollTo(
          0,
          anchorScrollTarget(window.scrollY, target.getBoundingClientRect().top, anchor),
        );
      } else if (plan === "scrollY") {
        window.scrollTo(0, anchor.scrollY);
      }
      restoredScrollYRef.current = window.scrollY;
    };
    window.requestAnimationFrame(apply);
    const retry = window.setTimeout(() => {
      if (shouldRetryRestore(restoredScrollYRef.current, window.scrollY)) apply();
      restoringRef.current = false;
      restorePhaseRef.current = "done";
    }, 450);
    restoreTimersRef.current.push(retry);
    // findAnchorElement reads the DOM only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedLoaded, visiblePosts.length, visibleSeekers.length, seekersLoading, viewKey]);

  const clearFilters = () => {
    useFeedSearchStore.getState().clearFilters();
    setSearch("");
  };

  const availableCities = useCitiesForCountry(filters.country);
  // Language filter options: common languages plus every language
  // actually present on loaded profiles, so custom picker entries
  // (for example "Urdu") stay filterable.
  const languageOptions = useMemo(
    () =>
      mergeLanguageFilterOptions([
        ...Object.values(authorMeta).map((m) => m.languages),
        ...browseSeekers.map((s) => s.languages),
        ...scanSeekers.map((s) => s.languages),
        filters.language ? [filters.language] : [],
      ]),
    [authorMeta, browseSeekers, scanSeekers, filters.language]
  );
  const chips = activeFilterChips(filters, (v) => jobTypeLabels[v as keyof typeof jobTypeLabels] ?? v);

  return (
    <Layout>
      <div className="container pt-2 pb-8 sm:py-8">
        {/* Sticky segment chips + filter button, directly under
            the top bar search. The Feed renders no search field
            of its own: the top bar search is the real one. */}
        <div
          className="sticky z-20 -mx-4 sm:mx-0 px-4 sm:px-0 py-1.5 bg-background mb-2 transition-[top] duration-200"
          style={{ top: `var(${TOPBAR_HEIGHT_VAR}, 0px)` }}
        >
        {/* Segment filter bar, role-aware, with the filter
            button at the right end on mobile. Desktop keeps its
            Filters button row below (Step 4.2). Mobile chips are
            sized to fit without scrolling at 360px: page padding
            leaves 328px, the filter button and gap take 44px, so
            the row budget is about 284px; the three chips at
            12px text with 16px horizontal padding plus two 6px
            gaps measure about 271px. Narrower screens fall back
            to the scroll row with its end spacer. */}
        {/* From sm up the tabs, Filters row and cards share the
            same 640px column edge; before this the tab row ran
            the full container width and started far left of the
            cards on desktop (2026-12-20 audit). */}
        <div className="flex items-center gap-2 sm:gap-3 sm:max-w-[640px] sm:mx-auto">
        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pl-1 pr-2 pb-1 flex-1 min-w-0 scroll-smooth snap-x scroll-px-1">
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
                className={`shrink-0 snap-start px-2 py-1.5 sm:px-4 sm:py-2 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition-all active:scale-95 border ${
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
          {/* End spacer keeps the last chip border clear of the
              filter button at every width. */}
          <span aria-hidden className="flex-shrink-0 w-2" />
        </div>
        <button
          onClick={() => (showFilters ? closeFilters() : setShowFilters(true))}
          className={`sm:hidden relative shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-95 ${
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
        </div>
        </div>

        {/* Step 4.2: removable chips for every active filter */}
        {chips.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap mb-4 sm:max-w-[640px] sm:mx-auto" aria-label="Active filters">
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
            mobile opens filters from the button at the right end
            of the chips row, so this row must not leave an empty
            gap there. */}
        <div className="hidden sm:flex items-center justify-end gap-2 mb-5 sm:max-w-[640px] sm:mx-auto">
          <button
            onClick={() => (showFilters ? closeFilters() : setShowFilters(true))}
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
          <div className="bg-card rounded-xl p-5 card-shadow mb-6 space-y-4 lg:max-w-[880px] lg:mx-auto">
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
                  {languageOptions.map((l) => <option key={l} value={l}>{l}</option>)}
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
                    {AVAILABILITY_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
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
            <p className="text-xs text-muted-foreground mb-3 sm:max-w-[640px] sm:mx-auto">
              {countLabel}
            </p>
            {postsLoading ? (
              <FeedSkeleton />
            ) : (
              <>
            {/* Step 3.1 (Claude A): white cards on the #E8ECF2 band */}
            <div className="max-w-[640px] mx-auto bg-[#E8ECF2] dark:bg-muted/30 rounded-3xl px-3 py-4 sm:px-4 flex flex-col gap-6">
              {visiblePosts.map((post) => (
                <VideoPostCard
                  key={post.id}
                  post={post}
                  stats={feedStats[post.id]}
                  signedPoster={feedPosters[post.id] ?? ""}
                />
              ))}
            </div>
            {!seekersLoading && !modeLoading && filtered.length === 0 && filteredSeekers.length === 0 && (
              <EmptyState
                icon={Users}
                title={hasActiveFilters || search ? "No matches" : "No posts yet"}
                description={
                  hasActiveFilters || search
                    ? "No posts or candidates match your search and filters."
                    : "Candidates and recruiters will appear here as they share videos."
                }
                {...(hasActiveFilters || search
                  ? { actionLabel: "Clear filters", onAction: clearFilters }
                  : { actionLabel: "Create a post", actionTo: "/upload" })}
              />
            )}
              </>
            )}

            {/* Candidate directory. Wider than the post column
                from md up so the two-column cards stop
                truncating names (2026-12-20 desktop audit:
                640px squeezed cards to about 310px). */}
            <section className="mt-10 max-w-[640px] md:max-w-3xl lg:max-w-[880px] mx-auto">
              <h2 className="text-sm font-heading font-bold text-foreground mb-3 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-primary" /> Candidates
              </h2>
              <p className="text-xs text-muted-foreground mb-3">
                {seekersLoading
                  ? "Loading candidates…"
                  : candidateShowingLabel(
                      visibleSeekers.length,
                      candidateTotal,
                      !candidateBrowseMode && scanTruncated,
                    )}
              </p>
              {(seekersLoading || modeLoading) && filteredSeekers.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-hidden>
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="flex items-start gap-3 bg-card rounded-2xl p-4 card-shadow animate-pulse">
                      <div className="w-12 h-12 rounded-full bg-muted flex-shrink-0" />
                      <div className="flex-1 space-y-2 pt-1">
                        <div className="h-3.5 w-2/3 rounded bg-muted" />
                        <div className="h-3 w-1/2 rounded bg-muted" />
                        <div className="h-3 w-3/4 rounded bg-muted" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {visibleSeekers.map((s) => (
                  <Link
                    key={s.user_id}
                    to={`/user/${s.user_id}`}
                    data-candidate-id={s.user_id}
                    className="flex items-start gap-3 bg-card rounded-2xl p-4 card-shadow hover:shadow-md transition-shadow"
                  >
                    <UserAvatar src={s.avatar_url} name={s.full_name || "Member"} className="w-12 h-12 flex-shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-heading font-bold text-sm text-card-foreground truncate" title={titleCaseName(s.full_name) || "Member"}>
                        {titleCaseName(s.full_name) || "Member"}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Job seeker profile</p>
                      {s.user_id !== userId && (
                        <LastActiveLabel at={s.last_active_at} className="mt-0.5" />
                      )}
                      {s.location && (
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3" /> {formatLocationLabel(s.location)}
                        </p>
                      )}
                      {s.bio && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{s.bio}</p>
                      )}
                      {((s.languages?.length ?? 0) > 0 || s.availability) && (
                        <p className="text-[11px] text-muted-foreground mt-1">
                          {[
                            ...(s.languages ?? []),
                            ...(s.availability
                              ? [availabilityDisplayLabel(s.availability, s.availability_date)]
                              : []),
                          ].join(" · ")}
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
              )}
              {!seekersLoading && !modeLoading && filteredSeekers.length === 0 && (
                <p className="text-sm text-muted-foreground mt-2">
                  {hasActiveFilters || search
                    ? "No candidates match your search and filters."
                    : "No candidates yet."}
                </p>
              )}
              {candidatesHasMore && (
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={loadMoreCandidates}
                    disabled={candidatesLoadingMore}
                    className="px-5 py-2.5 rounded-full text-sm font-semibold bg-card text-foreground border border-border hover:bg-muted transition-all active:scale-95 disabled:opacity-60"
                  >
                    {candidatesLoadingMore ? "Loading..." : "Load more candidates"}
                  </button>
                </div>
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
                    <VideoPostCard
                      key={`rec-${post.id}`}
                      post={post}
                      stats={feedStats[post.id]}
                      signedPoster={feedPosters[post.id] ?? ""}
                    />
                  ))}
                </div>
              </section>
            )}

            <p className="text-xs text-muted-foreground mb-3">
              {countLabel}
            </p>

            {postsLoading ? (
              <FeedSkeleton />
            ) : (
              <>
            <div className="flex flex-col gap-6">
              {mainPosts.map((post) => (
                <VideoPostCard
                  key={post.id}
                  post={post}
                  stats={feedStats[post.id]}
                  signedPoster={feedPosters[post.id] ?? ""}
                />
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

        {/* Infinite scroll sentinel: approaching it loads the
            next page of 20 (or reveals more search matches). */}
        {feedLoaded && feedHasMore && (
          <div ref={sentinelRef} className="py-6 text-center" aria-hidden>
            {feedLoadingMore && (
              <p className="text-xs text-muted-foreground">Loading more posts</p>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
};

export default Feed;
