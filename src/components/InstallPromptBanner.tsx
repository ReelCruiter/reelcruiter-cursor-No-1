import { useEffect, useMemo, useRef, useState } from "react";
import { Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/authCache";
import {
  INSTALL_DISMISSED_KEY,
  INSTALL_SESSION_COUNTED_KEY,
  INSTALL_SESSION_COUNT_KEY,
  isIosSafari,
  isStandaloneMode,
  nextSignedInSessionCount,
  parseDismissedAt,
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

function readDismissedAt(): number | null {
  try {
    return parseDismissedAt(localStorage.getItem(INSTALL_DISMISSED_KEY));
  } catch {
    return null;
  }
}

/**
 * "Add ReelCruiter to your home screen" banner. Shows only to
 * signed-in users after brief use (see shouldShowInstallPrompt),
 * floats above the bottom nav with safe-area spacing, and
 * stays away for 14 days after "Not now". On iOS there is no
 * install prompt event, so it explains the Share sheet route.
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
  const [dismissedAt, setDismissedAt] = useState<number | null>(
    readDismissedAt,
  );
  const [sessionCount, setSessionCount] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const signedInSinceRef = useRef<number | null>(null);

  // Count this signed-in session once per browser session, and
  // remember when the current sign-in started.
  useEffect(() => {
    if (!userId) {
      signedInSinceRef.current = null;
      return;
    }
    if (signedInSinceRef.current === null) {
      signedInSinceRef.current = Date.now();
    }
    try {
      const alreadyCounted =
        sessionStorage.getItem(INSTALL_SESSION_COUNTED_KEY) === "1";
      const stored = Number(
        localStorage.getItem(INSTALL_SESSION_COUNT_KEY) ?? "0",
      );
      const next = nextSignedInSessionCount({
        alreadyCountedThisSession: alreadyCounted,
        storedCount: stored,
      });
      if (next.shouldPersist) {
        localStorage.setItem(INSTALL_SESSION_COUNT_KEY, String(next.count));
        sessionStorage.setItem(INSTALL_SESSION_COUNTED_KEY, "1");
      }
      setSessionCount(next.count);
    } catch {
      setSessionCount(1);
    }
  }, [userId]);

  const signedInForMs =
    signedInSinceRef.current === null
      ? 0
      : Math.max(0, now - signedInSinceRef.current);

  const visible =
    !installed &&
    shouldShowInstallPrompt({
      signedIn: Boolean(userId),
      standalone,
      hasInstallPrompt: Boolean(deferredPrompt),
      iosSafari,
      dismissedAt,
      now,
      signedInForMs,
      signedInSessionCount: sessionCount,
    });

  // Tick once a second until the 30 second mark can pass.
  useEffect(() => {
    if (!userId || visible) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [userId, visible]);

  if (!visible) return null;

  const dismiss = () => {
    const at = Date.now();
    try {
      localStorage.setItem(INSTALL_DISMISSED_KEY, String(at));
    } catch {
      /* still hide for this session */
    }
    setDismissedAt(at);
  };

  const install = async () => {
    const outcome = await promptInstall();
    if (outcome === "dismissed") dismiss();
  };

  return (
    <div
      role="region"
      aria-label="Install ReelCruiter"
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
            Add ReelCruiter to your home screen
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Open ReelCruiter with one tap, just like an app.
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
