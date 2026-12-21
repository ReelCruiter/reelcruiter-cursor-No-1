import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProfileLanguagesSection from "@/components/ProfileLanguagesSection";

describe("ProfileLanguagesSection", () => {
  it("renders language chips and availability when set", () => {
    render(
      <ProfileLanguagesSection
        languages={["Dutch", "Urdu"]}
        availability="immediate"
      />,
    );
    expect(screen.getByText("Languages and availability")).toBeInTheDocument();
    expect(screen.getByText("Dutch")).toBeInTheDocument();
    expect(screen.getByText("Urdu")).toBeInTheDocument();
    expect(screen.getByText("Availability: Can start immediately")).toBeInTheDocument();
  });

  it("renders nothing when languages and availability are empty", () => {
    const { container } = render(
      <ProfileLanguagesSection languages={[]} availability="" />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText("Languages and availability")).not.toBeInTheDocument();
  });

  it("renders nothing when languages are null and availability is unset", () => {
    const { container } = render(
      <ProfileLanguagesSection languages={null} availability={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows languages without availability when availability is hidden", () => {
    render(
      <ProfileLanguagesSection
        languages={["English"]}
        availability="immediate"
        showAvailability={false}
      />,
    );
    expect(screen.getByText("English")).toBeInTheDocument();
    expect(screen.queryByText(/Availability:/)).not.toBeInTheDocument();
  });

  it("shows availability alone when no languages are set", () => {
    render(<ProfileLanguagesSection languages={[]} availability="flexible" />);
    expect(screen.getByText("Availability: Flexible")).toBeInTheDocument();
  });
});

describe("ProfileLanguagesSection start date", () => {
  it("shows the exact start date for from_date availability", () => {
    render(
      <ProfileLanguagesSection
        languages={[]}
        availability="from_date"
        availabilityDate="2099-01-05"
      />,
    );
    expect(
      screen.getByText("Availability: Available from 5 January 2099"),
    ).toBeInTheDocument();
  });
});
