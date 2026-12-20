/**
 * Pure decisions behind the "Add ReelCruiter to your home
 * screen" prompt. Kept free of DOM and storage access so the
 * timing rules are unit-testable; the component layer reads
 * the real values and passes them in.
 */

/** Signed-in use in this session before the banner may appear. */
export const INSTALL_PROMPT_DELAY_MS = 60_000;

/** The banner shows at most once per day. */
export const INSTALL_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const INSTALL_LAST_SHOWN_KEY = "reelcruiter:pwa-install-last-shown-at";
/** Pre-daily-rule dismissal key, read once as a fallback. */
export const INSTALL_LEGACY_DISMISSED_KEY =
  "reelcruiter:pwa-install-dismissed-at";

export function parseLastShownAt(raw: string | null): number | null {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * True while the banner is still inside its once-per-day
 * window: it was shown less than 24 hours ago. Being shown
 * counts, dismissed or not, so "Not now" and closing the
 * banner both start the day's quiet period.
 */
export function isShownWithinLastDay(
  lastShownAt: number | null,
  now: number,
): boolean {
  if (lastShownAt === null) return false;
  return now - lastShownAt < INSTALL_MIN_INTERVAL_MS;
}

export interface InstallPromptInput {
  signedIn: boolean;
  standalone: boolean;
  hasInstallPrompt: boolean;
  iosSafari: boolean;
  lastShownAt: number | null;
  now: number;
  signedInForMs: number;
}

/**
 * The banner pops up once a day: after a minute of signed-in
 * use in this session, and only when it has not already been
 * shown in the last 24 hours. Never to signed-out visitors,
 * never on first landing paint, and never once the app is
 * installed (standalone).
 */
export function shouldShowInstallPrompt(input: InstallPromptInput): boolean {
  if (!input.signedIn) return false;
  if (input.standalone) return false;
  if (!input.hasInstallPrompt && !input.iosSafari) return false;
  if (isShownWithinLastDay(input.lastShownAt, input.now)) return false;
  return input.signedInForMs >= INSTALL_PROMPT_DELAY_MS;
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
