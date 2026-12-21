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

/**
 * Availability placement (2026-12-21): when the candidate can
 * start shows in the profile header under the location, not in
 * the Languages card lower down. It is a job-seeker field, so
 * the hiring view of the own profile hides it.
 */
describe("Profile header availability", () => {
  const page = readFileSync("src/pages/Profile.tsx", "utf8");

  it("renders the availability line inside the header, seeker view only", () => {
    const headerStart = page.indexOf("{/* ===== JobToday-style header ===== */}");
    const headerEnd = page.indexOf("{/* ===== Primary CTA");
    const header = page.slice(headerStart, headerEnd);
    expect(header).toContain("<ProfileAvailabilityLine");
    expect(header).toContain("{!isHiring && (");
    // Under the location line, not above the name.
    expect(header.indexOf("<ProfileAvailabilityLine")).toBeGreaterThan(
      header.indexOf("<MapPin"),
    );
  });

  it("no longer passes availability into the Languages section", () => {
    const sectionStart = page.indexOf("<ProfileLanguagesSection");
    expect(sectionStart).toBeGreaterThan(-1);
    const section = page.slice(sectionStart, page.indexOf("/>", sectionStart));
    expect(section).not.toContain("availability");
  });
});
