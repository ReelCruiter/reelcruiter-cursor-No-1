import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { SlidersHorizontal } from "lucide-react";
import Logo from "@/components/Logo";
import TopBarSearch from "@/components/TopBarSearch";
import UserAvatar from "@/components/UserAvatar";
import { awaitCurrentUserId } from "@/lib/authCache";
import { useAccountDisplay } from "@/lib/useAccountDisplay";
import { useFeedSearchStore } from "@/lib/feedSearchStore";
import { useUserMode } from "@/lib/userMode";
import {
  TOPBAR_HEIGHT_PX,
  TOPBAR_HEIGHT_VAR,
  feedFiltersTarget,
  feedSearchTarget,
  nextTopBarHidden,
  searchPlaceholderForMode,
  topBarSearchMode,
} from "@/lib/navTabs";
import { cn } from "@/lib/utils";
import { requestTabSwitch } from "@/lib/tabNavigation";

/**
 * Step 4.1 top bar: logo, the search field, and the profile
 * avatar. The search field lives here now: on the Feed page it
 * is the real input (typing filters the Feed in place through
 * the shared feed search store), and on every other page it is
 * a jump button that opens the Feed and focuses that field,
 * next to a filter button that opens the Feed filters. The
 * Feed renders no search of its own, so the bar never looks
 * empty and two searches never stack.
 *
 * Hides on scroll down and returns on scroll up, except while
 * the search field is focused: typing must never slide the
 * field away. Signed-out visitors never see it, so public
 * pages stay untouched. It reads no badge counts and opens no
 * realtime channels, so the shared badge store from Step 3.3b
 * is left exactly as it was.
 */
const TopBar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { mode } = useUserMode();
  const isHiring = mode === "hiring";
  const { displayName, displayAvatar } = useAccountDisplay();
  const search = useFeedSearchStore((s) => s.search);
  const setSearch = useFeedSearchStore((s) => s.setSearch);
  const clearSearch = useFeedSearchStore((s) => s.clearSearch);
  const [uid, setUid] = useState<string | null>(null);
  const [uidResolved, setUidResolved] = useState(false);
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const hiddenRef = useRef(false);
  const searchFocusedRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const searchMode = topBarSearchMode(location.pathname);

  useEffect(() => {
    let cancelled = false;
    void awaitCurrentUserId().then((id) => {
      if (!cancelled) {
        setUid(id);
        setUidResolved(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A signed-out top bar leaves no stale query behind for the
  // next account that signs in on this device. Only clear once
  // auth has resolved: clearing on mount (uid still null) wiped
  // the query on every page change, so back from a profile lost
  // the candidate search.
  useEffect(() => {
    if (uidResolved && !uid) clearSearch();
  }, [uid, uidResolved, clearSearch]);

  useEffect(() => {
    if (!uid) return;
    const onScroll = () => {
      const y = window.scrollY;
      // While the search field is focused the bar stays put, so
      // typing (and the mobile keyboard resizing the page) can
      // never slide the field off screen.
      const next = searchFocusedRef.current
        ? false
        : nextTopBarHidden(lastY.current, y, hiddenRef.current);
      lastY.current = y;
      if (next !== hiddenRef.current) {
        hiddenRef.current = next;
        setHidden(next);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [uid]);

  // Publish the visible height so the Feed sticky chips row can
  // sit directly below the top bar and slide up when it hides.
  useEffect(() => {
    const root = document.documentElement;
    if (!uid) {
      root.style.removeProperty(TOPBAR_HEIGHT_VAR);
      return;
    }
    root.style.setProperty(TOPBAR_HEIGHT_VAR, hidden ? "0px" : `${TOPBAR_HEIGHT_PX}px`);
    return () => {
      root.style.removeProperty(TOPBAR_HEIGHT_VAR);
    };
  }, [uid, hidden]);

  // The search jump from other pages lands here with
  // ?focus=search: focus the live field and drop the parameter.
  const focusParam = searchParams.get("focus");
  useEffect(() => {
    if (focusParam !== "search" || searchMode !== "live" || !uid) return;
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
  }, [focusParam, searchMode, setSearchParams, uid]);

  if (!uid) return null;

  const handleSearchFocusChange = (focused: boolean) => {
    searchFocusedRef.current = focused;
    if (focused && hiddenRef.current) {
      hiddenRef.current = false;
      setHidden(false);
    }
  };

  return (
    <header
      className={cn(
        "sticky top-0 z-30 h-14 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85 border-b border-border transition-transform duration-200",
        hidden && "-translate-y-full"
      )}
    >
      <div className="flex items-center gap-2 sm:gap-3 h-full px-3 sm:px-4 max-w-5xl mx-auto w-full">
        {/* Logo, search and avatar share one 40px control height
            and one centred row, so nothing sits higher than the
            rest. The wrapper is a flex box: a plain block wrapper
            let the inline logo ride on the text baseline and
            appear raised. */}
        <div className="lg:hidden shrink-0 flex items-center h-10">
          <Logo variant="icon" size="md" href="/feed" replace />
        </div>

        <TopBarSearch
          mode={searchMode}
          isHiring={isHiring}
          placeholder={searchPlaceholderForMode(isHiring)}
          value={search}
          onChange={setSearch}
          onClear={clearSearch}
          onJump={() => requestTabSwitch(feedSearchTarget(location.search))}
          inputRef={searchInputRef}
          onFocusChange={handleSearchFocusChange}
        />

        {searchMode === "jump" && (
          <button
            type="button"
            onClick={() => requestTabSwitch(feedFiltersTarget(location.search))}
            className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center bg-muted text-foreground hover:bg-muted/70 transition-all active:scale-95"
            aria-label="Open filters"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        )}

        <Link
          to="/profile"
          replace
          onClick={(e) => {
            e.preventDefault();
            requestTabSwitch("/profile");
          }}
          className="shrink-0 ml-auto lg:ml-0 flex items-center h-10 rounded-full focus:outline-none focus:ring-2 focus:ring-primary/30"
          aria-label={`Profile, ${displayName}`}
        >
          <UserAvatar src={displayAvatar} name={displayName} loading="eager" className="rounded-full !w-10 !h-10 ring-2 ring-background" />
        </Link>
      </div>
    </header>
  );
};

export default TopBar;
