/**
 * Pure decisions behind the "Add ReelCruiter to your home
 * screen" prompt. Kept free of DOM and storage access so the
 * timing and dismissal rules are unit-testable; the component
 * and store layers read the real values and pass them in.
 */

/** Brief use before the banner may appear in a first session. */
export const INSTALL_PROMPT_DELAY_MS = 30_000;

/** "Not now" hides the banner for this many days. */
export const INSTALL_DISMISS_DAYS = 14;

export const INSTALL_DISMISSED_KEY = "reelcruiter:pwa-install-dismissed-at";
export const INSTALL_SESSION_COUNT_KEY = "reelcruiter:pwa-signed-in-sessions";
export const INSTALL_SESSION_COUNTED_KEY = "reelcruiter:pwa-session-counted";

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseDismissedAt(raw: string | null): number | null {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function isDismissalActive(
  dismissedAt: number | null,
  now: number,
): boolean {
  if (dismissedAt === null) return false;
  return now - dismissedAt < INSTALL_DISMISS_DAYS * DAY_MS;
}

export interface InstallPromptInput {
  signedIn: boolean;
  standalone: boolean;
  hasInstallPrompt: boolean;
  iosSafari: boolean;
  dismissedAt: number | null;
  now: number;
  signedInForMs: number;
  signedInSessionCount: number;
}

/**
 * The banner shows only to signed-in users who have actually
 * used the app a little: 30 seconds in this session, or any
 * point in a second signed-in session. Never on first landing
 * paint, never when already installed, and not again for 14
 * days after a dismissal.
 */
export function shouldShowInstallPrompt(input: InstallPromptInput): boolean {
  if (!input.signedIn) return false;
  if (input.standalone) return false;
  if (!input.hasInstallPrompt && !input.iosSafari) return false;
  if (isDismissalActive(input.dismissedAt, input.now)) return false;
  return (
    input.signedInForMs >= INSTALL_PROMPT_DELAY_MS ||
    input.signedInSessionCount >= 2
  );
}

/**
 * iOS and iPadOS have no install prompt event: the user adds
 * the app through the Share sheet, so the banner explains that
 * instead of showing an Install button.
 */
export function isIosSafari(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true;
  // iPadOS 13+ reports a desktop Mac user agent but has touch.
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return true;
  return false;
}

export function isStandaloneMode(input: {
  displayModeStandalone: boolean;
  navigatorStandalone?: boolean;
}): boolean {
  return input.displayModeStandalone || input.navigatorStandalone === true;
}

/**
 * Count one signed-in session per browser session. Returns the
 * count to display and whether the caller should persist it.
 */
export function nextSignedInSessionCount(input: {
  alreadyCountedThisSession: boolean;
  storedCount: number;
}): { count: number; shouldPersist: boolean } {
  const stored = Number.isFinite(input.storedCount) && input.storedCount > 0
    ? Math.floor(input.storedCount)
    : 0;
  if (input.alreadyCountedThisSession) {
    return { count: Math.max(stored, 1), shouldPersist: false };
  }
  return { count: stored + 1, shouldPersist: true };
}
