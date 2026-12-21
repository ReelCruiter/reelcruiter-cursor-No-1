import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Upload page CV card removal (Muhammad, 2026-12-21): the Upload
 * page shows no CV card on either seeker tab (Open to Work or
 * Community Posts). The CV section stays on the profile and in
 * Edit Profile.
 */
describe("Upload page has no CV card", () => {
  const upload = readFileSync("src/pages/Upload.tsx", "utf8");

  it("does not import or render the CV section", () => {
    expect(upload).not.toContain("JobSeekerResumeSection");
    expect(upload).not.toContain("Your CV");
  });

  it("covers both seeker tabs: Open to Work and Community Posts", () => {
    // The removed card sat above the Tabs, so it showed on both
    // tabs. Both tabs still exist and neither renders a CV card.
    expect(upload).toContain('value="open_to_work"');
    expect(upload).toContain('value="community"');
    expect(upload).toContain("Open to Work");
    expect(upload).toContain("Community Posts");
    const tabsStart = upload.indexOf("<Tabs ");
    expect(tabsStart).toBeGreaterThan(-1);
    expect(upload.slice(0, tabsStart)).not.toContain("Resume");
  });

  it("keeps the CV section on the profile and in Edit Profile", () => {
    const profile = readFileSync("src/pages/Profile.tsx", "utf8");
    expect(profile).toContain('<JobSeekerResumeSection variant="profile" />');
    const editProfile = readFileSync(
      "src/components/EditProfileSheet.tsx",
      "utf8",
    );
    expect(editProfile).toContain('<JobSeekerResumeSection variant="edit" />');
  });
});
