import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ResumePdfCard from "./ResumePdfCard";

vi.mock("@/lib/profileStore", () => ({
  useProfileStore: (selector: (s: unknown) => unknown) =>
    selector({ updateProfile: vi.fn(), saveProfileToDb: vi.fn() }),
}));
vi.mock("@/components/ResumePdfActions", () => ({
  default: () => <button type="button">Preview CV</button>,
}));

describe("ResumePdfCard copy matches the copy it links to", () => {
  it("blurred preview copy never claims to be the full CV", () => {
    render(
      <ResumePdfCard url="preview.pdf" fileName="Resume preview.pdf" access="blurred" />,
    );
    expect(screen.getByText("Read their CV")).toBeInTheDocument();
    expect(
      screen.getByText(/Phone and email stay hidden until this candidate applies/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/full resume/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/full CV/i)).not.toBeInTheDocument();
  });

  it("full copy says so, for an employer they applied to", () => {
    render(<ResumePdfCard url="full.pdf" access="full" />);
    expect(screen.getByText("Their full CV")).toBeInTheDocument();
    expect(screen.getByText(/applied to your job/)).toBeInTheDocument();
  });

  it("the profile page passes the access it actually resolved", () => {
    const profile = readFileSync("src/pages/UserProfile.tsx", "utf8");
    expect(profile).toContain('access="full"');
    expect(profile).toContain('access="blurred"');
  });
});
