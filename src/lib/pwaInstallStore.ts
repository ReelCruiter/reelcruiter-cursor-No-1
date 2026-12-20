import { create } from "zustand";

/**
 * Holds the browser's deferred install prompt so the banner
 * and the Settings entry can trigger it from a user tap.
 * Chrome and Edge fire beforeinstallprompt once the app is
 * installable; we keep the event instead of letting the
 * browser show its own mini banner at a random moment.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PwaInstallState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  installed: boolean;
  setDeferredPrompt: (event: BeforeInstallPromptEvent | null) => void;
  setInstalled: (installed: boolean) => void;
}

export const usePwaInstallStore = create<PwaInstallState>((set) => ({
  deferredPrompt: null,
  installed: false,
  setDeferredPrompt: (event) => set({ deferredPrompt: event }),
  setInstalled: (installed) => set({ installed }),
}));

let captureInitialized = false;

export function initPwaInstallCapture(): void {
  if (captureInitialized || typeof window === "undefined") return;
  captureInitialized = true;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    usePwaInstallStore
      .getState()
      .setDeferredPrompt(event as BeforeInstallPromptEvent);
  });

  window.addEventListener("appinstalled", () => {
    const store = usePwaInstallStore.getState();
    store.setInstalled(true);
    store.setDeferredPrompt(null);
  });
}

export type InstallOutcome = "accepted" | "dismissed" | "unavailable";

export async function promptInstall(): Promise<InstallOutcome> {
  const { deferredPrompt, setDeferredPrompt } = usePwaInstallStore.getState();
  if (!deferredPrompt) return "unavailable";
  try {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    return choice.outcome;
  } catch {
    setDeferredPrompt(null);
    return "unavailable";
  }
}
