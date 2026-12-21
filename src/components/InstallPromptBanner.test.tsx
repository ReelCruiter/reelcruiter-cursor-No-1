import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InstallPromptBanner from "@/components/InstallPromptBanner";
import { usePwaInstallStore, type BeforeInstallPromptEvent } from "@/lib/pwaInstallStore";
import {
  INSTALL_LAST_SHOWN_KEY,
  INSTALL_LEGACY_DISMISSED_KEY,
  INSTALL_PROMPT_DELAY_MS,
} from "@/lib/pwaInstall";

const HOUR = 60 * 60 * 1000;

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

/** Let a minute of signed-in use pass. */
function passAMinute() {
  act(() => {
    vi.advanceTimersByTime(INSTALL_PROMPT_DELAY_MS);
  });
}

describe("InstallPromptBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockUserId = "user-1";
    localStorage.clear();
    sessionStorage.clear();
    usePwaInstallStore.setState({ deferredPrompt: null, installed: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays hidden before a minute of signed-in use", () => {
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);
    act(() => {
      vi.advanceTimersByTime(INSTALL_PROMPT_DELAY_MS - 1000);
    });
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });

  it("shows after a minute, records the showing, and installs on tap", async () => {
    const event = fakePromptEvent("accepted");
    usePwaInstallStore.setState({ deferredPrompt: event });
    render(<InstallPromptBanner />);

    passAMinute();
    expect(
      screen.getByText("Add ReelCruiter to your home screen"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Open ReelCruiter with one tap, just like an app."),
    ).toBeInTheDocument();
    // Being shown starts today's quiet period straight away.
    expect(localStorage.getItem(INSTALL_LAST_SHOWN_KEY)).not.toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Install" }));
    });
    expect(event.prompt).toHaveBeenCalled();
  });

  it("Not now shows the Settings hint briefly, then it fades away", () => {
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);

    passAMinute();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "No problem. You can add ReelCruiter to your home screen anytime from Settings, under Install app.",
      ),
    ).toBeInTheDocument();
    // Still counts as today's showing.
    expect(localStorage.getItem(INSTALL_LAST_SHOWN_KEY)).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(
      screen.queryByText(/No problem\. You can add ReelCruiter/),
    ).not.toBeInTheDocument();
  });

  it("the close button also shows the Settings hint", () => {
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);

    passAMinute();
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss install prompt" }),
    );
    expect(
      screen.getByText(/under Install app\./),
    ).toBeInTheDocument();
    expect(localStorage.getItem(INSTALL_LAST_SHOWN_KEY)).not.toBeNull();
  });

  it("stays hidden when it was already shown today", () => {
    localStorage.setItem(
      INSTALL_LAST_SHOWN_KEY,
      String(Date.now() - 23 * HOUR),
    );
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);

    passAMinute();
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });

  it("shows again the next day, after a minute of use", () => {
    localStorage.setItem(
      INSTALL_LAST_SHOWN_KEY,
      String(Date.now() - 25 * HOUR),
    );
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);

    passAMinute();
    expect(
      screen.getByText("Add ReelCruiter to your home screen"),
    ).toBeInTheDocument();
  });

  it("honours a dismissal stored under the old key as last shown", () => {
    localStorage.setItem(
      INSTALL_LEGACY_DISMISSED_KEY,
      String(Date.now() - 2 * HOUR),
    );
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);

    passAMinute();
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });

  it("never shows to signed-out visitors", () => {
    mockUserId = null;
    usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    render(<InstallPromptBanner />);

    passAMinute();
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });

  it("appears when the install prompt event arrives late, after the minute of use", () => {
    // No prompt captured yet: the banner has nothing to offer.
    render(<InstallPromptBanner />);
    passAMinute();
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();

    // Chrome fires beforeinstallprompt late; the banner must
    // pick it up without a reload or another minute of waiting.
    act(() => {
      usePwaInstallStore.setState({ deferredPrompt: fakePromptEvent() });
    });
    expect(
      screen.getByText("Add ReelCruiter to your home screen"),
    ).toBeInTheDocument();
    expect(localStorage.getItem(INSTALL_LAST_SHOWN_KEY)).not.toBeNull();
  });

  it("stops once installed", () => {
    usePwaInstallStore.setState({
      deferredPrompt: fakePromptEvent(),
      installed: true,
    });
    render(<InstallPromptBanner />);

    passAMinute();
    expect(
      screen.queryByText("Add ReelCruiter to your home screen"),
    ).not.toBeInTheDocument();
  });
});
