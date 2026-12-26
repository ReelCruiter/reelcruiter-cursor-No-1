import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } },
}));
import { employerProfileByline } from "./posts";

describe("employerProfileByline", () => {
  it("shows the person under a distinct company name", () => {
    expect(employerProfileByline("Muhammad abbas", "Reelcruiter")).toBe(
      "Muhammad abbas · Recruiting",
    );
    expect(employerProfileByline("  Emma Boss  ", "  Cafe Central  ")).toBe(
      "Emma Boss · Recruiting",
    );
  });

  it("hides the subtitle when the company name is missing", () => {
    // Live proof 2026-12-20: the header title fell back to the
    // person name and the subtitle repeated it underneath.
    expect(employerProfileByline("Muhammad abbas", "")).toBeNull();
    expect(employerProfileByline("Muhammad abbas", null)).toBeNull();
    expect(employerProfileByline("Muhammad abbas", undefined)).toBeNull();
    expect(employerProfileByline("Muhammad abbas", "   ")).toBeNull();
  });

  it("hides the subtitle when the company name duplicates the person name", () => {
    expect(employerProfileByline("Muhammad abbas", "Muhammad abbas")).toBeNull();
    expect(employerProfileByline("Muhammad abbas", "muhammad ABBAS")).toBeNull();
    expect(employerProfileByline("  Muhammad abbas ", " Muhammad abbas  ")).toBeNull();
  });

  it("hides the subtitle when the person name is missing", () => {
    expect(employerProfileByline("", "Cafe Central")).toBeNull();
    expect(employerProfileByline(null, "Cafe Central")).toBeNull();
  });

  it("byline copy is dash-free", () => {
    expect(employerProfileByline("Emma Boss", "Cafe Central")).not.toMatch(/[—–]/);
  });
});

describe("own profile languages section", () => {
  it("renders only on the job-seeker side of the own profile", () => {
    const page = readFileSync("src/pages/Profile.tsx", "utf8");
    const renders = page.match(/<ProfileLanguagesSection/g) ?? [];
    expect(renders).toHaveLength(1);
    expect(page).toContain("{!isHiring && (\n          <ProfileLanguagesSection");
    expect(page).not.toContain("showAvailability={false}");
  });

  it("other-viewer employer profiles hide the languages section", () => {
    const page = readFileSync("src/pages/UserProfile.tsx", "utf8");
    expect(page).toContain("{!isHiring && (\n          <ProfileLanguagesSection");
  });

  it("profile headers pass the company name to the byline helper", () => {
    const own = readFileSync("src/pages/Profile.tsx", "utf8");
    expect(own).toContain("employerProfileByline(profile.name, profile.companyName)");
    const other = readFileSync("src/pages/UserProfile.tsx", "utf8");
    expect(other).toContain(
      "employerProfileByline(profile?.full_name, profile?.company_name)",
    );
  });
});
