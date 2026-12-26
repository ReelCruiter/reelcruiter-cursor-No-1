import { useEffect, useMemo, useRef, useState } from "react";
import { Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/authCache";
import {
  INSTALL_LAST_SHOWN_KEY,
  INSTALL_LEGACY_DISMISSED_KEY,
  isIosSafari,
  isStandaloneMode,
  parseLastShownAt,
  shouldShowInstallPrompt,
} from "@/lib/pwaInstall";
import { promptInstall, usePwaInstallStore } from "@/lib/pwaInstallStore";

function readStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return isStandaloneMode({
    displayModeStandalone: window.matchMedia("(display-mode: standalone)")
      .matches,
    navigatorStandalone: (
      navigator as Navigator & { standalone?: boolean }
    ).standalone,
  });
}

function readLastShownAt(): number | null {
  try {
    const current = parseLastShownAt(
      localStorage.getItem(INSTALL_LAST_SHOWN_KEY),
    );
    if (current !== null) return current;
    // Users who dismissed under the old 14 day rule keep that
    // moment as their last shown time, so the daily window
    // starts from their dismissal instead of resetting.
    return parseLastShownAt(
      localStorage.getItem(INSTALL_LEGACY_DISMISSED_KEY),
    );
  } catch {
    return null;
  }
}

function recordShownAt(at: number): void {
  try {
    localStorage.setItem(INSTALL_LAST_SHOWN_KEY, String(at));
    localStorage.removeItem(INSTALL_LEGACY_DISMISSED_KEY);
  } catch {
    /* the banner still hides for this session */
  }
}

/**
 * "Add Reelcruiter to your home screen" banner. Pops up once
 * a day for signed-in users, after a minute of use in the
 * session (see shouldShowInstallPrompt), floats above the
 * bottom nav with safe-area spacing, and stops for good once
 * the app is installed. Being shown starts the day's quiet
 * period, whether the user taps "Not now", closes it, or
 * leaves it sitting there. On iOS there is no install prompt
 * event, so it explains the Share sheet route.
 */
const InstallPromptBanner = () => {
  const { userId } = useAuth();
  const deferredPrompt = usePwaInstallStore((s) => s.deferredPrompt);
  const installed = usePwaInstallStore((s) => s.installed);

  const iosSafari = useMemo(
    () =>
      typeof navigator === "undefined"
        ? false
        : isIosSafari(navigator.userAgent, navigator.maxTouchPoints ?? 0),
    [],
  );
  const [standalone] = useState(readStandalone);
  // Read once on mount: this is the last shown moment from a
  // previous day or session. Showing the banner writes a new
  // value to storage but must not feed back into eligibility,
  // or the banner would hide itself the moment it appears.
  const [lastShownAt] = useState<number | null>(readLastShownAt);
  const [dismissed, setDismissed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const signedInSinceRef = useRef<number | null>(null);
  const shownRecordedRef = useRef(false);

  // Remember when the current sign-in started, so the banner
  // can wait for a minute of signed-in use in this session.
  useEffect(() => {
    if (!userId) {
      signedInSinceRef.current = null;
      return;
    }
    if (signedInSinceRef.current === null) {
      signedInSinceRef.current = Date.now();
    }
  }, [userId]);

  const signedInForMs =
    signedInSinceRef.current === null
      ? 0
      : Math.max(0, now - signedInSinceRef.current);

  const visible =
    !installed &&
    !dismissed &&
    shouldShowInstallPrompt({
      signedIn: Boolean(userId),
      standalone,
      hasInstallPrompt: Boolean(deferredPrompt),
      iosSafari,
      lastShownAt,
      now,
      signedInForMs,
    });

  // Tick once a second while signed in and not yet shown, so
  // the one minute mark (and a 24 hour boundary crossed
  // mid-session) can pass.
  useEffect(() => {
    if (!userId || visible || dismissed) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [userId, visible, dismissed]);

  // Being shown starts today's quiet period, dismissed or not.
  useEffect(() => {
    if (!visible || shownRecordedRef.current) return;
    shownRecordedRef.current = true;
    recordShownAt(Date.now());
  }, [visible]);

  // After "Not now" or the close button, briefly point to the
  // Settings entry so the user knows where to install later.
  const [showDismissedNote, setShowDismissedNote] = useState(false);
  const [noteFading, setNoteFading] = useState(false);
  useEffect(() => {
    if (!showDismissedNote) return;
    const fadeTimer = window.setTimeout(() => setNoteFading(true), 3500);
    const hideTimer = window.setTimeout(() => {
      setShowDismissedNote(false);
      setNoteFading(false);
    }, 4000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [showDismissedNote]);

  if (!visible && !showDismissedNote) return null;

  const dismiss = () => {
    recordShownAt(Date.now());
    setDismissed(true);
    setShowDismissedNote(true);
  };

  const install = async () => {
    const outcome = await promptInstall();
    if (outcome === "dismissed") dismiss();
  };

  if (showDismissedNote && !installed) {
    return (
      <div
        role="status"
        className={`fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 transition-opacity duration-500 sm:left-auto sm:right-4 sm:w-full sm:max-w-sm lg:bottom-4 ${
          noteFading ? "opacity-0" : "opacity-100"
        }`}
      >
        <div className="rounded-2xl border border-border bg-card p-4 shadow-lg">
          <p className="text-xs leading-relaxed text-card-foreground">
            No problem. You can add Reelcruiter to your home screen anytime
            from Settings, under Install app.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Install Reelcruiter"
      className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 animate-in fade-in slide-in-from-bottom-4 duration-300 sm:left-auto sm:right-4 sm:w-full sm:max-w-sm lg:bottom-4"
    >
      <div className="relative flex gap-3 rounded-2xl border border-border bg-card p-4 pr-10 shadow-lg">
        <img
          src="/icon-192.png"
          alt=""
          className="h-11 w-11 flex-shrink-0 rounded-xl"
        />
        <div className="min-w-0 flex-1">
          <p className="font-heading text-sm font-bold text-card-foreground">
            Add Reelcruiter to your home screen
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Open Reelcruiter with one tap, just like an app.
          </p>
          {iosSafari && !deferredPrompt ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-card-foreground">
              <Share className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
              Tap Share, then Add to Home Screen.
            </p>
          ) : (
            <div className="mt-3 flex items-center gap-2">
              <Button size="sm" onClick={install}>
                Install
              </Button>
              <Button size="sm" variant="ghost" onClick={dismiss}>
                Not now
              </Button>
            </div>
          )}
          {iosSafari && !deferredPrompt && (
            <div className="mt-3">
              <Button size="sm" variant="ghost" onClick={dismiss}>
                Not now
              </Button>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install prompt"
          className="absolute right-2 top-2 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};

export default InstallPromptBanner;
