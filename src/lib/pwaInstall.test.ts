import { describe, expect, it } from "vitest";
import {
  INSTALL_PROMPT_DELAY_MS,
  isDismissalActive,
  isIosSafari,
  isStandaloneMode,
  nextSignedInSessionCount,
  parseDismissedAt,
  shouldShowInstallPrompt,
  type InstallPromptInput,
} from "@/lib/pwaInstall";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

function input(overrides: Partial<InstallPromptInput> = {}): InstallPromptInput {
  return {
    signedIn: true,
    standalone: false,
    hasInstallPrompt: true,
    iosSafari: false,
    dismissedAt: null,
    now: NOW,
    signedInForMs: INSTALL_PROMPT_DELAY_MS,
    signedInSessionCount: 1,
    ...overrides,
  };
}

describe("shouldShowInstallPrompt", () => {
  it("shows after 30 seconds of signed-in use", () => {
    expect(shouldShowInstallPrompt(input())).toBe(true);
  });

  it("stays hidden before 30 seconds in a first session", () => {
    expect(
      shouldShowInstallPrompt(input({ signedInForMs: INSTALL_PROMPT_DELAY_MS - 1 })),
    ).toBe(false);
  });

  it("shows straight away in a second signed-in session", () => {
    expect(
      shouldShowInstallPrompt(input({ signedInForMs: 0, signedInSessionCount: 2 })),
    ).toBe(true);
  });

  it("never shows to signed-out visitors", () => {
    expect(shouldShowInstallPrompt(input({ signedIn: false }))).toBe(false);
  });

  it("never shows when already installed (standalone)", () => {
    expect(shouldShowInstallPrompt(input({ standalone: true }))).toBe(false);
  });

  it("needs an install prompt or iOS to offer anything", () => {
    expect(shouldShowInstallPrompt(input({ hasInstallPrompt: false }))).toBe(false);
    expect(
      shouldShowInstallPrompt(input({ hasInstallPrompt: false, iosSafari: true })),
    ).toBe(true);
  });

  it("respects a dismissal for 14 days, then offers again", () => {
    expect(
      shouldShowInstallPrompt(input({ dismissedAt: NOW - 13 * DAY })),
    ).toBe(false);
    expect(
      shouldShowInstallPrompt(input({ dismissedAt: NOW - 15 * DAY })),
    ).toBe(true);
  });
});

describe("dismissal helpers", () => {
  it("parses stored dismissal times and rejects junk", () => {
    expect(parseDismissedAt(String(NOW))).toBe(NOW);
    expect(parseDismissedAt(null)).toBeNull();
    expect(parseDismissedAt("not-a-number")).toBeNull();
    expect(parseDismissedAt("0")).toBeNull();
  });

  it("treats a dismissal as active for 14 days", () => {
    expect(isDismissalActive(NOW - 1, NOW)).toBe(true);
    expect(isDismissalActive(NOW - 14 * DAY, NOW)).toBe(false);
    expect(isDismissalActive(null, NOW)).toBe(false);
  });
});

describe("isIosSafari", () => {
  it("detects iPhone and iPad user agents", () => {
    expect(
      isIosSafari(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
      ),
    ).toBe(true);
    expect(
      isIosSafari(
        "Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15",
      ),
    ).toBe(true);
  });

  it("detects iPadOS desktop user agents via touch points", () => {
    const macUa =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
    expect(isIosSafari(macUa, 5)).toBe(true);
    expect(isIosSafari(macUa, 0)).toBe(false);
  });

  it("does not flag Android or desktop Chrome", () => {
    expect(
      isIosSafari("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120"),
    ).toBe(false);
    expect(
      isIosSafari("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120"),
    ).toBe(false);
  });
});

describe("isStandaloneMode", () => {
  it("accepts either standalone signal", () => {
    expect(
      isStandaloneMode({ displayModeStandalone: true, navigatorStandalone: false }),
    ).toBe(true);
    expect(
      isStandaloneMode({ displayModeStandalone: false, navigatorStandalone: true }),
    ).toBe(true);
    expect(
      isStandaloneMode({ displayModeStandalone: false, navigatorStandalone: undefined }),
    ).toBe(false);
  });
});

describe("nextSignedInSessionCount", () => {
  it("increments once per browser session", () => {
    expect(
      nextSignedInSessionCount({ alreadyCountedThisSession: false, storedCount: 0 }),
    ).toEqual({ count: 1, shouldPersist: true });
    expect(
      nextSignedInSessionCount({ alreadyCountedThisSession: false, storedCount: 3 }),
    ).toEqual({ count: 4, shouldPersist: true });
  });

  it("does not double count within a session", () => {
    expect(
      nextSignedInSessionCount({ alreadyCountedThisSession: true, storedCount: 2 }),
    ).toEqual({ count: 2, shouldPersist: false });
  });

  it("recovers from a corrupt stored count", () => {
    expect(
      nextSignedInSessionCount({ alreadyCountedThisSession: false, storedCount: NaN }),
    ).toEqual({ count: 1, shouldPersist: true });
  });
});
