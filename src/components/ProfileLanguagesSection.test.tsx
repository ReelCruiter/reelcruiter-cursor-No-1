import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProfileLanguagesSection from "@/components/ProfileLanguagesSection";

describe("ProfileLanguagesSection", () => {
  it("renders language chips under a Languages heading", () => {
    render(<ProfileLanguagesSection languages={["Dutch", "Urdu"]} />);
    expect(screen.getByText("Languages")).toBeInTheDocument();
    expect(screen.queryByText("Languages and availability")).not.toBeInTheDocument();
    expect(screen.getByText("Dutch")).toBeInTheDocument();
    expect(screen.getByText("Urdu")).toBeInTheDocument();
  });

  it("never shows availability; that lives in the profile header now", () => {
    render(<ProfileLanguagesSection languages={["English"]} />);
    expect(screen.getByText("English")).toBeInTheDocument();
    expect(screen.queryByText(/Availability:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Available/)).not.toBeInTheDocument();
  });

  it("renders nothing when languages are empty", () => {
    const { container } = render(<ProfileLanguagesSection languages={[]} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText("Languages")).not.toBeInTheDocument();
  });

  it("renders nothing when languages are null", () => {
    const { container } = render(<ProfileLanguagesSection languages={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("ignores blank language entries", () => {
    const { container } = render(<ProfileLanguagesSection languages={["", "  "]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the Edit affordance only when onEdit is given", () => {
    const { rerender } = render(<ProfileLanguagesSection languages={["Dutch"]} />);
    expect(screen.queryByText("Edit")).not.toBeInTheDocument();
    rerender(<ProfileLanguagesSection languages={["Dutch"]} onEdit={() => {}} />);
    expect(screen.getByText("Edit")).toBeInTheDocument();
  });
});
