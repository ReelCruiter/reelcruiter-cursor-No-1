/**
 * Toast placement per viewport (2026-12-20 desktop audit).
 *
 * On phones the top-centre toast sits under the thumb's eye
 * line and reads well. On desktop (lg and up, where the
 * sidebar shell replaces the bottom tabs) a top-centre toast
 * lands on top of the first content rows, so toasts move to
 * the bottom-right corner, the usual desktop spot, clear of
 * the centred content columns.
 */
export const TOAST_DESKTOP_MIN_WIDTH_PX = 1024;

export function toastPositionForViewport(
  widthPx: number,
): "top-center" | "bottom-right" {
  return widthPx >= TOAST_DESKTOP_MIN_WIDTH_PX ? "bottom-right" : "top-center";
}
