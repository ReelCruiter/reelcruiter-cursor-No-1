import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Own-profile clarity (2026-12-20): one clear primary
 * "Edit profile" button near the top of the own profile in
 * both modes, opening the same Edit profile dialog as the
 * per-section Edit shortcuts (which stay).
 */
describe("Profile Edit profile button", () => {
  const page = readFileSync("src/pages/Profile.tsx", "utf8");

  it("renders a primary Edit profile button in the header", () => {
    const headerStart = page.indexOf("{/* ===== JobToday-style header ===== */}");
    const headerEnd = page.indexOf("{/* ===== Primary CTA");
    expect(headerStart).toBeGreaterThan(-1);
    expect(headerEnd).toBeGreaterThan(headerStart);
    const header = page.slice(headerStart, headerEnd);
    expect(header).toContain("Edit profile");
    expect(header).toContain("setEditing(true)");
  });

  it("keeps the per-section Edit shortcuts", () => {
    const shortcuts = page.match(/onClick=\{\(\) => setEditing\(true\)\}/g) ?? [];
    // Header button plus the section shortcuts.
    expect(shortcuts.length).toBeGreaterThanOrEqual(3);
  });
});
