import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProfileAvailabilityLine from "@/components/ProfileAvailabilityLine";

describe("ProfileAvailabilityLine", () => {
  it("shows the immediate label", () => {
    render(<ProfileAvailabilityLine availability="immediate" />);
    expect(screen.getByText("Can start immediately")).toBeInTheDocument();
  });

  it("shows the flexible label", () => {
    render(<ProfileAvailabilityLine availability="flexible" />);
    expect(screen.getByText("Flexible")).toBeInTheDocument();
  });

  it("shows the exact start date for a future from_date", () => {
    render(
      <ProfileAvailabilityLine availability="from_date" availabilityDate="2099-01-05" />,
    );
    expect(screen.getByText("Available from 5 January 2099")).toBeInTheDocument();
  });

  it("shows Available now once the chosen date has arrived", () => {
    render(
      <ProfileAvailabilityLine availability="from_date" availabilityDate="2020-01-01" />,
    );
    expect(screen.getByText("Available now")).toBeInTheDocument();
  });

  it("renders nothing when availability is unset", () => {
    const { container } = render(<ProfileAvailabilityLine availability="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when availability is null", () => {
    const { container } = render(<ProfileAvailabilityLine availability={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing for removed legacy values", () => {
    const { container } = render(<ProfileAvailabilityLine availability="two_weeks" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing for a dateless from_date instead of picker wording", () => {
    const { container } = render(
      <ProfileAvailabilityLine availability="from_date" availabilityDate={null} />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText("Choose a date")).not.toBeInTheDocument();
  });
});
