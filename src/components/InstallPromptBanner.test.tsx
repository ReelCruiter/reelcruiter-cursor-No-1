import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InstallPromptBanner from "@/components/InstallPromptBanner";
import { usePwaInstallStore, type BeforeInstallPromptEvent } from "@/lib/pwaInstallStore";
import {
  INSTALL_DISMISSED_KEY,
  INSTALL_SESSION_COUNTED_KEY,
  INSTALL_SESSION_COUNT_KEY,
} from "@/lib/pwaInstall";

let mockUserId: string | null = "user-1";

vi.mock("@/lib/authCache", () => ({
  useAuth: () => ({ userId: mockUserId, user: null, session: null, ready: true }),
}));

function fakePromptEvent(outcome: "accepted" | "dismissed" = "accepted") {
  const event = new Event("beforeinstallprompt") as BeforeInstallPromptEvent;
  event.prompt = vi.fn(async () => undefined);
  event.userChoice = Promise.resolve({ outcome, platform: "web" });
  return event;
}

function seedSecondSession() {
  localStorage.setItem(INSTALL_SESSION_COUNT_KEY, "1");
  sessionStorage.removeItem(INSTALL_SESSION_COUNTED_KEY);
}

describe("InstallPromptBanner", () => {
  beforeEach(() => {
    mockUserId = "user-1";
    localStorage.clear();
    sessionStorage.clear();
    usePwaInstallStore.setState({ deferredPrompt: null, installed: false });
  });

  it("stays hidden in a first session before 30 seconds", () => {
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });

  it("shows in a second signed-in session and installs on tap", async () => {
    seedSecondSession();
    const event = fakePromptEvent("accepted");
    usePwaInstallStore.setState({ deferredPrompt: event });
    render(<InstallPromptBanner />);

    expect(
      await screen.findByText("Add ReelCruiter to your home screen"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Open ReelCruiter with one tap, just like an app."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(event.prompt).toHaveBeenCalled();
  });

  it("remembers Not now and hides the banner", async () => {
    seedSecondSession();
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);

    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
    expect(localStorage.getItem(INSTALL_DISMISSED_KEY)).not.toBeNull();
  });

  it("never shows to signed-out visitors", () => {
    mockUserId = null;
    seedSecondSession();
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });

  it("stays hidden during the 14 day dismissal window", () => {
    seedSecondSession();
    localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now() - 1000));
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });
});
