import { useEffect, useRef } from "react";

/**
 * Back closes the modal instead of leaving the page.
 *
 * Opening pushes a marked history entry with the same URL.
 * Browser back lands on the entry below, and the popstate
 * listener closes the modal while the page stays put.
 * Closing from the UI (X, Cancel, save) consumes the entry
 * with history.back() so no dead entry is left behind for
 * the next back press to trip over.
 *
 * Returns a close function for UI-initiated closes. The
 * close function accepts an optional callback that runs
 * only after the modal entry has been consumed. Use it
 * for navigation out of a modal: navigating in the same
 * click as history.back() races the pop, and the pop
 * then lands on top of the new page, bouncing the user
 * straight back to the page under the modal.
 */
export function useModalHistory(
  open: boolean,
  onClose: () => void,
  modalId: string,
): (afterClose?: () => void) => void {
  const pushedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pendingAfterCloseRef = useRef<(() => void) | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runPendingAfterClose = () => {
    const cb = pendingAfterCloseRef.current;
    pendingAfterCloseRef.current = null;
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    cb?.();
  };

  useEffect(() => {
    if (!open) return;
    window.history.pushState({ rcModal: modalId }, "", window.location.href);
    pushedRef.current = true;
    const onPop = (event: PopStateEvent) => {
      // A UI close is in flight: this pop consumed our
      // entry, so finish the close, then run the callback
      // (for example a navigation) on the settled stack.
      if (pendingAfterCloseRef.current) {
        onCloseRef.current();
        runPendingAfterClose();
        return;
      }
      if (!pushedRef.current) return;
      // Landing on another modal's entry means a modal above
      // this one was just closed; this one stays open.
      const landedModal = (event.state as { rcModal?: unknown } | null)?.rcModal;
      if (typeof landedModal === "string" && landedModal !== modalId) return;
      if (landedModal === modalId) return;
      pushedRef.current = false;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (fallbackTimerRef.current !== null) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      pendingAfterCloseRef.current = null;
      // Closed from outside (caller flipped open to false):
      // consume our entry so the next back does not land on it.
      const state = window.history.state as { rcModal?: unknown } | null;
      if (pushedRef.current && state?.rcModal === modalId) {
        pushedRef.current = false;
        window.history.back();
      }
    };
  }, [open, modalId]);

  const closeFromUi = (afterClose?: unknown) => {
    // Callers also pass this straight to onClick, where the
    // first argument is the click event, not a callback.
    const cb = typeof afterClose === "function" ? (afterClose as () => void) : null;
    if (pushedRef.current) {
      pushedRef.current = false;
      pendingAfterCloseRef.current = cb;
      window.history.back();
      // history.back() always has our entry to consume, so
      // the pop lands. The timer only guards against a
      // browser that swallows the popstate: the callback
      // (a navigation the user asked for) must still run.
      fallbackTimerRef.current = setTimeout(() => {
        if (pendingAfterCloseRef.current) {
          onCloseRef.current();
          runPendingAfterClose();
        }
      }, 400);
      if (!cb) {
        onCloseRef.current();
      }
    } else {
      onCloseRef.current();
      cb?.();
    }
  };

  return closeFromUi;
}
