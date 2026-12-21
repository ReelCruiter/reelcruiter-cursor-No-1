import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FormSection from "@/components/FormSection";

/**
 * Section cards (Muhammad, 2026-12-21): form sections sit in
 * their own bordered cards so Edit Profile, Upload and Settings
 * read as separated groups everywhere, not one long column.
 */
describe("FormSection", () => {
  it("renders a bordered card with heading, helper text and children", () => {
    const { container } = render(
      <FormSection title="Languages" optional description="Languages you speak.">
        <input aria-label="language" />
      </FormSection>,
    );
    const card = container.querySelector("section");
    expect(card?.className).toContain("rounded-2xl");
    expect(card?.className).toContain("border");
    expect(card?.className).toContain("bg-card");
    expect(screen.getByText("Languages")).toBeTruthy();
    expect(screen.getByText("(Optional)")).toBeTruthy();
    expect(screen.getByText("Languages you speak.")).toBeTruthy();
    expect(screen.getByLabelText("language")).toBeTruthy();
  });

  it("renders without a heading when none is given", () => {
    const { container } = render(
      <FormSection>
        <p>Body only</p>
      </FormSection>,
    );
    expect(container.querySelector("section")).toBeTruthy();
    expect(screen.getByText("Body only")).toBeTruthy();
  });
});

describe("form surfaces use section cards", () => {
  it("Edit Profile groups every section in a card", () => {
    const sheet = readFileSync("src/components/EditProfileSheet.tsx", "utf8");
    for (const heading of [
      "Profile photo",
      "Company logo",
      "About you (the recruiter)",
      "Company details",
      "Your location",
      "Languages",
      "When can you start?",
    ]) {
      expect(sheet).toContain(heading);
    }
    expect(sheet).toContain('title={<Label htmlFor="name">Name</Label>}');
    expect(sheet).toContain('title={<Label htmlFor="bio">Bio</Label>}');
    expect(sheet).toContain("PROFILE_INTRO_VIDEO_GUIDANCE.sectionTitle");
    expect(sheet.match(/<FormSection/g)?.length).toBeGreaterThanOrEqual(10);
    expect(sheet).not.toContain('className="space-y-8 py-6');
  });

  it("Upload forms group their sections in cards", () => {
    const upload = readFileSync("src/pages/Upload.tsx", "utf8");
    for (const heading of [
      'title="Add a video"',
      'title="Caption"',
      'title="Hashtags"',
      'title="Optional details (recommended)"',
      'title="Job title"',
      'title="Description"',
      'title="Location"',
      'title="Work arrangement"',
      'title="Category"',
      'title="Pay"',
      'title="Openings"',
    ]) {
      expect(upload).toContain(heading);
    }
    expect(upload).not.toContain("<section");
  });

  it("Settings sections render through the shared card", () => {
    const settings = readFileSync("src/pages/Settings.tsx", "utf8");
    expect(settings).toContain("<FormSection");
    expect(settings).toContain('title="Account"');
    expect(settings).toContain('title="Session"');
  });

  it("the CV section uses the shared card in Edit Profile", () => {
    const resume = readFileSync(
      "src/components/JobSeekerResumeSection.tsx",
      "utf8",
    );
    expect(resume).toContain('<FormSection title="Your CV">');
  });
});
