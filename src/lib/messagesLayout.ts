/**
 * Messages page layout sizing (pure, unit-tested).
 *
 * The chat panel must always fit the visible viewport so the
 * composer is reachable without scrolling the page. The panel
 * sits inside Layout (56px top bar, plus an 80px bottom-tab
 * reserve below lg) and a container with py-4 (32px total) on
 * mobile and py-8 (64px total) from sm up. The old sm height
 * was a fixed 680px, which overflowed shorter wide viewports
 * (Muhammad's Z Fold7) and pushed the composer below the fold.
 *
 * Height per breakpoint, all derived from 100dvh:
 * - base: 100dvh - 56px top bar - 32px container padding
 *   - 80px bottom-tab reserve = calc(100dvh - 7rem - 56px)
 * - sm: container padding grows to 64px, so 9rem of padding
 *   and reserve, capped at 680px on tall screens
 * - lg: no bottom-tab reserve, so 4rem of container padding,
 *   capped at 680px on tall screens
 *
 * The 680px cap only wins on tall screens; the dvh term wins
 * whenever space is tight. A 300px floor keeps the panel
 * usable on extremely short viewports.
 */
export const MESSAGES_PANEL_HEIGHT_CLASS =
  "h-[calc(100dvh-7rem-56px)] min-h-[300px] sm:h-[min(680px,calc(100dvh-9rem-56px))] lg:h-[min(680px,calc(100dvh-4rem-56px))]";

/**
 * Empty-thread hint, based on who the conversation is with,
 * not on the viewer's own mode. A hiring-mode user messaging
 * an employer should not be told to follow up with "this
 * candidate" (Muhammad, 2026-12-20).
 */
export function newThreadHintFor(
  counterpartIsHiring: boolean | null | undefined,
): string {
  if (counterpartIsHiring === true) {
    return "Send a message to introduce yourself or ask a question.";
  }
  if (counterpartIsHiring === false) {
    return "Send a message to follow up with this candidate.";
  }
  return "Send a message to start the conversation.";
}
