import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MESSAGES_PANEL_HEIGHT_CLASS, newThreadHintFor } from "./messagesLayout";

describe("messages panel height", () => {
  it("derives the height from 100dvh at every breakpoint", () => {
    expect(MESSAGES_PANEL_HEIGHT_CLASS).toContain("h-[calc(100dvh-7rem-56px)]");
    expect(MESSAGES_PANEL_HEIGHT_CLASS).toContain(
      "sm:h-[min(680px,calc(100dvh-9rem-56px))]",
    );
    expect(MESSAGES_PANEL_HEIGHT_CLASS).toContain(
      "lg:h-[min(680px,calc(100dvh-4rem-56px))]",
    );
  });

  it("never falls back to a fixed 680px height on its own", () => {
    // Regression guard (Muhammad, 2026-12-20): sm:h-[680px]
    // overflowed his foldable viewport and hid the composer.
    expect(MESSAGES_PANEL_HEIGHT_CLASS).not.toMatch(/(^|\s)sm:h-\[680px\]/);
    expect(MESSAGES_PANEL_HEIGHT_CLASS).not.toMatch(/(^|\s)h-\[680px\]/);
  });

  it("keeps a usable floor on very short viewports", () => {
    expect(MESSAGES_PANEL_HEIGHT_CLASS).toContain("min-h-[300px]");
  });

  it("Messages page uses the shared height class", () => {
    const page = readFileSync("src/pages/Messages.tsx", "utf8");
    expect(page).toContain("MESSAGES_PANEL_HEIGHT_CLASS");
    expect(page).not.toContain("sm:h-[680px]");
  });
});

describe("new thread hint", () => {
  it("messaging an employer uses the introduce-yourself wording", () => {
    expect(newThreadHintFor(true)).toBe(
      "Send a message to introduce yourself or ask a question.",
    );
  });

  it("messaging a candidate uses the follow-up wording", () => {
    expect(newThreadHintFor(false)).toBe(
      "Send a message to follow up with this candidate.",
    );
  });

  it("unknown counterpart falls back to neutral wording", () => {
    expect(newThreadHintFor(null)).toBe("Send a message to start the conversation.");
    expect(newThreadHintFor(undefined)).toBe(
      "Send a message to start the conversation.",
    );
  });

  it("hint copy is dash-free", () => {
    for (const value of [true, false, null]) {
      expect(newThreadHintFor(value)).not.toMatch(/[—–]/);
    }
  });

  it("Messages page bases the hint on the counterpart, not the viewer mode", () => {
    const page = readFileSync("src/pages/Messages.tsx", "utf8");
    expect(page).toContain("newThreadHintFor(selected?.otherUserIsHiring)");
    expect(page).not.toContain(
      'const newThreadHint = isHiring\n    ? "Send a message to follow up with this candidate."',
    );
  });
});
