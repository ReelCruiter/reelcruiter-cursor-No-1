import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Search, SlidersHorizontal } from "lucide-react";
import Logo from "@/components/Logo";
import UserAvatar from "@/components/UserAvatar";
import { awaitCurrentUserId } from "@/lib/authCache";
import { useAccountDisplay } from "@/lib/useAccountDisplay";
import { useUserMode } from "@/lib/userMode";
import {
  TOPBAR_HEIGHT_PX,
  TOPBAR_HEIGHT_VAR,
  feedFiltersTarget,
  feedSearchTarget,
  nextTopBarHidden,
  searchPlaceholderForMode,
  topBarShowsSearch,
} from "@/lib/navTabs";
import { cn } from "@/lib/utils";

/**
 * Step 4.1 top bar: profile avatar, a search field that jumps to
 * the Feed search, and a filter button that opens the Feed
 * filters (both roles since Step 4.2). Hides on scroll down and
 * returns on scroll up. On the Feed page itself the search and
 * filter buttons are hidden, because the Feed renders its own
 * real search field there and two searches must never stack.
 *
 * Signed-out visitors never see it, so public pages stay untouched.
 * It reads no badge counts and opens no realtime channels, so the
 * shared badge store from Step 3.3b is left exactly as it was.
 */
const TopBar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { mode } = useUserMode();
  const isHiring = mode === "hiring";
  const { displayName, displayAvatar } = useAccountDisplay();
  const [uid, setUid] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const hiddenRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void awaitCurrentUserId().then((id) => {
      if (!cancelled) setUid(id);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    const onScroll = () => {
      const y = window.scrollY;
      const next = nextTopBarHidden(lastY.current, y, hiddenRef.current);
      lastY.current = y;
      if (next !== hiddenRef.current) {
        hiddenRef.current = next;
        setHidden(next);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [uid]);

  // Publish the visible height so the Feed sticky search bar can sit
  // directly below the top bar and slide up when it hides.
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

  if (!uid) return null;

  return (
    <header
      className={cn(
        "sticky top-0 z-30 h-14 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85 border-b border-border transition-transform duration-200",
        hidden && "-translate-y-full"
      )}
    >
      <div className="flex items-center gap-2 sm:gap-3 h-full px-3 sm:px-4 max-w-5xl mx-auto w-full">
        <div className="lg:hidden shrink-0">
          <Logo variant="icon" size="sm" href="/feed" replace />
        </div>

        {topBarShowsSearch(location.pathname) && (
          <>
            <button
              type="button"
              onClick={() => navigate(feedSearchTarget(location.search), { replace: true })}
              className="relative flex-1 max-w-md text-left rounded-2xl border-2 border-border bg-muted/80 pl-9 sm:pl-11 pr-3 py-2 text-[11px] sm:text-sm leading-snug text-muted-foreground shadow-sm hover:border-primary/40 focus:outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20 dark:bg-muted dark:border-border truncate"
              aria-label="Search"
            >
              <Search className="absolute left-2.5 sm:left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground pointer-events-none" />
              {searchPlaceholderForMode(isHiring)}
            </button>

            <button
              type="button"
              onClick={() => navigate(feedFiltersTarget(location.search), { replace: true })}
              className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-muted text-foreground hover:bg-muted/70 transition-all active:scale-95"
              aria-label="Open filters"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </>
        )}

        <Link
          to="/profile"
          replace
          className="shrink-0 ml-auto lg:ml-0 rounded-full focus:outline-none focus:ring-2 focus:ring-primary/30"
          aria-label={`Profile, ${displayName}`}
        >
          <UserAvatar src={displayAvatar} name={displayName} className="rounded-full !w-9 !h-9 ring-2 ring-background" />
        </Link>
      </div>
    </header>
  );
};

export default TopBar;
