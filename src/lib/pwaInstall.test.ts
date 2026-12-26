import { describe, expect, it } from "vitest";
import {
  INSTALL_MIN_INTERVAL_MS,
  INSTALL_PROMPT_DELAY_MS,
  detectInstallPlatform,
  isIosSafari,
  isShownWithinLastDay,
  isStandaloneMode,
  manualInstallSteps,
  parseLastShownAt,
  shouldShowInstallPrompt,
  shouldShowSettingsInstallEntry,
  type InstallPromptInput,
} from "@/lib/pwaInstall";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;

function input(overrides: Partial<InstallPromptInput> = {}): InstallPromptInput {
  return {
    signedIn: true,
    standalone: false,
    hasInstallPrompt: true,
    iosSafari: false,
    lastShownAt: null,
    now: NOW,
    signedInForMs: INSTALL_PROMPT_DELAY_MS,
    ...overrides,
  };
}

describe("shouldShowInstallPrompt", () => {
  it("shows after a minute of signed-in use", () => {
    expect(shouldShowInstallPrompt(input())).toBe(true);
    expect(INSTALL_PROMPT_DELAY_MS).toBe(60_000);
  });

  it("stays hidden before a minute of signed-in use", () => {
    expect(
      shouldShowInstallPrompt(
        input({ signedInForMs: INSTALL_PROMPT_DELAY_MS - 1 }),
      ),
    ).toBe(false);
    expect(shouldShowInstallPrompt(input({ signedInForMs: 0 }))).toBe(false);
  });

  it("shows at most once a day: 23 hours is too soon, 25 is fine", () => {
    expect(
      shouldShowInstallPrompt(input({ lastShownAt: NOW - 23 * HOUR })),
    ).toBe(false);
    expect(
      shouldShowInstallPrompt(input({ lastShownAt: NOW - 25 * HOUR })),
    ).toBe(true);
  });

  it("becomes eligible again exactly 24 hours after being shown", () => {
    expect(
      shouldShowInstallPrompt(input({ lastShownAt: NOW - DAY + 1 })),
    ).toBe(false);
    expect(shouldShowInstallPrompt(input({ lastShownAt: NOW - DAY }))).toBe(
      true,
    );
  });

  it("still waits for the minute of use on a new day", () => {
    expect(
      shouldShowInstallPrompt(
        input({ lastShownAt: NOW - 25 * HOUR, signedInForMs: 30_000 }),
      ),
    ).toBe(false);
  });

  it("never shows to signed-out visitors", () => {
    expect(shouldShowInstallPrompt(input({ signedIn: false }))).toBe(false);
  });

  it("never shows when already installed (standalone)", () => {
    expect(shouldShowInstallPrompt(input({ standalone: true }))).toBe(false);
    expect(
      shouldShowInstallPrompt(
        input({ standalone: true, lastShownAt: NOW - 30 * DAY }),
      ),
    ).toBe(false);
  });

  it("needs an install prompt or iOS to offer anything", () => {
    expect(shouldShowInstallPrompt(input({ hasInstallPrompt: false }))).toBe(
      false,
    );
    expect(
      shouldShowInstallPrompt(input({ hasInstallPrompt: false, iosSafari: true })),
    ).toBe(true);
  });
});

describe("daily window helpers", () => {
  it("parses stored shown times and rejects junk", () => {
    expect(parseLastShownAt(String(NOW))).toBe(NOW);
    expect(parseLastShownAt(null)).toBeNull();
    expect(parseLastShownAt("not-a-number")).toBeNull();
    expect(parseLastShownAt("0")).toBeNull();
  });

  it("treats the last 24 hours as already shown today", () => {
    expect(INSTALL_MIN_INTERVAL_MS).toBe(DAY);
    expect(isShownWithinLastDay(NOW - 1, NOW)).toBe(true);
    expect(isShownWithinLastDay(NOW - 23 * HOUR, NOW)).toBe(true);
    expect(isShownWithinLastDay(NOW - DAY, NOW)).toBe(false);
    expect(isShownWithinLastDay(NOW - 25 * HOUR, NOW)).toBe(false);
    expect(isShownWithinLastDay(null, NOW)).toBe(false);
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

describe("Settings install entry", () => {
  it("shows without a captured install prompt, so in-app browsers keep an install path", () => {
    // The entry decision takes no prompt input at all: a
    // browser that never fires beforeinstallprompt must not
    // hide the entry.
    expect(
      shouldShowSettingsInstallEntry({ standalone: false, installed: false }),
    ).toBe(true);
  });

  it("hides once installed (standalone or appinstalled)", () => {
    expect(
      shouldShowSettingsInstallEntry({ standalone: true, installed: false }),
    ).toBe(false);
    expect(
      shouldShowSettingsInstallEntry({ standalone: false, installed: true }),
    ).toBe(false);
    expect(
      shouldShowSettingsInstallEntry({ standalone: true, installed: true }),
    ).toBe(false);
  });
});

describe("detectInstallPlatform", () => {
  it("detects iOS, Android, desktop and unknown agents", () => {
    expect(
      detectInstallPlatform(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
      ),
    ).toBe("ios");
    expect(
      detectInstallPlatform(
        "Mozilla/5.0 (Linux; Android 14; SM-F956B) AppleWebKit/537.36 Chrome/120 Mobile",
      ),
    ).toBe("android");
    expect(
      detectInstallPlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120",
      ),
    ).toBe("desktop");
    expect(
      detectInstallPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
        0,
      ),
    ).toBe("desktop");
    expect(detectInstallPlatform("SomeUnknownAgent/1.0")).toBe("other");
  });
});

describe("manualInstallSteps", () => {
  it("gives the iOS Share route", () => {
    const steps = manualInstallSteps("ios");
    expect(steps[0]).toContain("Share");
    expect(steps.join(" ")).toContain("Add to Home Screen");
  });

  it("gives the Android Chrome menu route", () => {
    const steps = manualInstallSteps("android");
    expect(steps[0]).toContain("three dots menu");
    expect(steps.join(" ")).toContain("Add to Home screen");
  });

  it("gives the desktop install icon route", () => {
    const steps = manualInstallSteps("desktop");
    expect(steps[0]).toContain("install icon in the address bar");
    expect(steps.join(" ")).toContain("Install Reelcruiter");
  });

  it("falls back to generic menu steps and never uses em-dashes", () => {
    for (const platform of ["ios", "android", "desktop", "other"] as const) {
      const steps = manualInstallSteps(platform);
      expect(steps.length).toBeGreaterThanOrEqual(3);
      for (const step of steps) {
        expect(step).not.toContain("—");
        expect(step).not.toContain("–");
      }
    }
    expect(manualInstallSteps("other")[0]).toContain("browser menu");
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
