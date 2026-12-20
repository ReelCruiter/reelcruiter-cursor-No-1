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
 * Returns a close function for UI-initiated closes.
 */
export function useModalHistory(
  open: boolean,
  onClose: () => void,
  modalId: string,
): () => void {
  const pushedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    window.history.pushState({ rcModal: modalId }, "", window.location.href);
    pushedRef.current = true;
    const onPop = (event: PopStateEvent) => {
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
      // Closed from outside (caller flipped open to false):
      // consume our entry so the next back does not land on it.
      const state = window.history.state as { rcModal?: unknown } | null;
      if (pushedRef.current && state?.rcModal === modalId) {
        pushedRef.current = false;
        window.history.back();
      }
    };
  }, [open, modalId]);

  const closeFromUi = () => {
    if (pushedRef.current) {
      pushedRef.current = false;
      window.history.back();
    }
    onCloseRef.current();
  };

  return closeFromUi;
}
