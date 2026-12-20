import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ConfirmationCopy } from "@/lib/confirmActions";
import { useModalHistory } from "@/lib/useModalHistory";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  copy: ConfirmationCopy;
  /** Disable buttons while the confirmed action is running. */
  busy?: boolean;
  onConfirm: () => void;
}

/**
 * Step 3.3: shared confirmation dialog for Apply / Withdraw / Reject.
 * Built on the app's AlertDialog (Radix): focus is trapped in the
 * dialog, Esc cancels, and focus returns to the button that opened
 * it. Cancelling (Esc, backdrop, or the cancel button) changes
 * nothing — the action runs only from onConfirm.
 */
export default function ConfirmActionDialog({
  open,
  onOpenChange,
  copy,
  busy = false,
  onConfirm,
}: Props) {
  // Back cancels the dialog instead of leaving the page.
  const closeDialog = useModalHistory(open, () => onOpenChange(false), "confirm-action");
  const handleOpenChange = (next: boolean) => {
    if (next) onOpenChange(true);
    else closeDialog();
  };
  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{copy.cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(e) => {
              // Keep the dialog open until the caller finishes and
              // closes it via onOpenChange (busy state shows progress).
              e.preventDefault();
              onConfirm();
            }}
            className={
              copy.destructive
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : undefined
            }
          >
            {busy ? "Working…" : copy.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
