import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import VideoPreparationStatus from "@/components/VideoPreparationStatus";

describe("VideoPreparationStatus", () => {
  it("shows the preparing message with progress while compressing", () => {
    render(<VideoPreparationStatus status="preparing" fraction={0.45} />);
    expect(screen.getByText(/Preparing your video\.\.\. 45%/)).toBeTruthy();
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });

  it("shows Video ready when preparation finished", () => {
    render(<VideoPreparationStatus status="ready" />);
    expect(screen.getByText("Video ready")).toBeTruthy();
  });

  it("shows the preparation error immediately", () => {
    render(
      <VideoPreparationStatus
        status="error"
        error="Videos can be up to 60 seconds. Trim it and try again."
      />,
    );
    expect(
      screen.getByText(
        "Videos can be up to 60 seconds. Trim it and try again.",
      ),
    ).toBeTruthy();
  });

  it("renders nothing when idle", () => {
    const { container } = render(<VideoPreparationStatus status="idle" />);
    expect(container.firstChild).toBeNull();
  });
});
